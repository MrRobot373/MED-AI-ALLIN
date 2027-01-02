"""One chronological view of a patient (M9.1): visits, prescriptions, orders and results, lab values, documents,
scans, ECGs, letters, diagnoses, medicines and accepted AI work.

Each event: ``{id, at, kind, title, detail, tone, ref}``; ``ref`` names what to open (``encounter_id``,
``document_id``, ``study_id``, ``recording_id``…). Modules the person cannot use (switched off for the hospital or
for them, or without the module's view permission) leave their events out. A signed scan or ECG report is shown as
the scan or ECG, not again as the document it was filed as.
"""

from __future__ import annotations

from datetime import UTC, date, datetime, time

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.clock import today as clinic_today
from app.models import (
    AIRun,
    Condition,
    Document,
    EcgRecording,
    Encounter,
    ImagingReport,
    ImagingStudy,
    Letter,
    Medication,
    Observation,
    Order,
    Patient,
    Prescription,
    User,
)
from app.services import entitlements

KINDS = (
    "encounter",
    "prescription",
    "order",
    "labs",
    "document",
    "imaging",
    "ecg",
    "letter",
    "condition",
    "medication",
    "ai",
)
ABNORMAL = ("high", "low", "abnormal", "critical")


def _aware(at) -> datetime | None:
    if at is None:
        return None
    if not isinstance(at, datetime):
        at = datetime.combine(at, time.min, tzinfo=UTC)
    return at if at.tzinfo else at.replace(tzinfo=UTC)


def allowed_kinds(db: Session, user: User) -> list[str]:
    """What this person may see on the timeline (modules and view permissions)."""
    out = []
    for k in KINDS:
        if k == "prescription" and not entitlements.is_on(db, user, "consult"):
            continue
        if k == "order" and not entitlements.is_on(db, user, "orders"):
            continue
        if k == "imaging" and not (entitlements.is_on(db, user, "imaging") and user.can("imaging.view")):
            continue
        if k == "ecg" and not (entitlements.is_on(db, user, "ecg") and user.can("ecg.view")):
            continue
        if k == "letter" and not entitlements.is_on(db, user, "letters"):
            continue
        out.append(k)
    return out


