"""Imaging (M5): upload a study, read the AI draft, edit and sign it, ask about it.

Who does what: the desk and doctors upload (``imaging.upload``); clinical staff view (``imaging.view``); the
reporting staff run the AI and edit drafts (``imaging.report``); a radiologist or pathologist signs and amends
(``imaging.verify``, with the password re-entered). Reporting and signing are for the study's department."""

from __future__ import annotations

import json
from datetime import date
from typing import Annotated, Literal

from fastapi import APIRouter, BackgroundTasks, Depends, File, Form, HTTPException, Request, UploadFile
from fastapi.responses import Response, StreamingResponse
from pydantic import BaseModel, Field
from sqlalchemy import func, or_, select

from app.api.deps import DB, AdminUser, CurrentUser, needs, require_permission
from app.clinical.context import age
from app.core import storage
from app.core.errors import AppError
from app.core.logging import get_logger
from app.db import hospital_session
from app.models import (
    Conversation,
    Department,
    ImagingAlert,
    ImagingImage,
    ImagingPrompt,
    ImagingReport,
    ImagingStudy,
    Order,
    Patient,
    User,
)
from app.services import audit, consent, documents, runtime_config
from app.services.imaging import analysis, detect, intake, pixels, prompts, reports, scan_chat

logger = get_logger(__name__)
router = APIRouter(prefix="/api", tags=["imaging"], dependencies=[needs("imaging")])

ViewUser = Annotated[User, Depends(require_permission("imaging.view"))]
UploadUser = Annotated[User, Depends(require_permission("imaging.upload"))]
# Editing and signing are checked per study (reports.may_report / may_sign): the department's reporting staff, or the
# treating doctor for their own scan when the hospital allows it.


# ---------------------------------------------------------------------------------------------
# Shapes
# ---------------------------------------------------------------------------------------------


def _study(db, study_id: str) -> ImagingStudy:
    s = db.get(ImagingStudy, study_id)
    if s is None:
        raise HTTPException(404, "Study not found")
    return s


def _image(db, image_id: str) -> tuple[ImagingImage, ImagingStudy]:
    img = db.get(ImagingImage, image_id)
    study = db.get(ImagingStudy, img.study_id) if img else None  # the study carries the patient filter
    if img is None or study is None:
        raise HTTPException(404, "Image not found")
    return img, study


def report_out(r: ImagingReport, names: dict[str, str]) -> dict:
    return {
        "id": r.id,
        "version": r.version,
        "source": r.source,
        "status": r.status,
        "technique": r.technique,
        "image_quality": r.image_quality,
        "findings": r.findings or [],
        "findings_text": r.findings_text,
        "impression": r.impression,
        "recommendation": r.recommendation,
        "comparison": r.comparison,
        "red_flags": r.red_flags or [],
        "measurements": r.measurements or [],
        "differentials": r.differentials or [],
        "checks": r.checks or [],
        "answers_question": r.answers_question,
        "ai_run_id": r.ai_run_id,
        "author": names.get(r.author_id or ""),
        "signed_by": names.get(r.signed_by or ""),
        "signed_at": r.signed_at.isoformat() if r.signed_at else None,
        "amend_reason": r.amend_reason,
        "created_at": r.created_at.isoformat(),
    }


def alert_out(a: ImagingAlert, names: dict[str, str]) -> dict:
    return {
        "id": a.id,
        "kind": a.kind,
        "severity": a.severity,
        "title": a.title,
        "detail": a.detail,
        "acknowledged_by": names.get(a.acknowledged_by or ""),
        "acknowledged_at": a.acknowledged_at.isoformat() if a.acknowledged_at else None,
        "created_at": a.created_at.isoformat(),
    }


def _names(db, ids) -> dict[str, str]:
    ids = {i for i in ids if i}
    return {u.id: u.full_name for u in db.scalars(select(User).where(User.id.in_(ids)))} if ids else {}


