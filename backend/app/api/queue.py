"""Tokens and queues (M3.1), the doctor's queue (M3.3), waiting-room screens (M3.2), token slip and ID card."""

from __future__ import annotations

import hashlib
import secrets
from datetime import date
from typing import Literal

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import Response
from pydantic import BaseModel, Field
from sqlalchemy import select

from app.api.care import appointment_out
from app.api.deps import DB, AdminUser, CurrentUser, StaffUser, needs
from app.core.clock import today as clinic_today
from app.core.errors import AppError
from app.db import utcnow
from app.models import Appointment, Branch, Department, DisplayScreen, Hospital, Patient, User
from app.services import audit, branches, entitlements, printing, queue, scope
from app.tenancy import bind, unscoped

router = APIRouter(prefix="/api", tags=["queue"])


def _appt(db, appointment_id: str) -> Appointment:
    """An appointment this person may see (their doctors' and departments' only, for an assigned person)."""
    stmt = select(Appointment).where(Appointment.id == appointment_id)
    if (c := scope.appointment_clause(db)) is not None:
        stmt = stmt.where(c)
    a = db.scalars(stmt).first()
    if a is None:
        raise HTTPException(404, "Appointment not found")
    return a


def _record(db, user, a: Appointment, action: str, extra: str = "", details: dict | None = None) -> None:
    p = db.get(Patient, a.patient_id)
    audit.record(
        db,
        user,
        f"queue.{action}",
        f"{queue.LABEL.get(action, action)} token {a.token_no} ({p.full_name if p else 'patient'}){extra}",
        entity_type="appointment",
        entity_id=a.id,
        patient_id=a.patient_id,
        details=details or {},
    )


# ---------------------------------------------------------------------------------------------------- arrival
@router.post("/appointments/{appointment_id}/arrive")
def arrive(appointment_id: str, db: DB, user: StaffUser):
    """The patient is here: with the token module, they get the next token of their queue."""
    a = _appt(db, appointment_id)
    if a.status == "cancelled":
        raise HTTPException(409, "This appointment is cancelled.")
    if entitlements.is_on(db, user, "tokens"):
        if queue.issue_token(db, a):
            db.commit()
            _record(db, user, a, "token", details={"queue": queue.label_for(db, a)["key"]})
            a = _appt(db, appointment_id)
    elif a.status == "expected":
        a.status = "arrived"
        a.arrived_at = utcnow()
        db.commit()
    return appointment_out(db, a)


# ------------------------------------------------------------------------------------------------------ queues
def _queue_items(db, day: date, clinician_id: str | None, department_id: str | None, branch_id: str | None) -> list:
    stmt = select(Appointment).where(
        queue.queue_clause(day, clinician_id, department_id),
        Appointment.token_no.is_not(None),
        Appointment.status != "cancelled",
    )
    if branch_id:
        stmt = stmt.where(Appointment.branch_id == branch_id)
    if (c := scope.appointment_clause(db)) is not None:
        stmt = stmt.where(c)
    return sorted(db.scalars(stmt), key=queue.sort_key)


@router.get("/queue", dependencies=[needs("tokens")])
def get_queue(
    db: DB,
    user: CurrentUser,
    clinician_id: str | None = None,
    department_id: str | None = None,
    mine: bool = False,
):
    """One queue of today. ``mine``: the doctor's own."""
    if mine:
        clinician_id, department_id = user.id, None
    rows = _queue_items(db, clinic_today(), clinician_id, department_id, None)
    items = [appointment_out(db, a) for a in rows]
    return {
        "queue": queue.queue_label(db, clinician_id, department_id),
        "items": items,
        "counts": {s: sum(1 for i in items if i["queue_status"] == s) for s in queue.STATES},
    }


@router.get("/queue/summary", dependencies=[needs("tokens")])
def queue_summary(db: DB, user: CurrentUser, branch_id: str | None = None):
    """Every queue of today the person may see: who is being called, how many wait."""
    stmt = select(Appointment).where(
        Appointment.day == clinic_today(), Appointment.token_no.is_not(None), Appointment.status != "cancelled"
    )
    branch = branches.active(db, user, branch_id) if branch_id != "all" else None
    if branch is not None:
        stmt = stmt.where(Appointment.branch_id == branch.id)
    if (c := scope.appointment_clause(db)) is not None:
        stmt = stmt.where(c)
    groups: dict[str, dict] = {}
    for a in db.scalars(stmt):
        lab = queue.label_for(db, a)
        g = groups.setdefault(
            lab["key"],
            {
                **lab,
                "clinician_id": a.clinician_id,
                "department_id": None if a.clinician_id else a.department_id,
                "waiting": 0,
                "calling": [],
                "done": 0,
            },
        )
        if a.queue_status == "waiting":
            g["waiting"] += 1
        elif a.queue_status in ("called", "in_consultation"):
            g["calling"].append(a.token_no)
        elif a.queue_status == "done":
            g["done"] += 1
    return sorted(groups.values(), key=lambda g: g["name"].lower())


class CallNextIn(BaseModel):
    clinician_id: str | None = None
    department_id: str | None = None


