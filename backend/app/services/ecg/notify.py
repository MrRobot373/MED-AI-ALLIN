"""E-mail for ECG alerts (M7b). When the hospital turns it on (Settings → ECG, with a mail server in Settings →
E-mail), each critical (or urgent) alert is also e-mailed to the ward or on-call addresses. The e-mail carries no
patient name or MRN: the recording number, location, reason and a link, so it is safe on a pager gateway.

The alert row is the outbox: it is marked ``pending`` in the same transaction that raises it, and a background pass
sends it, retrying after 1, 2, 4… minutes, at most ``MAX_ATTEMPTS`` times. Sent and failed e-mails are audit-logged.
The alert is a reading-order aid: it never replaces the hospital's own critical-result procedure."""

from __future__ import annotations

from datetime import timedelta

from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.core.logging import get_logger
from app.db import hospital_session, system_session, utcnow
from app.models import EcgAlert, EcgRecording
from app.services import audit, hospitals, mail, runtime_config

logger = get_logger("ecg.notify")
MAX_ATTEMPTS = 6


def wanted(db: Session, level: str) -> bool:
    cfg = runtime_config.load(db)
    return level in ("critical", "urgent") and cfg.ecg.email_alerts and cfg.mail.enabled and bool(cfg.ecg.email_to)


def compose(db: Session, alert: EcgAlert, rec: EcgRecording | None):
    cfg = runtime_config.load(db)
    number = (rec.number if rec else None) or alert.recording_id
    site = cfg.branding.organization or "MED-AI"
    base = cfg.print.public_base_url.rstrip("/")
    link = f"{base}/ecg/{alert.recording_id}" if base else "Open MED-AI → ECG"
    subject = f"[{site}] {alert.level.upper()} ECG {number}" + (f" - {alert.location}" if alert.location else "")
    body = (
        f"{site}\n\nA {alert.level} ECG is waiting to be read.\n\n"
        f"Recording: {number}\nLocation: {alert.location or '-'}\nReason (AI triage): {alert.reason}\n"
        f"Arrived: {alert.created_at:%Y-%m-%d %H:%M} UTC\n\n{link}\n\n"
        "The triage is a reading-order aid, not a diagnosis. Follow the hospital's critical-result procedure.\n"
        "This message deliberately carries no patient name or number.\n"
    )
    return mail.message(cfg.mail, cfg.ecg.email_to, subject, body)


def deliver_hospital(db: Session, limit: int = 20) -> int:
    now = utcnow()
    rows = db.scalars(
        select(EcgAlert)
        .where(
            EcgAlert.email_status == "pending",
            or_(EcgAlert.email_next_at.is_(None), EcgAlert.email_next_at <= now),
        )
        .order_by(EcgAlert.created_at)
        .limit(limit)
    ).all()
    sent = 0
    for a in rows:
        cfg = runtime_config.load(db)
        if not (cfg.ecg.email_alerts and cfg.mail.enabled and cfg.ecg.email_to):
            a.email_status = "off"
            db.commit()
            continue
        rec = db.get(EcgRecording, a.recording_id)
        try:
            mail.sender(cfg.mail, compose(db, a, rec))
        except Exception as exc:  # any failure is recorded and retried
            a.email_attempts += 1
            a.email_error = str(exc)[:300]
            a.email_next_at = now + timedelta(minutes=2 ** (a.email_attempts - 1))
            if a.email_attempts >= MAX_ATTEMPTS:
                a.email_status = "failed"
                db.commit()
                audit.record(
                    db, None, "ecg.alert_email", f"Alert e-mail for {rec.number if rec else a.recording_id} failed: "
                    f"{a.email_error[:120]}", entity_type="ecg_recording", entity_id=a.recording_id,
                    patient_id=a.patient_id, outcome="failure",
                )  # fmt: skip
            else:
                db.commit()
            continue
        a.email_status, a.email_error, a.email_attempts = "sent", None, a.email_attempts + 1
        db.commit()
        audit.record(
            db, None, "ecg.alert_email", f"Alert e-mail sent for {rec.number if rec else a.recording_id}",
            entity_type="ecg_recording", entity_id=a.recording_id, patient_id=a.patient_id,
        )  # fmt: skip
        sent += 1
    return sent


def deliver_due() -> int:
    sysdb = system_session()
    try:
        ids = [h.id for h in hospitals.active(sysdb)]
    finally:
        sysdb.close()
    sent = 0
    for hid in ids:
        db = hospital_session(hid)
        try:
            sent += deliver_hospital(db)
        except Exception:
            logger.warning("Alert e-mail pass failed for hospital %s", hid, exc_info=True)
        finally:
            db.close()
    return sent
