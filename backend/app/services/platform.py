"""The MED-AI provider's console: platform audit, packages, hospitals' usage, creating, suspending, exporting and
deleting hospitals, and support sessions into a hospital.

Everything here runs on a platform session (`system_session`) and opens a hospital's own session
(`hospital_session`) whenever it touches that hospital's data, so isolation rules still hold."""

from __future__ import annotations

import hashlib
import io
import json
import re
import secrets
import threading
import uuid
import zipfile
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from pathlib import Path

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core import modules, passwords, storage
from app.core.config import get_settings
from app.core.errors import AppError
from app.core.logging import get_logger
from app.core.security import hash_password, hash_token, new_session_token
from app.db import Base, hospital_session, system_session, utcnow
from app.models import (
    AIRun,
    Branch,
    Document,
    Hospital,
    Package,
    Patient,
    PlatformAudit,
    PlatformUser,
    User,
    UserSession,
)
from app.tenancy import HospitalScoped

logger = get_logger(__name__)
GENESIS = "0" * 64
_lock = threading.Lock()
CODE_RE = re.compile(r"^[A-Z0-9][A-Z0-9-]{1,19}$")
EXPORT_VALID_DAYS = 7
SUPPORT_MAX_MINUTES = 240
SUPPORT_EMAIL_DOMAIN = "support.med-ai.invalid"


# ------------------------------------------------------------------------------------------------- platform audit
def _entry_hash(prev: str, row: PlatformAudit) -> str:
    body = json.dumps(
        [
            prev,
            row.at.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%S.%f"),
            row.user_id,
            row.user_email,
            row.action,
            row.hospital_id,
            row.summary,
            row.details or {},
            row.ip,
            row.outcome,
        ],
        sort_keys=True,
        separators=(",", ":"),
        default=str,
    )
    return hashlib.sha256(body.encode()).hexdigest()


def record(
    db: Session,
    user: PlatformUser | None,
    action: str,
    summary: str,
    *,
    hospital_id: str | None = None,
    details: dict | None = None,
    ip: str | None = None,
    outcome: str = "success",
    commit: bool = True,
) -> None:
    row = PlatformAudit(
        at=utcnow(),
        user_id=user.id if user else None,
        user_email=user.email if user else None,
        action=action,
        hospital_id=hospital_id,
        summary=summary[:500],
        details=details or {},
        ip=ip,
        outcome=outcome,
    )
    with _lock:
        last = db.scalar(select(PlatformAudit.entry_hash).order_by(PlatformAudit.id.desc()).limit(1))
        row.prev_hash = last or GENESIS
        row.entry_hash = _entry_hash(row.prev_hash, row)
        db.add(row)
        if commit:
            db.commit()
        else:
            db.flush()


def verify_chain(db: Session) -> dict:
    prev = GENESIS
    n = 0
    for row in db.scalars(select(PlatformAudit).order_by(PlatformAudit.id)):
        if row.prev_hash != prev:
            return {"ok": False, "checked": n, "message": f"Entry {row.id} does not follow the previous entry."}
        if _entry_hash(prev, row) != row.entry_hash:
            return {"ok": False, "checked": n, "message": f"Entry {row.id} was changed after it was written."}
        prev = row.entry_hash
        n += 1
    return {"ok": True, "checked": n, "message": f"{n} entries verified.", "last_hash": prev if n else None}


# ------------------------------------------------------------------------------------------------------ packages
def ensure_default_packages(db: Session) -> None:
    if db.scalar(select(func.count()).select_from(Package)):
        return
    for p in modules.DEFAULT_PACKAGES:
        db.add(Package(**{**p, "modules": modules.validate(p["modules"])}))
    db.commit()


def clean_limits(limits: dict) -> dict:
    out = {}
    for k, v in (limits or {}).items():
        if k not in modules.LIMIT_KEYS:
            raise AppError(f"Unknown limit '{k}'.", status_code=422)
        if v is None or v == "":
            continue
        if not isinstance(v, int) or isinstance(v, bool) or v < 0:
            raise AppError(f"The limit '{k}' must be a whole number (0 or more).", status_code=422)
        out[k] = v
    return out