@router.post("/queue/call-next", dependencies=[needs("tokens")])
def call_next(body: CallNextIn, db: DB, user: StaffUser):
    clinician_id, department_id = body.clinician_id, body.department_id
    if not clinician_id and not department_id and user.can("clinical.treating"):
        clinician_id = user.id
    a = queue.call_next(
        db, clinician_id, None if clinician_id else department_id, clinic_today(), scope.appointment_clause(db)
    )
    db.commit()
    _record(db, user, a, "call")
    return appointment_out(db, a)


class QueueActionIn(BaseModel):
    action: Literal["call", "start", "done", "no_show", "skip", "requeue", "move"]
    before_id: str | None = None  # move: in front of this waiting token (none: to the front)
    reason: str | None = Field(None, max_length=300)


@router.post("/appointments/{appointment_id}/queue", dependencies=[needs("tokens")])
def queue_action(appointment_id: str, body: QueueActionIn, db: DB, user: StaffUser):
    a = _appt(db, appointment_id)
    queue.act(db, a, body.action, before_id=body.before_id, reason=body.reason)
    db.commit()
    _record(
        db,
        user,
        a,
        body.action,
        f": {body.reason.strip()}" if body.action == "move" and body.reason else "",
        {"reason": body.reason} if body.reason else None,
    )
    return appointment_out(db, a)


# --------------------------------------------------------------------------------------------- paper: slip, card
@router.get("/appointments/{appointment_id}/token-slip", dependencies=[needs("tokens")])
def token_slip(appointment_id: str, db: DB, user: StaffUser):
    from app.services import pdfgen, site

    a = _appt(db, appointment_id)
    if a.token_no is None:
        raise HTTPException(409, "The patient has no token yet.")
    p = db.get(Patient, a.patient_id)
    lab = queue.label_for(db, a)
    b = site.branding(db)
    data = pdfgen.token_slip_pdf(
        {
            "organization": b["organization"] or b["product_name"],
            "token": a.token_no,
            "queue": lab["name"],
            "room": lab["room"],
            "patient": f"{p.full_name} · {p.mrn}" if p else "",
            "issued": printing.fmt_date(printing.local_date(a.arrived_at), long=True)
            + (f", {printing.local_time(a.arrived_at)}" if a.arrived_at else ""),
            "ahead": _ahead(db, a),
            "powered_by": b["powered_by"],
        }
    )
    return Response(data, media_type="application/pdf", headers={"Content-Disposition": "inline; filename=token.pdf"})


def _ahead(db, a: Appointment) -> int:
    if a.queue_status != "waiting":
        return 0
    return sum(
        1
        for x in db.scalars(
            select(Appointment).where(queue.same_queue(a), Appointment.queue_status.in_(("waiting", "called")))
        )
        if x.id != a.id and (x.queue_status == "called" or (x.queue_position or 0) < (a.queue_position or 0))
    )


@router.get("/patients/{patient_id}/card")
def patient_card(patient_id: str, db: DB, user: StaffUser):
    """A wallet-size patient ID card (85.6 × 54 mm) with the hospital's logo and a code of the MRN."""
    from app.services import pdfgen, runtime_config, site

    p = db.get(Patient, patient_id)
    if p is None:
        raise HTTPException(404, "Patient not found")
    b = site.branding(db)
    rc = runtime_config.load(db)
    data = pdfgen.patient_card_pdf(
        {
            "organization": b["organization"] or b["product_name"],
            "phone": rc.print.phone,
            "logo_data_url": rc.branding.logo_data_url,
            "accent": rc.print.accent,
            "name": p.full_name,
            "mrn": p.mrn,
            "born": printing.fmt_date(p.date_of_birth) if p.date_of_birth else None,
            "sex": printing.SEX.get(p.sex, ""),
            "blood_group": p.blood_group,
            "patient_phone": p.phone,
        }
    )
    audit.record(
        db,
        user,
        "patient.card",
        f"Printed the ID card of {p.full_name}",
        entity_type="patient",
        entity_id=p.id,
        patient_id=p.id,
    )
    return Response(data, media_type="application/pdf", headers={"Content-Disposition": "inline; filename=card.pdf"})