def build(
    db: Session,
    user: User,
    patient: Patient,
    *,
    kinds: set[str] | None = None,
    since: date | None = None,
    until: date | None = None,
    q: str | None = None,
) -> list[dict]:
    want = set(allowed_kinds(db, user)) & (kinds or set(KINDS))
    events: list[dict] = []
    pid = patient.id

    def add(at, kind, key, title, detail=None, ref=None, tone="neutral"):
        at = _aware(at)
        if at is None:
            return
        events.append(
            {"id": f"{kind}-{key}", "at": at, "kind": kind, "title": title, "detail": detail or None,
             "ref": ref, "tone": tone}
        )  # fmt: skip

    shown_docs: set[str] = set()  # result documents of scans / ECGs, shown as the scan / ECG

    if "imaging" in want:
        studies = db.scalars(select(ImagingStudy).where(ImagingStudy.patient_id == pid)).all()
        signed = {}
        for r in db.scalars(
            select(ImagingReport)
            .where(ImagingReport.study_id.in_([s.id for s in studies]), ImagingReport.status == "signed")
            .order_by(ImagingReport.version)
        ):
            signed[r.study_id] = r
        for s in studies:
            r = signed.get(s.id)
            if s.result_document_id:
                shown_docs.add(s.result_document_id)
            what = " · ".join(x for x in (s.modality.upper() if s.modality else None, s.body_part) if x)
            if r is not None:
                add(
                    s.signed_at or r.signed_at, "imaging", s.id, f"Scan reported: {s.title}",
                    (r.impression or "")[:240] or what, {"study_id": s.id},
                    "danger" if s.has_red_flag else "success",
                )  # fmt: skip
            else:
                add(
                    s.study_date or s.created_at, "imaging", s.id, f"Scan: {s.title}",
                    f"{what} · awaiting the report" if what else "Awaiting the report", {"study_id": s.id},
                    "danger" if s.has_red_flag else "info",
                )  # fmt: skip

    if "ecg" in want:
        for rec in db.scalars(select(EcgRecording).where(EcgRecording.patient_id == pid)):
            if rec.result_document_id:
                shown_docs.add(rec.result_document_id)
            label = "Holter" if rec.kind == "holter" else "12-lead ECG"
            tone = {"critical": "danger", "urgent": "warning"}.get(rec.priority or "", "info")
            if rec.status == "signed":
                add(rec.signed_at, "ecg", rec.id, f"{label} reported", rec.priority_reason,
                    {"recording_id": rec.id}, "success" if tone == "info" else tone)  # fmt: skip
            else:
                status = {"failed": "could not be read", "repeat": "to be repeated"}.get(
                    rec.status, "awaiting the report"
                )
                detail = f"{rec.priority_reason} · {status}" if rec.priority_reason else status
                add(rec.recorded_at or rec.created_at, "ecg", rec.id, label, detail, {"recording_id": rec.id}, tone)

    if "encounter" in want:
        for e in db.scalars(select(Encounter).where(Encounter.patient_id == pid)):
            add(e.started_at, "encounter", e.id, f"{e.type.replace('_', ' ').title()} visit",
                e.reason, {"encounter_id": e.id}, "primary")  # fmt: skip

    if "prescription" in want:
        for rx in db.scalars(
            select(Prescription).where(Prescription.patient_id == pid, Prescription.status == "final")
        ):
            names = ", ".join(i.drug for i in rx.items[:4]) + (" …" if len(rx.items) > 4 else "")
            add(rx.finalized_at, "prescription", rx.id, f"Prescription{f' for {rx.diagnosis}' if rx.diagnosis else ''}",
                names or None, {"prescription_id": rx.id}, "success")  # fmt: skip

    if "order" in want:
        for o in db.scalars(select(Order).where(Order.patient_id == pid)):
            urgent = o.urgency in ("urgent", "stat")
            add(o.ordered_at, "order", o.id, f"Ordered: {o.test_name}", o.reason, {"order_id": o.id},
                "warning" if urgent else "neutral")  # fmt: skip
            if o.status == "cancelled":
                add(o.updated_at, "order", f"{o.id}-x", f"Cancelled: {o.test_name}", o.status_note, {"order_id": o.id})
            elif o.result_at or o.verified_at:
                ref = {"order_id": o.id, **({"document_id": o.result_document_id} if o.result_document_id else {})}
                add(o.verified_at or o.result_at, "order", f"{o.id}-r", f"Result back: {o.test_name}",
                    "Verified" if o.verified_at else "Waiting for verification", ref, "info")  # fmt: skip

    if "labs" in want:
        by_day: dict = {}
        for o in db.scalars(select(Observation).where(Observation.patient_id == pid)):
            by_day.setdefault((o.observed_at.date(), o.document_id), []).append(o)
        for (day, doc_id), items in by_day.items():
            abnormal = [o for o in items if o.flag in ABNORMAL]
            names = ", ".join(sorted({o.name for o in abnormal})[:4])
            add(
                day, "labs", f"{day}-{doc_id}", f"{len(items)} result{'s' if len(items) != 1 else ''} recorded",
                f"Outside the range: {names}" if abnormal else "All within the stated ranges",
                {"document_id": doc_id} if doc_id else None, "warning" if abnormal else "success",
            )  # fmt: skip

    if "document" in want:
        for d in db.scalars(select(Document).where(Document.patient_id == pid, Document.is_active.is_(True))):
            if d.id in shown_docs:
                continue
            add(d.document_date or d.created_at, "document", d.id, d.title, d.kind.replace("_", " "),
                {"document_id": d.id}, "danger" if d.identity_status == "mismatch" else "info")  # fmt: skip

    if "letter" in want:
        from app.services.letters import KINDS as LETTER_KINDS

        for lt in db.scalars(select(Letter).where(Letter.patient_id == pid, Letter.status == "final")):
            add(lt.finalized_at, "letter", lt.id, LETTER_KINDS.get(lt.kind, (lt.kind,))[0], lt.number,
                {"letter_id": lt.id}, "neutral")  # fmt: skip

    if "condition" in want:
        for c in db.scalars(select(Condition).where(Condition.patient_id == pid)):
            add(c.onset_date or c.created_at, "condition", c.id, f"Diagnosis: {c.name}", c.status,
                {"condition_id": c.id}, "warning" if c.status == "active" else "neutral")  # fmt: skip

    if "medication" in want:
        for m in db.scalars(select(Medication).where(Medication.patient_id == pid)):
            ends_later = m.end_date is not None and m.end_date > clinic_today()
            detail = " ".join(
                filter(None, [m.dose, m.frequency, f"until {m.end_date:%d %b %Y}" if ends_later else None])
            )
            add(m.start_date or m.created_at, "medication", m.id, f"Started {m.name}", detail,
                {"medication_id": m.id}, "success")  # fmt: skip
            if m.end_date and not ends_later:  # a course that ends in future is not shown as stopped already
                add(m.end_date, "medication", f"{m.id}-end", f"Stopped {m.name}", m.notes, {"medication_id": m.id})

    if "ai" in want:
        for r in db.scalars(select(AIRun).where(AIRun.patient_id == pid, AIRun.status == "accepted")):
            add(r.reviewed_at or r.created_at, "ai", r.id, f"Accepted AI {r.tool.replace('_', ' ')}", None,
                {"run_id": r.id}, "primary")  # fmt: skip

    lo = _aware(since)
    hi = _aware(until)
    needle = (q or "").strip().lower()
    out = [
        e
        for e in events
        if (lo is None or e["at"] >= lo)
        and (hi is None or e["at"].date() <= hi.date())
        and (not needle or needle in f"{e['title']} {e['detail'] or ''}".lower())
    ]
    out.sort(key=lambda e: e["at"], reverse=True)
    return out


def counts(events: list[dict]) -> dict[str, int]:
    c: dict[str, int] = {}
    for e in events:
        c[e["kind"]] = c.get(e["kind"], 0) + 1
    return c