def study_row(db, s: ImagingStudy, patient: Patient | None = None, names: dict | None = None) -> dict:
    names = names if names is not None else _names(db, [s.uploaded_by, s.signed_by])
    p = patient or db.get(Patient, s.patient_id)
    last = s.reports[-1] if s.reports else None
    return {
        "id": s.id,
        "number": s.number,
        "patient": {"id": p.id, "name": p.full_name, "mrn": p.mrn, "age": age(p.date_of_birth), "sex": p.sex},
        "title": s.title,
        "discipline": s.discipline,
        "modality": s.modality,
        "modality_label": detect.label(s.modality),
        "body_part": s.body_part,
        "study_date": s.study_date.isoformat() if s.study_date else None,
        "status": s.status,
        "error": s.error,
        "has_red_flag": s.has_red_flag,
        "has_discrepancy": s.has_discrepancy,
        "order_id": s.order_id,
        "department_id": s.department_id,
        "images": sum(1 for i in s.images if i.kind != "report"),
        "impression": last.impression if last else None,
        "uploaded_by": names.get(s.uploaded_by or ""),
        "signed_by": names.get(s.signed_by or ""),
        "signed_at": s.signed_at.isoformat() if s.signed_at else None,
        "result_document_id": s.result_document_id,
        "created_at": s.created_at.isoformat(),
    }


def study_detail(db, user: User, s: ImagingStudy) -> dict:
    alerts = list(
        db.scalars(select(ImagingAlert).where(ImagingAlert.study_id == s.id).order_by(ImagingAlert.created_at))
    )
    names = _names(
        db,
        [s.uploaded_by, s.signed_by, *(r.author_id for r in s.reports), *(r.signed_by for r in s.reports)]
        + [a.acknowledged_by for a in alerts],
    )
    order = db.get(Order, s.order_id) if s.order_id else None
    dept = db.get(Department, s.department_id) if s.department_id else None
    data = study_row(db, s, names=names)
    data.update(
        {
            "clinical_question": s.clinical_question,
            "detection": s.detection or {},
            "dicom": s.dicom or {},
            "report_text": s.report_text,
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
            "files": [
                {
                    "id": i.id,
                    "kind": i.kind,
                    "filename": i.filename,
                    "mime_type": i.mime_type,
                    "size_bytes": i.size_bytes,
                    "frames": i.frames,
                    "key_frames": i.key_frames or [],
                    "preview": bool((i.meta or {}).get("previews")),
                }
                for i in s.images
            ],
            "reports": [report_out(r, names) for r in s.reports],
            "alerts": [alert_out(a, names) for a in alerts],
            "can_report": reports.may_report(db, user, s),
            "can_sign": reports.may_sign(db, user, s),
            "ai_allowed": consent.ai_allowed(db, s.patient_id),
            "mfa_needed": bool(user.mfa_enabled),
        }
    )
    return data


# ---------------------------------------------------------------------------------------------
# Upload and lists
# ---------------------------------------------------------------------------------------------


@router.get("/imaging/meta")
def meta(_: CurrentUser):
    return {
        "modalities": [{"value": k, "label": v[1], "discipline": v[0]} for k, v in detect.MODALITIES.items()],
        "disciplines": [{"value": k, "label": v} for k, v in detect.DISCIPLINE_LABEL.items()],
    }


async def _files(files: list[UploadFile]) -> list[tuple[str, bytes, str | None]]:
    return [(f.filename or f"file-{i + 1}", await f.read(), f.content_type) for i, f in enumerate(files)]


@router.post("/patients/{patient_id}/imaging", status_code=201)
async def upload_study(
    patient_id: str,
    db: DB,
    user: UploadUser,
    background: BackgroundTasks,
    files: list[UploadFile] = File(...),
    order_id: str | None = Form(None),
    modality: str | None = Form(None),
    body_part: str | None = Form(None),
    title: str | None = Form(None),
    clinical_question: str | None = Form(None),
    study_date: date | None = Form(None),
    analyze: bool | None = Form(None),
):
    patient = db.get(Patient, patient_id)
    if patient is None:
        raise HTTPException(404, "Patient not found")
    study = intake.create_study(
        db,
        user,
        patient,
        await _files(files),
        order_id=order_id or None,
        modality=modality or None,
        body_part=body_part,
        title=title,
        clinical_question=clinical_question,
        study_date=study_date,
    )
    cfg = runtime_config.load(db)
    wanted = cfg.imaging.auto_analyze if analyze is None else analyze
    if wanted and consent.ai_allowed(db, patient.id):
        study.status = "processing"
        db.commit()
        background.add_task(analysis.analyze_in_background, study.id, study.hospital_id, user.id)
    return study_row(db, study, patient)


