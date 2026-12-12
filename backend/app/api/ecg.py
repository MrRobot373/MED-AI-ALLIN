"""ECG and Holter (M7): upload a recording, read the engine's pre-read, review it, sign the report.

Who does what: technicians, the desk and doctors upload (``ecg.upload``); clinical staff view (``ecg.view``); the
cardiology team reviews (``ecg.review``); a cardiologist signs and amends (``ecg.sign``, password re-entered).
Reviewing and signing are for the recording's department. The engine runs on this server; nothing leaves it."""

from __future__ import annotations

import hashlib
import re
from typing import Annotated, Literal

import numpy as np
from fastapi import APIRouter, BackgroundTasks, Depends, File, Form, HTTPException, UploadFile
from fastapi.responses import Response
from pydantic import BaseModel, Field
from sqlalchemy import func, or_, select

from app.api.deps import DB, AdminUser, CurrentUser, needs, require_permission
from app.clinical.context import age
from app.core import storage
from app.core.errors import AppError, Conflict
from app.db import utcnow
from app.models import Department, EcgAlert, EcgRecording, EcgSiteConfig, Order, Patient, User
from app.services import audit, documents, runtime_config
from app.services.ecg import engine as ecg_engine
from app.services.ecg import intake, report, review

router = APIRouter(prefix="/api", tags=["ecg"], dependencies=[needs("ecg")])

ViewUser = Annotated[User, Depends(require_permission("ecg.view"))]
UploadUser = Annotated[User, Depends(require_permission("ecg.upload"))]


# ---------------------------------------------------------------------------------------------
# Shapes
# ---------------------------------------------------------------------------------------------


def _rec(db, recording_id: str) -> EcgRecording:
    r = db.get(EcgRecording, recording_id)
    if r is None:
        raise HTTPException(404, "ECG not found")
    return r


def _ascii(name: str) -> str:
    return re.sub(r"[^A-Za-z0-9._-]+", "_", name)[:120] or "ecg"


def _names(db, ids) -> dict[str, str]:
    ids = {i for i in ids if i}
    return {u.id: u.full_name for u in db.scalars(select(User).where(User.id.in_(ids)))} if ids else {}


def alert_out(a: EcgAlert, names: dict[str, str]) -> dict:
    return {
        "id": a.id,
        "recording_id": a.recording_id,
        "patient_id": a.patient_id,
        "level": a.level,
        "reason": a.reason,
        "location": a.location,
        "acknowledged_by": names.get(a.acknowledged_by or ""),
        "acknowledged_at": a.acknowledged_at.isoformat() if a.acknowledged_at else None,
        "created_at": a.created_at.isoformat(),
    }


def row(db, r: EcgRecording, patient: Patient | None = None, names: dict | None = None) -> dict:
    names = names if names is not None else _names(db, [r.uploaded_by, r.signed_by])
    p = patient or db.get(Patient, r.patient_id)
    s = r.summary or {}
    return {
        "id": r.id,
        "number": r.number,
        "kind": r.kind,
        "patient": {"id": p.id, "name": p.full_name, "mrn": p.mrn, "age": age(p.date_of_birth), "sex": p.sex},
        "status": r.status,
        "error": r.error,
        "priority": r.priority,
        "priority_reason": r.priority_reason,
        "source_format": r.source_format,
        "layout": r.layout,
        "filename": r.filename,
        "recorded_at": r.recorded_at.isoformat() if r.recorded_at else None,
        "duration_s": r.duration_s,
        "device": r.device,
        "location": r.location,
        "clinical_question": r.clinical_question,
        "heart_rate_bpm": (s.get("measurements") or {}).get("heart_rate_bpm") or s.get("heart_rate_bpm"),
        "headline": _headline(r),
        "order_id": r.order_id,
        "department_id": r.department_id,
        "uploaded_by": names.get(r.uploaded_by or ""),
        "signed_by": names.get(r.signed_by or ""),
        "signed_at": r.signed_at.isoformat() if r.signed_at else None,
        "result_document_id": r.result_document_id,
        "created_at": r.created_at.isoformat(),
    }


