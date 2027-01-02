"""Point-of-care API: the day list, consultations, prescriptions with safety checks,
investigation orders and their results, and the medicine catalogue."""

from datetime import date, timedelta
from typing import Literal

from fastapi import APIRouter, HTTPException, Query
from fastapi.responses import FileResponse, Response
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import func, or_, select

from app.api.deps import (
    DB,
    AIUser,
    ClinicalUser,
    CurrentUser,
    NotesUser,
    OrdersUser,
    ReviewUser,
    RxUser,
    StaffUser,
    needs,
)
from app.clinical.context import age
from app.core.clock import today as clinic_today
from app.core.config import get_settings
from app.db import utcnow
from app.formulary import dosing, images
from app.models import (
    AIRun,
    Appointment,
    Condition,
    Department,
    Document,
    Encounter,
    Medication,
    Order,
    OrderCatalogue,
    Patient,
    Prescription,
    PrescriptionItem,
    User,
)
from app.models.patient import CURRENT_CONDITION
from app.services import audit, consent, consult, integration, orders, printing, runtime_config, scope
from app.services import branches as branch_svc
from app.services import departments as departments_svc

router = APIRouter(prefix="/api", tags=["care"])


# ---------------------------------------------------------------------------------------------
# Appointments — deliberately minimal: who is expected today
# ---------------------------------------------------------------------------------------------


class AppointmentIn(BaseModel):
    patient_id: str
    branch_id: str | None = None
    clinician_id: str | None = None  # the doctor the patient is booked with
    department_id: str | None = None
    day: date | None = None
    time: str | None = Field(None, pattern=r"^([01]\d|2[0-3]):[0-5]\d$")
    reason: str | None = Field(None, max_length=300)
    arrive: bool = False  # a walk-in: here now (gets a token at once when tokens are on)


class AppointmentUpdate(BaseModel):
    day: date | None = None
    time: str | None = Field(None, pattern=r"^([01]\d|2[0-3]):[0-5]\d$")
    reason: str | None = Field(None, max_length=300)
    status: Literal["expected", "arrived", "seen", "cancelled"] | None = None


def _person(db, user_id: str | None) -> dict | None:
    u = db.get(User, user_id) if user_id else None
    return {"id": u.id, "full_name": u.full_name} if u else None


def _department(db, department_id: str | None) -> dict | None:
    d = db.get(Department, department_id) if department_id else None
    return {"id": d.id, "name": d.name, "kind": d.kind} if d else None


def appointment_out(db, a: Appointment) -> dict:
    p = db.get(Patient, a.patient_id)
    return {
        "id": a.id,
        "day": a.day.isoformat(),
        "time": a.time,
        "reason": a.reason,
        "status": a.status,
        "encounter_id": a.encounter_id,
        "has_prescription": _final_rx_of(db, a) is not None,
        "patient_id": a.patient_id,
        "branch_id": a.branch_id,
        "clinician_id": a.clinician_id,
        "department_id": a.department_id,
        "clinician": _person(db, a.clinician_id),
        "department": _department(db, a.department_id),
        "token_no": a.token_no,
        "queue_status": a.queue_status,
        "queue_note": a.queue_note,
        "arrived_at": a.arrived_at.isoformat() if a.arrived_at else None,
        "called_at": a.called_at.isoformat() if a.called_at else None,
        "patient": {
            "id": p.id,
            "name": p.full_name,
            "mrn": p.mrn,
            "age": age(p.date_of_birth),
            "sex": p.sex,
            "phone": p.phone,
        }
        if p
        else None,
    }


def _in_branches(db, user, branch_id: str | None):
    """SQL condition limiting appointments to one branch (default: the person's current one) or `all`
    of the ones they may work in. Appointments from before branches existed belong to the main branch."""
    options = branch_svc.accessible(db, user) if branch_id == "all" else [branch_svc.active(db, user, branch_id)]
    ids = [b.id for b in options]
    clause = Appointment.branch_id.in_(ids)
    if any(b.is_default for b in options):
        clause = or_(clause, Appointment.branch_id.is_(None))
    return clause


@router.get("/appointments")
def list_appointments(
    db: DB, user: CurrentUser, day: date | None = None, patient_id: str | None = None, branch_id: str | None = None
):
    stmt = select(Appointment)
    if patient_id:
        stmt = stmt.where(Appointment.patient_id == patient_id, Appointment.day >= clinic_today() - timedelta(days=1))
    else:
        stmt = stmt.where(Appointment.day == (day or clinic_today()), _in_branches(db, user, branch_id))
    if (mine := scope.appointment_clause(db)) is not None:
        stmt = stmt.where(mine)
    rows = db.scalars(
        stmt.order_by(Appointment.day, Appointment.time.is_(None), Appointment.time, Appointment.created_at)
    ).all()
    return [appointment_out(db, a) for a in rows]


def _booking_target(db, user, sc, body: AppointmentIn) -> tuple[str | None, str | None]:
    """Which doctor and department an appointment is for, within what the person may book."""
    clinician_id, department_id = body.clinician_id, body.department_id
    if clinician_id:
        doc = db.get(User, clinician_id)
        if doc is None or not doc.is_active or not doc.can("clinical.treating"):
            raise HTTPException(422, "Choose a treating doctor of this hospital.")
    if department_id and db.get(Department, department_id) is None:
        raise HTTPException(422, "That department does not exist.")
    if sc is not None:
        if clinician_id and clinician_id not in sc.doctors:
            raise HTTPException(403, "You can book only for the doctors you work for.")
        if department_id and department_id not in sc.departments:
            raise HTTPException(403, "You can book only for your own departments.")
        if not clinician_id and not department_id:
            others = sorted(sc.doctors - {user.id})
            if user.can("clinical.treating"):
                clinician_id = user.id
            elif len(others) == 1:
                clinician_id = others[0]
            elif len(sc.departments) == 1:
                department_id = next(iter(sc.departments))
            else:
                raise HTTPException(422, "Choose the doctor or department the patient is booked with.")
    elif not clinician_id and user.can("clinical.treating"):
        clinician_id = user.id
    return clinician_id, department_id


