"""Hospital lookups shared by sign-in, background work and the platform console."""

from __future__ import annotations

import re
from pathlib import Path

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.models import Hospital
from app.tenancy import require_hospital

CODE_RE = re.compile(r"^[A-Z0-9][A-Z0-9-]{1,19}$")


def normalise_code(code: str) -> str:
    return (code or "").strip().upper()


def by_code(db: Session, code: str) -> Hospital | None:
    code = normalise_code(code)
    if not code:
        return None
    return db.scalars(select(Hospital).where(func.upper(Hospital.code) == code)).first()


def active(db: Session) -> list[Hospital]:
    return list(db.scalars(select(Hospital).where(Hospital.status == "active").order_by(Hospital.created_at)))


def only_active(db: Session) -> Hospital | None:
    """The hospital, when this installation has exactly one active hospital (the usual on-site case)."""
    rows = db.scalars(select(Hospital).where(Hospital.status == "active").limit(2)).all()
    return rows[0] if len(rows) == 1 else None


def primary(db: Session) -> Hospital | None:
    """The first hospital created on this installation."""
    return db.scalars(select(Hospital).order_by(Hospital.created_at, Hospital.id)).first()


def current(db: Session) -> Hospital:
    h = db.get(Hospital, require_hospital(db))
    assert h is not None
    return h


def uploads_root(db: Session) -> Path:
    """Where this hospital's uploaded files live."""
    key = current(db).storage_key
    root = get_settings().uploads_dir
    return root / key if key else root


def ensure_primary(db: Session, *, name: str | None = None, code: str = "MAIN") -> Hospital:
    """A fresh installation starts with one hospital (an on-site clinic never needs another)."""
    h = primary(db)
    if h is None:
        h = Hospital(code=code, name=name or "My hospital", kind="hospital", storage_key="")
        db.add(h)
        db.commit()
    return h


def primary_session() -> Session:
    """A session for installation-level jobs that still read hospital settings (backup schedule, operator
    status). Bound to the first hospital; until the platform console has its own settings, that hospital's
    configuration is the installation's."""
    from app.db import hospital_session, system_session

    sdb = system_session()
    try:
        h = ensure_primary(sdb)
    finally:
        sdb.close()
    return hospital_session(h.id)