def _headline(r: EcgRecording) -> list[str]:
    """The main findings in a few words: the signed ones once signed, otherwise the engine's."""
    s = r.summary or {}
    if r.kind == "holter":
        return [f[:1].upper() + f[1:] for f in (s.get("findings") or [])[:3]]
    if r.status == "signed" and r.review is not None:
        codes = review.final_statements(r, r.review)
    else:
        codes = [x["statement"] for x in s.get("statements") or [] if not x["statement"].startswith("SUPER_")]
    return [ecg_engine.statement_name(c) for c in codes[:3]]


def detail_out(db, user: User, r: EcgRecording) -> dict:
    rv = review.review_of(db, r)
    alerts = db.scalars(select(EcgAlert).where(EcgAlert.recording_id == r.id).order_by(EcgAlert.created_at)).all()
    names = _names(db, [r.uploaded_by, r.signed_by, *(a.acknowledged_by for a in alerts)])
    s = r.summary or {}
    order = db.get(Order, r.order_id) if r.order_id else None
    dept = db.get(Department, r.department_id) if r.department_id else None
    out = {
        **row(db, r, names=names),
        "file_patient": r.file_patient or {},
        "summary": s,
        "statement_names": {
            c: ecg_engine.statement_name(c)
            for c in {*(x["statement"] for x in s.get("statements") or []), *(rv.added or [])}
        },
        "review": review.review_out(rv),
        "final": {
            "statements": review.final_statements(r, rv) if r.status not in ("processing", "failed") else [],
            "measurements": review.final_measurements(r, rv) if r.kind == "ecg12" else {},
        },
        "alerts": [alert_out(a, names) for a in alerts],
        "history": review.history(db, r),
        "can_review": review.may_review(db, user, r),
        "can_sign": review.may_sign(db, user, r),
        "can_send": review.may_send(db, user, r),
        "can_delete": r.status != "signed" and (r.uploaded_by == user.id or user.can("admin.manage")),
        "mfa_needed": bool(user.mfa_enabled),
        "department": dept.name if dept else None,
        "order": (
            {
                "id": order.id,
                "number": order.number,
                "test_name": order.test_name,
                "status": order.status,
                "reason": order.reason,
            }
            if order
            else None
        ),
    }
    if r.kind == "holter" and r.detail_path:
        out["counts"] = review.beat_counts(intake.detail(r), review.relabels(db, r))
    return out


# ---------------------------------------------------------------------------------------------
# Upload and lists
# ---------------------------------------------------------------------------------------------


@router.get("/ecg/meta")
def meta(db: DB, _: CurrentUser):
    return {
        "statements": [{"code": k, "name": ecg_engine.statement_name(k)} for k in sorted(ecg_engine.STATEMENT_NAMES)],
        "measurements": list(review.MEASURE_KEYS),
        "beat_classes": list(review.BEAT_CLASSES),
        "af_mode": runtime_config.load(db).ecg.af_mode,
        "af_modes": ecg_engine.af_modes(),
    }


def _start(db, background: BackgroundTasks, rec: EcgRecording) -> None:
    db.commit()
    background.add_task(intake.analyze_in_background, rec.id, rec.hospital_id)


@router.post("/patients/{patient_id}/ecg", status_code=201)
async def upload_for_patient(
    patient_id: str,
    db: DB,
    user: UploadUser,
    background: BackgroundTasks,
    file: UploadFile = File(...),
    order_id: str | None = Form(None),
    encounter_id: str | None = Form(None),
    location: str | None = Form(None),
    clinical_question: str | None = Form(None),
    fs: float | None = Form(None),
    units: str | None = Form(None),
):
    patient = db.get(Patient, patient_id)
    if patient is None:
        raise HTTPException(404, "Patient not found")
    rec = intake.create_recording(
        db, user, await file.read(), file.filename or "ecg", file.content_type, patient=patient,
        order_id=order_id or None, encounter_id=encounter_id or None, location=location,
        clinical_question=clinical_question, fs=fs, units=units or None,
    )  # fmt: skip
    _start(db, background, rec)
    return row(db, rec, patient)


