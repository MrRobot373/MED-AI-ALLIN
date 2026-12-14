"""SMS / WhatsApp to patients (Settings → Messages): appointment reminders the day before and "your token is
called". Messages go to an outbox (``outgoing_messages``) and the background-jobs process sends them through the
hospital's provider, with retries. Nothing is sent when messages are off, when the patient has no mobile number, or
when the patient asked not to receive messages (patient → Edit → "No SMS / WhatsApp", stored as
``extra.no_messages``).
"""

from __future__ import annotations

import json
import re
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

import httpx
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.logging import get_logger
from app.db import hospital_session, system_session, utcnow
from app.models import Appointment, Hospital, OutgoingMessage, Patient, User
from app.services import hospitals, runtime_config

logger = get_logger("messaging")
RETRY_MINUTES = (1, 5, 30, 120)


def mobile(raw: str | None, country_code: str = "91") -> str | None:
    """A mobile number as digits with the country code (Indian 10-digit numbers starting 6–9), else None."""
    digits = re.sub(r"\D", "", raw or "")
    if len(digits) == 10 and digits[0] in "6789":
        return country_code + digits
    if len(digits) == 12 and digits.startswith(country_code) and digits[len(country_code)] in "6789":
        return digits
    if len(digits) == 11 and digits.startswith("0") and digits[1] in "6789":
        return country_code + digits[1:]
    return None


def _render(text: str, values: dict) -> str:
    return re.sub(r"\{(\w+)\}", lambda m: str(values.get(m.group(1), "")), text)[:600]


def enqueue(db: Session, patient: Patient | None, event: str, values: dict, *, ref_id: str | None = None,
            to: str | None = None) -> OutgoingMessage | None:  # fmt: skip
    """Queue one message. Returns None when it must not be sent (off, no number, opted out, already sent)."""
    cfg = runtime_config.load(db).messaging
    if not cfg.enabled and event != "test":
        return None
    if patient is not None and (patient.extra or {}).get("no_messages"):
        return None
    number = to or (mobile(patient.phone, cfg.country_code) if patient is not None else None)
    if not number:
        return None
    if ref_id and db.scalar(
        select(OutgoingMessage.id).where(OutgoingMessage.event == event, OutgoingMessage.ref_id == ref_id)
    ):
        return None
    tpl = cfg.templates.get(event)
    if tpl is None:
        return None
    h = db.get(Hospital, patient.hospital_id) if patient is not None else None
    row = OutgoingMessage(
        patient_id=patient.id if patient is not None else None, event=event, ref_id=ref_id, to=number,
        text=_render(tpl.text, {"hospital": h.name if h else "", "phone": cfg.hospital_phone, **values}),
        status="pending",
    )  # fmt: skip
    db.add(row)
    db.flush()
    return row


def send(cfg, msg: OutgoingMessage) -> str | None:
    """Sends through the provider; returns its reference if it gave one. Raises on failure."""
    if cfg.provider == "log":
        return None
    tpl = cfg.templates.get(msg.event)
    values = {"to": msg.to, "text": msg.text, "template_id": tpl.template_id if tpl else "", "sender": cfg.sender}
    headers = {}
    if cfg.auth_value:
        headers[cfg.auth_header or "Authorization"] = cfg.auth_value
    if cfg.content_type == "json":
        body = re.sub(r"\{(\w+)\}", lambda m: json.dumps(str(values.get(m.group(1), "")))[1:-1], cfg.body_template)
        json.loads(body)  # a template that does not make JSON is a settings error, not a delivery error
        headers["Content-Type"] = "application/json"
        r = httpx.post(cfg.url, content=body.encode(), headers=headers, timeout=20)
    else:
        form = {k: _render(v, values) for k, v in json.loads(cfg.body_template).items()}
        r = httpx.post(cfg.url, data=form, headers=headers, timeout=20)
    if r.status_code >= 300:
        raise RuntimeError(f"provider answered {r.status_code}: {r.text[:200]}")
    try:
        data = r.json()
        return str(data.get("id") or data.get("message_id") or data.get("request_id") or "")[:120] or None
    except ValueError:
        return None


def deliver_hospital(db: Session, limit: int = 50) -> int:
    cfg = runtime_config.load(db).messaging
    rows = db.scalars(
        select(OutgoingMessage)
        .where(OutgoingMessage.status == "pending", OutgoingMessage.next_attempt_at <= utcnow())
        .order_by(OutgoingMessage.created_at)
        .limit(limit)
    ).all()
    done = 0
    for m in rows:
        m.attempts += 1
        try:
            m.provider_ref = send(cfg, m)
            m.status, m.sent_at, m.error = ("logged" if cfg.provider == "log" else "sent"), utcnow(), None
            done += 1
        except Exception as exc:  # retried a few times, then left as failed for the outbox to show
            m.error = str(exc)[:300]
            if m.attempts > len(RETRY_MINUTES):
                m.status = "failed"
            else:
                m.next_attempt_at = utcnow() + timedelta(minutes=RETRY_MINUTES[m.attempts - 1])
        db.commit()
    return done


def schedule_reminders(db: Session, now: datetime | None = None) -> int:
    """From the configured hour, queue a reminder for each of tomorrow's expected appointments (once each)."""
    cfg = runtime_config.load(db).messaging
    if not (cfg.enabled and cfg.appointment_reminders):
        return 0
    local = now or datetime.now(ZoneInfo(get_settings().timezone))
    if local.hour < cfg.reminder_hour:
        return 0
    tomorrow: date = local.date() + timedelta(days=1)
    n = 0
    for a in db.scalars(select(Appointment).where(Appointment.day == tomorrow, Appointment.status == "expected")):
        p = db.get(Patient, a.patient_id)
        doctor = db.get(User, a.clinician_id) if a.clinician_id else None
        if enqueue(db, p, "appointment_reminder", {
            "date": tomorrow.strftime("%d %b %Y"), "time": f" at {a.time}" if a.time else "",
            "doctor": doctor.full_name if doctor else "", "patient": p.first_name if p else "",
        }, ref_id=a.id):  # fmt: skip
            n += 1
    db.commit()
    return n


def token_called(db: Session, a: Appointment) -> None:
    cfg = runtime_config.load(db).messaging
    if not (cfg.enabled and cfg.token_called) or a.token_no is None:
        return
    doctor = db.get(User, a.clinician_id) if a.clinician_id else None
    enqueue(db, db.get(Patient, a.patient_id), "token_called",
            {"token": a.token_no, "room": (doctor.room if doctor and doctor.room else "the consultation room"),
             "doctor": doctor.full_name if doctor else ""},
            ref_id=f"{a.id}:{a.called_at.isoformat() if a.called_at else ''}")  # fmt: skip


def tick(reminders: bool = True) -> int:
    """One background pass over every active hospital: queue due reminders, send what is pending."""
    sysdb = system_session()
    try:
        ids = [h.id for h in hospitals.active(sysdb)]
    finally:
        sysdb.close()
    sent = 0
    for hid in ids:
        db = hospital_session(hid)
        try:
            if reminders:
                schedule_reminders(db)
            sent += deliver_hospital(db)
        except Exception:
            logger.warning("Message pass failed for hospital %s", hid, exc_info=True)
        finally:
            db.close()
    return sent
