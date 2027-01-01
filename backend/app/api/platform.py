"""The MED-AI provider's console API (/api/platform). Separate people, sign-in and cookie from any hospital."""

from __future__ import annotations

import re
import secrets
from datetime import UTC, date, datetime, timedelta
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.auth import _sign, _unsign
from app.api.deps import client_ip
from app.core import modules, passwords, totp
from app.core.config import get_settings
from app.core.errors import AppError
from app.core.security import (
    decrypt_secret,
    encrypt_secret,
    hash_password,
    hash_token,
    new_session_token,
    verify_password,
)
from app.db import hospital_session, system_session, utcnow
from app.models import Hospital, Package, PlatformAudit, PlatformSession, PlatformUser
from app.models.hospital import HOSPITAL_KINDS
from app.services import entitlements, platform
from app.services import hospitals as hospitals_service
from app.services.rate_limit import login_limiter

router = APIRouter(prefix="/api/platform", tags=["platform"])

IDLE_MINUTES = 30
ABSOLUTE_HOURS = 12
_TOO_MANY = "Too many sign-in attempts. Please wait a few minutes and try again."


def platform_db():
    db = system_session()
    try:
        yield db
    finally:
        db.close()


PDB = Annotated[Session, Depends(platform_db)]


def _aware(dt: datetime) -> datetime:
    return dt if dt.tzinfo else dt.replace(tzinfo=UTC)


def _mfa_required() -> bool:
    return get_settings().is_production


def platform_user(request: Request, db: PDB) -> PlatformUser:
    token = request.cookies.get(get_settings().platform_cookie_name)
    if not token:
        raise HTTPException(401, "Not signed in")
    sess = db.scalars(select(PlatformSession).where(PlatformSession.token_hash == hash_token(token))).first()
    now = datetime.now(UTC)
    if (
        sess is None
        or _aware(sess.expires_at) < now
        or now - _aware(sess.created_at) > timedelta(hours=ABSOLUTE_HOURS)
        or not sess.user.is_active
    ):
        raise HTTPException(401, "Session expired — please sign in again")
    if (now - _aware(sess.last_seen_at)).total_seconds() > 60:
        sess.last_seen_at = now
        sess.expires_at = now + timedelta(minutes=IDLE_MINUTES)
        db.commit()
    user = sess.user
    request.state.platform_session_id = sess.id
    if not request.url.path.startswith("/api/platform/auth/"):
        if user.must_change_password:
            raise AppError("Choose a new password before continuing.", status_code=403, code="password_change_required")
        if _mfa_required() and not user.mfa_enabled:
            raise AppError(
                "Set up two-step verification to use the console.", status_code=403, code="mfa_enrolment_required"
            )
    return user


PUser = Annotated[PlatformUser, Depends(platform_user)]


def _me(u: PlatformUser) -> dict:
    return {
        "id": u.id,
        "email": u.email,
        "full_name": u.full_name,
        "mfa_enabled": u.mfa_enabled,
        "mfa_required": _mfa_required(),
        "must_change_password": u.must_change_password,
        "last_login_at": u.last_login_at,
    }


# --------------------------------------------------------------------------------------------------- sign-in
class LoginIn(BaseModel):
    email: str
    password: str


class MfaIn(BaseModel):
    mfa_token: str
    code: str


def _open(u: PlatformUser, request: Request, response: Response, db: Session) -> dict:
    token = new_session_token()
    now = utcnow()
    db.add(
        PlatformSession(
            user_id=u.id,
            token_hash=hash_token(token),
            expires_at=now + timedelta(minutes=IDLE_MINUTES),
            ip=client_ip(request),
            user_agent=(request.headers.get("user-agent") or "")[:300],
        )
    )
    u.last_login_at, u.failed_attempts, u.locked_until = now, 0, None
    db.commit()
    s = get_settings()
    response.set_cookie(
        s.platform_cookie_name,
        token,
        httponly=True,
        samesite="strict",
        secure=s.cookie_secure,
        max_age=ABSOLUTE_HOURS * 3600,
        path="/",
    )
    platform.record(db, u, "platform.login", "Signed in to the console", ip=client_ip(request))
    return _me(u)


