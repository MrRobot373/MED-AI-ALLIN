"""The audit trail: who did what, to which patient, when — and tamper-evident.

Every entry stores the SHA-256 of its own content chained to the previous entry's hash. Editing,
deleting or inserting a past row breaks the chain from that point on, which `verify_chain` (and
`python -m app.cli audit-verify`) reports.

Since M2.6 the chain is **keyed** (HMAC-SHA-256, as in Cardiotic): someone who can edit the database but does not
hold the audit key cannot recompute the chain after changing it. The key is ``AUDIT_KEY`` or the file
``DATA_DIR/audit.key`` (created on first use, readable by the service only). Keep a copy outside the server: without
it the log cannot be verified. Entries written before keying keep their plain SHA-256 (``alg`` is empty).

An **anchor** ("<entries>:<hash>", `anchor()`) recorded somewhere the database administrators cannot rewrite later
proves that nothing up to that entry changed and nothing was cut off the end (`verify_chain(anchor=...)`).

Also here: retention (old entries removed after a set number of days; the chain then starts at the oldest kept
entry) and alerts for administrators (after-hours chart access, exports, repeated failed sign-ins).
"""

from __future__ import annotations

import hashlib
import hmac
import json
import os
import secrets
import threading
from dataclasses import dataclass
from datetime import UTC, datetime, time, timedelta

from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from app.db import utcnow
from app.models import AuditLog, User

_lock = threading.Lock()
GENESIS = "0" * 64


def _stamp(at: datetime) -> str:
    return at.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%S.%f")


_key_cache: bytes | None = None
KEYED = "hmac1"


def audit_key() -> bytes:
    """The audit chain's key: ``AUDIT_KEY``, else ``DATA_DIR/audit.key`` (created on first use)."""
    global _key_cache
    env = os.environ.get("AUDIT_KEY")
    if env:
        return env.encode()
    if _key_cache is not None:
        return _key_cache
    from app.core.config import get_settings

    path = get_settings().data_dir / "audit.key"
    if not path.exists():
        path.parent.mkdir(parents=True, exist_ok=True)
        fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        with os.fdopen(fd, "w") as f:
            f.write(secrets.token_hex(32))
    _key_cache = path.read_text(encoding="utf-8").strip().encode()
    return _key_cache


def reset_key_cache() -> None:
    global _key_cache
    _key_cache = None


def entry_hash(prev: str, row: AuditLog) -> str:
    body = json.dumps(
        [
            prev,
            _stamp(row.at),
            row.user_id,
            row.user_email,
            row.action,
            row.entity_type,
            row.entity_id,
            row.patient_id,
            row.summary,
            row.details or {},
            row.ip,
            row.outcome,
        ],
        sort_keys=True,
        separators=(",", ":"),
        default=str,
    )
    if row.alg == KEYED:
        return hmac.new(audit_key(), body.encode(), hashlib.sha256).hexdigest()
    return hashlib.sha256(body.encode()).hexdigest()


def record(
    db: Session,
    user: User | None,
    action: str,
    summary: str,
    *,
    entity_type: str | None = None,
    entity_id: str | None = None,
    patient_id: str | None = None,
    details: dict | None = None,
    ip: str | None = None,
    outcome: str = "success",
    commit: bool = True,
) -> None:
    row = AuditLog(
        at=utcnow(),
        user_id=user.id if user else None,
        user_email=user.email if user else None,
        action=action,
        summary=summary[:500],
        entity_type=entity_type,
        entity_id=entity_id,
        patient_id=patient_id,
        details=details or {},
        ip=ip,
        outcome=outcome,
        alg=KEYED,
    )
    with _lock:
        last = db.scalar(
            select(AuditLog.entry_hash).where(AuditLog.entry_hash.is_not(None)).order_by(AuditLog.id.desc())
        )
        row.prev_hash = last or GENESIS
        row.entry_hash = entry_hash(row.prev_hash, row)
        db.add(row)
        if commit:
            db.commit()
        else:
            db.flush()


@dataclass
class ChainReport:
    ok: bool
    checked: int
    unchained: int
    first_bad_id: int | None
    last_hash: str | None
    message: str