@router.post("/imaging/studies/{study_id}/files")
async def add_files(study_id: str, db: DB, user: UploadUser, files: list[UploadFile] = File(...)):
    s = _study(db, study_id)
    added = intake.add_files(db, user, s, await _files(files))
    return {"added": added, "study": study_row(db, s)}


@router.get("/patients/{patient_id}/imaging")
def patient_studies(patient_id: str, db: DB, _: ViewUser):
    p = db.get(Patient, patient_id)
    if p is None:
        raise HTTPException(404, "Patient not found")
    rows = db.scalars(
        select(ImagingStudy)
        .where(ImagingStudy.patient_id == p.id)
        .order_by(ImagingStudy.study_date.desc(), ImagingStudy.created_at.desc())
    ).all()
    names = _names(db, [x for s in rows for x in (s.uploaded_by, s.signed_by)])
    return [study_row(db, s, p, names) for s in rows]


@router.get("/imaging/studies")
def reading_list(
    db: DB,
    _: ViewUser,
    status: Literal["to_read", "signed", "failed", "all"] = "to_read",
    department_id: str | None = None,
    q: str | None = None,
    limit: int = 100,
):
    """The reading list: studies waiting for a report first (red flags and oldest on top), or the signed ones."""
    stmt = select(ImagingStudy)
    if status == "to_read":
        stmt = stmt.where(ImagingStudy.status.in_(("uploaded", "processing", "draft_ready", "failed")))
    elif status != "all":
        stmt = stmt.where(ImagingStudy.status == status)
    if department_id:
        stmt = stmt.where(ImagingStudy.department_id == department_id)
    if q and q.strip():
        like = f"%{q.strip()}%"
        stmt = stmt.join(Patient, Patient.id == ImagingStudy.patient_id).where(
            or_(
                ImagingStudy.number.ilike(like),
                ImagingStudy.title.ilike(like),
                Patient.mrn.ilike(like),
                Patient.first_name.ilike(like),
                Patient.last_name.ilike(like),
            )
        )
    if status == "to_read":
        stmt = stmt.order_by(ImagingStudy.has_red_flag.desc(), ImagingStudy.created_at)
    else:
        stmt = stmt.order_by(ImagingStudy.signed_at.desc().nullslast(), ImagingStudy.created_at.desc())
    rows = db.scalars(stmt.limit(min(max(limit, 1), 300))).all()
    names = _names(db, [x for s in rows for x in (s.uploaded_by, s.signed_by)])
    counts = dict(db.execute(select(ImagingStudy.status, func.count()).group_by(ImagingStudy.status)).all())
    counts["to_read"] = sum(counts.get(k, 0) for k in ("uploaded", "processing", "draft_ready"))
    return {"studies": [study_row(db, s, names=names) for s in rows], "counts": counts}


@router.get("/imaging/studies/{study_id}")
def get_study(study_id: str, db: DB, user: ViewUser):
    s = _study(db, study_id)
    audit.record(
        db,
        user,
        "imaging.view",
        f"Opened {s.title}",
        entity_type="imaging_study",
        entity_id=s.id,
        patient_id=s.patient_id,
    )
    return study_detail(db, user, s)