@router.post("/appointments", status_code=201)
def add_appointment(body: AppointmentIn, db: DB, user: StaffUser):
    sc = scope.current(db)
    # A person who works for some doctors may book a patient they found by exact MRN or phone (scope.exact_lookup):
    # booking is what links that patient to their doctor.
    with scope.off(db):
        p = consult.patient_or_404(db, body.patient_id)
    clinician_id, department_id = _booking_target(db, user, sc, body)
    day = body.day or clinic_today()
    dup = db.scalar(
        select(Appointment).where(
            Appointment.patient_id == p.id, Appointment.day == day, Appointment.status != "cancelled"
        )
    )
    if dup:
        raise HTTPException(409, f"{p.full_name} is already on the list for {day.isoformat()}")
    a = Appointment(
        patient_id=p.id,
        branch_id=branch_svc.active(db, user, body.branch_id).id,
        day=day,
        time=body.time,
        reason=body.reason,
        created_by=user.id,
        clinician_id=clinician_id,
        department_id=department_id,
    )
    db.add(a)
    db.flush()
    if body.arrive and day == clinic_today():
        from app.services import entitlements, queue

        if entitlements.is_on(db, user, "tokens"):
            queue.issue_token(db, a)
        else:
            a.status, a.arrived_at = "arrived", utcnow()
    db.commit()
    audit.record(
        db,
        user,
        "appointment.create",
        f"Added {p.full_name} to the list for {day.isoformat()}" + (f" (token {a.token_no})" if a.token_no else ""),
        entity_type="appointment",
        entity_id=a.id,
        patient_id=p.id,
    )
    return appointment_out(db, a)


@router.patch("/appointments/{appointment_id}")
def update_appointment(appointment_id: str, body: AppointmentUpdate, db: DB, user: StaffUser):
    a = db.get(Appointment, appointment_id)
    if a is None:
        raise HTTPException(404, "Appointment not found")
    for k, v in body.model_dump(exclude_unset=True).items():
        setattr(a, k, v)
    db.commit()
    return appointment_out(db, a)


@router.delete("/appointments/{appointment_id}", status_code=204)
def delete_appointment(appointment_id: str, db: DB, user: StaffUser):
    a = db.get(Appointment, appointment_id)
    if a is None:
        raise HTTPException(404, "Appointment not found")
    db.delete(a)
    db.commit()


# ---------------------------------------------------------------------------------------------
# Pre-visit brief
# ---------------------------------------------------------------------------------------------


@router.get("/patients/{patient_id}/previsit")
def previsit(patient_id: str, db: DB, user: ClinicalUser):
    p = consult.patient_or_404(db, patient_id)
    # a brief written before the patient refused or withdrew AI is not shown any more (Round 1, BUG-001)
    allowed = consent.ai_allowed(db, p.id)
    return {
        "facts": consult.previsit_facts(db, p, user),
        "brief": consult.run_out(consult.latest_run(db, "previsit_brief", patient_id=p.id)) if allowed else None,
        "ai_allowed": allowed,
    }


@router.post("/patients/{patient_id}/previsit/brief", dependencies=[needs("ai_consult")])
async def generate_brief(patient_id: str, db: DB, user: AIUser):
    p = consult.patient_or_404(db, patient_id)
    return consult.run_out(await consult.previsit_brief(db, user, p))


# ---------------------------------------------------------------------------------------------
# Consultation
# ---------------------------------------------------------------------------------------------


class ConsultStart(BaseModel):
    appointment_id: str | None = None
    reason: str | None = Field(None, max_length=500)


class Diagnosis(BaseModel):
    name: str = Field(min_length=1, max_length=300)
    code: str | None = None
    add_to_problems: bool = False


class ConsultUpdate(BaseModel):
    reason: str | None = Field(None, max_length=500)
    history: str | None = None
    examination: str | None = None
    assessment: str | None = None
    plan: str | None = None
    notes: str | None = None
    vitals: dict | None = None
    diagnoses: list[Diagnosis] | None = None
    extra: dict | None = None  # the hospital's own visit fields

    @field_validator("vitals")
    @classmethod
    def _vitals(cls, v: dict | None) -> dict | None:
        from app.clinical.vitals import clean

        return None if v is None else clean(v)


class ConsultComplete(BaseModel):
    follow_up_date: date | None = None


def _encounter(db, encounter_id: str) -> Encounter:
    enc = db.get(Encounter, encounter_id)
    if enc is None:
        raise HTTPException(404, "Consultation not found")
    return enc


def encounter_out(enc: Encounter) -> dict:
    return {
        "id": enc.id,
        "patient_id": enc.patient_id,
        "type": enc.type,
        "status": enc.status,
        "started_at": enc.started_at.isoformat(),
        "ended_at": enc.ended_at.isoformat() if enc.ended_at else None,
        "reason": enc.reason,
        "history": enc.history,
        "examination": enc.examination,
        "assessment": enc.assessment,
        "plan": enc.plan,
        "notes": enc.notes,
        "vitals": enc.vitals or {},
        "diagnoses": enc.diagnoses or [],
        "extra": enc.extra or {},
        "clinician_id": enc.clinician_id,
    }


