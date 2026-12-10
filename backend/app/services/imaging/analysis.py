"""The AI draft (M5.3): the study's key frames, the patient's record and earlier signed reports go to the vision
model with the reading instructions; what comes back is normalised, checked by the guardrails and stored as a
draft version for the radiologist. Nothing here signs anything."""

from __future__ import annotations

import logging
from pathlib import Path

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.ai import registry
from app.ai.llm import ChatMessage, parse_json_response
from app.clinical.context import patient_record_text
from app.core import storage
from app.core.errors import AppError
from app.db import hospital_session, utcnow
from app.models import ImagingAlert, ImagingReport, ImagingStudy, Patient, User
from app.services import consent, runtime_config, vision
from app.services.consult import _run
from app.services.imaging import detect, guardrails, intake, prompts

logger = logging.getLogger(__name__)

AI_ALERT_KINDS = ("critical", "laterality", "measurement", "dropped_finding", "terminology", "ungrounded", "quality")
MAX_OCR_PAGES = 5


def prior_reports(db: Session, study: ImagingStudy, limit: int = 3) -> list[tuple[ImagingStudy, ImagingReport]]:
    """Signed reports of this patient's earlier studies, the same body part first."""
    rows = db.execute(
        select(ImagingStudy, ImagingReport)
        .join(ImagingReport, ImagingReport.study_id == ImagingStudy.id)
        .where(
            ImagingStudy.patient_id == study.patient_id,
            ImagingStudy.id != study.id,
            ImagingReport.status == "signed",
        )
        .order_by(ImagingStudy.study_date.desc())
    ).all()
    rows.sort(
        key=lambda r: (r[0].body_part != study.body_part, -(r[0].study_date.toordinal() if r[0].study_date else 0))
    )
    return [(s, r) for s, r in rows][:limit]


def context_text(db: Session, study: ImagingStudy) -> str:
    patient = db.get(Patient, study.patient_id)
    parts = [
        f"STUDY: {study.title}",
        f"MODALITY: {detect.label(study.modality)}",
        f"BODY PART: {study.body_part or 'not stated'}",
        f"STUDY DATE: {study.study_date.isoformat() if study.study_date else 'not stated'}",
        f"CLINICAL QUESTION: {study.clinical_question or 'not stated'}",
    ]
    if study.dicom:
        keep = (
            "StudyDescription",
            "SeriesDescription",
            "ViewPosition",
            "Laterality",
            "ImageLaterality",
            "SliceThickness",
            "ContrastBolusAgent",
            "PixelSpacing",
        )
        header = "; ".join(f"{k}: {study.dicom[k]}" for k in keep if k in study.dicom)
        if header:
            parts.append(f"DICOM: {header}")
    priors = prior_reports(db, study)
    if priors:
        parts.append("PRIOR SIGNED REPORTS")
        for s, r in priors:
            when = s.study_date.isoformat() if s.study_date else "undated"
            parts.append(f"- {when} {s.title}: " + " ".join(r.impression.splitlines() if r.impression else [])[:600])
    else:
        parts.append("PRIOR SIGNED REPORTS: none on file (do not describe a comparison).")
    if study.report_text:
        parts.append(f"REPORT TEXT THAT CAME WITH THE STUDY\n{study.report_text[:8000]}")
    parts.append(f"PATIENT RECORD [R]\n{patient_record_text(db, patient)[:5000]}")
    return "\n".join(parts)


def _pictures(study: ImagingStudy, cfg) -> list[tuple[str, str]]:
    """(base64, mime) of the key frames, at most max_key_frames over the whole study."""
    out: list[tuple[str, str]] = []
    limit = cfg.imaging.max_key_frames
    for img in study.images:
        if img.kind not in ("image", "dicom"):
            continue
        for f in img.key_frames or [0]:
            if len(out) >= limit:
                return out
            try:
                png = intake.preview(img, f, enhanced=cfg.imaging.enhance_for_ai)
            except Exception:
                logger.warning("Could not render frame %s of %s", f, img.id, exc_info=True)
                continue
            out.append(vision.prepare_image(png, cfg.imaging.ai_image_dimension))
    return out


