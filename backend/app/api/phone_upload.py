"""Upload from a phone: the desk shows a QR code, the phone photographs the pages of a paper report.

The QR code carries a signed link valid for 20 minutes, for one patient, on behalf of the staff member who made
it. The phone needs no sign-in; it sees the hospital's name and the patient's initials only (to confirm the right
chart) and can add photos, nothing else. Each upload is filed and recorded in the audit log as that staff member's.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import time

from fastapi import APIRouter, BackgroundTasks, File, Form, HTTPException, Request, UploadFile

from app.api.deps import DB, StaffUser
from app.core.config import get_settings
from app.db import hospital_session
from app.models import Hospital, Patient, User
from app.services import audit, documents, hospitals
from app.services.rate_limit import login_limiter

router = APIRouter(prefix="/api", tags=["phone-upload"])
LIFETIME = 20 * 60
MAX_UPLOADS = 20


def _b64(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).decode().rstrip("=")


def _unb64(text: str) -> bytes:
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


def _sig(body: str) -> str:
    key = hashlib.sha256(("phone-upload:" + get_settings().secret_key).encode()).digest()
    return _b64(hmac.new(key, body.encode(), hashlib.sha256).digest()[:18])


def make_token(hospital_id: str, patient_id: str, user_id: str, now: float | None = None) -> tuple[str, int]:
    exp = int((time.time() if now is None else now) + LIFETIME)
    body = _b64(json.dumps({"h": hospital_id, "p": patient_id, "u": user_id, "e": exp}, separators=(",", ":")).encode())
    return f"{body}.{_sig(body)}", exp


def read_token(token: str) -> dict:
    try:
        body, sig = token.split(".", 1)
        if not hmac.compare_digest(sig, _sig(body)):
            raise ValueError
        data = json.loads(_unb64(body))
    except (ValueError, json.JSONDecodeError) as exc:
        raise HTTPException(404, "This upload link is not valid.") from exc
    if data.get("e", 0) < time.time():
        raise HTTPException(410, "This upload link has expired. Ask the desk for a new QR code.")
    return data


def _initials(p: Patient) -> str:
    return " ".join(f"{part[0]}." for part in (p.first_name or "", p.last_name or "") if part) or "—"


@router.post("/patients/{patient_id}/phone-link")
def phone_link(patient_id: str, request: Request, db: DB, user: StaffUser):
    p = db.get(Patient, patient_id)
    if p is None:
        raise HTTPException(404, "Patient not found")
    token, exp = make_token(p.hospital_id, p.id, user.id)
    audit.record(db, user, "document.phone_link", f"Opened a phone upload link for {p.full_name}",
                 entity_type="patient", entity_id=p.id, patient_id=p.id)  # fmt: skip
    return {"token": token, "path": f"/phone/{token}", "expires_at": exp}


@router.get("/phone/{token}")
def phone_info(token: str):
    t = read_token(token)
    db = hospital_session(t["h"])
    try:
        p, h = db.get(Patient, t["p"]), db.get(Hospital, t["h"])
        if p is None or h is None or h.status != "active":
            raise HTTPException(404, "This upload link is not valid.")
        return {"hospital": hospitals.display_name(db, h), "patient": _initials(p), "expires_at": t["e"]}
    finally:
        db.close()


@router.post("/phone/{token}/pages", status_code=201)
async def phone_pages(
    token: str, background: BackgroundTasks, files: list[UploadFile] = File(...), title: str | None = Form(None)
):
    t = read_token(token)
    if not login_limiter.hit(f"phone|{token[-24:]}", MAX_UPLOADS, LIFETIME):
        raise HTTPException(429, "Too many uploads with this link. Ask the desk for a new QR code.")
    db = hospital_session(t["h"])
    try:
        p, u, h = db.get(Patient, t["p"]), db.get(User, t["u"]), db.get(Hospital, t["h"])
        if p is None or u is None or not u.is_active or h is None or h.status != "active":
            raise HTTPException(404, "This upload link is not valid.")
        photos = [(f.filename or f"page {i + 1}", await f.read()) for i, f in enumerate(files[:30])]
        data = documents.photos_to_pdf(photos)
        doc = documents.create(
            db, u, data=data, filename=f"{(title or 'report').strip()[:60] or 'report'}.pdf",
            declared_mime="application/pdf", scope="patient", patient=p,
            title=(title or "").strip() or f"Report from phone ({len(photos)} page{'s' if len(photos) != 1 else ''})",
        )  # fmt: skip
        audit.record(db, u, "document.phone_upload", f"{len(photos)} page(s) uploaded from a phone",
                     entity_type="document", entity_id=doc.id, patient_id=p.id)  # fmt: skip
        background.add_task(documents.process, doc.id, doc.hospital_id)
        return {"ok": True, "pages": len(photos)}
    finally:
        db.close()