@router.delete("/imaging/studies/{study_id}", status_code=204)
def delete_study(study_id: str, db: DB, user: UploadUser):
    s = _study(db, study_id)
    if s.status == "signed":
        raise AppError("A signed study is part of the record and cannot be deleted.", status_code=409)
    if s.uploaded_by != user.id and not user.can("admin.manage"):
        raise AppError("Only the person who uploaded it, or an administrator, can delete this study.", status_code=403)
    order = db.get(Order, s.order_id) if s.order_id else None
    if order is not None and order.status == "in_progress":
        order.status = "ordered" if order.scheduled_for is None else "scheduled"
    for img in s.images:
        intake.remove_files(img)
    title, pid = s.title, s.patient_id
    db.delete(s)
    db.commit()
    audit.record(
        db,
        user,
        "imaging.delete",
        f"Deleted the study {title}",
        entity_type="imaging_study",
        entity_id=study_id,
        patient_id=pid,
    )


@router.get("/imaging/images/{image_id}/preview")
def image_preview(
    image_id: str, db: DB, _: ViewUser, frame: int | None = None, enhanced: bool = False, window: str | None = None
):
    img, _s = _image(db, image_id)
    if img.kind == "report":
        raise HTTPException(404, "This file is a report, not an image.")
    try:
        if window is not None and window not in pixels.CT_WINDOWS:
            raise HTTPException(422, "Unknown window.")
        png = intake.preview(img, frame, enhanced=enhanced, window=window)
    except AppError:
        raise
    except Exception as exc:
        raise HTTPException(422, "This image could not be shown.") from exc
    return Response(png, media_type="image/png", headers={"Cache-Control": "private, max-age=600"})


@router.get("/imaging/images/{image_id}/original")
def image_original(image_id: str, db: DB, user: ViewUser):
    img, s = _image(db, image_id)
    audit.record(
        db,
        user,
        "imaging.download",
        f"Downloaded {img.filename} of {s.title}",
        entity_type="imaging_study",
        entity_id=s.id,
        patient_id=s.patient_id,
    )
    safe = img.filename.replace('"', "")
    return Response(
        storage.read(img.storage_path),
        media_type=img.mime_type,
        headers={"Content-Disposition": f'attachment; filename="{safe}"'},
    )


# ---------------------------------------------------------------------------------------------
# AI draft, edits, signing
# ---------------------------------------------------------------------------------------------


@router.post("/imaging/studies/{study_id}/analyze")
async def analyze_study(study_id: str, db: DB, user: ViewUser):
    s = _study(db, study_id)
    reports.require_report(db, user, s)
    if s.status == "processing":
        raise AppError("The draft is already being made.", status_code=409)
    await analysis.analyze(db, user, s)
    db.refresh(s)
    return study_detail(db, user, s)


class FindingIn(BaseModel):
    area: str = Field("General", max_length=80)
    status: Literal["normal", "abnormal", "indeterminate"] = "indeterminate"
    text: str = Field(..., max_length=4000)


class MeasurementIn(BaseModel):
    name: str = Field(..., max_length=120)
    value: str = Field(..., max_length=60)
    unit: str = Field("", max_length=20)
    normal: str | None = Field(None, max_length=80)
    abnormal: bool = False


class RedFlagIn(BaseModel):
    flag: str = Field(..., max_length=300)
    severity: Literal["critical", "urgent"] = "urgent"
    action: str = Field("", max_length=300)


class ReportIn(BaseModel):
    technique: str | None = Field(None, max_length=1000)
    image_quality: Literal["diagnostic", "limited", "non_diagnostic"] = "diagnostic"
    findings: list[FindingIn] = Field(default_factory=list, max_length=40)
    impression: str = Field("", max_length=6000)  # one conclusion per line
    recommendation: str | None = Field(None, max_length=1500)
    comparison: str | None = Field(None, max_length=1500)
    red_flags: list[RedFlagIn] = Field(default_factory=list, max_length=12)
    measurements: list[MeasurementIn] = Field(default_factory=list, max_length=30)
    differentials: list[str] = Field(default_factory=list, max_length=10)
    answers_question: str | None = Field(None, max_length=1500)


@router.put("/imaging/studies/{study_id}/draft")
def save_draft(study_id: str, body: ReportIn, db: DB, user: ViewUser):
    s = _study(db, study_id)
    reports.save_draft(db, user, s, body.model_dump())
    db.refresh(s)
    return study_detail(db, user, s)


class SignIn(BaseModel):
    password: str = Field(..., min_length=1, max_length=200)
    code: str | None = Field(None, max_length=20)