def _failed(u: PlatformUser, db: Session, request: Request, why: str) -> None:
    u.failed_attempts = (u.failed_attempts or 0) + 1
    if u.failed_attempts >= 5:
        u.locked_until = utcnow() + timedelta(minutes=15)
        u.failed_attempts = 0
    db.commit()
    platform.record(db, u, "platform.login_failed", why, ip=client_ip(request), outcome="failure")


@router.post("/auth/login")
def login(body: LoginIn, request: Request, response: Response, db: PDB):
    s = get_settings()
    email = body.email.strip().lower()
    key = f"platform|{email}|{client_ip(request)}"
    if not login_limiter.hit(key, s.login_rate_limit_attempts, s.login_rate_limit_window_seconds):
        raise HTTPException(429, _TOO_MANY)
    u = db.scalars(select(PlatformUser).where(func.lower(PlatformUser.email) == email)).first()
    if u is not None and u.locked_until and _aware(u.locked_until) > datetime.now(UTC):
        raise HTTPException(429, _TOO_MANY)
    if u is None or not verify_password(body.password, u.password_hash):
        if u is not None:
            _failed(u, db, request, "Wrong password")
        else:
            platform.record(
                db, None, "platform.login_failed", f"Unknown account {email}", ip=client_ip(request), outcome="failure"
            )
        raise HTTPException(401, "Incorrect email or password.")
    if not u.is_active:
        raise HTTPException(403, "This account has been deactivated.")
    login_limiter.reset(key)
    if u.mfa_enabled:
        exp = (datetime.now(UTC) + timedelta(minutes=5)).timestamp()
        return {"mfa_required": True, "mfa_token": _sign({"pid": u.id, "exp": exp, "n": secrets.token_hex(4)})}
    return _open(u, request, response, db)


@router.post("/auth/mfa/verify")
def mfa_verify(body: MfaIn, request: Request, response: Response, db: PDB):
    payload = _unsign(body.mfa_token)
    u = db.get(PlatformUser, payload["pid"]) if payload and "pid" in payload else None
    if u is None or not u.mfa_enabled or not u.is_active:
        raise HTTPException(401, "This sign-in has expired. Start again.")
    if u.locked_until and _aware(u.locked_until) > datetime.now(UTC):
        raise HTTPException(429, _TOO_MANY)
    secret = decrypt_secret(u.mfa_secret or "", get_settings().secret_key)
    code = body.code.strip()
    step = totp.verify(secret, code, last_step=u.mfa_last_step) if secret else None
    if step is not None:
        u.mfa_last_step = step
    elif totp.hash_recovery(code) in (u.mfa_recovery or []):
        u.mfa_recovery = [c for c in u.mfa_recovery if c != totp.hash_recovery(code)]
    else:
        _failed(u, db, request, "Wrong two-step code")
        raise HTTPException(401, "That code is not correct.")
    return _open(u, request, response, db)


@router.post("/auth/logout", status_code=204)
def logout(request: Request, response: Response, db: PDB):
    s = get_settings()
    token = request.cookies.get(s.platform_cookie_name)
    if token:
        sess = db.scalars(select(PlatformSession).where(PlatformSession.token_hash == hash_token(token))).first()
        if sess:
            u = sess.user
            db.delete(sess)
            db.commit()
            platform.record(db, u, "platform.logout", "Signed out", ip=client_ip(request))
    response.delete_cookie(s.platform_cookie_name, path="/")


@router.get("/auth/me")
def me(u: PUser):
    return _me(u)


class PasswordIn(BaseModel):
    current_password: str
    new_password: str


