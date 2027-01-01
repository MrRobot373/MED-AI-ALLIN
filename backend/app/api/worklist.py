"""Department worklists (M4): the order catalogue, the work a department does on its orders, the order slip.

A department (radiology, laboratory, cardiology …) sees the orders routed to it, schedules and starts them,
assigns them to one of its people, adds the result and — where the hospital asks for it — verifies it. Only then
does the result reach the ordering doctor's inbox. The imaging (M6) and ECG (M8) screens build on this list.
"""

from __future__ import annotations

from datetime import UTC, date, datetime, time, timedelta
from typing import Literal

from fastapi import APIRouter, BackgroundTasks, File, Form, HTTPException, UploadFile
from fastapi.responses import Response
from pydantic import BaseModel, Field
from sqlalchemy import func, or_, select

from app.api.care import order_out
from app.api.deps import DB, AdminUser, CurrentUser, VerifyUser, WorklistUser, needs
from app.clinical.context import age
from app.core.errors import AppError
from app.models import Branch, Department, Order, OrderCatalogue, Patient, User
from app.services import audit, documents, orders, printing, scope
from app.services import departments as departments_svc

router = APIRouter(prefix="/api", tags=["worklist"], dependencies=[needs("orders")])


# ---------------------------------------------------------------------------------------------
# Order catalogue (M4.2)
# ---------------------------------------------------------------------------------------------

Category = Literal["lab", "radiology", "cardiology", "other"]


class CatalogueIn(BaseModel):
    name: str = Field(min_length=2, max_length=200)
    category: Category = "lab"
    department_id: str | None = None
    modality: str | None = Field(None, max_length=20)
    body_part: str | None = Field(None, max_length=80)
    preparation: str | None = Field(None, max_length=2000)
    aliases: str | None = Field(None, max_length=300)
    is_active: bool = True


class CatalogueUpdate(BaseModel):
    name: str | None = Field(None, min_length=2, max_length=200)
    category: Category | None = None
    department_id: str | None = None
    modality: str | None = Field(None, max_length=20)
    body_part: str | None = Field(None, max_length=80)
    preparation: str | None = Field(None, max_length=2000)
    aliases: str | None = Field(None, max_length=300)
    is_active: bool | None = None


def catalogue_out(db, c: OrderCatalogue) -> dict:
    d = db.get(Department, c.department_id) if c.department_id else None
    return {
        "id": c.id,
        "name": c.name,
        "category": c.category,
        "department_id": c.department_id,
        "department_name": d.name if d else None,
        "modality": c.modality,
        "body_part": c.body_part,
        "preparation": c.preparation,
        "aliases": c.aliases,
        "is_active": c.is_active,
    }


def _catalogue(db, item_id: str) -> OrderCatalogue:
    c = db.get(OrderCatalogue, item_id)
    if c is None:
        raise HTTPException(404, "That test is not in the list")
    return c


@router.get("/order-catalogue")
def list_catalogue(db: DB, _: CurrentUser, q: str | None = None, all: bool = False):  # noqa: A002
    return {
        "items": [catalogue_out(db, c) for c in orders.catalogue(db, q, active_only=not all)],
        "modalities": list(orders.MODALITIES),
    }


@router.post("/order-catalogue", status_code=201)
def add_catalogue(body: CatalogueIn, db: DB, user: AdminUser):
    c = OrderCatalogue(**orders.validate_catalogue(db, body.model_dump()))
    db.add(c)
    db.commit()
    audit.record(db, user, "order_catalogue.create", f"Added {c.name} to the order list", entity_type="order_catalogue")
    return catalogue_out(db, c)


@router.patch("/order-catalogue/{item_id}")
def edit_catalogue(item_id: str, body: CatalogueUpdate, db: DB, user: AdminUser):
    c = _catalogue(db, item_id)
    changes = orders.validate_catalogue(db, body.model_dump(exclude_unset=True), current=c)
    for k, v in changes.items():
        setattr(c, k, v)
    db.commit()
    audit.record(
        db, user, "order_catalogue.update", f"Changed {c.name} in the order list", entity_type="order_catalogue"
    )
    return catalogue_out(db, c)