@router.post("/imaging/studies/{study_id}/sign")
def sign_study(study_id: str, body: SignIn, db: DB, user: ViewUser, background: BackgroundTasks):
    s = _study(db, study_id)
    doc = reports.sign(db, user, s, password=body.password, code=body.code)
    background.add_task(documents.process, doc.id, doc.hospital_id)  # so the assistant can find and cite it
    db.refresh(s)
    return study_detail(db, user, s)


class AmendIn(ReportIn):
    reason: str = Field(..., min_length=5, max_length=500)
    password: str = Field(..., min_length=1, max_length=200)
    code: str | None = Field(None, max_length=20)


@router.post("/imaging/studies/{study_id}/amend")
def amend_study(study_id: str, body: AmendIn, db: DB, user: ViewUser, background: BackgroundTasks):
    s = _study(db, study_id)
    data = body.model_dump(exclude={"reason", "password", "code"})
    doc = reports.amend(db, user, s, data, reason=body.reason, password=body.password, code=body.code)
    background.add_task(documents.process, doc.id, doc.hospital_id)
    db.refresh(s)
    return study_detail(db, user, s)


@router.get("/imaging/studies/{study_id}/report.pdf")
def report_pdf(study_id: str, db: DB, user: ViewUser, version: int | None = None):
    s = _study(db, study_id)
    pick = [r for r in s.reports if r.status in ("signed", "superseded")]
    if version is not None:
        pick = [r for r in s.reports if r.version == version]
    if not pick:
        raise HTTPException(404, "There is no signed report yet.")
    row = pick[-1] if version is None else pick[0]
    if version is None:
        row = next((r for r in reversed(s.reports) if r.status == "signed"), row)
    data = reports.report_pdf(db, s, row)
    audit.record(
        db,
        user,
        "imaging.print",
        f"Printed the report of {s.title}",
        entity_type="imaging_study",
        entity_id=s.id,
        patient_id=s.patient_id,
    )
    return Response(
        data,
        media_type="application/pdf",
        headers={"Content-Disposition": f"inline; filename={s.number or 'imaging'}-v{row.version}.pdf"},
    )


@router.post("/imaging/alerts/{alert_id}/ack")
def ack_alert(alert_id: str, db: DB, user: ViewUser):
    a = db.get(ImagingAlert, alert_id)
    s = db.get(ImagingStudy, a.study_id) if a else None
    if a is None or s is None:
        raise HTTPException(404, "Alert not found")
    reports.acknowledge(db, user, a, s)
    return study_detail(db, user, s)


# ---------------------------------------------------------------------------------------------
# Scan chat
# ---------------------------------------------------------------------------------------------


@router.get("/imaging/studies/{study_id}/chat")
def chat_history(study_id: str, db: DB, user: ViewUser):
    from app.services.chat import message_out

    s = _study(db, study_id)
    conv = db.scalars(
        select(Conversation).where(Conversation.user_id == user.id, Conversation.study_id == s.id)
    ).first()
    return {
        "conversation_id": conv.id if conv else None,
        "messages": [message_out(m) for m in conv.messages] if conv else [],
    }


class AskIn(BaseModel):
    content: str = Field(..., min_length=1, max_length=4000)


@router.post("/imaging/studies/{study_id}/chat")
async def chat_ask(study_id: str, body: AskIn, request: Request, db: DB, user: ViewUser):
    s = _study(db, study_id)
    consent.require_ai(db, s.patient_id)
    conv_id = scan_chat.conversation(db, user, s).id
    user_id, hospital_id = user.id, user.hospital_id

    async def events():
        sdb = hospital_session(hospital_id)
        try:
            suser, sconv, sstudy = (
                sdb.get(User, user_id),
                sdb.get(Conversation, conv_id),
                sdb.get(ImagingStudy, study_id),
            )
            async for ev in scan_chat.answer(sdb, suser, sconv, sstudy, body.content.strip()):
                if await request.is_disconnected():
                    break
                yield f"event: {ev['event']}\ndata: {json.dumps(ev['data'], default=str)}\n\n"
        except Exception as exc:
            logger.exception("Scan chat failed")
            msg = getattr(exc, "message", None) or "Unexpected error while answering."
            yield f"event: error\ndata: {json.dumps({'message': msg})}\n\n"
        finally:
            sdb.close()

    return StreamingResponse(
        events(), media_type="text/event-stream", headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"}
    )