def _draft_for(db, enc: Encounter) -> Prescription | None:
    return db.scalar(
        select(Prescription)
        .where(Prescription.encounter_id == enc.id, Prescription.status != "cancelled")
        .order_by(Prescription.created_at.desc())
    )


@router.post("/patients/{patient_id}/consultations", status_code=201, dependencies=[needs("consult")])
def start_consultation(patient_id: str, body: ConsultStart, db: DB, user: NotesUser):
    p = consult.patient_or_404(db, patient_id)
    return encounter_out(consult.start_consultation(db, user, p, body.appointment_id, body.reason))


@router.get("/consultations/{encounter_id}", dependencies=[needs("consult")])
def consultation(encounter_id: str, db: DB, _: ClinicalUser):
    enc = _encounter(db, encounter_id)
    rx = _draft_for(db, enc)
    ords = db.scalars(
        select(Order).where(Order.encounter_id == enc.id, Order.status != "cancelled").order_by(Order.ordered_at)
    ).all()
    return {
        "encounter": encounter_out(enc),
        "prescription": consult.prescription_out(rx) if rx else None,
        "orders": [order_out(db, o) for o in ords],
        "diagnosis_check": consult.run_out(consult.latest_run(db, "diagnosis_check", encounter_id=enc.id)),
        "rx_review": consult.run_out(consult.latest_run(db, "rx_review", key=("prescription_id", rx.id)))
        if rx
        else None,
        "rx_suggest": consult.run_out(consult.latest_run(db, "rx_suggest", encounter_id=enc.id)),
    }


@router.patch("/consultations/{encounter_id}", dependencies=[needs("consult")])
def update_consultation(encounter_id: str, body: ConsultUpdate, db: DB, user: NotesUser):
    enc = _encounter(db, encounter_id)
    data = body.model_dump(exclude_unset=True)
    if "diagnoses" in data:
        data["diagnoses"] = [d for d in data["diagnoses"] if d["name"].strip()]
    if "extra" in data:
        from app.services import site

        # Saved as typed; required visit fields are asked for when the visit is completed.
        data["extra"] = site.clean_extra(db, "visit", data["extra"], enc.extra, require=False)
    for k, v in data.items():
        setattr(enc, k, v)
    db.commit()
    return encounter_out(enc)


class SuggestionDecision(BaseModel):
    decision: Literal["accepted", "rejected"]
    reason: str | None = Field(None, max_length=300)


@router.post(
    "/consultations/{encounter_id}/medicine-suggestions", dependencies=[needs("consult"), needs("medicine_ai")]
)
async def medicine_suggestions(encounter_id: str, db: DB, user: AIUser):
    if not user.can("prescriptions.write"):
        raise HTTPException(403, "You don't have permission to do this")
    enc = _encounter(db, encounter_id)
    return consult.run_out(await consult.suggest_medicines(db, user, enc, _draft_for(db, enc)))


@router.post("/ai-runs/{run_id}/suggestions/{key}", dependencies=[needs("consult"), needs("medicine_ai")])
def decide_suggestion(run_id: str, key: str, body: SuggestionDecision, db: DB, user: RxUser):
    row = db.get(AIRun, run_id)
    if row is None:
        raise HTTPException(404, "Suggestion not found")
    return consult.run_out(consult.decide_suggestion(db, user, row, key, body.decision, body.reason))


@router.post("/consultations/{encounter_id}/diagnosis-check", dependencies=[needs("consult"), needs("ai_consult")])
async def diagnosis_check(encounter_id: str, db: DB, user: AIUser):
    return consult.run_out(await consult.diagnosis_check(db, user, _encounter(db, encounter_id)))


class ConsultCancel(BaseModel):
    reason: str = Field(min_length=3, max_length=300)


@router.post("/consultations/{encounter_id}/cancel", dependencies=[needs("consult")])
def cancel_consultation(encounter_id: str, body: ConsultCancel, db: DB, user: NotesUser):
    """A visit started by mistake (the wrong patient, or the patient left): closed as cancelled, its draft prescription
    discarded, the reason kept in the audit log. A finished visit is not cancelled (Round 1, D-12)."""
    enc = _encounter(db, encounter_id)
    if enc.status != "in_progress":
        raise HTTPException(409, "Only a visit in progress can be cancelled.")
    rx = _draft_for(db, enc)
    if rx is not None and rx.status == "final":
        raise HTTPException(409, "This visit has a finalised prescription; it cannot be cancelled.")
    if rx is not None and rx.status == "draft":
        rx.status = "cancelled"
    enc.status, enc.ended_at = "cancelled", utcnow()
    for a in db.scalars(select(Appointment).where(Appointment.encounter_id == enc.id)):
        a.encounter_id = None  # the patient stays on the day list, to be seen or sent home
    db.commit()
    audit.record(
        db, user, "consultation.cancel", f"Cancelled a visit: {body.reason.strip()}",
        entity_type="encounter", entity_id=enc.id, patient_id=enc.patient_id,
    )  # fmt: skip
    return {"status": "cancelled"}