async def _read_scanned_reports(study: ImagingStudy, cfg) -> None:
    """A report PDF with no text layer is read by the vision model, a few pages."""
    from app.ingestion import pdf as pdf_io

    texts = []
    for img in study.images:
        if img.kind != "report" or not (img.meta or {}).get("needs_ocr"):
            continue
        data = storage.read(Path(img.storage_path))
        pages = []
        for n in range(min(pdf_io.page_count(data), MAX_OCR_PAGES)):
            png, _w = pdf_io.render_png(data, n, width=1600)
            pages.append(await vision.transcribe(cfg, png))
        texts.append(f"[{img.filename}]\n" + "\n".join(pages))
        img.meta = {**img.meta, "needs_ocr": False, "ocr": True}
    if texts:
        study.report_text = "\n\n".join(t for t in [study.report_text or "", *texts] if t)[:60000]


async def _ask(cfg, system: str, user_text: str, pictures: list[tuple[str, str]]) -> tuple[dict, str]:
    if pictures:
        client = registry.vision_llm(cfg)
        images = [b64 for b64, _m in pictures]
        first = ChatMessage("user", f"{system}\n\n{user_text}", images=images, image_mime=pictures[0][1])
        messages = [first]
    else:
        client = registry.llm(cfg)
        messages = [ChatMessage("system", system), ChatMessage("user", user_text)]
    max_tokens = max(cfg.llm.max_output_tokens, 2048)
    text = await client.complete(messages, json_mode=True, max_tokens=max_tokens)
    try:
        return parse_json_response(text), client.model
    except ValueError:
        retry = [
            *messages,
            ChatMessage("assistant", text[:3000]),
            ChatMessage("user", "That was not valid JSON. Return only the JSON object in the shape asked for."),
        ]
        text = await client.complete(retry, json_mode=True, max_tokens=max_tokens)
        return parse_json_response(text), client.model


def latest(study: ImagingStudy) -> ImagingReport | None:
    return study.reports[-1] if study.reports else None


def apply_report(row: ImagingReport, data: dict, checks: list[dict]) -> None:
    row.technique = data.get("technique")
    row.image_quality = data.get("image_quality")
    row.findings = data.get("findings") or []
    row.findings_text = guardrails.findings_text(row.findings) or None
    row.impression = "\n".join(data.get("impression") or []) or None
    row.recommendation = data.get("recommendation")
    row.comparison = data.get("comparison")
    row.red_flags = data.get("red_flags") or []
    row.measurements = data.get("measurements") or []
    row.differentials = data.get("differentials") or []
    row.answers_question = data.get("answers_question")
    row.checks = checks


def raise_alerts(db: Session, study: ImagingStudy, row: ImagingReport, checks: list[dict]) -> None:
    """Replace the open alerts an earlier draft raised with this version's."""
    for old in db.scalars(
        select(ImagingAlert).where(
            ImagingAlert.study_id == study.id,
            ImagingAlert.kind.in_(AI_ALERT_KINDS),
            ImagingAlert.acknowledged_at.is_(None),
        )
    ):
        db.delete(old)
    acked = {
        a.title
        for a in db.scalars(
            select(ImagingAlert).where(ImagingAlert.study_id == study.id, ImagingAlert.acknowledged_at.is_not(None))
        )
    }
    for flag in row.red_flags or []:
        title = f"Red flag: {flag['flag']}"[:255]
        if title in acked:
            continue  # someone has already looked at this one
        db.add(
            ImagingAlert(
                study_id=study.id,
                patient_id=study.patient_id,
                report_id=row.id,
                kind="critical",
                severity="critical" if flag.get("severity") == "critical" else "warning",
                title=title,
                detail=flag.get("action") or None,
            )
        )
    for c in checks:
        if c["severity"] == "info" or c["title"][:255] in acked:
            continue
        db.add(
            ImagingAlert(
                study_id=study.id,
                patient_id=study.patient_id,
                report_id=row.id,
                kind=c["kind"],
                severity=c["severity"],
                title=c["title"][:255],
                detail=c.get("detail"),
            )
        )
    study.has_red_flag = bool(row.red_flags)
    study.has_discrepancy = any(
        c["kind"] in ("laterality", "measurement", "dropped_finding", "terminology") for c in checks
    )