@router.post("/auth/password")
def change_password(body: PasswordIn, request: Request, u: PUser, db: PDB):
    if not verify_password(body.current_password, u.password_hash):
        raise HTTPException(400, "Current password is incorrect.")
    problems = passwords.validate(body.new_password, email=u.email, name=u.full_name, min_length=14)
    if problems:
        raise HTTPException(422, " ".join(problems))
    u.password_hash = hash_password(body.new_password)
    u.must_change_password = False
    keep = getattr(request.state, "platform_session_id", None)
    for s in list(u.sessions):
        if s.id != keep:
            db.delete(s)
    db.commit()
    platform.record(db, u, "platform.password_changed", "Changed password", ip=client_ip(request))
    return _me(u)


class CodeIn(BaseModel):
    code: str = Field(min_length=6, max_length=8)


@router.post("/auth/mfa/setup")
def mfa_setup(u: PUser, db: PDB):
    if u.mfa_enabled:
        raise HTTPException(409, "Two-step verification is already on.")
    secret = totp.new_secret()
    u.mfa_secret = encrypt_secret(secret, get_settings().secret_key)
    db.commit()
    return {"secret": secret, "otpauth_uri": totp.provisioning_uri(secret, u.email, "MED-AI console")}


@router.post("/auth/mfa/enable")
def mfa_enable(body: CodeIn, request: Request, u: PUser, db: PDB):
    secret = decrypt_secret(u.mfa_secret or "", get_settings().secret_key) if u.mfa_secret else None
    if not secret:
        raise HTTPException(400, "Start the setup first.")
    step = totp.verify(secret, body.code)
    if step is None:
        raise HTTPException(400, "That code is not correct. Check the time on your phone and try again.")
    codes = totp.new_recovery_codes()
    u.mfa_enabled, u.mfa_last_step = True, step
    u.mfa_recovery = [totp.hash_recovery(c) for c in codes]
    db.commit()
    platform.record(db, u, "platform.mfa_enabled", "Turned on two-step verification", ip=client_ip(request))
    return {"recovery_codes": codes}


# ------------------------------------------------------------------------------------------- platform people
class PlatformUserIn(BaseModel):
    email: str
    full_name: str = Field(min_length=1, max_length=200)


class PlatformUserUpdate(BaseModel):
    full_name: str | None = None
    is_active: bool | None = None


@router.get("/users")
def list_users(_: PUser, db: PDB):
    return [
        {**_me(u), "is_active": u.is_active} for u in db.scalars(select(PlatformUser).order_by(PlatformUser.full_name))
    ]


@router.post("/users", status_code=201)
def create_user(body: PlatformUserIn, request: Request, me_: PUser, db: PDB):
    email = body.email.strip().lower()
    if "@" not in email:
        raise HTTPException(422, "Enter an email address.")
    if db.scalars(select(PlatformUser).where(func.lower(PlatformUser.email) == email)).first():
        raise HTTPException(409, "Someone with this email already has a console account.")
    password = platform.temporary_password()
    u = PlatformUser(
        email=email, full_name=body.full_name.strip(), password_hash=hash_password(password), must_change_password=True
    )
    db.add(u)
    db.commit()
    platform.record(db, me_, "platform.user_created", f"Created console account {email}", ip=client_ip(request))
    return {**_me(u), "is_active": True, "temporary_password": password}


@router.patch("/users/{user_id}")
def update_user(user_id: str, body: PlatformUserUpdate, request: Request, me_: PUser, db: PDB):
    u = db.get(PlatformUser, user_id)
    if u is None:
        raise HTTPException(404, "No such account")
    if body.is_active is False and u.id == me_.id:
        raise HTTPException(409, "You cannot deactivate your own account.")
    if body.full_name is not None:
        u.full_name = body.full_name.strip()
    if body.is_active is not None:
        u.is_active = body.is_active
        if not body.is_active:
            for s in list(u.sessions):
                db.delete(s)
    db.commit()
    platform.record(db, me_, "platform.user_updated", f"Updated console account {u.email}", ip=client_ip(request))
    return {**_me(u), "is_active": u.is_active}


# ---------------------------------------------------------------------------------------------- modules, packages
class PackageIn(BaseModel):
    code: str = Field(min_length=2, max_length=40, pattern=r"^[a-z0-9_]+$")
    name: str = Field(min_length=1, max_length=120)
    description: str | None = None
    modules: list[str] = []
    limits: dict = {}
    customization: list[str] = []


class PackageUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=120)
    description: str | None = None
    modules: list[str] | None = None
    limits: dict | None = None
    customization: list[str] | None = None
    is_active: bool | None = None


def _package_out(db: Session, p: Package) -> dict:
    return {
        "id": p.id,
        "code": p.code,
        "name": p.name,
        "description": p.description,
        "modules": p.modules,
        "limits": p.limits,
        "customization": p.customization or [],
        "is_active": p.is_active,
        "hospitals": db.scalar(select(func.count()).select_from(Hospital).where(Hospital.package_id == p.id)) or 0,
    }


@router.get("/modules")
def module_catalog(_: PUser):
    return {
        "modules": [m.__dict__ for m in modules.CATALOG],
        "limits": list(modules.LIMIT_KEYS),
        "always_on": sorted(modules.ALWAYS_ON),
        "customization": [{"key": k, "label": label} for k, label in modules.CUSTOMIZATION],
    }


@router.get("/packages")
def list_packages(_: PUser, db: PDB):
    platform.ensure_default_packages(db)
    return [_package_out(db, p) for p in db.scalars(select(Package).order_by(Package.created_at, Package.name))]


@router.post("/packages", status_code=201)
def create_package(body: PackageIn, request: Request, u: PUser, db: PDB):
    if db.scalars(select(Package).where(Package.code == body.code)).first():
        raise HTTPException(409, "A package with this code already exists.")
    try:
        mods = modules.validate(body.modules)
        custom = modules.validate_customization(body.customization)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc
    p = Package(
        code=body.code,
        name=body.name,
        description=body.description,
        modules=mods,
        limits=platform.clean_limits(body.limits),
        customization=custom,
    )
    db.add(p)
    db.commit()
    platform.record(
        db, u, "package.created", f"Created package {p.name}", details={"modules": mods}, ip=client_ip(request)
    )
    return _package_out(db, p)


@router.patch("/packages/{package_id}")
def update_package(package_id: str, body: PackageUpdate, request: Request, u: PUser, db: PDB):
    p = db.get(Package, package_id)
    if p is None:
        raise HTTPException(404, "No such package")
    before = {"modules": p.modules, "limits": p.limits, "customization": p.customization}
    if body.name is not None:
        p.name = body.name
    if body.description is not None:
        p.description = body.description
    if body.modules is not None:
        try:
            p.modules = modules.validate(body.modules)
        except ValueError as exc:
            raise HTTPException(422, str(exc)) from exc
    if body.limits is not None:
        p.limits = platform.clean_limits(body.limits)
    if body.customization is not None:
        try:
            p.customization = modules.validate_customization(body.customization)
        except ValueError as exc:
            raise HTTPException(422, str(exc)) from exc
    if body.is_active is not None:
        p.is_active = body.is_active
    db.commit()
    platform.record(
        db,
        u,
        "package.updated",
        f"Updated package {p.name}",
        details={
            "before": before,
            "after": {"modules": p.modules, "limits": p.limits, "customization": p.customization},
        },
        ip=client_ip(request),
    )
    return _package_out(db, p)


# ---------------------------------------------------------------------------------------------------- hospitals
class HospitalIn(BaseModel):
    code: str
    name: str = Field(min_length=1, max_length=200)
    kind: Literal["clinic", "hospital", "laboratory", "imaging_centre", "other"] = "clinic"
    package_id: str | None = None
    admin_email: str
    admin_name: str = Field(min_length=1, max_length=200)
    contact_name: str | None = None
    contact_email: str | None = None
    contact_phone: str | None = None
    city: str | None = None
    country: str | None = None
    notes: str | None = None


class HospitalUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=200)
    domain: str | None = Field(default=None, max_length=200)  # "" clears it
    subscription_start: date | None = None
    subscription_end: date | None = None
    clear_subscription: bool = False
    kind: Literal["clinic", "hospital", "laboratory", "imaging_centre", "other"] | None = None
    package_id: str | None = None
    clear_package: bool = False
    contact_name: str | None = None
    contact_email: str | None = None
    contact_phone: str | None = None
    city: str | None = None
    country: str | None = None
    notes: str | None = None
    ai_settings_by_admin: bool | None = None  # may the hospital's administrator change its AI settings


class ReasonIn(BaseModel):
    reason: str = Field(min_length=3, max_length=300)


class ResetAdminIn(BaseModel):
    email: str | None = None
    full_name: str | None = None


class SupportIn(BaseModel):
    reason: str = Field(min_length=10, max_length=300)
    minutes: int = Field(60, ge=5, le=platform.SUPPORT_MAX_MINUTES)


class DeleteIn(BaseModel):
    confirm_code: str


_CONTACT = ("contact_name", "contact_email", "contact_phone", "city", "country", "notes")


def _hospital_out(db: Session, h: Hospital, *, with_usage: bool = True) -> dict:
    pkg = db.get(Package, h.package_id) if h.package_id else None
    out = {
        "id": h.id,
        "code": h.code,
        "name": h.name,
        "kind": h.kind,
        "status": h.status,
        "status_reason": h.status_reason,
        "package": {"id": pkg.id, "name": pkg.name, "modules": pkg.modules, "limits": pkg.limits} if pkg else None,
        "created_at": h.created_at,
        "exported_at": h.exported_at,
        "subscription_start": h.subscription_start,
        "subscription_end": h.subscription_end,
        "domain": h.domain,
        "ai_settings_by_admin": h.ai_settings_by_admin,
        **{k: getattr(h, k) for k in _CONTACT},
    }
    if with_usage:
        used = platform.usage(h.id)
        out["usage"] = used
        out["limits"] = platform.limit_status(pkg.limits if pkg else {}, used)
    return out


def _hospital(db: Session, hospital_id: str) -> Hospital:
    h = db.get(Hospital, hospital_id)
    if h is None:
        raise HTTPException(404, "No such hospital")
    return h


@router.get("/hospitals")
def list_hospitals(_: PUser, db: PDB, status: str | None = None, q: str | None = None):
    stmt = select(Hospital).order_by(Hospital.name)
    if status:
        stmt = stmt.where(Hospital.status == status)
    if q:
        like = f"%{q.strip().lower()}%"
        stmt = stmt.where(func.lower(Hospital.name).like(like) | func.lower(Hospital.code).like(like))
    return [_hospital_out(db, h) for h in db.scalars(stmt)]


@router.post("/hospitals", status_code=201)
def create_hospital(body: HospitalIn, request: Request, u: PUser, db: PDB):
    if body.kind not in HOSPITAL_KINDS:
        raise HTTPException(422, "Unknown kind of hospital")
    h, password = platform.create_hospital(
        db,
        code=body.code,
        name=body.name,
        kind=body.kind,
        package_id=body.package_id,
        admin_email=body.admin_email,
        admin_name=body.admin_name,
        contact={k: getattr(body, k) for k in _CONTACT},
    )
    platform.record(
        db,
        u,
        "hospital.created",
        f"Created hospital {h.name} ({h.code}) with administrator {body.admin_email.strip().lower()}",
        hospital_id=h.id,
        details={"package_id": h.package_id},
        ip=client_ip(request),
    )
    return {
        **_hospital_out(db, h),
        "admin": {"email": body.admin_email.strip().lower(), "temporary_password": password},
    }


@router.get("/hospitals/{hospital_id}")
def get_hospital(hospital_id: str, _: PUser, db: PDB):
    h = _hospital(db, hospital_id)
    out = _hospital_out(db, h)
    hdb = hospital_session(h.id)
    try:  # what the hospital's administrator switched off inside the package
        out["modules_off"] = entitlements.switches(hdb)["off"]
    finally:
        hdb.close()
    out["recent_actions"] = [
        _audit_out(r)
        for r in db.scalars(
            select(PlatformAudit).where(PlatformAudit.hospital_id == h.id).order_by(PlatformAudit.id.desc()).limit(20)
        )
    ]
    return out


