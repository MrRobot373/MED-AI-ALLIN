from __future__ import annotations

import base64
import hashlib
import hmac
import json
import secrets
from datetime import UTC, datetime, timedelta

from fastapi import APIRouter, HTTPException, Request, Response
from pydantic import BaseModel
from sqlalchemy import func, select

from app.api.deps import DB, AdminUser, CurrentUser, client_ip, mfa_required_for
from app.core import passwords, permissions, totp
from app.core.config import get_settings
from app.core.errors import AppError
from app.core.logging import get_logger
from app.core.security import (
    decrypt_secret,
    encrypt_secret,
    hash_password,
    hash_token,
    new_session_token,
    verify_password,
)
from app.db import hospital_session
from app.models import Hospital, Role, User, UserSession
from app.schemas.common import (
    LoginIn,
    MfaDisableIn,
    MfaEnableIn,
    MfaVerifyIn,
    PasswordIn,
    ProfileIn,
    ResetPasswordIn,
    UserCreate,
    UserOut,
    UserUpdate,
)
from app.services import audit, runtime_config
from app.services import branches as branches_service
from app.services import departments as departments_service
from app.services import hospitals as hospitals_service
from app.services.rate_limit import login_limiter
from app.tenancy import bind, unscoped

router = APIRouter(prefix="/api", tags=["auth"])

PREFERENCE_KEYS = {
    "theme",
    "accent",
    "density",
    "radius",
    "font_scale",
    "sidebar_collapsed",
    "reduce_motion",
    "chat_show_trace",
    "default_landing",
    "font_family",
    "contrast",
    "branch_id",
}

MFA_TOKEN_MINUTES = 5
logger = get_logger(__name__)
_TOO_MANY = "Too many sign-in attempts. Please wait a few minutes and try again."


# ---- helpers ----------------------------------------------------------------
def user_out(user: User, db) -> UserOut:
    out = UserOut.model_validate(user)
    out.mfa_required = mfa_required_for(user, db)
    out.role_name = user.role_ref.name if user.role_ref else permissions.BUILTIN_LABEL.get(user.role)
    out.permissions = sorted(permissions.permissions_for(user))
    out.has_signature = bool(user.signature_data_url)
    options = branches_service.accessible(db, user)
    out.branches = [{"id": b.id, "name": b.name, "code": b.code} for b in options]
    out.branch_id = branches_service.active(db, user).id
    h = db.get(Hospital, user.hospital_id)
    if h is not None:
        out.hospital = {"id": h.id, "code": h.code, "name": h.name, "kind": h.kind}
    out.departments = [{"id": d.id, "name": d.name, "kind": d.kind} for d in departments_service.of_user(db, user.id)]
    out.doctors = [{"id": d.id, "full_name": d.full_name} for d in departments_service.doctors_of(db, user.id)]
    return out


def _now() -> datetime:
    return datetime.now(UTC)


def _aware(dt: datetime) -> datetime:
    return dt if dt.tzinfo else dt.replace(tzinfo=UTC)


def _sign(payload: dict) -> str:
    body = base64.urlsafe_b64encode(json.dumps(payload, separators=(",", ":")).encode()).decode().rstrip("=")
    mac = hmac.new(get_settings().secret_key.encode(), body.encode(), hashlib.sha256).hexdigest()
    return f"{body}.{mac}"


def _unsign(token: str) -> dict | None:
    try:
        body, mac = token.rsplit(".", 1)
        good = hmac.new(get_settings().secret_key.encode(), body.encode(), hashlib.sha256).hexdigest()
        if not hmac.compare_digest(mac, good):
            return None
        payload = json.loads(base64.urlsafe_b64decode(body + "=" * (-len(body) % 4)))
        return payload if payload.get("exp", 0) > _now().timestamp() else None
    except Exception:
        return None