@router.delete("/order-catalogue/{item_id}", status_code=204)
def delete_catalogue(item_id: str, db: DB, user: AdminUser):
    c = _catalogue(db, item_id)
    name = c.name
    db.delete(c)
    db.commit()
    audit.record(
        db, user, "order_catalogue.delete", f"Removed {name} from the order list", entity_type="order_catalogue"
    )


@router.post("/order-catalogue/starter")
def load_starter_catalogue(db: DB, user: AdminUser):
    added = orders.load_starter(db)
    db.commit()
    if added:
        audit.record(
            db, user, "order_catalogue.starter", f"Loaded {added} starter tests", entity_type="order_catalogue"
        )
    return {"added": added}


# ---------------------------------------------------------------------------------------------
# Worklists (M4.3)
# ---------------------------------------------------------------------------------------------


def _my_departments(db, user) -> list[Department]:
    if user.can("admin.manage"):
        return list(db.scalars(select(Department).where(Department.is_active.is_(True)).order_by(Department.name)))
    return [d for d in departments_svc.of_user(db, user.id) if d.is_active]


def _department_or_403(db, user, department_id: str) -> Department:
    d = db.get(Department, department_id)
    if d is None:
        raise HTTPException(404, "No such department")
    if not (user.can("admin.manage") or orders.member_of(db, user, d.id)):
        raise AppError("This is another department's worklist.", status_code=403)
    return d


def _day_bounds(day: date) -> tuple[datetime, datetime]:
    """A local calendar day as a UTC range."""
    start = datetime.combine(day, time.min, tzinfo=printing.local_tz()).astimezone(UTC)
    return start, start + timedelta(days=1)


def _row(db, o: Order, user) -> dict:
    p = db.get(Patient, o.patient_id)
    data = order_out(db, o, clinical=False)
    data["reason"] = o.reason  # the order's question is for the department carrying it out
    data["patient"] = {
        "id": p.id,
        "name": p.full_name,
        "mrn": p.mrn,
        "age": age(p.date_of_birth),
        "sex": p.sex,
        "phone": p.phone,
    }
    data["can_work"] = orders.may_work(db, user, o)
    data["can_result"] = orders.may_enter_result(db, user, o)
    data["can_verify"] = o.status == "result_ready" and orders.may_verify(db, user, o)
    data["moves"] = sorted(orders.MOVES.get(o.status, frozenset())) if data["can_work"] else []
    return data


@router.get("/worklists")
def my_worklists(db: DB, user: CurrentUser):
    """The departments whose worklist this person can open, with how much is waiting in each."""
    today_start, _ = _day_bounds(printing.local_date())
    out = []
    for d in _my_departments(db, user):
        counts = dict(
            db.execute(
                select(Order.status, func.count())
                .where(Order.department_id == d.id, Order.status.in_(orders.ACTIVE))
                .group_by(Order.status)
            ).all()
        )
        done_today = (
            db.scalar(
                select(func.count())
                .select_from(Order)
                .where(Order.department_id == d.id, Order.status.in_(orders.BACK), Order.result_at >= today_start)
            )
            or 0
        )
        out.append(
            {
                "id": d.id,
                "name": d.name,
                "kind": d.kind,
                "member": orders.member_of(db, user, d.id),
                "waiting": counts.get("ordered", 0) + counts.get("scheduled", 0),
                "in_progress": counts.get("in_progress", 0),
                "to_verify": counts.get("result_ready", 0),
                "done_today": done_today,
            }
        )
    return out


