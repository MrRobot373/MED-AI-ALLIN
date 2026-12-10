"""Where a person's role applies (M2.2).

A role says *what* someone may do; the scope says *for whom*. Two scopes:

* ``hospital`` — everyone in the hospital (the default, and always so for administrators).
* ``assigned`` — only the patients **linked** to the doctors they work for (``user_doctors``) and the departments
  they work in (``user_departments``), plus their own patients if they are a doctor. A doctor's own receptionist
  or the radiology reception desk works like this.

A patient is linked when one of those doctors has (or had) an appointment, visit, prescription or order with them,
when one of those departments has an appointment or order for them, or when this person registered or booked them.

How it is enforced: when an ``assigned`` person signs in, their database session gets a filter (like the hospital
filter of ``app.tenancy``) on patients and on every record that belongs to a patient. Anything outside the scope
simply does not exist for them: lists leave it out and opening it gives 404.

The one way out — decided with the product owner — is **exact lookup**: to book a returning patient they can find
anyone by their exact MRN or phone number (``exact_lookup``), and booking them links that patient to their doctor.
"""

from __future__ import annotations

import re
from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import dataclass

from sqlalchemy import event, or_, select, union
from sqlalchemy.orm import ORMExecuteState, Session, with_loader_criteria

from app.models import (
    AIRun,
    Allergy,
    Appointment,
    Chunk,
    Condition,
    Conversation,
    Document,
    EcgAlert,
    EcgRecording,
    Encounter,
    ImagingAlert,
    ImagingStudy,
    Letter,
    Medication,
    Observation,
    Order,
    Patient,
    Prescription,
    User,
    UserDepartment,
    UserDoctor,
)

HOSPITAL, ASSIGNED = "hospital", "assigned"
SCOPES = (HOSPITAL, ASSIGNED)

_KEY = "patient_scope"  # session.info: the Scope of the signed-in person
_IDS = "patient_scope_ids"  # session.info: cached ids of the patients they may see
_OFF = "patient_scope_off"  # session.info / execution option: skip the filter

# Records that belong to a patient. Those whose patient is optional (library documents, general conversations)
# stay visible when they have none.
_REQUIRED = (
    Appointment,
    Prescription,
    Order,
    Letter,
    Encounter,
    Condition,
    Allergy,
    Medication,
    Observation,
    ImagingStudy,
    ImagingAlert,
    EcgRecording,
    EcgAlert,
)
_OPTIONAL = (Conversation, AIRun, Document, Chunk)
_FILTERED = frozenset((Patient, *_REQUIRED, *_OPTIONAL))


@dataclass(frozen=True)
class Scope:
    user_id: str
    doctors: frozenset[str]  # doctors the person works for, and themselves
    departments: frozenset[str]


def applies(user: User) -> bool:
    """Administrators always see the whole hospital: they cannot lock themselves out of their own data."""
    return (user.scope or HOSPITAL) == ASSIGNED and not user.can("admin.manage")


def scope_for(db: Session, user: User) -> Scope:
    with off(db):
        doctors = {d for (d,) in db.execute(select(UserDoctor.doctor_id).where(UserDoctor.user_id == user.id))}
        departments = {
            d for (d,) in db.execute(select(UserDepartment.department_id).where(UserDepartment.user_id == user.id))
        }
    return Scope(user.id, frozenset(doctors | {user.id}), frozenset(departments))


def activate(db: Session, user: User) -> None:
    """Called once the request knows who is asking (``app.api.deps.current_user``)."""
    if applies(user):
        db.info[_KEY] = scope_for(db, user)
        db.info.pop(_IDS, None)


def current(db: Session) -> Scope | None:
    return db.info.get(_KEY)


@contextmanager
def off(db: Session) -> Iterator[Session]:
    """Work that must see the whole hospital for a scoped person (exact lookup, duplicate checks, linking)."""
    before = db.info.get(_OFF, False)
    db.info[_OFF] = True
    try:
        yield db
    finally:
        db.info[_OFF] = before