def _open_session(user: User, request: Request, response: Response, db) -> None:
    s = get_settings()
    token = new_session_token()
    timeout = runtime_config.load(db).security.session_timeout_minutes
    now = _now()
    db.add(
        UserSession(
            user_id=user.id,
            token_hash=hash_token(token),
            expires_at=now + timedelta(minutes=timeout),
            user_agent=(request.headers.get("user-agent") or "")[:300],
            ip=client_ip(request),
        )
    )
    user.last_login_at = now
    user.failed_attempts = 0
    user.locked_until = None
    db.commit()
    response.set_cookie(
        s.session_cookie_name,
        token,
        httponly=True,
        samesite="lax",
        secure=s.cookie_secure,
        max_age=timeout * 60,
        path="/",
    )
    audit.record(db, user, "auth.login", "Signed in", ip=client_ip(request))


def _fail(user: User, db, request: Request, why: str) -> None:
    """Counts a failed second-step or password attempt and locks the account after too many."""
    cfg = runtime_config.load(db).security
    user.failed_attempts = (user.failed_attempts or 0) + 1
    locked = user.failed_attempts >= cfg.max_failed_attempts
    if locked:
        user.locked_until = _now() + timedelta(minutes=cfg.lockout_minutes)
        user.failed_attempts = 0
    db.commit()
    audit.record(
        db,
        user,
        "auth.locked" if locked else "auth.login_failed",
        f"{why}; account locked for {cfg.lockout_minutes} minutes" if locked else why,
        ip=client_ip(request),
        outcome="failure",
    )


def _revoke_sessions(user: User, db, *, keep: str | None = None) -> int:
    n = 0
    for sess in list(user.sessions):
        if keep and sess.id == keep:
            continue
        db.delete(sess)
        n += 1
    return n


# ---- sign-in ----------------------------------------------------------------
def _candidates(db, email: str, code: str) -> list[User]:
    """Accounts with this email that may sign in, across hospitals (narrowed by the hospital code if given)."""
    with unscoped(db):
        q = (
            select(User)
            .join(Hospital, Hospital.id == User.hospital_id)
            .where(func.lower(User.email) == email, Hospital.status != "archived", User.is_support.is_(False))
        )
        if code:
            q = q.where(func.upper(Hospital.code) == code)
        return list(db.scalars(q))


def _record_unknown(db, request: Request, email: str, code: str) -> None:
    """A failed sign-in for an email nobody has goes to the hospital's log only when the hospital is known."""
    with unscoped(db):
        h = hospitals_service.by_code(db, code) if code else hospitals_service.only_active(db)
        hid = h.id if h is not None else None
    if hid is None:
        logger.warning("Failed sign-in for unknown account %s from %s", email, client_ip(request))
        return
    hdb = hospital_session(hid)
    try:
        audit.record(
            hdb, None, "auth.login_failed", f"Failed sign-in for {email}", ip=client_ip(request), outcome="failure"
        )
    finally:
        hdb.close()


def _with_own_hospital(user: User, fn) -> None:
    hdb = hospital_session(user.hospital_id)
    try:
        own = hdb.get(User, user.id)
        if own is not None:
            fn(own, hdb)
    finally:
        hdb.close()


def _enter_hospital(db, user: User) -> None:
    """Bind the request to the person's hospital; refuse when that hospital is suspended."""
    bind(db, user.hospital_id)
    h = db.get(Hospital, user.hospital_id)
    if h is None or h.status != "active":
        raise AppError(
            "Access to this hospital is currently suspended. Contact your MED-AI provider.",
            status_code=403,
            code="hospital_suspended",
        )


