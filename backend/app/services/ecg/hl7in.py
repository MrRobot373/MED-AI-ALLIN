"""Inbound HL7 v2 from the hospital system (M7b): patients (ADT) and ECG orders (ORM / OMG).

    ADT A01/A04/A05/A08/A28/A31  register or update the patient (the hospital system is the authority for name,
                                 sex and birth date)
    ADT A40                      merge: the chart of the old MRN (MRG-1) is merged into the surviving MRN (PID-3)
    ORM O01 / OMG O19            an ECG order: the next ECG of that patient (within 24 h) without an order in MED-AI
                                 takes the ordering doctor, location and question. ORC-1 = CA cancels it.

Messages arrive over MLLP (``feeds.Hl7Listener``) or HTTPS with an API key (``POST /api/partner/hl7``). Every
message is acknowledged (MSA AA, or AE / AR with the reason) and every change is audit-logged.
"""

from __future__ import annotations

from datetime import UTC, date, datetime, timedelta

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.logging import get_logger
from app.db import utcnow
from app.models import Branch, EcgHisOrder, Patient
from app.services import audit

logger = get_logger("ecg.hl7in")
START, END = b"\x0b", b"\x1c\x0d"
UPDATE_EVENTS = {"A01", "A04", "A05", "A08", "A28", "A31"}
ORDER_HOURS = 24
SEX = {"M": "male", "F": "female", "O": "other", "U": "unknown", "A": "other"}


def _unesc(s: str, enc: str = "^~\\&") -> str:
    comp, rep, esc, sub = enc[0], enc[1], enc[2], enc[3] if len(enc) > 3 else "&"
    out, i = [], 0
    while i < len(s):
        if s[i] == esc:
            j = s.find(esc, i + 1)
            if j > i:
                code = s[i + 1 : j]
                out.append({"F": "|", "S": comp, "R": rep, "E": esc, "T": sub, ".br": "\n"}.get(code, ""))
                i = j + 1
                continue
        out.append(s[i])
        i += 1
    return "".join(out)


class Message:
    def __init__(self, text: str):
        lines = [ln for ln in text.replace("\n", "\r").split("\r") if ln.strip()]
        if not lines or not lines[0].startswith("MSH") or len(lines[0]) < 8:
            raise ValueError("not an HL7 v2 message (no MSH segment)")
        self.field_sep = lines[0][3]
        self.enc = lines[0][4:8]
        self.segments: dict[str, list[list[str]]] = {}
        for line in lines:
            parts = line.split(self.field_sep)
            if parts[0] == "MSH":
                parts = ["MSH", self.field_sep] + parts[1:]  # MSH-1 is the separator itself
            self.segments.setdefault(parts[0], []).append(parts)

    def get(self, seg: str, field: int, comp: int = 1, rep: int = 0, idx: int = 0) -> str:
        try:
            v = self.segments[seg][idx][field].split(self.enc[1])[rep].split(self.enc[0])[comp - 1]
        except (KeyError, IndexError):
            return ""
        return _unesc(v, self.enc).strip()

    def mrn(self, seg: str = "PID", field: int = 3) -> str:
        rows = self.segments.get(seg)
        if not rows or len(rows[0]) <= field:
            return ""
        values = rows[0][field].split(self.enc[1])
        for r in values:  # the repetition typed MR, else the first
            c = r.split(self.enc[0])
            if len(c) > 4 and c[4] == "MR":
                return _unesc(c[0], self.enc).strip()
        return _unesc(values[0].split(self.enc[0])[0], self.enc).strip()

    @property
    def type(self) -> tuple[str, str]:
        return self.get("MSH", 9, 1), self.get("MSH", 9, 2)