@router.patch("/hospitals/{hospital_id}")
def update_hospital(hospital_id: str, body: HospitalUpdate, request: Request, u: PUser, db: PDB):
    h = _hospital(db, hospital_id)
    changed = {}
    for k in ("name", "kind", *_CONTACT):
        v = getattr(body, k)
        if v is not None and v != getattr(h, k):
            changed[k] = v
            setattr(h, k, v)
    if body.domain is not None:
        dom = hospitals_service.normalise_domain(body.domain)
        if dom and not re.fullmatch(r"[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+", dom):
            raise HTTPException(422, "Enter a web address such as records.cityhospital.in.")
        if dom and db.scalars(select(Hospital).where(Hospital.domain == dom, Hospital.id != h.id)).first():
            raise HTTPException(409, "Another hospital already uses that address.")
        if dom != h.domain:
            changed["domain"] = dom
            h.domain = dom
    if body.ai_settings_by_admin is not None and body.ai_settings_by_admin != h.ai_settings_by_admin:
        changed["ai_settings_by_admin"] = body.ai_settings_by_admin
        h.ai_settings_by_admin = body.ai_settings_by_admin
    if body.clear_subscription:
        if h.subscription_start or h.subscription_end:
            changed["subscription"] = None
        h.subscription_start = h.subscription_end = None
    else:
        for k in ("subscription_start", "subscription_end"):
            v = getattr(body, k)
            if v is not None and v != getattr(h, k):
                changed[k] = v.isoformat()
                setattr(h, k, v)
        if h.subscription_start and h.subscription_end and h.subscription_end < h.subscription_start:
            raise HTTPException(422, "The subscription cannot end before it starts.")
    if body.clear_package and h.package_id is not None:
        changed["package_id"] = None
        h.package_id = None
    elif body.package_id is not None and body.package_id != h.package_id:
        if db.get(Package, body.package_id) is None:
            raise HTTPException(422, "That package does not exist.")
        changed["package_id"] = body.package_id
        h.package_id = body.package_id
    db.commit()
    if changed:
        platform.record(
            db, u, "hospital.updated", f"Updated {h.name}", hospital_id=h.id, details=changed, ip=client_ip(request)
        )
    return _hospital_out(db, h)


@router.post("/hospitals/{hospital_id}/suspend")
def suspend(hospital_id: str, body: ReasonIn, request: Request, u: PUser, db: PDB):
    h = _hospital(db, hospital_id)
    h.status, h.status_reason = "suspended", body.reason
    db.commit()
    platform.record(
        db, u, "hospital.suspended", f"Suspended {h.name}: {body.reason}", hospital_id=h.id, ip=client_ip(request)
    )
    return _hospital_out(db, h)


@router.post("/hospitals/{hospital_id}/reactivate")
def reactivate(hospital_id: str, request: Request, u: PUser, db: PDB):
    h = _hospital(db, hospital_id)
    h.status, h.status_reason = "active", None
    db.commit()
    platform.record(db, u, "hospital.reactivated", f"Reactivated {h.name}", hospital_id=h.id, ip=client_ip(request))
    return _hospital_out(db, h)


@router.post("/hospitals/{hospital_id}/reset-admin")
def reset_admin(hospital_id: str, body: ResetAdminIn, request: Request, u: PUser, db: PDB):
    h = _hospital(db, hospital_id)
    admin, password, created = platform.reset_admin(h, body.email, body.full_name)
    platform.record(
        db,
        u,
        "hospital.admin_created" if created else "hospital.admin_reset",
        f"{'Created' if created else 'Reset access of'} administrator {admin.email} at {h.name}",
        hospital_id=h.id,
        ip=client_ip(request),
    )
    return {"email": admin.email, "full_name": admin.full_name, "temporary_password": password, "created": created}


