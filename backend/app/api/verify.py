"""Public check that a printed prescription is genuine. Reveals nothing about the patient."""

from __future__ import annotations

import hmac

from fastapi import APIRouter, HTTPException, Request

from app.api.deps import DB, client_ip
from app.core.config import get_settings
from app.models import EcgRecording, EcgReviewVersion, ImagingReport, ImagingStudy, Letter, Prescription, User
from app.services import printing, runtime_config
from app.services.rate_limit import login_limiter
from app.tenancy import bind, unscoped

router = APIRouter(prefix="/api/verify", tags=["verification"])


@router.get("/rx/{rx_id}")
def verify_prescription(rx_id: str, s: str, request: Request, db: DB):
    st = get_settings()
    if not login_limiter.hit(f"verify|{client_ip(request)}", 60, 600):
        raise HTTPException(429, "Too many checks. Please wait a few minutes.")
    with unscoped(db):
        rx = db.get(Prescription, rx_id)
    if rx is not None:
        bind(db, rx.hospital_id)
    if rx is None or not hmac.compare_digest(s, printing.verify_sig(rx_id)) or rx.status == "draft":
        raise HTTPException(404, "This prescription could not be verified.")
    doctor = db.get(User, rx.clinician_id) if rx.clinician_id else None
    org = runtime_config.load(db).branding.organization or runtime_config.load(db).branding.product_name
    _ = st
    return {
        "valid": rx.status == "final",
        "status": rx.status,
        "issued_on": (rx.finalized_at or rx.created_at).date().isoformat(),
        "organisation": org,
        "doctor": doctor.full_name if doctor else None,
        "registration_no": doctor.registration_no if doctor else None,
        "medicines": len(rx.items),
    }


@router.get("/letter/{letter_id}")
def verify_letter(letter_id: str, s: str, request: Request, db: DB):
    if not login_limiter.hit(f"verify|{client_ip(request)}", 60, 600):
        raise HTTPException(429, "Too many checks. Please wait a few minutes.")
    with unscoped(db):
        row = db.get(Letter, letter_id)
    if row is not None:
        bind(db, row.hospital_id)
    if row is None or not hmac.compare_digest(s, printing.verify_sig(letter_id, "letter")) or row.status == "draft":
        raise HTTPException(404, "This document could not be verified.")
    doctor = db.get(User, row.author_id) if row.author_id else None
    return {
        "valid": row.status == "final",
        "status": row.status,
        "number": row.number,
        "type": row.kind,
        "issued_on": (row.finalized_at or row.created_at).date().isoformat(),
        "organisation": runtime_config.load(db).branding.organization,
        "doctor": doctor.full_name if doctor else None,
        "registration_no": doctor.registration_no if doctor else None,
    }


@router.get("/imaging/{report_id}")
def verify_imaging_report(report_id: str, s: str, request: Request, db: DB):
    if not login_limiter.hit(f"verify|{client_ip(request)}", 60, 600):
        raise HTTPException(429, "Too many checks. Please wait a few minutes.")
    with unscoped(db):
        row = db.get(ImagingReport, report_id)
    if row is not None:
        bind(db, row.hospital_id)
    if row is None or not hmac.compare_digest(s, printing.verify_sig(report_id, "imaging")) or row.status == "draft":
        raise HTTPException(404, "This report could not be verified.")
    study = db.get(ImagingStudy, row.study_id)
    signer = db.get(User, row.signed_by) if row.signed_by else None
    return {
        "valid": row.status == "signed",
        "status": "amended later" if row.status == "superseded" else row.status,
        "number": study.number if study else None,
        "version": row.version,
        "issued_on": row.signed_at.date().isoformat() if row.signed_at else None,
        "organisation": runtime_config.load(db).branding.organization,
        "doctor": signer.full_name if signer else None,
        "registration_no": signer.registration_no if signer else None,
    }


@router.get("/ecg/{version_id}")
def verify_ecg_report(version_id: str, s: str, request: Request, db: DB):
    if not login_limiter.hit(f"verify|{client_ip(request)}", 60, 600):
        raise HTTPException(429, "Too many checks. Please wait a few minutes.")
    with unscoped(db):
        row = db.get(EcgReviewVersion, version_id)
    if row is not None:
        bind(db, row.hospital_id)
    if row is None or not hmac.compare_digest(s, printing.verify_sig(version_id, "ecg")) or not row.document_id:
        raise HTTPException(404, "This report could not be verified.")
    rec = db.get(EcgRecording, row.recording_id)
    later = rec is not None and rec.review is not None and rec.review.version != row.version
    signer = db.get(User, row.user_id) if row.user_id else None
    return {
        "valid": rec is not None and rec.status == "signed" and not later,
        "status": "amended later" if later else "signed",
        "type": "Holter ECG" if rec is not None and rec.kind == "holter" else "12-lead ECG",
        "number": rec.number if rec else None,
        "version": row.version,
        "issued_on": row.created_at.date().isoformat(),
        "organisation": runtime_config.load(db).branding.organization,
        "doctor": signer.full_name if signer else None,
        "registration_no": signer.registration_no if signer else None,
    }