def ack(msg: Message | None, code: str, text: str = "", sending_app: str = "MED-AI") -> str:
    ctrl = msg.get("MSH", 10) if msg else ""
    ts = datetime.now(UTC).strftime("%Y%m%d%H%M%S")
    to_app, to_fac = (msg.get("MSH", 3), msg.get("MSH", 4)) if msg else ("", "")
    event = msg.type[1] if msg else ""
    clean = text[:80].replace("|", "/").replace("\r", " ").replace("\n", " ")
    return (
        f"MSH|^~\\&|{sending_app}||{to_app}|{to_fac}|{ts}||ACK^{event}^ACK|A{ctrl}|P|2.5.1\rMSA|{code}|{ctrl}|{clean}\r"
    )


def frame(text: str) -> bytes:
    return START + text.encode("latin-1", "replace") + END


def _date(v: str) -> date | None:
    if len(v) >= 8 and v[:8].isdigit():
        try:
            return date(int(v[:4]), int(v[4:6]), int(v[6:8]))
        except ValueError:
            return None
    return None


def _by_mrn(db: Session, mrn: str) -> Patient | None:
    return db.scalars(select(Patient).where(func.lower(Patient.mrn) == mrn.lower(), Patient.status == "active")).first()


def _upsert_patient(db: Session, msg: Message, actor: str, event: str) -> tuple[str, str]:
    mrn = msg.mrn()
    if not mrn:
        return "AE", "PID-3 (patient identifier) is empty"
    family, given = msg.get("PID", 5, 1), msg.get("PID", 5, 2)
    sex = SEX.get(msg.get("PID", 8)[:1].upper(), "unknown")
    birth = _date(msg.get("PID", 7))
    phone = msg.get("PID", 13, 1)
    p = _by_mrn(db, mrn)
    if p is not None:
        if family or given:
            p.first_name, p.last_name = (given or p.first_name)[:120], (family or p.last_name)[:120]
        if sex != "unknown":
            p.sex = sex
        p.date_of_birth = birth or p.date_of_birth
        p.phone = (phone[:40] or p.phone) if phone else p.phone
        what = "Updated patient from the hospital system"
    else:
        branch = db.scalars(select(Branch).order_by(Branch.created_at)).first()
        p = Patient(
            mrn=mrn[:64],
            first_name=(given or "Unidentified")[:120],
            last_name=(family or "patient")[:120],
            sex=sex,
            date_of_birth=birth,
            phone=phone[:40] or None,
            extra={},
            registered_branch_id=branch.id if branch else None,
        )
        db.add(p)
        what = "Registered patient from the hospital system"
    db.flush()
    db.commit()
    audit.record(
        db, None, "hl7.adt", f"{what}: {p.mrn} (ADT {event}, {actor})", entity_type="patient", entity_id=p.id,
        patient_id=p.id,
    )  # fmt: skip
    return "AA", ""


def _merge(db: Session, msg: Message, actor: str) -> tuple[str, str]:
    from app.services import dedupe

    keep_mrn, old_mrn = msg.mrn(), msg.mrn("MRG", 1)
    if not keep_mrn or not old_mrn:
        return "AE", "A40 needs PID-3 and MRG-1"
    dupe = _by_mrn(db, old_mrn)
    if dupe is None:
        return "AA", "nothing to merge"
    keep = _by_mrn(db, keep_mrn)
    if keep is None:  # the old chart simply gets the surviving number
        dupe.mrn = keep_mrn[:64]
        db.commit()
        audit.record(
            db, None, "hl7.merge", f"Renumbered chart {old_mrn} as {keep_mrn} ({actor}, ADT A40)",
            entity_type="patient", entity_id=dupe.id, patient_id=dupe.id,
        )  # fmt: skip
        return "AA", ""
    if keep.id == dupe.id:
        return "AA", "already the same chart"
    result = dedupe.merge(db, keep, dupe)
    db.commit()
    _reassign_vectors(db, dupe.id, keep.id)
    audit.record(
        db, None, "hl7.merge", f"Merged chart {old_mrn} into {keep_mrn} ({actor}, ADT A40)", entity_type="patient",
        entity_id=keep.id, patient_id=keep.id, details={"merged_id": dupe.id, **result},
    )  # fmt: skip
    return "AA", ""