def patient_ids(db: Session, sc: Scope) -> frozenset[str]:
    """The patients this scope reaches (worked out once per request)."""
    cached = db.info.get(_IDS)
    if cached is not None:
        return cached
    d, s = sc.doctors, sc.departments
    with off(db):
        q = union(
            select(Appointment.patient_id).where(
                or_(
                    Appointment.clinician_id.in_(d),
                    Appointment.department_id.in_(s),
                    Appointment.created_by == sc.user_id,
                )
            ),
            select(Encounter.patient_id).where(Encounter.clinician_id.in_(d)),
            select(Prescription.patient_id).where(Prescription.clinician_id.in_(d)),
            select(Order.patient_id).where(or_(Order.clinician_id.in_(d), Order.department_id.in_(s))),
            select(Patient.id).where(Patient.created_by == sc.user_id),
        )
        ids = frozenset(r for (r,) in db.execute(q))
    db.info[_IDS] = ids
    return ids


def appointment_clause(db: Session):
    """Day lists and queues: only the appointments of their doctors and departments (not every appointment of a
    linked patient)."""
    sc = current(db)
    if sc is None:
        return None
    return or_(
        Appointment.clinician_id.in_(sc.doctors),
        Appointment.department_id.in_(sc.departments),
        Appointment.created_by == sc.user_id,
    )


def order_clause(db: Session):
    """Worklists: the orders of their doctors and departments."""
    sc = current(db)
    if sc is None:
        return None
    return or_(Order.clinician_id.in_(sc.doctors), Order.department_id.in_(sc.departments))


def in_scope(db: Session, patient_id: str) -> bool:
    sc = current(db)
    return sc is None or patient_id in patient_ids(db, sc)


_DIGITS = re.compile(r"\D+")


def exact_lookup(db: Session, q: str) -> list[Patient]:
    """Patients outside the scope found by their exact MRN or phone number — enough to book them in."""
    text = (q or "").strip()
    if len(text) < 3:
        return []
    digits = _DIGITS.sub("", text)
    with off(db):
        found = list(db.scalars(select(Patient).where(Patient.mrn.ilike(text)).limit(5)))
        if len(digits) >= 8:
            rough = select(Patient).where(Patient.phone.ilike(f"%{digits[-4:]}%")).limit(500)
            for p in db.scalars(rough):
                if _DIGITS.sub("", p.phone or "").endswith(digits[-10:]) and p not in found:
                    found.append(p)
                    if len(found) >= 5:
                        break
    return found


def forget(db: Session) -> None:
    """New links were written (a booking, a registration): work the patient list out again."""
    db.info.pop(_IDS, None)


@event.listens_for(Session, "do_orm_execute")
def _filter_to_scope(state: ORMExecuteState) -> None:
    if state.is_column_load or not (state.is_select or state.is_update or state.is_delete):
        return
    info = state.session.info
    sc = info.get(_KEY)
    if sc is None or info.get(_OFF) or state.execution_options.get(_OFF):
        return
    classes = {m.class_ for m in state.all_mappers}
    if not classes & _FILTERED:
        return
    ids = sorted(patient_ids(state.session, sc))
    opts = []
    if Patient in classes:
        opts.append(with_loader_criteria(Patient, Patient.id.in_(ids), include_aliases=True))
    for cls in _REQUIRED:
        if cls in classes:
            opts.append(with_loader_criteria(cls, cls.patient_id.in_(ids), include_aliases=True))
    for cls in _OPTIONAL:
        if cls in classes:
            opts.append(
                with_loader_criteria(cls, or_(cls.patient_id.is_(None), cls.patient_id.in_(ids)), include_aliases=True)
            )
    state.statement = state.statement.options(*opts)


@event.listens_for(Session, "after_flush")
def _new_links(db: Session, _ctx) -> None:
    if db.info.get(_KEY) is not None and any(isinstance(o, (Appointment, Patient, Order, Encounter)) for o in db.new):
        forget(db)