@router.post("/hospitals/{hospital_id}/support")
def support(hospital_id: str, body: SupportIn, request: Request, response: Response, u: PUser, db: PDB):
    """Opens the hospital's app as MED-AI support in this browser, for a limited time. The hospital's audit log
    shows who, why and everything done."""
    h = _hospital(db, hospital_id)
    ss = platform.open_support_session(
        h, u, body.reason, body.minutes, client_ip(request), request.headers.get("user-agent")
    )
    s = get_settings()
    response.set_cookie(
        s.session_cookie_name,
        ss.token,
        httponly=True,
        samesite="lax",
        secure=s.cookie_secure,
        max_age=int((ss.expires_at - utcnow()).total_seconds()),
        path="/",
    )
    platform.record(
        db,
        u,
        "hospital.support",
        f"Support session at {h.name} for {body.minutes} minutes: {body.reason}",
        hospital_id=h.id,
        details={"until": ss.expires_at.isoformat()},
        ip=client_ip(request),
    )
    return {"expires_at": ss.expires_at, "open": "/"}


@router.post("/hospitals/{hospital_id}/export")
def export(hospital_id: str, request: Request, u: PUser, db: PDB):
    h = _hospital(db, hospital_id)
    path = platform.export_hospital(h.id)
    platform.record(
        db, u, "hospital.exported", f"Exported all data of {h.name}", hospital_id=h.id, ip=client_ip(request)
    )
    return FileResponse(path, media_type="application/zip", filename=path.name)


@router.delete("/hospitals/{hospital_id}")
async def delete(hospital_id: str, body: DeleteIn, request: Request, u: PUser, db: PDB):
    h = _hospital(db, hospital_id)
    if h.status != "suspended":
        raise HTTPException(409, "Suspend the hospital first.")
    if not platform.export_is_recent(h):
        raise HTTPException(
            409, f"Export the hospital's data first (within the last {platform.EXPORT_VALID_DAYS} days)."
        )
    if body.confirm_code.strip().upper() != h.code.upper():
        raise HTTPException(422, "Type the hospital's code to confirm.")
    if (db.scalar(select(func.count()).select_from(Hospital)) or 0) <= 1:
        raise HTTPException(409, "The last hospital of an installation cannot be deleted.")
    name, code = h.name, h.code
    db.expunge(h)
    result = await platform.delete_hospital(hospital_id)
    platform.record(
        db,
        u,
        "hospital.deleted",
        f"Deleted hospital {name} ({code}) and all its data",
        hospital_id=hospital_id,
        details=result,
        ip=client_ip(request),
    )
    return {"deleted": True, **result}


# ---------------------------------------------------------------------------------------------- dashboard, audit
def _audit_out(r: PlatformAudit) -> dict:
    return {
        "id": r.id,
        "at": r.at,
        "user_email": r.user_email,
        "action": r.action,
        "hospital_id": r.hospital_id,
        "summary": r.summary,
        "details": r.details,
        "ip": r.ip,
        "outcome": r.outcome,
    }


@router.get("/dashboard")
def dashboard(_: PUser, db: PDB):
    platform.ensure_default_packages(db)
    hs = [_hospital_out(db, h) for h in db.scalars(select(Hospital).order_by(Hospital.name))]
    totals = {"hospitals": len(hs), "active": sum(1 for h in hs if h["status"] == "active")}
    for key in ("clinicians", "staff", "patients", "documents", "ai_runs_month"):
        totals[key] = sum(h["usage"][key] for h in hs)
    return {
        "totals": totals,
        "attention": [
            {
                "id": h["id"],
                "name": h["name"],
                "code": h["code"],
                "limits": [x for x in h["limits"] if x["near"] or x["over"]],
            }
            for h in hs
            if any(x["near"] or x["over"] for x in h["limits"])
        ],
        "hospitals": hs,
        "recent": [
            _audit_out(r) for r in db.scalars(select(PlatformAudit).order_by(PlatformAudit.id.desc()).limit(15))
        ],
    }