def verify_chain(db: Session, anchor: str | None = None) -> ChainReport:
    """Recomputes every hash in order. Rows written before the chain existed (no hash) are counted
    separately; once the chain starts, every later row must be chained and intact. ``anchor`` is a line from
    ``anchor()`` recorded earlier: the entry it names must still carry the same hash."""
    prev: str | None = None
    checked = unchained = 0
    last_hash = None
    want_id, _, want_hash = (anchor or "").partition(":")
    anchor_seen = False
    for row in db.scalars(select(AuditLog).order_by(AuditLog.id)):
        if row.entry_hash is None:
            if prev is not None:
                return ChainReport(
                    False, checked, unchained, row.id, last_hash, f"Entry {row.id} has no hash inside the chain."
                )
            unchained += 1
            continue
        expected_prev = prev if prev is not None else row.prev_hash
        if prev is not None and row.prev_hash != prev:
            return ChainReport(
                False,
                checked,
                unchained,
                row.id,
                last_hash,
                f"Entry {row.id} does not follow the previous entry (a row was removed or inserted).",
            )
        if entry_hash(expected_prev or GENESIS, row) != row.entry_hash:
            return ChainReport(
                False, checked, unchained, row.id, last_hash, f"Entry {row.id} was changed after it was written."
            )
        prev = row.entry_hash
        last_hash = row.entry_hash
        checked += 1
        if anchor and str(row.id) == want_id:
            if not hmac.compare_digest(row.entry_hash, want_hash.strip()):
                return ChainReport(
                    False,
                    checked,
                    unchained,
                    row.id,
                    last_hash,
                    "The log no longer matches the anchor recorded earlier.",
                )
            anchor_seen = True
    if anchor and not anchor_seen:
        return ChainReport(
            False,
            checked,
            unchained,
            None,
            last_hash,
            "The anchored entry is gone: entries were removed (or the anchor is from another hospital).",
        )
    note = " The anchor matches." if anchor else ""
    return ChainReport(True, checked, unchained, None, last_hash, f"{checked} entries verified.{note}")


def anchor(db: Session) -> dict:
    """The latest entry and its hash, as one line to keep outside the database (a printout, a signed e-mail)."""
    row = db.scalars(select(AuditLog).where(AuditLog.entry_hash.is_not(None)).order_by(AuditLog.id.desc())).first()
    if row is None:
        return {"line": None, "entry": None, "hash": None, "at": None}
    return {"line": f"{row.id}:{row.entry_hash}", "entry": row.id, "hash": row.entry_hash, "at": row.at}


# ------------------------------------------------------------------------------------------- settings & retention
SETTINGS_KEY = "audit"
DEFAULTS = {
    "retention_days": None,  # None: keep everything
    "after_hours_start": "21:00",
    "after_hours_end": "07:00",
    "failed_signin_threshold": 5,
}
MIN_RETENTION_DAYS = 365


def get_settings(db: Session) -> dict:
    from app.models import HospitalSetting
    from app.tenancy import require_hospital

    row = db.get(HospitalSetting, (require_hospital(db), SETTINGS_KEY))
    return {**DEFAULTS, **((row.value or {}) if row else {})}


def save_settings(db: Session, changes: dict, by: str | None) -> dict:
    from app.core.errors import AppError
    from app.models import HospitalSetting
    from app.tenancy import require_hospital

    value = {**get_settings(db), **{k: v for k, v in changes.items() if k in DEFAULTS}}
    days = value["retention_days"]
    if days is not None and (not isinstance(days, int) or days < MIN_RETENTION_DAYS):
        raise AppError(f"Keep the audit log for at least {MIN_RETENTION_DAYS} days.", status_code=422)
    for k in ("after_hours_start", "after_hours_end"):
        try:
            time.fromisoformat(value[k])
        except (TypeError, ValueError) as e:
            raise AppError("Use a time like 21:00.", status_code=422) from e
    if not isinstance(value["failed_signin_threshold"], int) or not 2 <= value["failed_signin_threshold"] <= 100:
        raise AppError("The failed sign-in threshold must be between 2 and 100.", status_code=422)
    hid = require_hospital(db)
    row = db.get(HospitalSetting, (hid, SETTINGS_KEY))
    if row is None:
        db.add(HospitalSetting(key=SETTINGS_KEY, value=value, updated_by=by))
    else:
        row.value, row.updated_by = value, by
    db.commit()
    return value


def apply_retention(db: Session, now: datetime | None = None) -> int:
    """Removes entries older than the hospital's retention period. The chain stays verifiable: it then starts
    at the oldest kept entry. Returns how many were removed (and records that itself)."""
    days = get_settings(db)["retention_days"]
    if not days:
        return 0
    cutoff = (now or utcnow()) - timedelta(days=days)
    n = db.scalar(select(func.count()).select_from(AuditLog).where(AuditLog.at < cutoff)) or 0
    if not n:
        return 0
    from app.tenancy import require_hospital

    hid = require_hospital(db)
    with _lock:
        db.execute(delete(AuditLog).where(AuditLog.hospital_id == hid, AuditLog.at < cutoff))
        db.commit()
    record(
        db,
        None,
        "audit.retention",
        f"Removed {n} audit entries older than {days} days (retention setting)",
        details={"removed": n, "before": cutoff.isoformat()},
    )
    return n