@router.post("/auth/login")
def login(body: LoginIn, request: Request, response: Response, db: DB):
    s = get_settings()
    email = body.email.strip().lower()
    code = hospitals_service.normalise_code(body.hospital or "")
    if not code:  # the hospital's own address (hosted installs) says which hospital is meant
        with unscoped(db):
            at = hospitals_service.by_host(db, request.headers.get("host"))
        code = at.code if at is not None else ""
    key = f"{email}|{client_ip(request)}"
    if not login_limiter.hit(key, s.login_rate_limit_attempts, s.login_rate_limit_window_seconds):
        raise HTTPException(429, _TOO_MANY)
    candidates = _candidates(db, email, code)
    if not candidates:
        _record_unknown(db, request, email, code)
        raise HTTPException(401, "Incorrect email or password.")
    for c in candidates:
        if c.locked_until and _aware(c.locked_until) > _now():
            _with_own_hospital(
                c,
                lambda u, hdb: audit.record(
                    hdb,
                    u,
                    "auth.login_blocked",
                    "Sign-in attempt while locked",
                    ip=client_ip(request),
                    outcome="failure",
                ),
            )
            raise HTTPException(429, _TOO_MANY)
    # The same email can belong to accounts at several hospitals; the password says which one is meant.
    matches = [c for c in candidates if verify_password(body.password, c.password_hash)]
    if not matches:
        for c in candidates:
            _with_own_hospital(c, lambda u, hdb: _fail(u, hdb, request, f"Failed sign-in for {email}"))
        raise HTTPException(401, "Incorrect email or password.")
    if len(matches) > 1:
        raise AppError(
            "This email is registered at more than one hospital. Enter your hospital code to continue.",
            status_code=409,
            code="hospital_required",
        )
    user = matches[0]
    _enter_hospital(db, user)
    if not user.is_active:
        raise HTTPException(403, "This account has been deactivated. Contact your administrator.")
    login_limiter.reset(key)
    if user.mfa_enabled:
        token = _sign(
            {
                "uid": user.id,
                "exp": (_now() + timedelta(minutes=MFA_TOKEN_MINUTES)).timestamp(),
                "n": secrets.token_hex(4),
            }
        )
        return {"mfa_required": True, "mfa_token": token}
    _open_session(user, request, response, db)
    return user_out(user, db)


@router.post("/auth/mfa/verify")
def mfa_verify(body: MfaVerifyIn, request: Request, response: Response, db: DB):
    payload = _unsign(body.mfa_token)
    with unscoped(db):
        user = db.get(User, payload["uid"]) if payload and "uid" in payload else None
    if user is None or not user.mfa_enabled or not user.is_active:
        raise HTTPException(401, "This sign-in has expired. Start again.")
    _enter_hospital(db, user)
    s = get_settings()
    if not login_limiter.hit(
        f"mfa|{user.id}|{client_ip(request)}", s.login_rate_limit_attempts, s.login_rate_limit_window_seconds
    ):
        raise HTTPException(429, _TOO_MANY)
    if user.locked_until and _aware(user.locked_until) > _now():
        raise HTTPException(429, _TOO_MANY)
    code = body.code.strip()
    secret = decrypt_secret(user.mfa_secret or "", s.secret_key)
    step = totp.verify(secret, code, last_step=user.mfa_last_step) if secret else None
    if step is not None:
        user.mfa_last_step = step
    else:
        digest = totp.hash_recovery(code)
        recovery = list(user.mfa_recovery or [])
        if digest in recovery:
            recovery.remove(digest)
            user.mfa_recovery = recovery
            audit.record(
                db,
                user,
                "auth.mfa_recovery_used",
                f"Recovery code used ({len(recovery)} left)",
                ip=client_ip(request),
                commit=False,
            )
        else:
            _fail(user, db, request, "Wrong two-step verification code")
            raise HTTPException(401, "That code is not correct.")
    _open_session(user, request, response, db)
    return user_out(user, db)


@router.post("/auth/logout", status_code=204)
def logout(request: Request, response: Response, db: DB):
    s = get_settings()
    token = request.cookies.get(s.session_cookie_name)
    if token:
        with unscoped(db):
            sess = db.scalars(select(UserSession).where(UserSession.token_hash == hash_token(token))).first()
            user = sess.user if sess else None
        if sess and user:
            bind(db, sess.hospital_id)
            db.delete(sess)
            db.commit()
            audit.record(db, user, "auth.logout", "Signed out", ip=client_ip(request))
    response.delete_cookie(s.session_cookie_name, path="/")


