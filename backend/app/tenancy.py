"""Hospital (tenant) isolation.

Every table that holds a hospital's data carries `hospital_id` (the `HospitalScoped` mixin). A database
session knows which hospital it works for through `session.info["hospital_id"]`; with that set:

* every ORM SELECT, UPDATE and DELETE touching a hospital-owned table is filtered to that hospital
  (including relationship loads and `session.get`), and
* every new row is stamped with that hospital, and a row of another hospital cannot be written.

A session with no hospital refuses to read or write hospital-owned tables (fail closed), unless it was
explicitly opened for platform work with `unscoped()` / `system_session()`. Raw SQL (`text()`) is not
filtered: the few places that use it add the hospital condition themselves (see `rag/lexical.py`).

Request sessions get their hospital from the signed-in user (see `api/deps.current_user`); background
work opens `hospital_session(hospital_id)`.
"""

from __future__ import annotations

from collections.abc import Iterator
from contextlib import contextmanager

from sqlalchemy import ForeignKey, String, event, inspect
from sqlalchemy.orm import Mapped, ORMExecuteState, Session, mapped_column, with_loader_criteria

HOSPITAL = "hospital_id"
UNSCOPED = "unscoped"


class TenancyError(RuntimeError):
    """Code tried to touch hospital data without saying which hospital (a programming error)."""


class HospitalScoped:
    """Mixin for tables whose rows belong to exactly one hospital."""

    hospital_id: Mapped[str] = mapped_column(
        String(32), ForeignKey("hospitals.id", ondelete="CASCADE"), index=True, nullable=False
    )


def current_hospital(db: Session) -> str | None:
    return db.info.get(HOSPITAL)


def require_hospital(db: Session) -> str:
    hid = db.info.get(HOSPITAL)
    if not hid:
        raise TenancyError("This database session is not bound to a hospital")
    return hid


def bind(db: Session, hospital_id: str) -> None:
    """Bind a session to one hospital for the rest of its life. Re-binding to another hospital is refused."""
    existing = db.info.get(HOSPITAL)
    if existing and existing != hospital_id:
        raise TenancyError("This database session already belongs to another hospital")
    db.info[HOSPITAL] = hospital_id


@contextmanager
def unscoped(db: Session) -> Iterator[Session]:
    """Platform-level work across hospitals (sign-in lookup, workers, superadmin). Use sparingly."""
    before = db.info.get(UNSCOPED, False)
    db.info[UNSCOPED] = True
    try:
        yield db
    finally:
        db.info[UNSCOPED] = before


def _is_scoped_mapper(mapper) -> bool:
    return issubclass(mapper.class_, HospitalScoped)


@event.listens_for(Session, "do_orm_execute")
def _filter_to_hospital(state: ORMExecuteState) -> None:
    if state.is_column_load:  # refreshing attributes of an object already loaded in this session
        return
    if not (state.is_select or state.is_update or state.is_delete):
        return
    info = state.session.info
    if info.get(UNSCOPED) or state.execution_options.get(UNSCOPED):
        return
    hid = info.get(HOSPITAL)
    if hid is None:
        if any(_is_scoped_mapper(m) for m in state.all_mappers):
            raise TenancyError("Query on hospital data from a session that is not bound to a hospital")
        return
    state.statement = state.statement.options(
        with_loader_criteria(HospitalScoped, lambda cls: cls.hospital_id == hid, include_aliases=True)
    )


@event.listens_for(Session, "before_flush")
def _stamp_hospital(db: Session, _ctx, _instances) -> None:
    hid = db.info.get(HOSPITAL)
    free = db.info.get(UNSCOPED, False)
    for obj in db.new:
        if not isinstance(obj, HospitalScoped):
            continue
        if obj.hospital_id is None:
            if hid is None:
                raise TenancyError(f"New {type(obj).__name__} has no hospital and the session is not bound to one")
            obj.hospital_id = hid
        elif hid is not None and obj.hospital_id != hid and not free:
            raise TenancyError(f"Refusing to write a {type(obj).__name__} of another hospital")
    for obj in db.dirty:
        if isinstance(obj, HospitalScoped):
            hist = inspect(obj).attrs.hospital_id.history
            if hist.deleted and hist.deleted[0] is not None and hist.added and hist.added[0] != hist.deleted[0]:
                raise TenancyError("A record cannot be moved to another hospital")
    if hid is not None and not free:
        for obj in db.deleted:
            if isinstance(obj, HospitalScoped) and obj.hospital_id != hid:
                raise TenancyError(f"Refusing to delete a {type(obj).__name__} of another hospital")
