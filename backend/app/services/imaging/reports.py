"""From draft to signed report (M5.5–5.6): edits by the radiologist, signing with the password re-entered, the
signed report written as a patient document on the letterhead, the order answered, and amendments after signing."""

from __future__ import annotations

import re

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core import totp
from app.core.config import get_settings
from app.core.errors import AppError
from app.core.security import decrypt_secret, verify_password
from app.db import utcnow
from app.models import Branch, Department, Document, ImagingAlert, ImagingReport, ImagingStudy, Order, Patient, User
from app.services import audit, documents, printing, runtime_config
from app.services import orders as orders_svc
from app.services.imaging import detect, guardrails
from app.services.imaging.analysis import apply_report, latest, raise_alerts
from app.services.rate_limit import login_limiter

HEADING = {
    "radiology": "Radiology report",
    "histopathology": "Histopathology report",
    "ophthalmology": "Ophthalmic imaging report",
    "dermatology": "Dermatology imaging report",
    "general": "Imaging report",
}


# ---------------------------------------------------------------------------------------------
# Who may do what
# ---------------------------------------------------------------------------------------------


def _in_department(db: Session, user: User, study: ImagingStudy) -> bool:
    if study.department_id is None or user.can("admin.manage"):
        return True
    return orders_svc.member_of(db, user, study.department_id)


def may_report(db: Session, user: User, study: ImagingStudy) -> bool:
    return user.can("imaging.report") and _in_department(db, user, study)


def may_sign(db: Session, user: User, study: ImagingStudy) -> bool:
    return user.can("imaging.verify") and _in_department(db, user, study)


def require_report(db: Session, user: User, study: ImagingStudy) -> None:
    if not may_report(db, user, study):
        raise AppError("Only the reporting staff of this department can edit this report.", status_code=403)


def require_sign(db: Session, user: User, study: ImagingStudy) -> None:
    if not may_sign(db, user, study):
        raise AppError("Only a radiologist or pathologist of this department can sign this report.", status_code=403)


def reauthenticate(user: User, password: str | None, code: str | None) -> None:
    """A signature needs the password again, and the second step too for anyone who has turned it on."""
    if not login_limiter.hit(f"sign|{user.id}", 10, 600):
        raise AppError("Too many attempts. Wait a few minutes and try again.", status_code=429)
    if not password or not verify_password(password, user.password_hash):
        raise AppError("Your password is not correct. Signing needs it.", status_code=403, code="bad_password")
    if user.mfa_enabled:
        secret = decrypt_secret(user.mfa_secret, get_settings().secret_key) if user.mfa_secret else None
        step = totp.verify(secret, (code or "").strip(), last_step=user.mfa_last_step) if secret and code else None
        if step is None:
            raise AppError("Enter the code from your authenticator app.", status_code=403, code="mfa_required")
        user.mfa_last_step = step


# ---------------------------------------------------------------------------------------------
# Editing
# ---------------------------------------------------------------------------------------------


def _from_input(data: dict) -> dict:
    """A person's edit, in the same shape the AI draft has (impression may come as text, one line each)."""
    raw = dict(data)
    if isinstance(raw.get("impression"), str):
        raw["impression"] = [x for x in raw["impression"].splitlines() if x.strip()]
    return guardrails.normalise(raw)


def save_draft(db: Session, user: User, study: ImagingStudy, data: dict) -> ImagingReport:
    """Saving the reader's edit. The AI draft is kept as it was; the reader's text becomes a new version, which
    later saves by the same person update in place (so saving often does not pile up versions)."""
    require_report(db, user, study)
    if study.status == "signed":
        raise AppError("This report is signed. Amend it instead.", status_code=409)
    if study.status == "processing":
        raise AppError("The AI draft is still being made. Wait a moment.", status_code=409)
    clean, checks = guardrails.check(
        _from_input(data),
        study.modality,
        has_pixels=any(i.kind in ("image", "dicom") for i in study.images),
        source_text="\n".join(f"{f.get('text')}" for f in data.get("findings") or [] if isinstance(f, dict))
        + (study.report_text or ""),
        question=study.clinical_question,
    )
    current = latest(study)
    if (
        current is not None
        and current.status == "draft"
        and current.source == "person"
        and current.author_id == user.id
    ):
        row = current
    else:
        row = ImagingReport(
            study_id=study.id,
            version=(current.version + 1) if current else 1,
            source="person",
            status="draft",
            author_id=user.id,
        )
        study.reports.append(row)
    apply_report(row, clean, checks)
    db.flush()
    raise_alerts(db, study, row, checks)
    study.status = "draft_ready"
    db.commit()
    audit.record(
        db,
        user,
        "imaging.edit",
        f"Edited the report of {study.title} (version {row.version})",
        entity_type="imaging_study",
        entity_id=study.id,
        patient_id=study.patient_id,
    )
    return row