# ---------------------------------------------------------------------------------------------
# Reading instructions (M5.4)
# ---------------------------------------------------------------------------------------------


class PromptIn(BaseModel):
    discipline: Literal["radiology", "histopathology", "ophthalmology", "dermatology", "general"]
    modality: str | None = Field(None, max_length=20)
    department_id: str | None = None
    mode: Literal["extend", "replace"] = "extend"
    instructions: str = Field(..., min_length=10, max_length=8000)
    is_active: bool = True


def prompt_out(r: ImagingPrompt) -> dict:
    return {
        "id": r.id,
        "discipline": r.discipline,
        "modality": r.modality,
        "department_id": r.department_id,
        "mode": r.mode,
        "instructions": r.instructions,
        "is_active": r.is_active,
        "version": r.version,
        "updated_at": r.updated_at.isoformat() if r.updated_at else None,
    }


def _check_prompt(db, body: PromptIn) -> None:
    if body.modality is not None and body.modality not in detect.MODALITIES:
        raise AppError(f"Unknown modality '{body.modality}'.", status_code=422)
    if body.department_id and db.get(Department, body.department_id) is None:
        raise AppError("Department not found.", status_code=422)


@router.get("/imaging-prompts")
def list_prompts(db: DB, _: AdminUser):
    return [
        prompt_out(r)
        for r in db.scalars(select(ImagingPrompt).order_by(ImagingPrompt.discipline, ImagingPrompt.created_at))
    ]


@router.post("/imaging-prompts", status_code=201)
def create_prompt(body: PromptIn, db: DB, user: AdminUser):
    _check_prompt(db, body)
    row = ImagingPrompt(**body.model_dump(), updated_by=user.id)
    db.add(row)
    db.commit()
    audit.record(
        db,
        user,
        "imaging.prompt_create",
        f"Added reading instructions for {body.modality or body.discipline}",
        entity_type="imaging_prompt",
        entity_id=row.id,
    )
    return prompt_out(row)


@router.put("/imaging-prompts/{prompt_id}")
def update_prompt(prompt_id: str, body: PromptIn, db: DB, user: AdminUser):
    row = db.get(ImagingPrompt, prompt_id)
    if row is None:
        raise HTTPException(404, "Not found")
    _check_prompt(db, body)
    for k, v in body.model_dump().items():
        setattr(row, k, v)
    row.version += 1
    row.updated_by = user.id
    db.commit()
    audit.record(
        db,
        user,
        "imaging.prompt_update",
        f"Changed reading instructions for {row.modality or row.discipline}",
        entity_type="imaging_prompt",
        entity_id=row.id,
    )
    return prompt_out(row)


@router.delete("/imaging-prompts/{prompt_id}", status_code=204)
def delete_prompt(prompt_id: str, db: DB, user: AdminUser):
    row = db.get(ImagingPrompt, prompt_id)
    if row is None:
        raise HTTPException(404, "Not found")
    db.delete(row)
    db.commit()
    audit.record(
        db,
        user,
        "imaging.prompt_delete",
        "Removed reading instructions",
        entity_type="imaging_prompt",
        entity_id=prompt_id,
    )


@router.get("/imaging-prompts/preview")
def preview_prompt(db: DB, _: AdminUser, modality: str = "xray", department_id: str | None = None):
    if modality not in detect.MODALITIES:
        raise AppError(f"Unknown modality '{modality}'.", status_code=422)
    discipline = detect.MODALITIES[modality][0]
    text, used = prompts.system_prompt(db, discipline, modality, department_id)
    return {
        "discipline": discipline,
        "modality": modality,
        "builtin": prompts.builtin(modality, discipline),
        "text": text,
        "used": used,
    }