# ------------------------------------------------------------------------------------------------------- usage
def usage(hospital_id: str) -> dict:
    """How much of its package a hospital uses. Support accounts are never counted."""
    from app.core.permissions import permissions_for
    from app.services.licensing import seat_class

    db = hospital_session(hospital_id)
    try:
        seats = {"clinicians": 0, "staff": 0, "admins": 0}
        for u in db.scalars(select(User).where(User.is_active.is_(True), User.is_support.is_(False))):
            seats[seat_class(u.role, permissions_for(u)) or "admins"] += 1
        month = utcnow().replace(day=1, hour=0, minute=0, second=0, microsecond=0)
        return {
            **seats,
            "branches": db.scalar(select(func.count()).select_from(Branch).where(Branch.is_active.is_(True))) or 0,
            "patients": db.scalar(select(func.count()).select_from(Patient).where(Patient.status == "active")) or 0,
            "documents": db.scalar(select(func.count()).select_from(Document)) or 0,
            "ai_runs_month": db.scalar(select(func.count()).select_from(AIRun).where(AIRun.created_at >= month)) or 0,
            "storage_gb": round((db.scalar(select(func.sum(Document.size_bytes))) or 0) / 1024**3, 3),
        }
    finally:
        db.close()


def limit_status(limits: dict, used: dict) -> list[dict]:
    out = []
    for key in modules.LIMIT_KEYS:
        if key not in (limits or {}):
            continue
        limit, n = limits[key], used.get(key, 0)
        out.append(
            {
                "key": key,
                "used": n,
                "limit": limit,
                "near": limit > 0 and n >= 0.8 * limit,
                "over": n > limit,
            }
        )
    return out


# ------------------------------------------------------------------------------------------------- hospitals
def temporary_password() -> str:
    """A one-time password the new administrator must change at first sign-in."""
    while True:
        pw = f"{secrets.token_urlsafe(9)}-{secrets.randbelow(9000) + 1000}"
        if not passwords.validate(pw):
            return pw


def normalise_code(code: str) -> str:
    code = (code or "").strip().upper()
    if not CODE_RE.match(code):
        raise AppError(
            "The hospital code must be 2–20 letters, digits or hyphens, starting with a letter or digit.",
            status_code=422,
        )
    return code


def create_hospital(
    db: Session,
    *,
    code: str,
    name: str,
    kind: str,
    package_id: str | None,
    admin_email: str,
    admin_name: str,
    contact: dict | None = None,
) -> tuple[Hospital, str]:
    """Creates the hospital and its first administrator. Returns the one-time password to hand over."""
    from app.services import branches, runtime_config

    code = normalise_code(code)
    if db.scalars(select(Hospital).where(func.upper(Hospital.code) == code)).first():
        raise AppError(f"The code {code} is already used by another hospital.", status_code=409)
    if package_id and db.get(Package, package_id) is None:
        raise AppError("That package does not exist.", status_code=422)
    email = admin_email.strip().lower()
    if "@" not in email:
        raise AppError("Enter the administrator's email address.", status_code=422)
    h = Hospital(
        code=code,
        name=name.strip()[:200],
        kind=kind,
        package_id=package_id,
        storage_key=f"h{uuid.uuid4().hex[:12]}",
        **(contact or {}),
    )
    db.add(h)
    db.commit()
    password = temporary_password()
    hdb = hospital_session(h.id)
    try:
        hdb.add(
            User(
                email=email,
                full_name=admin_name.strip() or "Administrator",
                role="admin",
                password_hash=hash_password(password),
                must_change_password=True,
            )
        )
        hdb.commit()
        cfg = runtime_config.load(hdb)
        runtime_config.save(hdb, runtime_config.apply_section_update(cfg, "branding", {"organization": h.name}))
        branches.ensure_default(hdb, name=h.name)
        for u in hdb.scalars(select(User)):
            branches.ensure_membership(hdb, u)
        hdb.commit()
        # Medicine suggestions start switched off: the hospital decides to use them (spec §6).
        from app.services import entitlements

        entitlements.save_switches(hdb, ["medicine_ai"], {}, None)
    finally:
        hdb.close()
    return h, password