def _reassign_vectors(db: Session, old_id: str, new_id: str) -> None:
    import asyncio

    from app.rag import registry_access

    try:
        asyncio.run(registry_access.reassign_patient_vectors(db, old_id, new_id))
    except Exception:
        logger.warning("Could not move search entries after an HL7 merge", exc_info=True)


def _order(db: Session, msg: Message, actor: str) -> tuple[str, str]:
    mrn = msg.mrn()
    if not mrn:
        return "AE", "PID-3 (patient identifier) is empty"
    placer = msg.get("ORC", 2) or msg.get("OBR", 2)
    if msg.get("ORC", 1).upper() in ("CA", "OC", "DC"):
        rows = db.scalars(
            select(EcgHisOrder).where(
                EcgHisOrder.mrn == mrn, EcgHisOrder.placer_number == placer, EcgHisOrder.recording_id.is_(None)
            )
        ).all()
        for r in rows:
            db.delete(r)
        db.commit()
        audit.record(db, None, "hl7.order", f"ECG order {placer or '-'} for {mrn} cancelled ({actor})")
        return "AA", ""

    def name(seg: str, field: int) -> str:
        return " ".join(x for x in (msg.get(seg, field, 6), msg.get(seg, field, 3), msg.get(seg, field, 2)) if x)

    doctor = name("ORC", 12) or name("OBR", 16)
    location = msg.get("PV1", 3, 1) or msg.get("ORC", 13, 1)
    reason = msg.get("OBR", 31, 2) or msg.get("OBR", 31, 1) or msg.get("OBR", 13) or msg.get("OBR", 4, 2)
    db.add(
        EcgHisOrder(
            mrn=mrn[:64], placer_number=placer[:80], doctor=doctor[:200], location=location[:120],
            reason=reason[:300], sender=actor[:120],
        )
    )  # fmt: skip
    cutoff = utcnow() - timedelta(days=30)
    for old in db.scalars(select(EcgHisOrder).where(EcgHisOrder.received_at < cutoff)).all():
        db.delete(old)
    db.commit()
    audit.record(db, None, "hl7.order", f"ECG order {placer or '-'} received for {mrn} ({actor})")
    return "AA", ""


def handle(db: Session, text: str) -> tuple[Message | None, str, str]:
    """Apply one message to the hospital ``db`` is bound to. Returns (message, ack code, text)."""
    try:
        msg = Message(text)
    except ValueError as e:
        return None, "AR", str(e)
    kind, event = msg.type
    actor = f"HIS {msg.get('MSH', 3) or 'HL7'}"
    try:
        if kind == "ADT" and event in UPDATE_EVENTS:
            return (msg, *_upsert_patient(db, msg, actor, event))
        if kind == "ADT" and event == "A40":
            return (msg, *_merge(db, msg, actor))
        if (kind, event) in (("ORM", "O01"), ("OMG", "O19")):
            return (msg, *_order(db, msg, actor))
    except Exception as exc:
        db.rollback()
        logger.warning("HL7 %s^%s failed", kind, event, exc_info=True)
        detail = getattr(exc, "detail", None) or getattr(exc, "message", None) or "internal error"
        return msg, "AE", str(detail)
    return msg, "AR", f"message type {kind}^{event} is not handled"


def take_order(db: Session, patient: Patient) -> EcgHisOrder | None:
    """The newest open hospital-system order for this patient (an ECG has just arrived without a MED-AI order)."""
    cutoff = utcnow() - timedelta(hours=ORDER_HOURS)
    return db.scalars(
        select(EcgHisOrder)
        .where(
            func.lower(EcgHisOrder.mrn) == patient.mrn.lower(),
            EcgHisOrder.recording_id.is_(None),
            EcgHisOrder.received_at >= cutoff,
        )
        .order_by(EcgHisOrder.received_at.desc())
    ).first()
