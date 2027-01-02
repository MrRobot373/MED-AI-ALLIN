"""Patient consent for record use and for AI (M3.4).

Every answer is a new row; the latest row for a purpose is the patient's current answer. Where the hospital
requires it (Settings → Consent), AI features refuse patients who have not agreed to AI. Record-use consent is
shown and recorded but never blocks care.
"""

from __future__ import annotations

import base64
import re

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.db import utcnow
from app.models import Consent, Document, Patient, User
from app.services import audit, runtime_config

PURPOSES = ("records", "ai")
DECISIONS = ("given", "refused", "withdrawn")
METHODS = ("signature", "paper", "verbal")
MAX_SIGNATURE_BYTES = 200_000
_SIG = re.compile(r"^data:image/png;base64,([A-Za-z0-9+/=]+)$")

AI_REFUSED = "This patient has not agreed to AI help. Record their consent first (patient menu → Consent)."


def latest(db: Session, patient_id: str) -> dict[str, Consent | None]:
    rows = db.scalars(
        select(Consent).where(Consent.patient_id == patient_id).order_by(Consent.created_at.desc(), Consent.id.desc())
    ).all()
    out: dict[str, Consent | None] = dict.fromkeys(PURPOSES)
    for r in rows:
        if out.get(r.purpose) is None:
            out[r.purpose] = r
    return out


def state(row: Consent | None, valid_days: int = 0) -> str:
    """not_asked | given | refused | withdrawn | expired (an agreement older than the hospital's validity)"""
    if row is None:
        return "not_asked"
    if row.decision == "given" and valid_days:
        from datetime import UTC, timedelta

        made = row.created_at if row.created_at.tzinfo else row.created_at.replace(tzinfo=UTC)
        if made < utcnow() - timedelta(days=valid_days):
            return "expired"
    return row.decision


def summary(db: Session, patient_id: str) -> dict:
    cfg = runtime_config.load(db).consent
    cur = latest(db, patient_id)
    ai = state(cur["ai"], cfg.valid_days)
    return {
        "records": state(cur["records"], cfg.valid_days),
        "ai": ai,
        "ai_allowed": ai_allowed(db, patient_id, current=ai),
        "require_for_ai": cfg.require_for_ai,
    }


def ai_allowed(db: Session, patient_id: str | None, *, current: str | None = None) -> bool:
    if not patient_id or not runtime_config.load(db).consent.require_for_ai:
        return True
    if current is None:
        current = state(latest(db, patient_id)["ai"], runtime_config.load(db).consent.valid_days)
    return current == "given"


def require_ai(db: Session, patient_id: str | None) -> None:
    """Call before any AI feature reads a patient's record."""
    if not ai_allowed(db, patient_id):
        raise AppError(AI_REFUSED, status_code=403, code="consent_required")


def out(row: Consent, users: dict[str, User] | None = None) -> dict:
    who = (users or {}).get(row.recorded_by or "")
    return {
        "id": row.id,
        "purpose": row.purpose,
        "decision": row.decision,
        "method": row.method,
        "given_by": row.given_by,
        "relation": row.relation,
        "witness": row.witness,
        "has_signature": bool(row.signature),
        "document_id": row.document_id,
        "wording": row.wording,
        "note": row.note,
        "recorded_by": row.recorded_by,
        "recorded_by_name": who.full_name if who else None,
        "recorded_at": row.created_at.isoformat() if row.created_at else None,
    }


def _clean(v: str | None, n: int) -> str | None:
    v = (v or "").strip()
    return v[:n] or None


def check_signature(data_url: str | None) -> str | None:
    if not data_url:
        return None
    m = _SIG.match(data_url.strip())
    if not m:
        raise AppError("The signature must be a PNG image.", status_code=422)
    try:
        raw = base64.b64decode(m.group(1), validate=True)
    except ValueError:
        raise AppError("The signature could not be read.", status_code=422) from None
    if len(raw) > MAX_SIGNATURE_BYTES:
        raise AppError("The signature image is too large.", status_code=422)
    if not raw.startswith(b"\x89PNG"):
        raise AppError("The signature must be a PNG image.", status_code=422)
    return data_url.strip()


def record(
    db: Session,
    user: User,
    patient: Patient,
    *,
    purposes: list[str],
    decision: str,
    method: str,
    given_by: str | None = None,
    relation: str | None = None,
    witness: str | None = None,
    signature: str | None = None,
    document_id: str | None = None,
    note: str | None = None,
) -> list[Consent]:
    cfg = runtime_config.load(db).consent
    purposes = list(dict.fromkeys(purposes))
    if not purposes or any(p not in PURPOSES for p in purposes):
        raise AppError("Choose what the patient is answering: record use, AI or both.", status_code=422)
    if decision not in DECISIONS:
        raise AppError("Unknown answer.", status_code=422)
    if method not in METHODS:
        raise AppError("Unknown way of recording consent.", status_code=422)
    if decision == "given" and method not in cfg.methods:
        raise AppError("This hospital does not take consent that way. See Settings → Consent.", status_code=422)
    signature = check_signature(signature)
    witness = _clean(witness, 120)
    if decision == "given":
        if method == "signature" and not signature:
            raise AppError("Ask the patient to sign in the box.", status_code=422)
        if method == "paper" and not document_id:
            raise AppError("Attach the scan or photo of the signed form.", status_code=422)
        if method == "verbal" and cfg.witness_for_verbal and not witness:
            raise AppError("Give the name of the witness to the spoken consent.", status_code=422)
    if document_id:
        doc = db.get(Document, document_id)
        if doc is None or doc.patient_id != patient.id:
            raise AppError("That file does not belong to this patient.", status_code=422)
    wording = {"records": cfg.records_wording, "ai": cfg.ai_wording}
    rows = []
    now = utcnow()  # one answer, one moment: both purposes print together on the form
    for purpose in purposes:
        row = Consent(
            created_at=now,
            patient_id=patient.id,
            purpose=purpose,
            decision=decision,
            method=method,
            given_by=_clean(given_by, 120),
            relation=_clean(relation, 40),
            witness=witness,
            signature=signature if method == "signature" else None,
            document_id=document_id if method == "paper" else None,
            wording=wording[purpose],
            note=_clean(note, 300),
            recorded_by=user.id,
        )
        db.add(row)
        rows.append(row)
    db.flush()
    for row in rows:
        audit.record(
            db,
            user,
            f"consent.{row.decision}",
            f"{'AI' if row.purpose == 'ai' else 'Record use'}: {row.decision} ({row.method})",
            entity_type="consent",
            entity_id=row.id,
            patient_id=patient.id,
            commit=False,
        )
    db.commit()
    return rows