# ------------------------------------------------------------------------------------------------------ alerts
def _local(at: datetime) -> datetime:
    from zoneinfo import ZoneInfo

    from app.core.config import get_settings as app_settings

    aware = at if at.tzinfo else at.replace(tzinfo=UTC)
    return aware.astimezone(ZoneInfo(app_settings().timezone))


def _after_hours(t: time, start: time, end: time) -> bool:
    return (t >= start or t < end) if start > end else (start <= t < end)


def alerts(db: Session, days: int = 7, now: datetime | None = None) -> list[dict]:
    """Things an administrator should look at, from the last ``days`` days of the log."""
    cfg = get_settings(db)
    since = (now or utcnow()) - timedelta(days=days)
    out: list[dict] = []

    # Repeated failed sign-ins for one account within 24 hours.
    failed: dict[str, list[datetime]] = {}
    for r in db.scalars(
        select(AuditLog).where(
            AuditLog.at >= since, AuditLog.action.in_(("auth.login_failed", "auth.locked", "auth.login_blocked"))
        )
    ):
        who = r.user_email or r.summary.rpartition(" for ")[2] or "unknown"
        failed.setdefault(who, []).append(r.at)
    for who, times in failed.items():
        times.sort()
        worst = max(sum(1 for t in times if 0 <= (t - s).total_seconds() < 86400) for s in times)
        if worst >= cfg["failed_signin_threshold"]:
            out.append(
                {
                    "kind": "failed_signins",
                    "severity": "high",
                    "title": f"{worst} failed sign-ins for {who} within a day",
                    "who": who,
                    "count": len(times),
                    "last_at": times[-1],
                    "filter": {"action": "auth", "outcome": "failure", "q": who},
                }
            )

    # Exports of patient data or the log.
    exports: dict[str, list[AuditLog]] = {}
    for r in db.scalars(select(AuditLog).where(AuditLog.at >= since, AuditLog.action.like("%export%"))):
        exports.setdefault(r.user_email or "unknown", []).append(r)
    for who, rows in exports.items():
        out.append(
            {
                "kind": "exports",
                "severity": "high" if len(rows) >= 5 else "medium",
                "title": f"{who} exported data {len(rows)} time{'s' if len(rows) != 1 else ''}",
                "who": who,
                "count": len(rows),
                "last_at": max(r.at for r in rows),
                "filter": {"q": "export", "user_email": who if who != "unknown" else None},
            }
        )

    # Chart access outside working hours.
    start, end = time.fromisoformat(cfg["after_hours_start"]), time.fromisoformat(cfg["after_hours_end"])
    late: dict[str, list[AuditLog]] = {}
    for r in db.scalars(
        select(AuditLog).where(AuditLog.at >= since, AuditLog.patient_id.is_not(None), AuditLog.user_id.is_not(None))
    ):
        if _after_hours(_local(r.at).time(), start, end):
            late.setdefault(r.user_email or "unknown", []).append(r)
    for who, rows in late.items():
        patients = len({r.patient_id for r in rows})
        out.append(
            {
                "kind": "after_hours",
                "severity": "medium" if patients < 10 else "high",
                "title": f"{who} opened {patients} patient chart{'s' if patients != 1 else ''} after hours",
                "who": who,
                "count": len(rows),
                "last_at": max(r.at for r in rows),
                "filter": {"user_email": who if who != "unknown" else None},
            }
        )
    rank = {"high": 0, "medium": 1}
    out.sort(key=lambda a: (rank.get(a["severity"], 2), -a["last_at"].timestamp()))
    return out


def patient_access(db: Session, patient_id: str) -> list[dict]:
    """Who opened or changed this patient's chart, most recent first (one line per person)."""
    from app.core.permissions import BUILTIN_LABEL

    people: dict[str, dict] = {}
    for r in db.scalars(select(AuditLog).where(AuditLog.patient_id == patient_id).order_by(AuditLog.at.desc())):
        key = r.user_id or r.user_email or "system"
        p = people.get(key)
        if p is None:
            p = people[key] = {
                "user_id": r.user_id,
                "user_email": r.user_email,
                "full_name": None,
                "role": None,
                "views": 0,
                "changes": 0,
                "first_at": r.at,
                "last_at": r.at,
                "last_action": r.action,
            }
        p["first_at"] = r.at
        if r.action.endswith(".view") or r.action.endswith(".read") or r.action.endswith(".open"):
            p["views"] += 1
        else:
            p["changes"] += 1
    for p in people.values():
        u = db.get(User, p["user_id"]) if p["user_id"] else None
        if u is not None:
            p["full_name"] = u.full_name
            p["role"] = u.role_ref.name if u.role_ref else BUILTIN_LABEL.get(u.role, u.role)
            p["is_support"] = u.is_support
    return list(people.values())