def me_out(user: User, db: DB, request: Request) -> UserOut:
    """The signed-in person's own record: adds what only they need (modules, support end)."""
    from app.core import modules as catalog
    from app.services import entitlements

    out = user_out(user, db)
    on = entitlements.user_modules(db, user)
    out.modules = [k for k in catalog.KEYS if k in on]
    out.personal_modules = entitlements.personal(db, user)
    if user.is_support:
        sess = db.get(UserSession, request.state.session_id)
        out.support_until = sess.not_after if sess else None
    return out


@router.get("/auth/me", response_model=UserOut)
def me(user: CurrentUser, db: DB, request: Request):
    return me_out(user, db, request)


class PersonalModuleIn(BaseModel):
    key: str
    on: bool


@router.put("/auth/me/modules", response_model=UserOut)
def set_personal_module(body: PersonalModuleIn, user: CurrentUser, db: DB, request: Request):
    """A person switches one of the AI helpers on or off for themselves (e.g. medicine suggestions)."""
    from app.services import entitlements

    if body.key not in entitlements.PERSONAL:
        raise HTTPException(422, "This module cannot be switched per person.")
    prefs = dict(user.preferences or {})
    off = set(prefs.get("modules_off") or [])
    if body.on:
        off.discard(body.key)
    else:
        off.add(body.key)
    prefs["modules_off"] = sorted(off)
    user.preferences = prefs
    db.commit()
    db.info.pop("entitlements", None)
    label = "on" if body.on else "off"
    audit.record(
        db, user, "user.module_switched", f"Switched {body.key} {label} for themselves", details={"module": body.key}
    )
    return me_out(user, db, request)


@router.patch("/auth/me", response_model=UserOut)
def update_me(body: ProfileIn, user: CurrentUser, db: DB, request: Request):
    for k, v in body.model_dump(exclude_unset=True).items():
        setattr(user, k, v)
    db.commit()
    return me_out(user, db, request)


@router.put("/auth/me/preferences", response_model=UserOut)
def update_preferences(body: dict, user: CurrentUser, db: DB, request: Request):
    prefs = dict(user.preferences or {})
    # What the hospital set for everyone (Settings → Branding → Appearance) is not a personal choice.
    locked = set(runtime_config.load(db).branding.locked_appearance)
    for k, v in body.items():
        if k in PREFERENCE_KEYS and k not in locked:
            prefs[k] = v
    user.preferences = prefs
    db.commit()
    return me_out(user, db, request)


@router.post("/auth/me/password", status_code=204)
def change_password(body: PasswordIn, user: CurrentUser, db: DB, request: Request):
    if not verify_password(body.current_password, user.password_hash):
        raise HTTPException(400, "Current password is incorrect.")
    cfg = runtime_config.load(db).security
    if body.new_password == body.current_password:
        raise AppError("Choose a password you have not used just now.", status_code=422, code="weak_password")
    passwords.check(body.new_password, min_length=cfg.min_password_length, email=user.email, name=user.full_name)
    user.password_hash = hash_password(body.new_password)
    user.must_change_password = False
    user.password_changed_at = _now()
    revoked = _revoke_sessions(user, db, keep=getattr(request.state, "session_id", None))
    db.commit()
    audit.record(
        db,
        user,
        "auth.password_change",
        f"Changed own password; {revoked} other session(s) signed out",
        ip=client_ip(request),
    )


@router.get("/auth/me/signature")
def my_signature(user: CurrentUser):
    return {"data_url": user.signature_data_url}


@router.put("/auth/me/signature", status_code=204)
def set_signature(body: dict, request: Request, user: CurrentUser, db: DB):
    url = body.get("data_url")
    if url is not None and (
        not isinstance(url, str) or not url.startswith("data:image/png;base64,") or len(url) > 400_000
    ):
        raise AppError("Use a PNG image under 300 KB.", status_code=422)
    user.signature_data_url = url or None
    db.commit()
    audit.record(
        db,
        user,
        "user.signature",
        "Updated own signature image" if url else "Removed own signature image",
        ip=client_ip(request),
    )