@router.get("/departments/{department_id}/worklist")
def department_worklist(
    department_id: str,
    db: DB,
    user: CurrentUser,
    view: Literal["open", "today", "done", "all"] = "open",
    status: str | None = None,
    q: str | None = None,
    assigned: str | None = None,  # me | none | a person's id
    urgency: str | None = None,
    day: date | None = None,
):
    """The department's orders. `open` (default): everything still to be done, oldest first and the most urgent
    on top, plus what was finished today. `today`: ordered or scheduled today. `done`: results of the last week."""
    d = _department_or_403(db, user, department_id)
    stmt = select(Order).where(Order.department_id == d.id)
    if (c := scope.order_clause(db)) is not None:
        stmt = stmt.where(c)
    start, end = _day_bounds(day or printing.local_date())
    if status:
        stmt = stmt.where(Order.status.in_([s for s in status.split(",") if s in orders.STATUSES]))
    elif view == "open":
        stmt = stmt.where(or_(Order.status.in_(orders.ACTIVE), Order.result_at >= start))
    elif view == "today":
        stmt = stmt.where(
            or_(
                Order.ordered_at.between(start, end),
                Order.scheduled_for.between(start, end),
                Order.result_at.between(start, end),
            )
        )
    elif view == "done":
        stmt = stmt.where(Order.status.in_(orders.BACK), Order.result_at >= start - timedelta(days=6))
    if day and view != "today":
        stmt = stmt.where(or_(Order.ordered_at.between(start, end), Order.scheduled_for.between(start, end)))
    if urgency:
        stmt = stmt.where(Order.urgency.in_(urgency.split(",")))
    if assigned == "me":
        stmt = stmt.where(Order.assigned_to == user.id)
    elif assigned == "none":
        stmt = stmt.where(Order.assigned_to.is_(None))
    elif assigned:
        stmt = stmt.where(Order.assigned_to == assigned)
    if q and q.strip():
        like = f"%{q.strip()}%"
        stmt = stmt.join(Patient, Patient.id == Order.patient_id).where(
            or_(
                Patient.first_name.ilike(like),
                Patient.last_name.ilike(like),
                (Patient.first_name + " " + Patient.last_name).ilike(like),
                Patient.mrn.ilike(like),
                Order.test_name.ilike(like),
                Order.number.ilike(like),
            )
        )
    rows = list(db.scalars(stmt.limit(500)))
    done = {"verified": 1, "reviewed": 1, "cancelled": 2}
    rows.sort(
        key=lambda o: (
            done.get(o.status, 0),
            orders.URGENCY_RANK.get(o.urgency, 3),
            o.scheduled_for or o.ordered_at,
        )
    )
    people = [
        {"id": u.id, "full_name": u.full_name}
        for u in departments_svc.members(db, d.id)
        if u.is_active and u.can("worklist.work")
    ]
    return {
        "department": {"id": d.id, "name": d.name, "kind": d.kind, "rooms": d.rooms, "hours": d.hours},
        "items": [_row(db, o, user) for o in rows],
        "people": people,
        "statuses": [{"value": s, "label": orders.STATUS_LABEL[s]} for s in orders.STATUSES],
        "can_work": user.can("worklist.work") and (user.can("admin.manage") or orders.member_of(db, user, d.id)),
    }


def _order(db, order_id: str) -> Order:
    o = db.get(Order, order_id)
    if o is None:
        raise HTTPException(404, "Order not found")
    return o


def _audit(db, user, o: Order, action: str, summary: str, **details) -> None:
    audit.record(
        db,
        user,
        f"order.{action}",
        summary,
        entity_type="order",
        entity_id=o.id,
        patient_id=o.patient_id,
        details=details or None,
    )


class MoveIn(BaseModel):
    to: Literal["ordered", "scheduled", "in_progress", "cancelled"]
    scheduled_for: datetime | None = None
    note: str | None = Field(None, max_length=500)


@router.post("/orders/{order_id}/move")
def move_order(order_id: str, body: MoveIn, db: DB, user: WorklistUser):
    o = _order(db, order_id)
    before = o.status
    when = body.scheduled_for
    if when is not None and when.tzinfo is None:
        when = when.replace(tzinfo=printing.local_tz()).astimezone(UTC)
    orders.move(db, user, o, body.to, when=when, note=body.note)
    db.commit()
    words = {
        "scheduled": f"Scheduled {o.test_name}",
        "in_progress": f"Started {o.test_name}" if before != "result_ready" else f"Sent back {o.test_name}",
        "ordered": f"Unscheduled {o.test_name}",
        "cancelled": f"Cancelled {o.test_name}",
    }
    _audit(db, user, o, body.to, words[body.to], before=before, note=body.note)
    return _row(db, o, user)


class AssignIn(BaseModel):
    user_id: str | None = None


@router.post("/orders/{order_id}/assign")
def assign_order(order_id: str, body: AssignIn, db: DB, user: WorklistUser):
    o = _order(db, order_id)
    person = orders.assign(db, user, o, body.user_id)
    db.commit()
    _audit(
        db,
        user,
        o,
        "assign",
        f"Assigned {o.test_name} to {person.full_name}" if person else f"Unassigned {o.test_name}",
    )
    return _row(db, o, user)


