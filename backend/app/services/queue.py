"""Tokens and the day's queue (M3.1).

A token is issued when a patient arrives at the desk. Numbers run per **queue** per day: a doctor's queue when the
appointment is with a doctor, else the department's, else the hospital's general queue. A token moves through
``waiting → called → in_consultation → done``, or ends as ``no_show``; ``skipped`` puts someone aside (they can be
called again or sent back to the end of the queue). Moving someone ahead needs a reason, and every step is audited.
"""

from __future__ import annotations

from datetime import date

from sqlalchemy import and_, func, select
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.db import utcnow
from app.models import Appointment, Department, User

STATES = ("waiting", "called", "in_consultation", "done", "no_show", "skipped")
OPEN = ("waiting", "called", "in_consultation", "skipped")
# Which states each action may start from.
ALLOWED = {
    "call": ("waiting", "called", "skipped"),
    "start": ("waiting", "called", "skipped", "in_consultation"),
    "done": ("called", "in_consultation", "waiting", "skipped"),
    "no_show": ("waiting", "called", "skipped"),
    "skip": ("waiting", "called"),
    "requeue": ("called", "skipped", "no_show"),
    "move": ("waiting",),
}
LABEL = {
    "call": "Called",
    "start": "Started consultation for",
    "done": "Finished",
    "no_show": "Marked as not present:",
    "skip": "Put aside",
    "requeue": "Sent back to the queue:",
    "move": "Moved in the queue:",
}
_ORDER = {"called": 0, "in_consultation": 1, "waiting": 2, "skipped": 3, "done": 4, "no_show": 5}


def same_queue(a: Appointment):
    """SQL condition: appointments in the same queue as ``a`` on the same day."""
    if a.clinician_id:
        who = Appointment.clinician_id == a.clinician_id
    elif a.department_id:
        who = and_(Appointment.clinician_id.is_(None), Appointment.department_id == a.department_id)
    else:
        who = and_(Appointment.clinician_id.is_(None), Appointment.department_id.is_(None))
    return and_(Appointment.day == a.day, who)


def queue_clause(day: date, clinician_id: str | None, department_id: str | None):
    if clinician_id:
        return and_(Appointment.day == day, Appointment.clinician_id == clinician_id)
    if department_id:
        return and_(
            Appointment.day == day, Appointment.clinician_id.is_(None), Appointment.department_id == department_id
        )
    return and_(Appointment.day == day, Appointment.clinician_id.is_(None), Appointment.department_id.is_(None))


def queue_label(db: Session, clinician_id: str | None, department_id: str | None) -> dict:
    if clinician_id:
        u = db.get(User, clinician_id)
        return {"key": f"doctor:{clinician_id}", "name": u.full_name if u else "Doctor", "room": u.room if u else None}
    if department_id:
        d = db.get(Department, department_id)
        return {
            "key": f"department:{department_id}",
            "name": d.name if d else "Department",
            "room": d.rooms if d else None,
        }
    return {"key": "general", "name": "General", "room": None}


def label_for(db: Session, a: Appointment) -> dict:
    return queue_label(db, a.clinician_id, None if a.clinician_id else a.department_id)


def issue_token(db: Session, a: Appointment) -> bool:
    """Give an arriving patient the next token of their queue. Returns False when they already have one."""
    if a.status == "cancelled":
        raise AppError("This appointment is cancelled.", status_code=409)
    if a.token_no is not None:
        return False
    last = db.scalar(select(func.max(Appointment.token_no)).where(same_queue(a))) or 0
    pos = db.scalar(select(func.max(Appointment.queue_position)).where(same_queue(a))) or 0
    a.token_no = last + 1
    a.queue_status = "waiting"
    a.queue_position = max(float(a.token_no), pos + 1)
    a.arrived_at = utcnow()
    if a.status == "expected":
        a.status = "arrived"
    db.flush()
    return True


def _end_position(db: Session, a: Appointment) -> float:
    return (db.scalar(select(func.max(Appointment.queue_position)).where(same_queue(a))) or 0) + 1


def act(db: Session, a: Appointment, action: str, *, before_id: str | None = None, reason: str | None = None) -> None:
    if action not in ALLOWED:
        raise AppError(f"Unknown queue action '{action}'.", status_code=422)
    if a.token_no is None:
        raise AppError("The patient has no token yet — mark them as arrived first.", status_code=409)
    if a.queue_status not in ALLOWED[action]:
        raise AppError(f"Token {a.token_no} is {a.queue_status.replace('_', ' ')}.", status_code=409)
    now = utcnow()
    if action == "call":
        a.queue_status, a.called_at = "called", now
        from app.services import messaging

        messaging.token_called(db, a)  # "your token is called" by SMS / WhatsApp, when the hospital turned it on
    elif action == "start":
        a.queue_status = "in_consultation"
        a.called_at = a.called_at or now
    elif action == "done":
        a.queue_status, a.finished_at, a.status = "done", now, "seen"
    elif action == "no_show":
        a.queue_status, a.finished_at = "no_show", now
    elif action == "skip":
        a.queue_status = "skipped"
    elif action == "requeue":
        a.queue_status, a.queue_position, a.finished_at = "waiting", _end_position(db, a), None
    elif action == "move":
        why = (reason or "").strip()
        if not why:
            raise AppError(
                "Say why this patient is moved (for example: emergency, elderly, report review).", status_code=422
            )
        waiting = list(
            db.scalars(
                select(Appointment)
                .where(same_queue(a), Appointment.queue_status == "waiting", Appointment.id != a.id)
                .order_by(Appointment.queue_position)
            )
        )
        if before_id is None:  # to the front
            a.queue_position = (waiting[0].queue_position - 1) if waiting else a.queue_position
        else:
            idx = next((i for i, w in enumerate(waiting) if w.id == before_id), None)
            if idx is None:
                raise AppError("Choose a waiting token of the same queue.", status_code=422)
            prev = waiting[idx - 1].queue_position if idx > 0 else waiting[idx].queue_position - 1
            a.queue_position = (prev + waiting[idx].queue_position) / 2
        a.queue_note = why[:300]
    db.flush()


def call_next(db: Session, clinician_id: str | None, department_id: str | None, day: date, extra=None) -> Appointment:
    stmt = select(Appointment).where(
        queue_clause(day, clinician_id, department_id), Appointment.queue_status == "waiting"
    )
    if extra is not None:
        stmt = stmt.where(extra)
    nxt = db.scalars(stmt.order_by(Appointment.queue_position, Appointment.token_no)).first()
    if nxt is None:
        raise AppError("Nobody is waiting.", status_code=409, code="queue_empty")
    act(db, nxt, "call")
    return nxt


def sort_key(a: Appointment) -> tuple:
    return (_ORDER.get(a.queue_status or "", 9), a.queue_position or 0, a.token_no or 0)