# ------------------------------------------------------------------------------------------- waiting-room screens
class DisplayIn(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    doctor_ids: list[str] = []
    department_ids: list[str] = []
    branch_id: str | None = None
    show_names: bool = False
    message: str | None = Field(None, max_length=300)


def _hash(key: str) -> str:
    return hashlib.sha256(key.encode()).hexdigest()


def _display_out(db, d: DisplayScreen) -> dict:
    return {
        "id": d.id,
        "name": d.name,
        "prefix": d.prefix,
        "doctor_ids": d.doctor_ids or [],
        "department_ids": d.department_ids or [],
        "branch_id": d.branch_id,
        "show_names": d.show_names,
        "message": d.message,
        "last_seen_at": d.last_seen_at.isoformat() if d.last_seen_at else None,
        "created_at": d.created_at.isoformat(),
    }


def _check_targets(db, body: DisplayIn) -> None:
    for uid in body.doctor_ids:
        u = db.get(User, uid)
        if u is None or not u.can("clinical.treating"):
            raise HTTPException(422, "Choose treating doctors of this hospital.")
    for did in body.department_ids:
        if db.get(Department, did) is None:
            raise HTTPException(422, "That department does not exist.")
    if body.branch_id and db.get(Branch, body.branch_id) is None:
        raise HTTPException(422, "That branch does not exist.")


@router.get("/displays", dependencies=[needs("tokens")])
def list_displays(db: DB, _: AdminUser):
    rows = db.scalars(select(DisplayScreen).where(DisplayScreen.revoked_at.is_(None)).order_by(DisplayScreen.name))
    return [_display_out(db, d) for d in rows]


@router.post("/displays", status_code=201, dependencies=[needs("tokens")])
def create_display(body: DisplayIn, db: DB, admin: AdminUser):
    _check_targets(db, body)
    key = "ds_" + secrets.token_urlsafe(24)
    d = DisplayScreen(**body.model_dump(), key_hash=_hash(key), prefix=key[:10], created_by=admin.id)
    db.add(d)
    db.commit()
    audit.record(
        db, admin, "display.create", f"Created waiting-room screen {d.name}", entity_type="display", entity_id=d.id
    )
    # The link is shown once; only its hash is kept.
    return {**_display_out(db, d), "key": key}


@router.put("/displays/{display_id}", dependencies=[needs("tokens")])
def update_display(display_id: str, body: DisplayIn, db: DB, admin: AdminUser):
    d = db.get(DisplayScreen, display_id)
    if d is None or d.revoked_at is not None:
        raise HTTPException(404, "No such screen")
    _check_targets(db, body)
    for k, v in body.model_dump().items():
        setattr(d, k, v)
    db.commit()
    audit.record(
        db, admin, "display.update", f"Changed waiting-room screen {d.name}", entity_type="display", entity_id=d.id
    )
    return _display_out(db, d)


@router.delete("/displays/{display_id}", status_code=204, dependencies=[needs("tokens")])
def revoke_display(display_id: str, db: DB, admin: AdminUser):
    d = db.get(DisplayScreen, display_id)
    if d is None or d.revoked_at is not None:
        raise HTTPException(404, "No such screen")
    d.revoked_at = utcnow()
    db.commit()
    audit.record(
        db, admin, "display.revoke", f"Switched off waiting-room screen {d.name}", entity_type="display", entity_id=d.id
    )


def _short_name(p: Patient | None) -> str | None:
    if p is None:
        return None
    return f"{p.first_name} {p.last_name[:1]}." if p.last_name else p.first_name


@router.get("/display/{key}")
def public_display(key: str, request: Request, db: DB):
    """Public (the screen has no account): token numbers being called and next, per queue. No clinical details."""
    from app.services import runtime_config, site

    with unscoped(db):
        d = db.scalars(
            select(DisplayScreen).where(DisplayScreen.key_hash == _hash(key), DisplayScreen.revoked_at.is_(None))
        ).first()
        h = db.get(Hospital, d.hospital_id) if d is not None else None
    if d is None or h is None or h.status != "active":
        raise HTTPException(404, "This screen link is not valid. Ask the administrator for a new one.")
    bind(db, h.id)
    if "tokens" not in entitlements.hospital_modules(db, h.id):
        raise AppError("Queue tokens are switched off for this hospital.", status_code=403, code="module_disabled")
    d = db.get(DisplayScreen, d.id)
    d.last_seen_at = utcnow()
    db.commit()
    stmt = select(Appointment).where(
        Appointment.day == clinic_today(), Appointment.token_no.is_not(None), Appointment.status != "cancelled"
    )
    if d.branch_id:
        stmt = stmt.where(Appointment.branch_id == d.branch_id)
    groups: dict[str, dict] = {}
    for a in sorted(db.scalars(stmt), key=queue.sort_key):
        if d.doctor_ids or d.department_ids:
            mine = a.clinician_id in (d.doctor_ids or []) or (
                not a.clinician_id and a.department_id in (d.department_ids or [])
            )
            if not mine:
                continue
        lab = queue.label_for(db, a)
        g = groups.setdefault(lab["key"], {"name": lab["name"], "room": lab["room"], "now": [], "next": []})
        name = _short_name(db.get(Patient, a.patient_id)) if d.show_names else None
        item = {"token": a.token_no, "name": name}
        if a.queue_status == "called":
            g["now"].append({**item, "called_at": a.called_at.isoformat() if a.called_at else None})
        elif a.queue_status == "in_consultation":
            g["now"].append(
                {**item, "with_doctor": True, "called_at": a.called_at.isoformat() if a.called_at else None}
            )
        elif a.queue_status == "waiting" and len(g["next"]) < 6:
            g["next"].append(item)
    b = site.branding(db, h.id)
    cfg = runtime_config.load(db).branding
    return {
        "name": d.name,
        "organization": b["organization"] or b["product_name"],
        "logo_data_url": cfg.logo_data_url,
        "accent": cfg.default_accent,
        "message": d.message,
        "powered_by": b["powered_by"],
        "queues": sorted(groups.values(), key=lambda g: g["name"].lower()),
    }