@router.post("/consultations/{encounter_id}/complete", dependencies=[needs("consult")])
def complete_consultation(encounter_id: str, body: ConsultComplete, db: DB, user: NotesUser):
    enc = _encounter(db, encounter_id)
    rx = _draft_for(db, enc)
    if rx and rx.status == "draft" and rx.items:
        raise HTTPException(409, "Finalise or discard the prescription before completing the consultation.")
    from app.services import site

    site.check_required(db, "visit", enc.extra)
    enc.status, enc.ended_at = "completed", utcnow()
    existing = {c.name.lower() for c in db.scalars(select(Condition).where(Condition.patient_id == enc.patient_id))}
    added = []
    for d in enc.diagnoses or []:
        if d.get("add_to_problems") and d["name"].lower() not in existing:
            db.add(
                Condition(
                    patient_id=enc.patient_id,
                    encounter_id=enc.id,
                    name=d["name"],
                    code=d.get("code"),
                    status="active",
                    onset_date=clinic_today(),
                )
            )
            added.append(d["name"])
    for a in db.scalars(select(Appointment).where(Appointment.encounter_id == enc.id)):
        a.status = "seen"
        if a.queue_status in ("waiting", "called", "in_consultation", "skipped"):
            a.queue_status, a.finished_at = "done", utcnow()
    follow = body.follow_up_date or (rx.follow_up_date if rx else None)
    if (
        follow
        and follow > clinic_today()
        and not db.scalar(
            select(Appointment).where(Appointment.patient_id == enc.patient_id, Appointment.day == follow)
        )
    ):
        db.add(
            Appointment(
                patient_id=enc.patient_id, day=follow, reason="Follow-up", created_by=user.id, clinician_id=user.id
            )
        )
    integration.emit(
        db, "visit.completed", enc.id, patient_id=enc.patient_id, builder=lambda: integration.visit_api(db, enc)
    )
    db.commit()
    p = db.get(Patient, enc.patient_id)
    audit.record(
        db,
        user,
        "consultation.complete",
        f"Completed consultation with {p.full_name}",
        entity_type="encounter",
        entity_id=enc.id,
        patient_id=p.id,
        details={"problems_added": added},
    )
    return encounter_out(enc)


# ---------------------------------------------------------------------------------------------
# Prescriptions
# ---------------------------------------------------------------------------------------------


class RxItemIn(BaseModel):
    drug: str = Field(min_length=1, max_length=200)
    dose: str | None = Field("1 tab", max_length=60)
    frequency: str | None = Field("BD", max_length=20)
    duration_days: int | None = Field(None, ge=0, le=3650)
    route: str | None = Field(None, max_length=40)
    instructions: str | None = Field(None, max_length=300)
    strength_mg: float | None = None
    override_reason: str | None = Field(None, max_length=500)


class RxIn(BaseModel):
    diagnosis: str | None = Field(None, max_length=500)
    advice: str | None = None
    follow_up_date: date | None = None
    items: list[RxItemIn] = []


class RxCheckIn(BaseModel):
    patient_id: str
    prescription_id: str | None = None
    items: list[RxItemIn]


class RxFinalize(BaseModel):
    overrides: dict[str, str] = {}  # item id -> reason for proceeding despite a critical finding


def _rx(db, rx_id: str) -> Prescription:
    rx = db.get(Prescription, rx_id)
    if rx is None:
        raise HTTPException(404, "Prescription not found")
    return rx


@router.get("/patients/{patient_id}/prescriptions", dependencies=[needs("consult")])
def list_prescriptions(patient_id: str, db: DB, _: ClinicalUser):
    consult.patient_or_404(db, patient_id)
    rows = db.scalars(
        select(Prescription)
        .where(Prescription.patient_id == patient_id, Prescription.status != "cancelled")
        .order_by(Prescription.created_at.desc())
    ).all()
    return [consult.prescription_out(r) for r in rows]


@router.post("/consultations/{encounter_id}/prescription", status_code=201, dependencies=[needs("consult")])
def open_prescription(encounter_id: str, db: DB, user: RxUser):
    enc = _encounter(db, encounter_id)
    rx = _draft_for(db, enc)
    if rx is None:
        dx = "; ".join(d.get("name", "") for d in enc.diagnoses or []) or None
        rx = Prescription(
            patient_id=enc.patient_id,
            encounter_id=enc.id,
            clinician_id=user.id,
            status="draft",
            diagnosis=dx,
            branch_id=enc.branch_id,
        )
        db.add(rx)
        db.commit()
    return consult.prescription_out(rx)


@router.get("/prescriptions/{rx_id}", dependencies=[needs("consult")])
def read_prescription(rx_id: str, db: DB, _: ClinicalUser):
    rx = _rx(db, rx_id)
    data = consult.prescription_out(rx)
    p = db.get(Patient, rx.patient_id)
    doc = db.get(User, rx.clinician_id) if rx.clinician_id else None
    data["patient"] = {
        "id": p.id,
        "name": p.full_name,
        "mrn": p.mrn,
        "age": age(p.date_of_birth),
        "sex": p.sex,
        "phone": p.phone,
        "address": p.address,
    }
    data["clinician"] = {"name": doc.full_name, "email": doc.email} if doc else None
    enc = db.get(Encounter, rx.encounter_id) if rx.encounter_id else None
    data["encounter"] = encounter_out(enc) if enc else None
    data["review"] = consult.run_out(consult.latest_run(db, "rx_review", key=("prescription_id", rx.id)))
    return data