def open_alerts(db: Session, study: ImagingStudy, severity: str | None = None) -> list[ImagingAlert]:
    stmt = select(ImagingAlert).where(ImagingAlert.study_id == study.id, ImagingAlert.acknowledged_at.is_(None))
    if severity:
        stmt = stmt.where(ImagingAlert.severity == severity)
    return list(db.scalars(stmt.order_by(ImagingAlert.created_at)))


def acknowledge(db: Session, user: User, alert: ImagingAlert, study: ImagingStudy) -> None:
    require_report(db, user, study)
    if alert.acknowledged_at is None:
        alert.acknowledged_at, alert.acknowledged_by = utcnow(), user.id
        db.commit()
        audit.record(
            db,
            user,
            "imaging.alert_ack",
            f"Acknowledged '{alert.title}' on {study.title}",
            entity_type="imaging_study",
            entity_id=study.id,
            patient_id=study.patient_id,
        )


# ---------------------------------------------------------------------------------------------
# Signing and amending
# ---------------------------------------------------------------------------------------------


def _ready_to_sign(db: Session, study: ImagingStudy, row: ImagingReport | None) -> ImagingReport:
    if row is None:
        raise AppError("There is no report to sign yet.", status_code=409)
    if not (row.findings or row.findings_text) or not (row.impression or "").strip():
        raise AppError("Write the findings and the impression before signing.", status_code=422, code="incomplete")
    critical = open_alerts(db, study, "critical")
    if critical:
        raise AppError(
            "Look at the critical alerts first: " + "; ".join(a.title for a in critical[:3]) + ".",
            status_code=409,
            code="critical_alerts",
        )
    return row


def sign(db: Session, user: User, study: ImagingStudy, *, password: str | None, code: str | None) -> Document:
    require_sign(db, user, study)
    if study.status == "signed":
        raise AppError("This report is already signed. Amend it to change it.", status_code=409)
    reauthenticate(user, password, code)
    row = _ready_to_sign(db, study, latest(study))
    if row.status != "draft":
        raise AppError("Only a draft can be signed.", status_code=409)
    now = utcnow()
    row.status, row.signed_by, row.signed_at = "signed", user.id, now
    study.status, study.signed_by, study.signed_at = "signed", user.id, now
    doc = publish(db, user, study, row)
    db.commit()
    audit.record(
        db,
        user,
        "imaging.sign",
        f"Signed the report of {study.title}",
        entity_type="imaging_study",
        entity_id=study.id,
        patient_id=study.patient_id,
        details={"version": row.version, "document_id": doc.id, "order_id": study.order_id},
    )
    return doc


def amend(
    db: Session, user: User, study: ImagingStudy, data: dict, *, reason: str, password: str | None, code: str | None
) -> Document:
    """A change after signing: a new signed version with the reason; the earlier one is kept, marked superseded."""
    require_sign(db, user, study)
    if study.status != "signed":
        raise AppError("Only a signed report can be amended. Edit the draft instead.", status_code=409)
    reason = (reason or "").strip()
    if len(reason) < 5:
        raise AppError("Say why the report is being amended.", status_code=422, code="reason_required")
    reauthenticate(user, password, code)
    previous = next((r for r in reversed(study.reports) if r.status == "signed"), None)
    clean, checks = guardrails.check(
        _from_input(data), study.modality, has_pixels=True, question=study.clinical_question
    )
    now = utcnow()
    row = ImagingReport(
        study_id=study.id,
        version=latest(study).version + 1,
        source="person",
        status="signed",
        author_id=user.id,
        signed_by=user.id,
        signed_at=now,
        amend_reason=reason[:500],
    )
    apply_report(row, clean, checks)
    if not (row.impression or "").strip():
        raise AppError("Write the impression.", status_code=422, code="incomplete")
    study.reports.append(row)
    if previous is not None:
        previous.status = "superseded"
    study.signed_by, study.signed_at = user.id, now
    db.flush()
    raise_alerts(db, study, row, checks)
    old_doc = db.get(Document, study.result_document_id) if study.result_document_id else None
    doc = publish(db, user, study, row)
    if old_doc is not None:
        old_doc.is_active = False  # the assistant reads only the current report
        old_doc.extraction = {**(old_doc.extraction or {}), "superseded_by": doc.id}
    db.commit()
    audit.record(
        db,
        user,
        "imaging.amend",
        f"Amended the report of {study.title}: {reason[:120]}",
        entity_type="imaging_study",
        entity_id=study.id,
        patient_id=study.patient_id,
        details={"version": row.version, "document_id": doc.id},
    )
    return doc