@router.post("/ecg/recordings", status_code=201)
async def upload_by_mrn(
    db: DB,
    user: UploadUser,
    background: BackgroundTasks,
    file: UploadFile = File(...),
    location: str | None = Form(None),
    fs: float | None = Form(None),
    units: str | None = Form(None),
):
    """An ECG from the cart: the patient is found by the MRN the machine wrote into the file."""
    rec = intake.create_recording(
        db, user, await file.read(), file.filename or "ecg", file.content_type, location=location, fs=fs,
        units=units or None,
    )  # fmt: skip
    _start(db, background, rec)
    return row(db, rec)


@router.get("/patients/{patient_id}/ecg")
def patient_recordings(patient_id: str, db: DB, _: ViewUser):
    p = db.get(Patient, patient_id)
    if p is None:
        raise HTTPException(404, "Patient not found")
    rows = db.scalars(
        select(EcgRecording)
        .where(EcgRecording.patient_id == p.id)
        .order_by(EcgRecording.recorded_at.desc().nullslast(), EcgRecording.created_at.desc())
    ).all()
    names = _names(db, [x for r in rows for x in (r.uploaded_by, r.signed_by)])
    return [row(db, r, p, names) for r in rows]


TO_READ = ("processing", "new", "in_review", "repeat", "failed")
PRIORITY_ORDER = {"critical": 0, "urgent": 1, "routine": 2, "normal": 3}


@router.get("/ecg/recordings")
def reading_list(
    db: DB,
    _: ViewUser,
    status: Literal["to_read", "new", "in_review", "repeat", "signed", "failed", "all"] = "to_read",
    kind: Literal["ecg12", "holter"] | None = None,
    department_id: str | None = None,
    q: str | None = None,
    limit: int = 100,
):
    """The reading list: critical first, then urgent, oldest first within each; or the signed reports."""
    stmt = select(EcgRecording)
    if status == "to_read":
        stmt = stmt.where(EcgRecording.status.in_(TO_READ))
    elif status != "all":
        stmt = stmt.where(EcgRecording.status == status)
    if kind:
        stmt = stmt.where(EcgRecording.kind == kind)
    if department_id:
        stmt = stmt.where(EcgRecording.department_id == department_id)
    if q and q.strip():
        like = f"%{q.strip()}%"
        stmt = stmt.join(Patient, Patient.id == EcgRecording.patient_id).where(
            or_(
                EcgRecording.number.ilike(like),
                Patient.mrn.ilike(like),
                Patient.first_name.ilike(like),
                Patient.last_name.ilike(like),
            )
        )
    if status in ("signed", "all"):
        stmt = stmt.order_by(EcgRecording.signed_at.desc().nullslast(), EcgRecording.created_at.desc())
    else:
        stmt = stmt.order_by(EcgRecording.created_at)
    rows = list(db.scalars(stmt.limit(min(max(limit, 1), 300))).all())
    if status not in ("signed", "all"):
        rows.sort(key=lambda r: PRIORITY_ORDER.get(r.priority or "", 4))
    names = _names(db, [x for r in rows for x in (r.uploaded_by, r.signed_by)])
    counts = dict(db.execute(select(EcgRecording.status, func.count()).group_by(EcgRecording.status)).all())
    counts["to_read"] = sum(counts.get(k, 0) for k in TO_READ if k != "failed")
    counts["critical"] = db.scalar(
        select(func.count())
        .select_from(EcgRecording)
        .where(EcgRecording.status.in_(TO_READ), EcgRecording.priority == "critical")
    )
    return {"recordings": [row(db, r, names=names) for r in rows], "counts": counts}


@router.get("/ecg/recordings/{recording_id}")
def get_recording(recording_id: str, db: DB, user: ViewUser):
    r = _rec(db, recording_id)
    audit.record(
        db, user, "ecg.view", f"Opened {r.number}", entity_type="ecg_recording", entity_id=r.id,
        patient_id=r.patient_id,
    )  # fmt: skip
    return detail_out(db, user, r)