@router.put("/prescriptions/{rx_id}", dependencies=[needs("consult")])
def save_prescription(rx_id: str, body: RxIn, db: DB, user: RxUser):
    rx = _rx(db, rx_id)
    if rx.status != "draft":
        raise HTTPException(409, "This prescription is final. Start a new one to make changes.")
    patient = db.get(Patient, rx.patient_id)
    items = [i.model_dump() for i in body.items]
    result = consult.run_checks(db, patient, items, rx.id)
    rx.diagnosis, rx.advice, rx.follow_up_date = body.diagnosis, body.advice, body.follow_up_date
    rx.items.clear()
    db.flush()
    for pos, (i, res) in enumerate(zip(items, result["items"], strict=True)):
        rx.items.append(
            PrescriptionItem(
                position=pos,
                drug=i["drug"].strip(),
                generic="+".join(g["id"] for g in res["generics"]) or None,
                strength_mg=i.get("strength_mg"),
                dose=i.get("dose") or "",
                route=i.get("route"),
                frequency=i.get("frequency") or "",
                duration_days=i.get("duration_days"),
                instructions=i.get("instructions"),
                checks=res["findings"],
                override_reason=i.get("override_reason"),
            )
        )
    rx.context = {
        "patient": result["patient"],
        "summary": result["summary"],
        "status": result["status"],
        "region": result["region"],
        "formulary_version": result["formulary_version"],
    }
    db.commit()
    data = consult.prescription_out(rx)
    data["check"] = result
    return data


def _final_rx_of(db, a: Appointment) -> Prescription | None:
    if not a.encounter_id:
        return None
    return db.scalar(
        select(Prescription)
        .where(Prescription.encounter_id == a.encounter_id, Prescription.status == "final")
        .order_by(Prescription.created_at.desc())
    )


@router.get("/appointments/{appointment_id}/prescription.pdf", dependencies=[needs("consult")])
def appointment_prescription_pdf(appointment_id: str, db: DB, user: StaffUser):
    """The front desk prints the finalised prescription of a visit on its day list for the patient to take to the
    pharmacy, without opening the chart (Round 1, docx: the day list's button did not print it)."""
    a = db.get(Appointment, appointment_id)
    rx = _final_rx_of(db, a) if a is not None else None
    if rx is None:
        raise HTTPException(404, "This visit has no finalised prescription.")
    return _prescription_pdf(db, user, rx, download=False)


@router.get("/prescriptions/{rx_id}/pdf", dependencies=[needs("consult")])
def prescription_pdf_file(rx_id: str, db: DB, user: ClinicalUser, download: bool = False):
    return _prescription_pdf(db, user, _rx(db, rx_id), download=download)


def _prescription_pdf(db, user, rx: Prescription, *, download: bool):
    from app.models import Branch
    from app.services import pdfgen

    doctor = db.get(User, rx.clinician_id) if rx.clinician_id else None
    branch = db.get(Branch, rx.branch_id) if rx.branch_id else branch_svc.ensure_default(db)
    view = printing.prescription_view(db, rx)
    sheet = printing.sheet_for(db, branch, doctor)
    data = pdfgen.prescription_pdf(view, sheet)
    audit.record(
        db,
        user,
        "prescription.print",
        f"Opened the prescription PDF for {view['patient']['name']}",
        entity_type="prescription",
        entity_id=rx.id,
        patient_id=rx.patient_id,
    )
    name = f"prescription-{view['patient']['mrn']}-{rx.id[:8]}.pdf"
    disposition = "attachment" if download else "inline"
    return Response(
        data, media_type="application/pdf", headers={"Content-Disposition": f'{disposition}; filename="{name}"'}
    )


@router.post("/prescriptions/check", dependencies=[needs("consult")])
def check_prescription(body: RxCheckIn, db: DB, _: ClinicalUser):
    p = consult.patient_or_404(db, body.patient_id)
    return consult.run_checks(db, p, [i.model_dump() for i in body.items], body.prescription_id)


@router.post("/prescriptions/{rx_id}/review", dependencies=[needs("consult"), needs("medicine_ai")])
async def review_prescription(rx_id: str, db: DB, user: AIUser):
    return consult.run_out(await consult.review_prescription(db, user, _rx(db, rx_id)))


@router.post("/prescriptions/{rx_id}/finalize", dependencies=[needs("consult")])
def finalize_prescription(rx_id: str, body: RxFinalize, db: DB, user: RxUser):
    rx = _rx(db, rx_id)
    if rx.status != "draft":
        raise HTTPException(409, "Already finalised")
    if not rx.items:
        raise HTTPException(400, "The prescription has no medicines")
    pcfg = runtime_config.load(db).print
    if pcfg.require_registration_no and get_settings().is_production and not user.registration_no:
        raise HTTPException(
            422,
            "Add your medical registration number to your profile before finalising prescriptions. "
            "It is printed on every prescription.",
        )
    patient = db.get(Patient, rx.patient_id)
    result = consult.run_checks(db, patient, [consult._item_dict(i) for i in rx.items], rx.id)
    missing = []
    for item, res in zip(rx.items, result["items"], strict=True):
        item.checks = res["findings"]
        reason = (body.overrides.get(item.id) or item.override_reason or "").strip()
        if any(f["severity"] == "critical" for f in res["findings"]):
            if not reason:
                missing.append(item.drug)
            item.override_reason = reason or None
    if missing:
        db.rollback()
        raise HTTPException(422, "Record a reason to proceed for: " + ", ".join(missing))

    # Add to the chart: replaces any active entry for the same medicine.
    today = clinic_today()
    active = list(
        db.scalars(select(Medication).where(Medication.patient_id == patient.id, Medication.status == "active"))
    )
    fm = consult.formulary(db)
    for item in rx.items:
        gens = set((item.generic or "").split("+")) - {""}
        for m in active:
            mg = set((m.generic or "").split("+")) - {""} or set(fm.resolve(m.name).generic_ids)
            if gens and mg == gens and m.prescription_id != rx.id:
                m.status, m.end_date = "stopped", today
                m.notes = ((m.notes or "") + f" Replaced by prescription of {today.isoformat()}.").strip()
        db.add(
            Medication(
                patient_id=patient.id,
                encounter_id=rx.encounter_id,
                name=item.drug,
                generic=item.generic,
                dose=item.dose,
                route=item.route or "oral",
                frequency=item.frequency,
                indication=consult.indication_for(fm, item.drug, rx.diagnosis),
                start_date=today,
                end_date=today + timedelta(days=item.duration_days) if item.duration_days else None,
                status="active",
                notes=item.instructions,
                source="prescription",
                prescription_id=rx.id,
            )
        )
    rx.status, rx.finalized_at = "final", utcnow()
    rx.context = {
        **(rx.context or {}),
        "patient": result["patient"],
        "summary": result["summary"],
        "status": result["status"],
    }
    integration.emit(
        db,
        "prescription.finalized",
        rx.id,
        patient_id=rx.patient_id,
        builder=lambda: integration.prescription_api(db, rx),
    )
    db.commit()
    audit.record(
        db,
        user,
        "prescription.finalize",
        f"Finalised prescription for {patient.full_name}",
        entity_type="prescription",
        entity_id=rx.id,
        patient_id=patient.id,
        details={
            "items": [i.drug for i in rx.items],
            "overrides": {i.drug: i.override_reason for i in rx.items if i.override_reason},
        },
    )
    return consult.prescription_out(rx)