@router.get("/audit")
def audit_log(
    _: PUser,
    db: PDB,
    hospital_id: str | None = None,
    action: str | None = None,
    limit: int = Query(100, ge=1, le=500),
    before_id: int | None = None,
):
    stmt = select(PlatformAudit).order_by(PlatformAudit.id.desc()).limit(limit)
    if hospital_id:
        stmt = stmt.where(PlatformAudit.hospital_id == hospital_id)
    if action:
        stmt = stmt.where(PlatformAudit.action.startswith(action))
    if before_id:
        stmt = stmt.where(PlatformAudit.id < before_id)
    return [_audit_out(r) for r in db.scalars(stmt)]


@router.get("/audit/verify")
def audit_verify(_: PUser, db: PDB):
    return platform.verify_chain(db)


# ---------------------------------------------------------------------------------------------
# AI gateway keys and usage (D2)
# ---------------------------------------------------------------------------------------------


class GatewayKeyIn(BaseModel):
    name: str = Field(min_length=2, max_length=200)
    hospital_id: str | None = None  # a hosted hospital; blank for a site install
    monthly_token_limit: int | None = Field(default=None, ge=1000)
    requests_per_minute: int = Field(default=60, ge=1, le=6000)


class GatewayKeyPatch(BaseModel):
    is_active: bool | None = None
    monthly_token_limit: int | None = Field(default=None, ge=1000)
    clear_limit: bool = False
    requests_per_minute: int | None = Field(default=None, ge=1, le=6000)


def _gateway_key_out(db: Session, k) -> dict:
    from app.services import gateway

    return {
        "id": k.id, "name": k.name, "hint": "…" + k.key_hint, "hospital_id": k.hospital_id, "is_active": k.is_active,
        "monthly_token_limit": k.monthly_token_limit, "requests_per_minute": k.requests_per_minute,
        "tokens_this_month": gateway.month_tokens(db, k.id), "last_used_at": k.last_used_at, "created_at": k.created_at,
    }  # fmt: skip


@router.get("/gateway")
def gateway_overview(_: PUser, db: PDB, days: int = Query(31, ge=1, le=366)):
    from app.models import GatewayKey
    from app.services import gateway

    s = get_settings()
    return {
        "configured": bool(s.gateway_upstream_url),
        "endpoint": "/gateway/v1",
        "keys": [_gateway_key_out(db, k) for k in db.scalars(select(GatewayKey).order_by(GatewayKey.created_at))],
        "usage": gateway.summary(db, days),
    }


@router.post("/gateway/keys")
def gateway_issue(body: GatewayKeyIn, request: Request, u: PUser, db: PDB):
    from app.services import gateway

    if body.hospital_id and db.get(Hospital, body.hospital_id) is None:
        raise HTTPException(404, "Unknown hospital.")
    row, plain = gateway.issue(db, body.name, hospital_id=body.hospital_id, monthly_token_limit=body.monthly_token_limit,
                               rpm=body.requests_per_minute, by=u.id)  # fmt: skip
    platform.record(db, u, "platform.gateway_key", f"Issued AI gateway key '{row.name}'", hospital_id=body.hospital_id,
                    ip=client_ip(request))  # fmt: skip
    return {**_gateway_key_out(db, row), "key": plain}  # shown once


@router.patch("/gateway/keys/{key_id}")
def gateway_update(key_id: str, body: GatewayKeyPatch, request: Request, u: PUser, db: PDB):
    from app.models import GatewayKey

    row = db.get(GatewayKey, key_id)
    if row is None:
        raise HTTPException(404, "Unknown key.")
    if body.is_active is not None:
        row.is_active = body.is_active
    if body.clear_limit:
        row.monthly_token_limit = None
    elif body.monthly_token_limit is not None:
        row.monthly_token_limit = body.monthly_token_limit
    if body.requests_per_minute is not None:
        row.requests_per_minute = body.requests_per_minute
    db.commit()
    platform.record(db, u, "platform.gateway_key", f"Changed AI gateway key '{row.name}'",
                    details=body.model_dump(exclude_none=True), ip=client_ip(request))  # fmt: skip
    return _gateway_key_out(db, row)