@router.get("/ecg/recordings/{recording_id}/waveform")
def waveform(recording_id: str, db: DB, _: ViewUser):
    """12-lead: the 10 s view waveform and median beats (int16 µV, base64), plus the beat positions."""
    r = _rec(db, recording_id)
    if r.kind != "ecg12" or not r.detail_path:
        raise HTTPException(404, "There is no 12-lead waveform for this recording.")
    det = intake.detail(r)
    return {"fs": det["fs"], "leads": det["leads"], "median": det.get("median"), "scale_uv": 1}


@router.get("/ecg/recordings/{recording_id}/signal")
def holter_signal(recording_id: str, db: DB, _: ViewUser, start: float = 0, seconds: float = 30):
    """A window of the Holter signal (int16 µV, base64) with its beats and their current labels."""
    import base64

    r = _rec(db, recording_id)
    if r.kind != "holter" or not r.signal_path:
        raise HTTPException(404, "There is no Holter signal for this recording.")
    seconds = min(max(seconds, 1), 300)
    det = intake.detail(r)
    fs = float(det["fs"])
    raw = storage.read(r.signal_path)
    sig = np.frombuffer(raw, dtype="<i2")
    a = max(0, int(start * fs))
    b = min(len(sig), a + int(seconds * fs))
    labels = review.relabels(db, r)
    beats = [
        {"time_s": b_["time_s"], "class": b_["class"], "label": labels.get(round(float(b_["time_s"]), 3), b_["class"])}
        for b_ in det["analysis"]["result"]["beats"]
        if a / fs <= b_["time_s"] < b / fs
    ]
    return {
        "fs": fs,
        "lead": det.get("lead"),
        "start": a / fs,
        "total_s": len(sig) / fs,
        "signal": base64.b64encode(sig[a:b].tobytes()).decode(),
        "beats": beats,
    }


@router.get("/ecg/recordings/{recording_id}/events")
def holter_events(recording_id: str, db: DB, _: ViewUser, limit: int = 5000):
    """Every beat that is not normal (after the cardiologist's relabelling), for jumping through the recording."""
    r = _rec(db, recording_id)
    if r.kind != "holter" or not r.detail_path:
        raise HTTPException(404, "There are no Holter beats for this recording.")
    labels = review.relabels(db, r)
    out = []
    for b in intake.detail(r)["analysis"]["result"]["beats"]:
        t = round(float(b["time_s"]), 3)
        lab = labels.get(t, b["class"])
        if lab != "N" or t in labels:
            out.append({"time_s": t, "class": b["class"], "label": lab})
    return {"events": out[: min(max(limit, 1), 20000)], "total": len(out), "duration_s": r.duration_s}


@router.get("/ecg/recordings/{recording_id}/file")
def original_file(recording_id: str, db: DB, user: ViewUser):
    r = _rec(db, recording_id)
    data = storage.read(r.file_path)
    audit.record(
        db, user, "ecg.download", f"Downloaded the file of {r.number}", entity_type="ecg_recording", entity_id=r.id,
        patient_id=r.patient_id,
    )  # fmt: skip
    return Response(
        data,
        media_type=r.mime_type or "application/octet-stream",
        headers={"Content-Disposition": f'attachment; filename="{_ascii(r.filename or "ecg")}"'},
    )


@router.delete("/ecg/recordings/{recording_id}", status_code=204)
def delete_recording(recording_id: str, db: DB, user: UploadUser):
    r = _rec(db, recording_id)
    if r.status == "signed":
        raise AppError("A signed ECG is part of the record and cannot be deleted.", status_code=409)
    if r.uploaded_by != user.id and not user.can("admin.manage"):
        raise AppError("Only the person who uploaded it, or an administrator, can delete this ECG.", status_code=403)
    order = db.get(Order, r.order_id) if r.order_id else None
    if order is not None and order.status == "in_progress":
        order.status = "ordered" if order.scheduled_for is None else "scheduled"
    intake.delete_files(r)
    number, pid = r.number, r.patient_id
    db.delete(r)
    db.commit()
    audit.record(
        db, user, "ecg.delete", f"Deleted the ECG {number}", entity_type="ecg_recording", entity_id=recording_id,
        patient_id=pid,
    )  # fmt: skip


# ---------------------------------------------------------------------------------------------
# Review and sign
# ---------------------------------------------------------------------------------------------