@router.post("/prescriptions/{rx_id}/discard", dependencies=[needs("consult")])
def discard_prescription(rx_id: str, db: DB, user: RxUser):
    rx = _rx(db, rx_id)
    if rx.status == "final":
        # A final prescription is a record: cancelling stops its medicines but keeps it.
        for m in db.scalars(
            select(Medication).where(Medication.prescription_id == rx.id, Medication.status == "active")
        ):
            m.status, m.end_date = "stopped", clinic_today()
    rx.status = "cancelled"
    db.commit()
    audit.record(
        db,
        user,
        "prescription.cancel",
        "Cancelled prescription",
        entity_type="prescription",
        entity_id=rx.id,
        patient_id=rx.patient_id,
    )
    return {"ok": True}


# ---------------------------------------------------------------------------------------------
# Formulary
# ---------------------------------------------------------------------------------------------


@router.get("/formulary/search", dependencies=[needs("consult")])
def formulary_search(
    db: DB, _: ClinicalUser, q: str = Query(..., min_length=1, max_length=80), limit: int = Query(12, le=30)
):
    return consult.formulary(db).search(q, limit)


@router.get("/formulary/meta", dependencies=[needs("consult")])
def formulary_meta(db: DB, _: ClinicalUser):
    cfg = runtime_config.load(db)
    fm = consult.formulary(db)
    return {
        "region": fm.region,
        "name": fm.meta.get("name"),
        "version": fm.meta.get("version"),
        "source_note": fm.meta.get("source_note"),
        "generics": len(fm.generics),
        "products": len(fm.products),
        "frequencies": dosing.FREQUENCY_OPTIONS,
        "fetch_images": cfg.formulary.fetch_images,
    }


@router.get("/formulary/generics/{generic_id}", dependencies=[needs("consult")])
def formulary_generic(generic_id: str, db: DB, _: ClinicalUser):
    fm = consult.formulary(db)
    g = fm.generics.get(generic_id)
    if g is None:
        raise HTTPException(404, "Unknown medicine")
    brands = [fm.product_option(p) for p in fm.products if generic_id in p.components][:30]
    meta = images.cached(generic_id)
    return {
        "id": g.id,
        "name": g.name,
        "class": g.drug_class,
        "unit": g.unit,
        "rules": g.data,
        "products": brands,
        "image": _image_public(generic_id, meta),
    }


def _image_public(gid: str, meta: dict | None) -> dict | None:
    if not meta or meta.get("status") != "ok":
        return None
    return {
        "url": f"/api/formulary/generics/{gid}/image",
        "title": meta.get("title"),
        "author": meta.get("author"),
        "license": meta.get("license"),
        "source_url": meta.get("source_url"),
    }


@router.get("/formulary/generics/{generic_id}/image-info", dependencies=[needs("consult")])
async def formulary_image_info(generic_id: str, db: DB, _: ClinicalUser):
    cfg = runtime_config.load(db)
    fm = consult.formulary(db)
    g = fm.generics.get(generic_id)
    if g is None:
        raise HTTPException(404, "Unknown medicine")
    if not cfg.formulary.fetch_images:
        # "Show medicine pictures" off means none are shown, not even ones fetched earlier (Round 1, T-RX-18)
        return {"enabled": False, "image": None}
    meta = await images.fetch(generic_id, g.data.get("image") or f"{g.name} tablets")
    return {"enabled": True, "image": _image_public(generic_id, meta), "status": meta.get("status")}


@router.get("/formulary/generics/{generic_id}/image", dependencies=[needs("consult")])
def formulary_image(generic_id: str, _: ClinicalUser):
    meta = images.cached(generic_id)
    path = images.file_path(meta) if meta else None
    if path is None:
        raise HTTPException(404, "No image")
    return FileResponse(
        path, media_type=meta.get("mime") or "image/jpeg", headers={"Cache-Control": "private, max-age=604800"}
    )


# ---------------------------------------------------------------------------------------------
# Orders & results
# ---------------------------------------------------------------------------------------------