def report_view(db: Session, study: ImagingStudy, row: ImagingReport) -> dict:
    from app.clinical.context import age

    p = db.get(Patient, study.patient_id)
    order = db.get(Order, study.order_id) if study.order_id else None
    referrer = db.get(User, order.clinician_id) if order and order.clinician_id else None
    signer = db.get(User, row.signed_by) if row.signed_by else None
    signer_d = printing.doctor_dict(signer)
    rows = [
        ("Study", f"{study.title} ({detect.label(study.modality)})"),
        ("Study date", printing.fmt_date(study.study_date) if study.study_date else "—"),
    ]
    if order is not None:
        rows.append(
            ("Order", " · ".join(x for x in (order.number, referrer and f"Referred by {referrer.full_name}") if x))
        )
    cfg = runtime_config.load(db).print
    when = row.signed_at or utcnow()
    return {
        "heading": HEADING.get(study.discipline, HEADING["general"]),
        "number": study.number or study.id[-8:].upper(),
        "patient": {"name": p.full_name, "mrn": p.mrn, "age": age(p.date_of_birth), "sex": printing.SEX.get(p.sex, "")},
        "rows": rows,
        "question": study.clinical_question,
        "technique": row.technique,
        "quality": row.image_quality,
        "findings": row.findings or ([{"area": "", "text": row.findings_text}] if row.findings_text else []),
        "measurements": row.measurements or [],
        "comparison": row.comparison,
        "impression": [x for x in (row.impression or "").splitlines() if x.strip()],
        "recommendation": row.recommendation,
        "red_flags": [f"{f['flag']}" + (f" — {f['action']}" if f.get("action") else "") for f in row.red_flags or []],
        "amendment": (
            {
                "reason": row.amend_reason,
                "when": f"{printing.fmt_date(printing.local_date(when))} {printing.local_time(when)}",
            }
            if row.amend_reason
            else None
        ),
        "signed": {
            "name": signer_d.get("name") or "—",
            "registration": signer_d.get("registration_no"),
            "when": f"{printing.fmt_date(printing.local_date(when))} {printing.local_time(when)}",
        },
        "ai_assisted": any(r.source == "ai" for r in study.reports),
        "verify_code": printing.verify_code(row.id, cfg, "imaging"),
    }


def report_pdf(db: Session, study: ImagingStudy, row: ImagingReport) -> bytes:
    from app.services import pdfgen

    d = db.get(Department, study.department_id) if study.department_id else None
    branch = db.get(Branch, d.branch_id) if d and d.branch_id else None
    signer = db.get(User, row.signed_by) if row.signed_by else None
    return pdfgen.imaging_report_pdf(report_view(db, study, row), printing.sheet_for(db, branch, signer))


def publish(db: Session, user: User, study: ImagingStudy, row: ImagingReport) -> Document:
    """The signed report as a patient document (so the record and the assistant have it) and as the order's result."""
    patient = db.get(Patient, study.patient_id)
    pdf = report_pdf(db, study, row)
    slug = re.sub(r"[^A-Za-z0-9]+", "-", study.title).strip("-")[:60] or "imaging"
    doc = documents.create(
        db,
        user,
        data=pdf,
        filename=f"{slug}-report-v{row.version}.pdf",
        declared_mime="application/pdf",
        scope="patient",
        patient=patient,
        title=f"{study.title} — {'amended ' if row.amend_reason else ''}report",
        kind="pathology" if study.discipline == "histopathology" else "imaging",
        document_date=study.study_date,
        encounter_id=study.encounter_id,
    )
    doc.identity_status = "verified"  # written by the hospital for this patient
    doc.extraction = {**(doc.extraction or {}), "imaging_study_id": study.id, "imaging_report_id": row.id}
    study.result_document_id = doc.id
    order = db.get(Order, study.order_id) if study.order_id else None
    if order is not None and (order.status in orders_svc.ACTIVE or order.status in orders_svc.BACK):
        orders_svc._link(order, doc)
        # Signed by a radiologist is verified: it goes straight to the ordering doctor's inbox.
        order.status, order.verified_at, order.verified_by = "verified", utcnow(), user.id
        order.started_at = order.started_at or study.created_at
        doc.review_status = "reviewed"
    return doc
