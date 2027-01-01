from __future__ import annotations

from datetime import UTC, datetime, timedelta
from typing import Annotated

from fastapi import Depends, HTTPException, Request
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.errors import AppError
from app.core.security import hash_token
from app.db import get_db
from app.models import Hospital, User, UserSession
from app.services import entitlements, runtime_config, scope
from app.tenancy import bind, unscoped

DB = Annotated[Session, Depends(get_db)]


def _aware(dt: datetime) -> datetime:
    return dt if dt.tzinfo else dt.replace(tzinfo=UTC)


# Calls that must work while a person still has to change their password or enrol an authenticator.
_ALLOWED_WHILE_PENDING = ("/api/auth/", "/api/branding")


def mfa_required_for(user: User, db: Session) -> bool:
    """True when this person's role must use a second factor (enforced in production)."""
    if not get_settings().is_production:
        return False
    roles = runtime_config.load(db).security.mfa_required_roles
    # a doctor who is also the administrator counts as an administrator for two-step rules
    return user.role in roles or (user.role == "doctor_admin" and ("admin" in roles or "clinician" in roles))


def current_user(request: Request, db: DB) -> User:
    settings = get_settings()
    token = request.cookies.get(settings.session_cookie_name)
    if not token:
        raise HTTPException(401, "Not signed in")
    # The session token is looked up across hospitals; from then on everything is bound to the user's hospital.
    with unscoped(db):
        session = db.query(UserSession).filter(UserSession.token_hash == hash_token(token)).one_or_none()
        user = session.user if session is not None else None
        hospital = db.get(Hospital, session.hospital_id) if session is not None else None
    now = datetime.now(UTC)
    if (
        session is None
        or user is None
        or _aware(session.expires_at) < now
        or (session.not_after is not None and _aware(session.not_after) < now)
    ):
        raise HTTPException(401, "Session expired — please sign in again")
    bind(db, session.hospital_id)
    request.state.hospital_id = session.hospital_id
    if hospital is None or hospital.status != "active":
        raise AppError(
            "Access to this hospital is currently suspended. Contact your MED-AI provider.",
            status_code=403,
            code="hospital_suspended",
        )
    cfg = runtime_config.load(db).security
    if now - _aware(session.created_at) > timedelta(hours=cfg.session_absolute_hours):
        db.delete(session)
        db.commit()
        raise HTTPException(401, "Your session has reached its maximum length — please sign in again")
    if not user.is_active:
        raise HTTPException(401, "Account is deactivated")
    # Sliding expiry, written at most once a minute.
    if (now - _aware(session.last_seen_at)).total_seconds() > 60:
        session.last_seen_at = now
        session.expires_at = now + timedelta(minutes=cfg.session_timeout_minutes)
        if session.not_after is not None:  # a support session never outlives its agreed end
            session.expires_at = min(session.expires_at, _aware(session.not_after))
        db.commit()
    request.state.user = user
    request.state.session_id = session.id
    scope.activate(db, user)  # an "assigned" person sees only their doctors' and departments' patients
    if not request.url.path.startswith(_ALLOWED_WHILE_PENDING):
        if user.must_change_password:
            raise AppError(
                "You must choose a new password before continuing.", status_code=403, code="password_change_required"
            )
        if mfa_required_for(user, db) and not user.mfa_enabled:
            raise AppError(
                "Your role requires two-step verification. Set it up to continue.",
                status_code=403,
                code="mfa_enrolment_required",
            )
    return user


CurrentUser = Annotated[User, Depends(current_user)]


def require_permission(*permissions: str):
    """Allow the request when the person holds at least one of the permissions (see app.core.permissions)."""

    def dep(user: CurrentUser) -> User:
        if not any(user.can(p) for p in permissions):
            raise HTTPException(403, "You don't have permission to do this")
        return user

    return dep


AdminUser = Annotated[User, Depends(require_permission("admin.manage"))]


def installation_admin(user: AdminUser, db: DB) -> User:
    """Installation-wide controls (backups, restore, the licence) belong to the hospital administrator only on an
    installation that serves just their hospital; on a shared platform the MED-AI provider runs them."""
    from sqlalchemy import func, select

    if (db.scalar(select(func.count()).select_from(Hospital)) or 0) > 1:
        raise AppError(
            "Backups and the licence are managed by your MED-AI provider on this installation.",
            status_code=403,
            code="platform_managed",
        )
    return user


InstallationAdmin = Annotated[User, Depends(installation_admin)]

# Settings sections about the AI: the MED-AI console decides per hospital whether its administrator may change them.
AI_SECTIONS = frozenset({"llm", "vision", "clinical", "embeddings", "reranker", "retrieval", "vector_store"})


def ai_settings_locked(db, user: User) -> bool:
    if getattr(user, "is_support", False):
        return False  # the MED-AI provider, in a support session
    h = db.get(Hospital, user.hospital_id)
    return h is not None and not h.ai_settings_by_admin


def ai_settings_admin(user: AdminUser, db: DB) -> User:
    if ai_settings_locked(db, user):
        raise AppError(
            "Your MED-AI provider manages the AI settings for this hospital. Ask them for a change.",
            status_code=403,
            code="ai_settings_locked",
        )
    return user


AISettingsAdmin = Annotated[User, Depends(ai_settings_admin)]
# Clinical writes (notes, prescriptions, results, problems…)
WriteUser = Annotated[User, Depends(require_permission("clinical.write"))]
# Finer clinical writing (M2.3). Roles with ``clinical.write`` have all of them (``permissions.IMPLIES``).
NotesUser = Annotated[User, Depends(require_permission("notes.write"))]
VitalsUser = Annotated[User, Depends(require_permission("vitals.write"))]
RxUser = Annotated[User, Depends(require_permission("prescriptions.write"))]
OrdersUser = Annotated[User, Depends(require_permission("orders.create"))]
ReviewUser = Annotated[User, Depends(require_permission("results.review"))]
WorklistUser = Annotated[User, Depends(require_permission("worklist.work"))]
VerifyUser = Annotated[User, Depends(require_permission("results.verify"))]
# Reading clinical content — everyone except the front desk
ClinicalUser = Annotated[User, Depends(require_permission("clinical.read"))]
# Registration, report uploads and the day list — clinical staff and the front desk
StaffUser = Annotated[User, Depends(require_permission("patients.register"))]


def ai_user(user: CurrentUser, db: DB) -> User:
    if not user.can("ai.use"):
        raise HTTPException(403, "AI features are available to clinical staff only")
    if user.role == "viewer" and user.role_id is None and not runtime_config.load(db).security.allow_viewer_ai:
        raise HTTPException(403, "AI features are disabled for viewer accounts")
    return user


AIUser = Annotated[User, Depends(ai_user)]


def client_ip(request: Request) -> str | None:
    return request.client.host if request.client else None


def needs(key: str):
    """Route dependency, ``dependencies=[needs("letters")]``: refuses the request (403 ``module_disabled``) when the
    module is off for the person's hospital or for them (see app.services.entitlements)."""
    from app.core.modules import BY_KEY

    if key not in BY_KEY:
        raise ValueError(f"Unknown module {key!r}")

    def dep(user: CurrentUser, db: DB) -> None:
        entitlements.require(db, user, key)

    dep.__name__ = f"needs_{key}"
    return Depends(dep)