class ReviewIn(BaseModel):
    decisions: dict[str, Literal["accepted", "rejected"]] | None = None
    added: list[str] | None = None
    edits: dict[str, float | None] | None = None
    note: str | None = Field(None, max_length=4000)
    version: int | None = None


@router.put("/ecg/recordings/{recording_id}/review")
def save_review(recording_id: str, body: ReviewIn, db: DB, user: ViewUser):
    r = _rec(db, recording_id)
    patch = body.model_dump(exclude_unset=True, exclude={"version"})
    review.save(db, user, r, {k: v for k, v in patch.items() if v is not None}, body.version)
    db.refresh(r)
    return detail_out(db, user, r)


class StatusIn(BaseModel):
    status: Literal["new", "in_review", "repeat"]
    note: str | None = Field(None, max_length=4000)


@router.post("/ecg/recordings/{recording_id}/status")
def change_status(recording_id: str, body: StatusIn, db: DB, user: ViewUser):
    r = _rec(db, recording_id)
    review.set_status(db, user, r, body.status, body.note)
    db.refresh(r)
    return detail_out(db, user, r)


class SignIn(BaseModel):
    password: str = Field(..., min_length=1, max_length=200)
    code: str | None = Field(None, max_length=20)
    note: str | None = Field(None, max_length=4000)
    version: int | None = None


@router.post("/ecg/recordings/{recording_id}/sign")
def sign(recording_id: str, body: SignIn, db: DB, user: ViewUser, background: BackgroundTasks):
    r = _rec(db, recording_id)
    doc = review.sign(db, user, r, password=body.password, code=body.code, note=body.note, version=body.version)
    background.add_task(documents.process, doc.id, doc.hospital_id)  # so the assistant can find and cite it
    db.refresh(r)
    return detail_out(db, user, r)


class AmendIn(BaseModel):
    reason: str = Field(..., min_length=5, max_length=2000)
    password: str = Field(..., min_length=1, max_length=200)
    code: str | None = Field(None, max_length=20)
    decisions: dict[str, Literal["accepted", "rejected"]] | None = None
    added: list[str] | None = None
    edits: dict[str, float | None] | None = None
    note: str | None = Field(None, max_length=4000)


@router.post("/ecg/recordings/{recording_id}/amend")
def amend(recording_id: str, body: AmendIn, db: DB, user: ViewUser, background: BackgroundTasks):
    r = _rec(db, recording_id)
    patch = {k: v for k, v in body.model_dump(exclude={"reason", "password", "code"}).items() if v is not None}
    doc = review.amend(db, user, r, patch, reason=body.reason, password=body.password, code=body.code)
    background.add_task(documents.process, doc.id, doc.hospital_id)
    db.refresh(r)
    return detail_out(db, user, r)


class BeatIn(BaseModel):
    time_s: float = Field(..., ge=0)
    label: Literal["N", "S", "V", "F"] | None = None


@router.post("/ecg/recordings/{recording_id}/beats")
def relabel(recording_id: str, body: BeatIn, db: DB, user: ViewUser):
    r = _rec(db, recording_id)
    return review.relabel_beat(db, user, r, body.time_s, body.label)


# ---------------------------------------------------------------------------------------------
# Report and exports
# ---------------------------------------------------------------------------------------------


def _signed_or_draft(r: EcgRecording) -> None:
    if r.status in ("processing", "failed"):
        raise Conflict("This recording has no analysis yet.")


@router.get("/ecg/recordings/{recording_id}/report.pdf")
def report_pdf(recording_id: str, db: DB, user: ViewUser):
    """The signed report as filed; before signing, a draft marked as not signed."""
    r = _rec(db, recording_id)
    _signed_or_draft(r)
    if r.status == "signed" and r.result_document_id:
        from app.models import Document

        doc = db.get(Document, r.result_document_id)
        data = storage.read(doc.storage_path) if doc else report.pdf(db, r, review.review_of(db, r))
    else:
        data = report.pdf(db, r, review.review_of(db, r))
    audit.record(
        db, user, "ecg.print", f"Printed the report of {r.number}", entity_type="ecg_recording", entity_id=r.id,
        patient_id=r.patient_id,
    )  # fmt: skip
    return Response(
        data,
        media_type="application/pdf",
        headers={"Content-Disposition": f"inline; filename={r.number or 'ecg'}.pdf"},
    )