# ---- sessions ---------------------------------------------------------------
@router.get("/auth/sessions")
def my_sessions(request: Request, user: CurrentUser, db: DB):
    current = getattr(request.state, "session_id", None)
    rows = db.scalars(
        select(UserSession).where(UserSession.user_id == user.id).order_by(UserSession.last_seen_at.desc())
    )
    return [
        {
            "id": s.id,
            "created_at": s.created_at,
            "last_seen_at": s.last_seen_at,
            "user_agent": s.user_agent,
            "ip": s.ip,
            "current": s.id == current,
        }
        for s in rows
    ]


@router.delete("/auth/sessions/{session_id}", status_code=204)
def revoke_session(session_id: str, request: Request, user: CurrentUser, db: DB):
    sess = db.get(UserSession, session_id)
    if sess is None or sess.user_id != user.id:
        raise HTTPException(404, "Session not found")
    db.delete(sess)
    db.commit()
    audit.record(db, user, "auth.session_revoked", "Signed out a device", ip=client_ip(request))


@router.post("/auth/sessions/revoke-others")
def revoke_other_sessions(request: Request, user: CurrentUser, db: DB):
    n = _revoke_sessions(user, db, keep=getattr(request.state, "session_id", None))
    db.commit()
    audit.record(db, user, "auth.session_revoked", f"Signed out {n} other device(s)", ip=client_ip(request))
    return {"revoked": n}


# ---- two-step verification --------------------------------------------------
@router.post("/auth/mfa/setup")
def mfa_setup(request: Request, user: CurrentUser, db: DB):
    if user.mfa_enabled:
        raise HTTPException(409, "Two-step verification is already on. Turn it off first to set it up again.")
    s = get_settings()
    secret = totp.new_secret()
    user.mfa_secret = encrypt_secret(secret, s.secret_key)
    db.commit()
    issuer = runtime_config.load(db).branding.product_name
    return {"secret": secret, "otpauth_uri": totp.provisioning_uri(secret, user.email, issuer)}


@router.post("/auth/mfa/enable")
def mfa_enable(body: MfaEnableIn, request: Request, user: CurrentUser, db: DB):
    s = get_settings()
    secret = decrypt_secret(user.mfa_secret or "", s.secret_key) if user.mfa_secret else None
    if not secret:
        raise HTTPException(400, "Start the setup first.")
    step = totp.verify(secret, body.code)
    if step is None:
        raise HTTPException(400, "That code is not correct. Check the time on your phone and try again.")
    codes = totp.new_recovery_codes()
    user.mfa_enabled = True
    user.mfa_last_step = step
    user.mfa_recovery = [totp.hash_recovery(c) for c in codes]
    revoked = _revoke_sessions(user, db, keep=getattr(request.state, "session_id", None))
    db.commit()
    audit.record(
        db,
        user,
        "auth.mfa_enabled",
        f"Turned on two-step verification; {revoked} other session(s) signed out",
        ip=client_ip(request),
    )
    return {"recovery_codes": codes}


@router.post("/auth/mfa/disable", status_code=204)
def mfa_disable(body: MfaDisableIn, request: Request, user: CurrentUser, db: DB):
    if mfa_required_for(user, db):
        raise HTTPException(403, "Your role requires two-step verification, so it cannot be turned off.")
    if not verify_password(body.password, user.password_hash):
        raise HTTPException(400, "Password is incorrect.")
    s = get_settings()
    secret = decrypt_secret(user.mfa_secret or "", s.secret_key) if user.mfa_secret else None
    ok = bool(secret and totp.verify(secret, body.code, last_step=user.mfa_last_step) is not None)
    if not ok and totp.hash_recovery(body.code) not in (user.mfa_recovery or []):
        raise HTTPException(400, "That code is not correct.")
    user.mfa_enabled = False
    user.mfa_secret = None
    user.mfa_recovery = []
    user.mfa_last_step = None
    db.commit()
    audit.record(db, user, "auth.mfa_disabled", "Turned off two-step verification", ip=client_ip(request))