def _result_kind(o: Order) -> str | None:
    if o.category == "lab":
        return "lab_report"
    if o.category == "radiology":
        return "imaging"
    if o.modality in ("ecg", "holter", "tmt"):
        return "ecg"
    return None  # worked out from the report


@router.post("/orders/{order_id}/result", status_code=201)
async def add_order_result(
    order_id: str,
    db: DB,
    user: WorklistUser,
    background: BackgroundTasks,
    files: list[UploadFile] = File(...),
    title: str | None = Form(None),
):
    """The department's result: one file (PDF, image) or photos of the pages of one report."""
    o = _order(db, order_id)
    orders.require_work(db, user, o)
    if not orders.may_enter_result(db, user, o):
        raise AppError(
            "With result verification switched off, results are added by the department's technicians or doctors.",
            status_code=403,
        )
    if o.status not in orders.ACTIVE:
        raise AppError("This order already has its result, or was cancelled.", status_code=409)
    patient = db.get(Patient, o.patient_id)
    title = (title or "").strip() or f"{o.test_name} — report"
    if len(files) == 1:
        f = files[0]
        data, filename, mime = await f.read(), f.filename or "result", f.content_type
    else:
        data = documents.photos_to_pdf([(f.filename or f"page {i + 1}", await f.read()) for i, f in enumerate(files)])
        filename, mime = f"{title[:60]}.pdf", "application/pdf"
    doc = documents.create(
        db,
        user,
        data=data,
        filename=filename,
        declared_mime=mime,
        scope="patient",
        patient=patient,
        title=title,
        kind=_result_kind(o),
        encounter_id=o.encounter_id,
    )
    orders.add_result(db, user, o, doc)
    db.commit()
    _audit(db, user, o, "result", f"Result added for {o.test_name}: {doc.title}", document_id=doc.id)
    background.add_task(documents.process, doc.id, doc.hospital_id)
    return _row(db, o, user)


class VerifyIn(BaseModel):
    note: str | None = Field(None, max_length=500)


@router.post("/orders/{order_id}/verify")
def verify_order(order_id: str, body: VerifyIn, db: DB, user: VerifyUser):
    o = _order(db, order_id)
    orders.verify(db, user, o)
    if body.note:
        o.status_note = body.note.strip() or None
    db.commit()
    _audit(db, user, o, "verified", f"Verified the result of {o.test_name}", note=body.note)
    return _row(db, o, user)


# ---------------------------------------------------------------------------------------------
# Order slip (M4.4)
# ---------------------------------------------------------------------------------------------


@router.get("/orders/{order_id}/slip")
def order_slip(order_id: str, db: DB, user: CurrentUser):
    from app.services import pdfgen

    o = _order(db, order_id)
    p = db.get(Patient, o.patient_id)
    d = db.get(Department, o.department_id) if o.department_id else None
    branch = db.get(Branch, d.branch_id) if d and d.branch_id else None
    doctor = db.get(User, o.clinician_id) if o.clinician_id else None
    slip = {
        "number": o.number or o.id[-8:].upper(),
        "test": o.test_name,
        "urgency": o.urgency,
        "category": o.category,
        "body_part": o.body_part,
        "reason": o.reason,
        "preparation": o.preparation,
        "ordered_by": doctor.full_name if doctor else None,
        "date": printing.fmt_date(printing.local_date(o.ordered_at)),
        "scheduled": (
            f"{printing.fmt_date(printing.local_date(o.scheduled_for))} {printing.local_time(o.scheduled_for)}"
            if o.scheduled_for
            else None
        ),
        "department": ({"name": d.name, "rooms": d.rooms, "hours": d.hours, "phone": d.phone} if d else None),
        "patient": {"name": p.full_name, "mrn": p.mrn, "age": age(p.date_of_birth), "sex": printing.SEX.get(p.sex, "")},
    }
    data = pdfgen.order_slip_pdf(slip, printing.sheet_for(db, branch, None))
    _audit(db, user, o, "slip", f"Printed the order slip for {o.test_name}")
    return Response(
        data,
        media_type="application/pdf",
        headers={"Content-Disposition": f"inline; filename=order-{slip['number']}.pdf"},
    )