def reset_admin(hospital: Hospital, email: str | None, full_name: str | None) -> tuple[User, str, bool]:
    """Gives the hospital an administrator who can sign in: resets the named (or first) administrator's
    password, unlocks them and removes their second step, or creates a new one. Returns (user, password, created)."""
    password = temporary_password()
    hdb = hospital_session(hospital.id)
    try:
        q = select(User).where(User.role.in_(("admin", "doctor_admin")), User.is_support.is_(False))
        if email:
            q = select(User).where(func.lower(User.email) == email.strip().lower(), User.is_support.is_(False))
        user = hdb.scalars(q.order_by(User.created_at)).first()
        created = user is None
        if not created and user.role not in ("admin", "doctor_admin"):
            raise AppError("That person is not an administrator of this hospital.", status_code=422)
        if created:
            if not email:
                raise AppError("This hospital has no administrator: give an email for the new one.", status_code=422)
            user = User(email=email.strip().lower(), full_name=(full_name or "Administrator").strip(), role="admin")
            hdb.add(user)
        user.password_hash = hash_password(password)
        user.must_change_password = True
        user.is_active = True
        user.failed_attempts, user.locked_until = 0, None
        user.mfa_enabled, user.mfa_secret, user.mfa_recovery, user.mfa_last_step = False, None, [], None
        for s in list(user.sessions or []):
            hdb.delete(s)
        hdb.commit()
        hdb.refresh(user)
        hdb.expunge(user)
        return user, password, created
    finally:
        hdb.close()


# ------------------------------------------------------------------------------------------------ support access
def support_user(hdb: Session, pu: PlatformUser) -> User:
    email = f"support-{pu.id[:12]}@{SUPPORT_EMAIL_DOMAIN}"
    u = hdb.scalars(select(User).where(User.email == email)).first()
    if u is None:
        u = User(
            email=email,
            full_name=f"MED-AI support ({pu.full_name})",
            role="admin",
            password_hash=hash_password(secrets.token_urlsafe(32)),  # never used: no password sign-in
            is_support=True,
        )
        hdb.add(u)
        hdb.flush()
    u.is_active = True
    u.must_change_password = False
    return u


@dataclass
class SupportSession:
    token: str
    expires_at: datetime


def open_support_session(
    hospital: Hospital, pu: PlatformUser, reason: str, minutes: int, ip: str | None, user_agent: str | None
) -> SupportSession:
    from app.services import audit

    if hospital.status != "active":
        raise AppError("Reactivate the hospital before opening a support session.", status_code=409)
    reason = (reason or "").strip()
    if len(reason) < 10:
        raise AppError(
            "Say why you need access (at least a short sentence); the hospital will see it.", status_code=422
        )
    minutes = max(5, min(int(minutes or 60), SUPPORT_MAX_MINUTES))
    token = new_session_token()
    end = utcnow() + timedelta(minutes=minutes)
    hdb = hospital_session(hospital.id)
    try:
        u = support_user(hdb, pu)
        hdb.add(
            UserSession(
                user_id=u.id,
                token_hash=hash_token(token),
                expires_at=end,
                not_after=end,
                ip=ip,
                user_agent=(user_agent or "")[:300],
            )
        )
        hdb.commit()
        audit.record(
            hdb,
            u,
            "support.start",
            f"MED-AI support session opened by {pu.full_name} for {minutes} minutes: {reason}",
            details={"platform_user": pu.email, "reason": reason, "minutes": minutes},
            ip=ip,
        )
    finally:
        hdb.close()
    return SupportSession(token, end)


# --------------------------------------------------------------------------------------------- export and delete
_SECRET_COLUMNS = {"password_hash", "mfa_secret", "mfa_recovery", "token_hash", "secret_enc", "signature_data_url"}
_SKIP_TABLES = {"user_sessions", "hospital_settings"}