# ---- User administration ----------------------------------------------------
def _custom_role(db, role_id: str) -> Role:
    role = db.get(Role, role_id)
    if role is None or not role.is_active:
        raise HTTPException(400, "That role does not exist or is switched off.")
    return role


@router.get("/users", response_model=list[UserOut])
def list_users(_: AdminUser, db: DB):
    return [
        user_out(u, db) for u in db.scalars(select(User).where(User.is_support.is_(False)).order_by(User.full_name))
    ]


@router.post("/users", response_model=UserOut, status_code=201)
def create_user(body: UserCreate, admin: AdminUser, db: DB):
    email = body.email.strip().lower()
    if db.scalars(select(User).where(func.lower(User.email) == email)).first():
        raise HTTPException(409, "A user with this email already exists.")
    from app.services import licensing

    role_key, role_id, role_perms = body.role, None, None
    if body.role_id:
        custom = _custom_role(db, body.role_id)
        role_key, role_id, role_perms = custom.base_role, custom.id, list(custom.permissions or [])
    licensing.assert_can_add_user(db, role_key, permissions=role_perms)
    cfg = runtime_config.load(db).security
    passwords.check(body.password, min_length=cfg.min_password_length, email=email, name=body.full_name)
    user = User(
        email=email,
        full_name=body.full_name,
        title=body.title,
        specialty=body.specialty,
        role=role_key,
        role_id=role_id,
        scope=body.scope,
        password_hash=hash_password(body.password),
        must_change_password=True,  # the administrator knows this password; the person chooses their own
        password_changed_at=_now(),
    )
    db.add(user)
    db.flush()
    branches_service.ensure_membership(db, user)
    departments_service.assign_departments(db, user, body.department_ids)
    departments_service.assign_doctors(db, user, body.doctor_ids)
    db.commit()
    audit.record(
        db,
        admin,
        "user.create",
        f"Created user {email} ({user.role_ref.name if user.role_ref else role_key})",
        entity_type="user",
        entity_id=user.id,
    )
    return user_out(user, db)


@router.patch("/users/{user_id}", response_model=UserOut)
def update_user(user_id: str, body: UserUpdate, admin: AdminUser, db: DB):
    user = db.get(User, user_id)
    if user is None:
        raise HTTPException(404, "User not found")
    changes = body.model_dump(exclude_unset=True)
    branch_ids = changes.pop("branch_ids", None)
    department_ids = changes.pop("department_ids", None)
    doctor_ids = changes.pop("doctor_ids", None)
    if changes.get("scope", "x") is None:
        changes.pop("scope")
    if "role_id" in changes and changes["role_id"]:
        custom = _custom_role(db, changes["role_id"])
        changes["role"] = custom.base_role  # the seat / MFA class follows the custom role
    elif "role" in changes and "role_id" not in changes:
        changes["role_id"] = None  # picking a built-in role leaves any custom role
    if user.id == admin.id:
        probe = User(role=changes.get("role", user.role), role_id=changes.get("role_id", user.role_id))
        if "role_id" in changes and changes["role_id"]:
            probe.role_ref = custom
        elif probe.role_id and user.role_ref:
            probe.role_ref = user.role_ref
        if not probe.can("admin.manage") or changes.get("is_active") is False:
            raise HTTPException(400, "You can't remove your own administrator access.")
    from app.services import licensing

    new_role = changes.get("role", user.role)
    new_role_id = changes.get("role_id", user.role_id)
    reactivating = changes.get("is_active") is True and not user.is_active
    if reactivating or new_role != user.role or new_role_id != user.role_id:
        new_perms = None
        if new_role_id:
            ref = db.get(Role, new_role_id)
            new_perms = list(ref.permissions or []) if ref else None
        licensing.assert_can_add_user(db, new_role, excluding=user.id, permissions=new_perms)
    for k, v in changes.items():
        setattr(user, k, v)
    if branch_ids is not None:
        branches_service.assign(db, user, branch_ids)
        changes["branch_ids"] = branch_ids
    if department_ids is not None:
        departments_service.assign_departments(db, user, department_ids)
        changes["department_ids"] = department_ids
    if doctor_ids is not None:
        departments_service.assign_doctors(db, user, doctor_ids)
        changes["doctor_ids"] = doctor_ids
    if changes.get("is_active") is False:
        _revoke_sessions(user, db)
    db.commit()
    audit.record(
        db, admin, "user.update", f"Updated user {user.email}", entity_type="user", entity_id=user.id, details=changes
    )
    return user_out(user, db)