class OrderIn(BaseModel):
    test_name: str | None = Field(None, min_length=2, max_length=200)  # or pick it from the catalogue
    catalogue_id: str | None = None
    category: Literal["lab", "radiology", "cardiology", "other"] | None = None
    reason: str | None = Field(None, max_length=500)
    urgency: Literal["routine", "urgent", "stat"] = "routine"
    encounter_id: str | None = None
    department_id: str | None = None  # where it is carried out; default: the catalogue's, else routed by category
    modality: str | None = Field(None, max_length=20)
    body_part: str | None = Field(None, max_length=80)


class OrderUpdate(BaseModel):
    test_name: str | None = Field(None, min_length=2, max_length=200)
    reason: str | None = Field(None, max_length=500)
    urgency: Literal["routine", "urgent", "stat"] | None = None
    status: Literal["cancelled"] | None = None


class OrderAttach(BaseModel):
    document_id: str


class OrderReviewed(BaseModel):
    note: str | None = None


def _iso(dt) -> str | None:
    return dt.isoformat() if dt else None


def _person(db, user_id: str | None) -> dict | None:
    u = db.get(User, user_id) if user_id else None
    return {"id": u.id, "full_name": u.full_name} if u else None


def order_out(db, o: Order, clinical: bool = True) -> dict:
    doc = db.get(Document, o.result_document_id) if o.result_document_id else None
    data = {
        "id": o.id,
        "number": o.number,
        "patient_id": o.patient_id,
        "encounter_id": o.encounter_id,
        "category": o.category,
        "test_name": o.test_name,
        "modality": o.modality,
        "body_part": o.body_part,
        "preparation": o.preparation,
        "urgency": o.urgency,
        "status": o.status,
        "status_label": orders.STATUS_LABEL.get(o.status, o.status),
        "status_note": o.status_note,
        "ordered_at": o.ordered_at.isoformat(),
        "ordered_by": _person(db, o.clinician_id),
        "scheduled_for": _iso(o.scheduled_for),
        "started_at": _iso(o.started_at),
        "result_at": _iso(o.result_at),
        "verified_at": _iso(o.verified_at),
        "verified_by": _person(db, o.verified_by),
        "reviewed_at": _iso(o.reviewed_at),
        "assigned_to": _person(db, o.assigned_to),
        "result_document": {"id": doc.id, "title": doc.title, "status": doc.status, "kind": doc.kind} if doc else None,
        "department": _department(db, o.department_id),
        "imaging": _imaging_of(db, o),
        "ecg": _ecg_of(db, o),
    }
    if clinical:
        data.update(
            reason=o.reason,
            review_note=o.review_note,
            ai_review=consult.run_out(consult.latest_run(db, "result_review", key=("order_id", o.id))),
        )
    return data


def _imaging_of(db, o: Order) -> dict | None:
    """The imaging study that answers this order (M5), or whether one can be uploaded for it."""
    from app.models import ImagingStudy
    from app.services.imaging import intake

    if not intake.is_imaging_order(o):
        return None
    s = db.scalars(select(ImagingStudy).where(ImagingStudy.order_id == o.id)).first()
    if s is None:
        return {"study_id": None, "status": None, "has_red_flag": False}
    return {"study_id": s.id, "status": s.status, "has_red_flag": s.has_red_flag}


def _ecg_of(db, o: Order) -> dict | None:
    """The ECG or Holter recording that answers this order (M7), or whether one can be uploaded for it."""
    from app.models import EcgRecording
    from app.services.ecg import intake

    if not intake.is_ecg_order(o):
        return None
    r = db.scalars(
        select(EcgRecording).where(EcgRecording.order_id == o.id).order_by(EcgRecording.created_at.desc())
    ).first()
    if r is None:
        return {"recording_id": None, "status": None, "kind": intake.order_kind(o), "priority": None}
    return {"recording_id": r.id, "status": r.status, "kind": r.kind, "priority": r.priority}


def _order(db, order_id: str) -> Order:
    o = db.get(Order, order_id)
    if o is None:
        raise HTTPException(404, "Order not found")
    return o


@router.get("/patients/{patient_id}/orders", dependencies=[needs("orders")])
def list_orders(patient_id: str, db: DB, user: CurrentUser, status: str | None = None):
    consult.patient_or_404(db, patient_id)
    stmt = select(Order).where(Order.patient_id == patient_id)
    if status:
        stmt = stmt.where(Order.status.in_(status.split(",")))
    clinical = user.can("clinical.read")
    return [order_out(db, o, clinical) for o in db.scalars(stmt.order_by(Order.ordered_at.desc()))]


@router.post("/patients/{patient_id}/orders", status_code=201, dependencies=[needs("orders")])
def create_order(patient_id: str, body: OrderIn, db: DB, user: OrdersUser):
    p = consult.patient_or_404(db, patient_id)
    item = db.get(OrderCatalogue, body.catalogue_id) if body.catalogue_id else None
    if body.catalogue_id and item is None:
        raise HTTPException(422, "That test is not in the hospital's list.")
    name = (body.test_name or (item.name if item else "")).strip()
    if len(name) < 2:
        raise HTTPException(422, "Name the test.")
    category = body.category or (item.category if item else orders.guess_category(name))
    if body.department_id and db.get(Department, body.department_id) is None:
        raise HTTPException(422, "That department does not exist.")
    department_id = (
        body.department_id
        or (item.department_id if item else None)
        or departments_svc.route_order(db, category, branch_svc.active(db, user).id)
    )
    if body.modality and body.modality not in orders.MODALITIES:
        raise HTTPException(422, "Unknown kind of test (modality).")
    o = Order(
        patient_id=p.id,
        encounter_id=body.encounter_id,
        clinician_id=user.id,
        test_name=name,
        catalogue_id=item.id if item else None,
        category=category,
        reason=body.reason,
        urgency=body.urgency,
        department_id=department_id,
        modality=body.modality or (item.modality if item else None) or orders.guess_modality(name),
        body_part=body.body_part or (item.body_part if item else None) or orders.guess_body_part(name),
        preparation=item.preparation if item else None,
        number=orders.next_number(db),
    )
    db.add(o)
    db.commit()
    audit.record(
        db,
        user,
        "order.create",
        f"Ordered {o.test_name} for {p.full_name}",
        entity_type="order",
        entity_id=o.id,
        patient_id=p.id,
    )
    return order_out(db, o)