def _jsonable(v):
    if isinstance(v, datetime):
        return v.isoformat()
    if hasattr(v, "isoformat"):
        return v.isoformat()
    return v


def export_dir() -> Path:
    d = get_settings().data_dir / "exports"
    d.mkdir(parents=True, exist_ok=True)
    return d


def export_hospital(hospital_id: str) -> Path:
    """Everything the hospital owns, as JSON per table plus the original uploaded files, in one zip. Passwords,
    second-step secrets and key hashes are left out."""
    from app.core import storage

    sdb = system_session()
    try:
        h = sdb.get(Hospital, hospital_id)
        if h is None:
            raise AppError("No such hospital.", status_code=404)
        code = h.code
    finally:
        sdb.close()
    target = export_dir() / f"{code}-export-{datetime.now(UTC):%Y%m%d-%H%M%S}.zip"
    db = hospital_session(hospital_id)
    try:
        with zipfile.ZipFile(target, "w", compression=zipfile.ZIP_DEFLATED) as z:
            manifest = {"hospital": code, "exported_at": utcnow().isoformat(), "tables": {}, "files": 0}
            for mapper in sorted(Base.registry.mappers, key=lambda m: m.class_.__name__):
                cls = mapper.class_
                if not issubclass(cls, HospitalScoped) or cls.__tablename__ in _SKIP_TABLES:
                    continue
                keys = [a.key for a in mapper.column_attrs if a.key not in _SECRET_COLUMNS]
                buf = io.StringIO()
                n = 0
                for row in db.execute(select(*[getattr(cls, k) for k in keys])):
                    buf.write(json.dumps({k: _jsonable(v) for k, v in zip(keys, row, strict=True)}, default=str))
                    buf.write("\n")
                    n += 1
                z.writestr(f"tables/{cls.__tablename__}.jsonl", buf.getvalue())
                manifest["tables"][cls.__tablename__] = n
            for doc in db.scalars(select(Document)):
                try:
                    data = storage.read(doc.storage_path)
                except Exception:
                    continue
                z.writestr(f"files/{doc.id}_{Path(doc.filename).name}", data)
                manifest["files"] += 1
            z.writestr("manifest.json", json.dumps(manifest, indent=2))
    finally:
        db.close()
    sdb = system_session()
    try:
        sdb.get(Hospital, hospital_id).exported_at = utcnow()
        sdb.commit()
    finally:
        sdb.close()
    return target


async def delete_hospital(hospital_id: str) -> dict:
    """Removes a hospital for good: its rows, files and search indexes. The caller checks the preconditions."""
    from app.rag import lexical
    from app.rag.vector_store import VectorStore
    from app.services import runtime_config

    db = hospital_session(hospital_id)
    try:
        h = db.get(Hospital, hospital_id)
        cfg = runtime_config.load(db)
        paths = [d.storage_path for d in db.scalars(select(Document))]
        from app.models import Chunk

        chunk_ids = list(db.scalars(select(Chunk.id)))
        lexical.delete_chunks(db, chunk_ids)
        db.commit()
        storage_key = h.storage_key
    finally:
        db.close()
    try:
        await VectorStore(cfg.vector_store).drop_all()
    except Exception:
        logger.warning("Could not drop the search index of hospital %s", hospital_id, exc_info=True)
    if storage_key:
        storage.delete_tree(get_settings().uploads_dir / storage_key)
    else:  # the upgraded first hospital keeps files in the shared root: remove its files one by one
        for p in paths:
            storage.delete(p)
    sdb = system_session()
    try:
        sdb.delete(sdb.get(Hospital, hospital_id))  # every hospital table cascades from here
        sdb.commit()
    finally:
        sdb.close()
    runtime_config.invalidate_cache(hospital_id)
    return {"files": len(paths), "chunks": len(chunk_ids)}


def export_is_recent(h: Hospital) -> bool:
    return h.exported_at is not None and utcnow() - h.exported_at < timedelta(days=EXPORT_VALID_DAYS)
