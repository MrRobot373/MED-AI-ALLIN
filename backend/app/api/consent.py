"""Patient consent for record use and AI (M3.4)."""

from __future__ import annotations

import base64
from typing import Literal

from fastapi import APIRouter, HTTPException
from fastapi.responses import Response
from pydantic import BaseModel, Field
from sqlalchemy import select

from app.api.deps import DB, CurrentUser, StaffUser
from app.clinical.context import age
from app.models import Consent, User
from app.services import consent, printing
from app.services.consult import patient_or_404

router = APIRouter(prefix="/api", tags=["consent"])


class ConsentIn(BaseModel):
    purposes: list[Literal["records", "ai"]] = Field(min_length=1, max_length=2)
    decision: Literal["given", "refused", "withdrawn"]
    method: Literal["signature", "paper", "verbal"]
    given_by: str | None = Field(None, max_length=120)
    relation: str | None = Field(None, max_length=40)
    witness: str | None = Field(None, max_length=120)
    signature: str | None = Field(None, max_length=300_000)  # PNG data URL
    document_id: str | None = None
    note: str | None = Field(None, max_length=300)


def _view(db, patient_id: str) -> dict:
    rows = db.scalars(
        select(Consent).where(Consent.patient_id == patient_id).order_by(Consent.created_at.desc(), Consent.id.desc())
    ).all()
    ids = {r.recorded_by for r in rows if r.recorded_by}
    users = {u.id: u for u in db.scalars(select(User).where(User.id.in_(ids)))} if ids else {}
    return {**consent.summary(db, patient_id), "history": [consent.out(r, users) for r in rows]}


@router.get("/patients/{patient_id}/consent")
def get_consent(patient_id: str, db: DB, _: CurrentUser):
    p = patient_or_404(db, patient_id)
    return _view(db, p.id)


@router.post("/patients/{patient_id}/consent", status_code=201)
def record_consent(patient_id: str, body: ConsentIn, db: DB, user: StaffUser):
    p = patient_or_404(db, patient_id)
    consent.record(db, user, p, **body.model_dump())
    return _view(db, p.id)


def _sig_png(row: Consent | None) -> bytes | None:
    if row is None or not row.signature:
        return None
    return base64.b64decode(row.signature.split(",", 1)[1])


@router.get("/consents/{consent_id}/signature")
def signature_image(consent_id: str, db: DB, _: CurrentUser):
    row = db.get(Consent, consent_id)
    if row is None or not row.signature:
        raise HTTPException(404, "No signature")
    patient_or_404(db, row.patient_id)
    return Response(_sig_png(row), media_type="image/png", headers={"Cache-Control": "private, max-age=3600"})


@router.get("/patients/{patient_id}/consent-form")
def consent_form(patient_id: str, db: DB, user: StaffUser, consent_id: str | None = None):
    """The consent form as a PDF: blank to print and sign, or (with `consent_id`) a copy of a recorded answer."""
    from app.services import pdfgen, runtime_config

    p = patient_or_404(db, patient_id)
    cfg = runtime_config.load(db).consent
    heading = {"records": "Use of my records", "ai": "Computer assistance (AI)"}
    row = None
    if consent_id:
        row = db.get(Consent, consent_id)
        if row is None or row.patient_id != p.id:
            raise HTTPException(404, "Consent not found")
        # an answer given in one go for both purposes is printed together
        same = db.scalars(
            select(Consent).where(
                Consent.patient_id == p.id,
                Consent.created_at == row.created_at,
                Consent.recorded_by == row.recorded_by,
                Consent.decision == row.decision,
            )
        ).all()
        sections = [
            {"heading": heading[r.purpose], "wording": r.wording or "", "decision": r.decision}
            for r in sorted(same, key=lambda r: r.purpose != "records")
        ]
    else:
        sections = [
            {"heading": heading["records"], "wording": cfg.records_wording, "decision": None},
            {"heading": heading["ai"], "wording": cfg.ai_wording, "decision": None},
        ]
    method = {"signature": "Signed on screen", "paper": "Signed paper form", "verbal": "Spoken, with a witness"}
    doc = {
        "patient": {"name": p.full_name, "mrn": p.mrn, "age": age(p.date_of_birth), "sex": p.sex},
        "sections": sections,
        "signature_png": _sig_png(row),
        "given_by": row.given_by if row else None,
        "relation": row.relation if row else None,
        "witness": row.witness if row else None,
        "date": printing.fmt_date(printing.local_date(row.created_at)) if row else None,
        "method": method.get(row.method) if row else None,
    }
    data = pdfgen.consent_pdf(doc, printing.sheet_for(db, None, None))
    return Response(data, media_type="application/pdf", headers={"Content-Disposition": "inline; filename=consent.pdf"})