@router.patch("/orders/{order_id}", dependencies=[needs("orders")])
def update_order(order_id: str, body: OrderUpdate, db: DB, user: OrdersUser):
    o = _order(db, order_id)
    changes = body.model_dump(exclude_unset=True)
    if changes.get("status") == "cancelled" and o.status not in orders.ACTIVE:
        raise HTTPException(409, "An order with its result back cannot be cancelled.")
    for k, v in changes.items():
        setattr(o, k, v)
    db.commit()
    if changes.get("status") == "cancelled":
        audit.record(
            db,
            user,
            "order.cancel",
            f"Cancelled {o.test_name}",
            entity_type="order",
            entity_id=o.id,
            patient_id=o.patient_id,
        )
    return order_out(db, o)


@router.post("/orders/{order_id}/attach", dependencies=[needs("orders")])
def attach_result(order_id: str, body: OrderAttach, db: DB, user: StaffUser):
    o = _order(db, order_id)
    doc = db.get(Document, body.document_id)
    if doc is None or doc.patient_id != o.patient_id:
        raise HTTPException(400, "That report does not belong to this patient")
    orders.attach(db, o, doc)
    db.commit()
    audit.record(
        db,
        user,
        "order.result",
        f"Attached {doc.title} to {o.test_name}",
        entity_type="order",
        entity_id=o.id,
        patient_id=o.patient_id,
    )
    return order_out(db, o, user.can("clinical.read"))


@router.post("/orders/{order_id}/ai-review", dependencies=[needs("orders"), needs("ai_consult")])
async def ai_review_result(order_id: str, db: DB, user: AIUser):
    return consult.run_out(await consult.review_result(db, user, _order(db, order_id)))


@router.post("/orders/{order_id}/reviewed", dependencies=[needs("orders")])
def mark_reviewed(order_id: str, body: OrderReviewed, db: DB, user: ReviewUser):
    o = _order(db, order_id)
    if not o.result_document_id:
        raise HTTPException(400, "No result attached yet")
    if o.status == "result_ready":
        raise HTTPException(409, "The department has not verified this result yet.")
    o.status, o.reviewed_at, o.review_note = "reviewed", utcnow(), body.note
    db.commit()
    audit.record(
        db,
        user,
        "order.reviewed",
        f"Reviewed {o.test_name}",
        entity_type="order",
        entity_id=o.id,
        patient_id=o.patient_id,
    )
    return order_out(db, o)


# ---------------------------------------------------------------------------------------------
# Today — the day list with what the doctor should know about each patient
# ---------------------------------------------------------------------------------------------


@router.get("/today")
def today_list(db: DB, user: CurrentUser, branch_id: str | None = None):
    from app.clinical.context import latest_observations

    rows = db.scalars(
        select(Appointment)
        .where(
            Appointment.day == clinic_today(),
            Appointment.status != "cancelled",
            _in_branches(db, user, branch_id),
            *([c] if (c := scope.appointment_clause(db)) is not None else []),
        )
        .order_by(Appointment.time.is_(None), Appointment.time, Appointment.created_at)
    ).all()
    out = []
    for a in rows:
        item = appointment_out(db, a)
        if user.can("clinical.read"):
            p = db.get(Patient, a.patient_id)
            latest = latest_observations(db, p.id, limit_codes=60)
            last = db.scalar(
                select(Encounter)
                .where(Encounter.patient_id == p.id, Encounter.status == "completed")
                .order_by(Encounter.started_at.desc())
            )
            item["clinical"] = {
                "conditions": [
                    c.name
                    for c in db.scalars(
                        select(Condition).where(Condition.patient_id == p.id, Condition.status.in_(CURRENT_CONDITION))
                    )
                ][:4],
                "abnormal": sum(1 for o in latest if o.flag in ("high", "low", "abnormal") and not o.acknowledged),
                "results_back": db.scalar(
                    select(func.count()).select_from(Order).where(Order.patient_id == p.id, Order.status == "verified")
                )
                or 0,
                "pending_orders": db.scalar(
                    select(func.count())
                    .select_from(Order)
                    .where(Order.patient_id == p.id, Order.status.in_(orders.ACTIVE))
                )
                or 0,
                "last_visit": last.started_at.date().isoformat() if last else None,
                "last_reason": last.reason if last else None,
                "has_brief": consult.latest_run(db, "previsit_brief", patient_id=p.id) is not None
                and consent.ai_allowed(db, p.id),
            }
        out.append(item)
    counts = {s: sum(1 for x in out if x["status"] == s) for s in ("expected", "arrived", "seen")}
    return {"date": clinic_today().isoformat(), "appointments": out, "counts": counts}