async def analyze(db: Session, user: User, study: ImagingStudy) -> ImagingReport | None:
    """Draft the report. Returns the new draft version, or None when the model failed (study.error says why)."""
    if study.status == "signed":
        raise AppError("This study is signed. Amend the report instead.", status_code=409)
    if not consent.ai_allowed(db, study.patient_id):
        raise AppError(consent.AI_REFUSED, status_code=403, code="ai_consent")
    cfg = runtime_config.load(db)
    study.status, study.error = "processing", None
    db.commit()

    has_pixels = any(i.kind in ("image", "dicom") for i in study.images)
    holder: dict = {}

    async def work():
        await _read_scanned_reports(study, cfg)
        system, used = prompts.system_prompt(db, study.discipline, study.modality, study.department_id)
        pictures = _pictures(study, cfg)
        if has_pixels and not pictures:
            raise ValueError("none of the images could be rendered")
        user_text = context_text(db, study) + (
            f"\n\n{len(pictures)} image(s) attached." if pictures else "\n\nNo images: structure the report text above."
        )
        raw, model = await _ask(cfg, system, user_text, pictures)
        data = guardrails.normalise(raw)
        data, checks = guardrails.check(
            data,
            study.modality,
            has_pixels=has_pixels,
            source_text=study.report_text or "",
            question=study.clinical_question,
        )
        holder.update(data=data, checks=checks, prompts=used, frames=len(pictures))
        return {**data, "checks": checks, "prompt_ids": used, "frames_sent": len(pictures)}, model

    try:
        run = await _run(
            db,
            user,
            "imaging_draft",
            f"Imaging draft: {study.title}",
            patient_id=study.patient_id,
            encounter_id=study.encounter_id,
            params={"study_id": study.id, "modality": study.modality},
            work=work,
        )
    except Exception as exc:
        logger.warning("Imaging draft failed for %s", study.id, exc_info=True)
        db.rollback()
        study.status = "failed"
        study.error = getattr(exc, "message", None) or str(exc)[:500] or exc.__class__.__name__
        db.commit()
        if isinstance(exc, AppError):
            raise
        raise AppError(f"The draft could not be made: {study.error}", status_code=502) from exc
    if run.status == "error":
        study.status, study.error = "failed", run.error
        db.commit()
        return None
    row = ImagingReport(
        study_id=study.id,
        version=(latest(study).version + 1) if study.reports else 1,
        source="ai",
        status="draft",
        ai_run_id=run.id,
    )
    apply_report(row, holder["data"], holder["checks"])
    study.reports.append(row)
    db.flush()
    raise_alerts(db, study, row, holder["checks"])
    study.status, study.error = "draft_ready", None
    study.updated_at = utcnow()
    db.commit()
    return row


async def analyze_in_background(study_id: str, hospital_id: str, user_id: str) -> None:
    db = hospital_session(hospital_id)
    try:
        study = db.get(ImagingStudy, study_id)
        user = db.get(User, user_id)
        if study is None or user is None:
            return
        try:
            await analyze(db, user, study)
        except AppError as exc:
            db.rollback()
            study = db.get(ImagingStudy, study_id)
            study.status, study.error = "failed" if study.status == "processing" else study.status, exc.message
            db.commit()
        except Exception as exc:
            logger.warning("Imaging analysis failed for %s", study_id, exc_info=True)
            db.rollback()
            study = db.get(ImagingStudy, study_id)
            if study is not None:
                study.status, study.error = "failed", str(exc)[:500] or exc.__class__.__name__
                db.commit()
    finally:
        db.close()