@router.post("/users/{user_id}/reset-password", status_code=204)
def reset_password(user_id: str, body: ResetPasswordIn, admin: AdminUser, db: DB):
    user = db.get(User, user_id)
    if user is None:
        raise HTTPException(404, "User not found")
    cfg = runtime_config.load(db).security
    passwords.check(body.new_password, min_length=cfg.min_password_length, email=user.email, name=user.full_name)
    user.password_hash = hash_password(body.new_password)
    user.must_change_password = True
    user.password_changed_at = _now()
    user.failed_attempts = 0
    user.locked_until = None
    _revoke_sessions(user, db)
    db.commit()
    audit.record(
        db, admin, "user.password_reset", f"Reset password for {user.email}", entity_type="user", entity_id=user.id
    )


@router.post("/users/{user_id}/unlock", status_code=204)
def unlock_user(user_id: str, admin: AdminUser, db: DB):
    user = db.get(User, user_id)
    if user is None:
        raise HTTPException(404, "User not found")
    user.failed_attempts = 0
    user.locked_until = None
    db.commit()
    login_limiter.reset_prefix(f"{user.email.lower()}|")
    audit.record(db, admin, "user.unlock", f"Unlocked {user.email}", entity_type="user", entity_id=user.id)


@router.post("/users/{user_id}/mfa/reset", status_code=204)
def reset_user_mfa(user_id: str, admin: AdminUser, db: DB):
    user = db.get(User, user_id)
    if user is None:
        raise HTTPException(404, "User not found")
    user.mfa_enabled = False
    user.mfa_secret = None
    user.mfa_recovery = []
    user.mfa_last_step = None
    _revoke_sessions(user, db)
    db.commit()
    audit.record(
        db,
        admin,
        "user.mfa_reset",
        f"Reset two-step verification for {user.email}",
        entity_type="user",
        entity_id=user.id,
    )


@router.get("/branding")
def branding(request: Request, db: DB, hospital: str | None = None):
    """Public: the sign-in page needs the product name, logo and default theme — the hospital's own when the
    link names it (?hospital=CODE) or the installation has only one hospital, else the product defaults."""
    with unscoped(db):
        many = hospitals_service.only_active(db) is None
        at = hospitals_service.by_host(db, request.headers.get("host")) if not hospital else None
        if hospital:
            h = hospitals_service.by_code(db, hospital)
        elif at is not None:
            h = at
        elif many:  # a signed-in person sees their own hospital's branding
            token = request.cookies.get(get_settings().session_cookie_name)
            sess = (
                db.scalars(select(UserSession).where(UserSession.token_hash == hash_token(token))).first()
                if token
                else None
            )
            h = db.get(Hospital, sess.hospital_id) if sess is not None and _aware(sess.expires_at) > _now() else None
        else:
            h = hospitals_service.only_active(db)
    if h is None or h.status != "active":
        out = runtime_config.BrandingConfig().model_dump()
        out.update(hospital_code=None, multi_hospital=many, powered_by=None)
        return out
    bind(db, h.id)
    from app.services import site

    out = site.branding(db, h.id)
    out.update(hospital_code=h.code, multi_hospital=many)
    return out