def _export(db, user: User, r: EcgRecording, fmt: str) -> dict:
    if r.status != "signed":
        raise Conflict("Only a signed report is sent to other systems.", code="not_signed")
    rep = report.content(db, r, review.review_of(db, r))
    audit.record(
        db, user, "ecg.export", f"Exported {r.number} as {fmt}", entity_type="ecg_recording", entity_id=r.id,
        patient_id=r.patient_id,
    )  # fmt: skip
    return rep


@router.get("/ecg/recordings/{recording_id}/hl7")
def export_hl7(recording_id: str, db: DB, user: ViewUser, with_pdf: bool = False):
    r = _rec(db, recording_id)
    rep = _export(db, user, r, "HL7")
    pdf = report.pdf(db, r, review.review_of(db, r)) if with_pdf else None
    org = runtime_config.load(db).branding.organization
    msg = report.hl7_oru(rep, facility=org, pdf_bytes=pdf)
    return Response(
        msg.encode(),
        media_type="application/hl7-v2",
        headers={"Content-Disposition": f"attachment; filename={r.number}.hl7"},
    )


@router.get("/ecg/recordings/{recording_id}/fhir")
def export_fhir(recording_id: str, db: DB, user: ViewUser, with_pdf: bool = False):
    r = _rec(db, recording_id)
    rep = _export(db, user, r, "FHIR")
    pdf = report.pdf(db, r, review.review_of(db, r)) if with_pdf else None
    return report.fhir_bundle(rep, pdf)


# ---------------------------------------------------------------------------------------------
# Alerts
# ---------------------------------------------------------------------------------------------


@router.get("/ecg/alerts")
def open_alerts(db: DB, _: ViewUser):
    rows = db.scalars(
        select(EcgAlert).where(EcgAlert.acknowledged_at.is_(None)).order_by(EcgAlert.created_at.desc()).limit(200)
    ).all()
    recs = {
        r.id: r for r in db.scalars(select(EcgRecording).where(EcgRecording.id.in_({a.recording_id for a in rows})))
    }
    out = []
    for a in rows:
        r = recs.get(a.recording_id)
        if r is None:
            continue
        out.append({**alert_out(a, {}), "recording": row(db, r)})
    return out


@router.post("/ecg/alerts/{alert_id}/ack")
def ack_alert(alert_id: str, db: DB, user: ViewUser):
    a = db.get(EcgAlert, alert_id)
    r = db.get(EcgRecording, a.recording_id) if a else None
    if a is None or r is None:
        raise HTTPException(404, "Alert not found")
    review.require(review.may_send(db, user, r), "Only the cardiology team of this department can acknowledge this.")
    if a.acknowledged_at is None:
        a.acknowledged_at, a.acknowledged_by = utcnow(), user.id
        db.commit()
        audit.record(
            db, user, "ecg.alert_ack", f"Acknowledged the {a.level} alert on {r.number}: {a.reason}",
            entity_type="ecg_recording", entity_id=r.id, patient_id=r.patient_id,
        )  # fmt: skip
    return detail_out(db, user, r)


# ---------------------------------------------------------------------------------------------
# Site thresholds (administrators)
# ---------------------------------------------------------------------------------------------


def site_out(s: EcgSiteConfig, names: dict[str, str]) -> dict:
    return {
        "id": s.id,
        "sha256": s.sha256,
        "site_id": s.site_id,
        "config_version": s.config_version,
        "approved_by": s.approved_by,
        "approved_at": s.approved_at,
        "statements": s.statements,
        "is_active": s.is_active,
        "uploaded_by": names.get(s.uploaded_by or ""),
        "activated_by": names.get(s.activated_by or ""),
        "activated_at": s.activated_at.isoformat() if s.activated_at else None,
        "created_at": s.created_at.isoformat(),
    }


@router.get("/ecg/feeds")
def feed_status(db: DB, _: AdminUser):
    """What each machine feed has received, the folders carts export into, and whether the receivers listen."""
    from app.services.ecg import feeds

    cfg = runtime_config.load(db).ecg
    out = feeds.status(db)
    out["folders"] = [
        {"name": f.name, "enabled": f.enabled, "location": f.location, "path": str(feeds.folder_path(db, f.name))}
        for f in cfg.folder_feeds
    ]
    pending = db.scalar(select(func.count()).select_from(EcgAlert).where(EcgAlert.email_status == "pending")) or 0
    failed = db.scalars(
        select(EcgAlert).where(EcgAlert.email_status == "failed").order_by(EcgAlert.created_at.desc()).limit(5)
    ).all()
    out["email"] = {
        "pending": pending,
        "failed": [{"recording_id": a.recording_id, "at": a.created_at, "error": a.email_error} for a in failed],
    }
    return out


@router.get("/ecg/site-configs")
def list_site_configs(db: DB, _: AdminUser):
    rows = db.scalars(select(EcgSiteConfig).order_by(EcgSiteConfig.created_at.desc())).all()
    names = _names(db, [x for s in rows for x in (s.uploaded_by, s.activated_by)])
    return {"configs": [site_out(s, names) for s in rows], "engine": ecg_engine.base().info()}


@router.post("/ecg/site-configs", status_code=201)
async def upload_site_config(db: DB, user: AdminUser, file: UploadFile = File(...)):
    from ecg_engine.api import SiteConfigError

    raw = await file.read()
    if len(raw) > 2 * 1024 * 1024:
        raise AppError("A site configuration is a small JSON file (at most 2 MB).", status_code=413)
    try:
        site = ecg_engine.base().check_site_config(raw)
        missing = [
            k for k in ("site_id", "config_version", "approved_by", "approved_at", "statements") if k not in site
        ]
        if missing:
            raise SiteConfigError(f"site configuration refused: missing {', '.join(missing)}")
    except SiteConfigError as exc:
        raise AppError(str(exc)[:300], status_code=422, code="site_config") from None
    sha = hashlib.sha256(raw).hexdigest()
    if db.scalars(select(EcgSiteConfig).where(EcgSiteConfig.sha256 == sha)).first():
        raise Conflict("This configuration is already uploaded.", code="duplicate")
    s = EcgSiteConfig(
        sha256=sha, raw=raw.decode("utf-8", "replace"), site_id=str(site["site_id"])[:120],
        config_version=str(site["config_version"])[:40], approved_by=str(site["approved_by"])[:200],
        approved_at=str(site["approved_at"])[:40], statements=len(site["statements"]), uploaded_by=user.id,
    )  # fmt: skip
    db.add(s)
    db.commit()
    audit.record(db, user, "ecg.site_config", f"Uploaded ECG thresholds {s.site_id} {s.config_version}",
                 entity_type="ecg_site_config", entity_id=s.id)  # fmt: skip
    return site_out(s, _names(db, [user.id]))


@router.post("/ecg/site-configs/{config_id}/activate")
def activate_site_config(config_id: str, db: DB, user: AdminUser):
    s = db.get(EcgSiteConfig, config_id)
    if s is None:
        raise HTTPException(404, "Configuration not found")
    for other in db.scalars(select(EcgSiteConfig).where(EcgSiteConfig.is_active.is_(True))):
        other.is_active = False
    s.is_active, s.activated_at, s.activated_by = True, utcnow(), user.id
    db.commit()
    audit.record(db, user, "ecg.site_config", f"Activated ECG thresholds {s.site_id} {s.config_version}",
                 entity_type="ecg_site_config", entity_id=s.id)  # fmt: skip
    return site_out(s, _names(db, [user.id]))


@router.post("/ecg/site-configs/deactivate")
def deactivate_site_config(db: DB, user: AdminUser):
    for s in db.scalars(select(EcgSiteConfig).where(EcgSiteConfig.is_active.is_(True))):
        s.is_active = False
    db.commit()
    audit.record(db, user, "ecg.site_config", "Went back to the model's own ECG thresholds")
    return {"active": None}
