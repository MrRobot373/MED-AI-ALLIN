"""ECG intake (M7.3) and analysis: any supported file in, the engine's analysis stored, arrival triage and alerts.

Formats (detected from the content): DICOM waveform, HL7 aECG, GE MUSE XML, Philips XML, SCP-ECG, EDF, CSV, and
printed ECGs as PDF or photo (read back by the digitiser). A 12-lead file becomes a 12-lead ECG, a single lead a
Holter / rhythm recording. The same ECG exported twice (a new file around the same samples) is refused as a duplicate.
"""

from __future__ import annotations

import base64
import hashlib
import json
import re
import zlib
from datetime import datetime
from pathlib import Path

import numpy as np
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core import storage
from app.core.errors import AppError, Conflict, NotFound
from app.core.logging import get_logger
from app.db import hospital_session, utcnow
from app.models import Counter, EcgAlert, EcgRecording, EcgReview, Order, Patient, User
from app.services import audit, departments, hospitals, runtime_config
from app.services import orders as orders_svc
from app.services.ecg import engine as ecg_engine
from app.services.ecg.triage import holter_triage, triage
from app.tenancy import require_hospital

logger = get_logger(__name__)

MAX_BYTES = 300 * 1024 * 1024  # a 48 h Holter EDF fits
FS_VIEW = 250  # the 12-lead waveform kept for viewing and printing
ECG_MODALITIES = ("ecg", "holter")
LEADS = ("I", "II", "III", "AVR", "AVL", "AVF", "V1", "V2", "V3", "V4", "V5", "V6")


# ---------------------------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------------------------


def next_number(db: Session, kind: str) -> str:
    """ECG-2026-00042 / HOL-2026-00007, printed on the report."""
    key = f"{'HOL' if kind == 'holter' else 'ECG'}-{utcnow().year}"
    row = db.get(Counter, (require_hospital(db), key))
    if row is None:
        row = Counter(key=key, value=0)
        db.add(row)
    row.value += 1
    db.flush()
    own = runtime_config.load(db).numbering.order_prefix.strip()
    return f"{own}{key}-{row.value:05d}"


def is_ecg_order(order: Order) -> bool:
    if (order.modality or "") in ECG_MODALITIES:
        return True
    text = (order.test_name or "").lower()
    return bool(re.search(r"\b(ecg|ekg|electrocardiogram|holter)\b", text)) and "echo" not in text


def order_kind(order: Order) -> str:
    return "holter" if order.modality == "holter" or "holter" in (order.test_name or "").lower() else "ecg12"


def open_ecg_orders(db: Session, patient_id: str) -> list[Order]:
    rows = db.scalars(
        select(Order)
        .where(Order.patient_id == patient_id, Order.status.in_(orders_svc.OPEN))
        .order_by(Order.ordered_at)
    )
    return [o for o in rows if is_ecg_order(o)]


def _safe(name: str) -> str:
    return re.sub(r"[^A-Za-z0-9._-]+", "_", Path(name).name)[-80:] or "ecg"


def _signal_digest(parsed) -> str:
    h = hashlib.sha256(f"{parsed.fs:g}".encode())
    for name, v in parsed.leads.items():
        h.update(name.encode() + np.round(np.asarray(v) * 1000).astype("<i4").tobytes())
    return h.hexdigest()


def _kind_of(parsed) -> str:
    have = set(parsed.leads)
    if parsed.layout.startswith("print") or ({"I", "II"} <= have and {"V1", "V2", "V3", "V4", "V5", "V6"} <= have):
        return "ecg12"
    if len(have) == 1:
        return "holter"
    raise AppError(
        f"The file has leads {', '.join(sorted(have))}. A 12-lead ECG needs I, II and V1–V6; a rhythm or Holter "
        "recording needs one lead.",
        status_code=422,
        code="ecg_leads",
    )


def _parse_time(value) -> datetime | None:
    if not value:
        return None
    try:
        d = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    except ValueError:
        return None
    if d.tzinfo is None:  # an ECG cart writes local time
        from app.services import printing

        d = d.replace(tzinfo=printing.local_tz())
    return d


def _tokens(text: str) -> set[str]:
    return {t for t in re.split(r"[^a-z]+", (text or "").lower()) if len(t) > 1}


def identity_warning(patient: Patient, file_patient: dict) -> str | None:
    """The file names another patient: its name shares no word with the patient's, or its ID is another MRN."""
    fid, fname = str(file_patient.get("id") or "").strip(), str(file_patient.get("name") or "").strip()
    if fid and patient.mrn and fid.lower() != patient.mrn.lower() and not fname:
        return f"The ECG file carries patient ID “{fid}”, not this patient's MRN ({patient.mrn})."
    if fname and not (_tokens(fname) & _tokens(patient.full_name)):
        return f"The ECG file names the patient “{fname}”, not {patient.full_name}."
    return None


def _read(parsed_bytes: bytes, fs: float | None, units: str | None, engine):
    from ecg_engine.api import InputError

    try:
        return engine.read_file(parsed_bytes, fs=fs, units=units)
    except InputError as exc:
        raise AppError(
            f"This file could not be read as an ECG: {exc}", status_code=422, code="ecg_unreadable"
        ) from None


def _b64(x: np.ndarray) -> str:
    return base64.b64encode(np.clip(np.round(x * 1000), -32767, 32767).astype("<i2").tobytes()).decode()


def write_blob(path: Path, obj) -> None:
    storage.write(path, zlib.compress(json.dumps(obj, default=float).encode(), 6))


def read_blob(path: str | None) -> dict:
    if not path:
        raise NotFound("The analysis of this recording is not available.")
    return json.loads(zlib.decompress(storage.read(path)))


def detail(rec: EcgRecording) -> dict:
    return read_blob(rec.detail_path)


# ---------------------------------------------------------------------------------------------
# Upload
# ---------------------------------------------------------------------------------------------


def _pick_order(db: Session, patient: Patient, order_id: str | None, kind: str) -> tuple[Order | None, str]:
    if order_id:
        order = db.get(Order, order_id)
        if order is None or order.patient_id != patient.id:
            raise NotFound("Order not found for this patient.")
        if order.status not in orders_svc.ACTIVE:
            raise AppError("This order already has its result, or was cancelled.", status_code=409)
        if db.scalars(select(EcgRecording.id).where(EcgRecording.order_id == order.id)).first():
            raise Conflict("An ECG is already uploaded for this order.")
        return order, "chosen"
    taken = set(db.scalars(select(EcgRecording.order_id).where(EcgRecording.patient_id == patient.id)))
    matching = [o for o in open_ecg_orders(db, patient.id) if o.id not in taken and order_kind(o) == kind]
    return (matching[0], "auto") if len(matching) == 1 else (None, "none")


def find_patient(db: Session, mrn: str | None) -> Patient | None:
    """Exact MRN lookup within the hospital (an ECG cart writes the MRN into the file)."""
    mrn = (mrn or "").strip()
    if not mrn:
        return None
    return db.scalars(select(Patient).where(Patient.mrn == mrn, Patient.status == "active")).first()


def create_recording(
    db: Session,
    user: User | None,
    data: bytes,
    filename: str,
    declared_mime: str | None,
    *,
    patient: Patient | None = None,
    order_id: str | None = None,
    encounter_id: str | None = None,
    location: str | None = None,
    clinical_question: str | None = None,
    fs: float | None = None,
    units: str | None = None,
    source: str = "",
) -> EcgRecording:
    """Store one recording. ``user`` is None for a machine feed; ``source`` then names the feed."""
    if not data:
        raise AppError("Choose the ECG file to upload.")
    if len(data) > MAX_BYTES:
        raise AppError("The file is larger than 300 MB.", status_code=413)
    if fs is not None and not 50 <= fs <= 2000:
        raise AppError("The sampling rate must be between 50 and 2000 Hz.", status_code=422)
    eng = ecg_engine.for_hospital(db)
    parsed = _read(data, fs, units, eng)
    kind = _kind_of(parsed)
    digest = _signal_digest(parsed)
    earlier = db.scalars(select(EcgRecording).where(EcgRecording.signal_sha256 == digest)).first()
    if earlier is not None:
        # The check is on the signal itself, not the file name (Round 1): one recording belongs to one patient.
        if earlier.patient_id and (patient is None or earlier.patient_id != patient.id):
            other = db.get(Patient, earlier.patient_id)
            who = f"{other.full_name} ({other.mrn})" if other else "another patient"
            raise Conflict(
                f"This exact recording is already in the chart of {who} as {earlier.number}. A recording belongs to "
                "one patient: check whose it is. (A different file with the same name is fine.)",
                code="duplicate",
            )
        raise Conflict(f"This ECG was already uploaded as {earlier.number}.", code="duplicate")
    info = parsed.info()
    file_patient = {k: v for k, v in (info.get("patient") or {}).items() if v}
    if patient is None:
        patient = find_patient(db, file_patient.get("id"))
        if patient is None:
            raise AppError(
                "Choose the patient: the file does not carry an MRN registered here.",
                status_code=422,
                code="ecg_patient",
            )

    order, link = _pick_order(db, patient, order_id, kind)
    his = None
    if order is None:
        from app.services.ecg import hl7in

        his = hl7in.take_order(db, patient)
        if his is not None:
            location = location or his.location
            clinical_question = clinical_question or his.reason
    department_id = (order.department_id if order else None) or departments.route_order(
        db, "cardiology", patient.registered_branch_id
    )
    rec = EcgRecording(
        number=next_number(db, kind),
        kind=kind,
        patient_id=patient.id,
        order_id=order.id if order else None,
        encounter_id=encounter_id or (order.encounter_id if order else None),
        department_id=department_id,
        status="processing",
        source_format=str(info.get("format") or "")[:40],
        layout=parsed.layout,
        filename=Path(filename or "ecg").name[:300],
        mime_type=(declared_mime or "application/octet-stream")[:100],
        size_bytes=len(data),
        signal_sha256=digest,
        file_path="",
        recorded_at=_parse_time(info.get("recorded_at")) or utcnow(),
        device=str(info.get("device") or "")[:200],
        location=(location or "").strip()[:120],
        clinical_question=((clinical_question or "").strip() or (order.reason if order else None) or None),
        file_patient=file_patient,
        summary={
            "order_link": link,
            "leads": sorted(parsed.leads),
            "seconds": info.get("seconds"),
            **({"source": source[:80]} if source else {}),
            **(
                {"his_order": {"placer": his.placer_number, "doctor": his.doctor, "sender": his.sender}}
                if his is not None
                else {}
            ),
        },
        duration_s=float(info.get("seconds") or 0) or None,
        uploaded_by=user.id if user else None,
    )
    db.add(rec)
    db.flush()
    if his is not None:
        his.recording_id = rec.id
    folder = hospitals.uploads_root(db) / "ecg" / patient.id
    folder.mkdir(parents=True, exist_ok=True)
    path = folder / f"{rec.id}_{_safe(rec.filename)}"
    storage.write(path, data)
    rec.file_path = str(path)
    db.add(EcgReview(recording_id=rec.id))
    who = identity_warning(patient, file_patient)
    if who:
        rec.summary = {**rec.summary, "identity_warning": who}
        db.add(EcgAlert(recording_id=rec.id, patient_id=patient.id, level="identity", reason=who[:200]))
    if order is not None and order.status in ("ordered", "scheduled"):
        order.status, order.started_at = "in_progress", order.started_at or utcnow()
    db.commit()
    audit.record(
        db,
        user,
        "ecg.upload",
        f"{'Received' if source else 'Uploaded'} {'Holter recording' if kind == 'holter' else '12-lead ECG'} "
        f"{rec.number} ({rec.source_format}){f' from {source}' if source else ''}",
        entity_type="ecg_recording",
        entity_id=rec.id,
        patient_id=patient.id,
        details={"format": rec.source_format, "order_id": rec.order_id, "kind": kind, "source": source or None},
    )
    return rec


# ---------------------------------------------------------------------------------------------
# Analysis
# ---------------------------------------------------------------------------------------------


def _derive(leads: dict, name: str) -> np.ndarray:
    i, ii = leads["I"], leads["II"]
    return {"III": ii - i, "AVR": -(i + ii) / 2, "AVL": i - ii / 2, "AVF": ii - i / 2}[name]


def _store_ecg12(rec: EcgRecording, out: dict, parsed, folder: Path) -> None:
    from ecg_engine.core import dsp
    from ecg_engine.core.ecg12 import measure

    sig = np.stack([parsed.leads[x] if x in parsed.leads else _derive(parsed.leads, x) for x in LEADS]).astype(
        np.float32
    )[:, : int(10 * parsed.fs)]
    view = dsp.resample(dsp.bandpass(sig, parsed.fs, "diagnostic"), parsed.fs, FS_VIEW)
    median = None
    mb = measure.median_beat(sig, parsed.fs) if parsed.layout == "recording" else None
    if mb is not None:
        beat = dsp.resample(mb.beat, parsed.fs, FS_VIEW)
        median = {
            "fs": FS_VIEW,
            "r": int(round(mb.r * FS_VIEW / parsed.fs)),
            "n_beats": mb.n_used,
            "leads": {x: _b64(beat[i]) for i, x in enumerate(LEADS)},
            "r_peaks_s": [round(float(p) / parsed.fs, 3) for p in mb.r_peaks],
            "in_median": [bool(u) for u in mb.used],
            "detection_lead": mb.detect_lead,
        }
    r = out["result"]
    det = {
        "fs": FS_VIEW,
        "leads": {x: _b64(view[i]) for i, x in enumerate(LEADS)},
        "median": median,
        "analysis": {k: out[k] for k in ("engine", "input_notes", "processing_ms", "result")},
    }
    path = folder / f"{rec.id}.detail"
    write_blob(path, det)
    rec.detail_path = str(path)
    statements = [{k: s[k] for k in ("statement", "probability", "confidence")} for s in r["statements"]]
    measurements = {k: v for k, v in r["measurements"].items() if k.endswith(("_ms", "_bpm", "_deg")) or k == "ok"}
    tri = triage(statements, measurements, ecg_engine.STATEMENT_NAMES)
    rec.summary = {
        **rec.summary,
        "statements": statements,
        "measurements": measurements,
        "unusable_leads": [x for x, q in r["lead_quality"].items() if q == "unusable"],
        "noisy_leads": [x for x, q in r["lead_quality"].items() if q == "noisy"],
        "notes": r["notes"] + out["input_notes"],
        "engine": _engine_line(out),
    }
    rec.priority, rec.priority_reason = tri["priority"], tri["reason"][:200]


def _store_holter(rec: EcgRecording, out: dict, parsed, folder: Path) -> None:
    name, sig = next(iter(parsed.leads.items()))
    r = out["result"]
    det = {
        "fs": parsed.fs,
        "n_samples": len(sig),
        "lead": name,
        "analysis": {k: out[k] for k in ("engine", "input_notes", "processing_ms", "result")},
    }
    path = folder / f"{rec.id}.detail"
    write_blob(path, det)
    rec.detail_path = str(path)
    spath = folder / f"{rec.id}.signal"
    storage.write(spath, np.clip(np.round(np.asarray(sig) * 1000), -32767, 32767).astype("<i2").tobytes())
    rec.signal_path = str(spath)
    rec.duration_s = len(sig) / parsed.fs
    tri = holter_triage(r["findings"], r["measurements"])
    rec.summary = {
        **rec.summary,
        "lead": name,
        "fs": parsed.fs,
        "findings": r["findings"],
        "measurements": r["measurements"],
        "notes": out["input_notes"],
        "engine": _engine_line(out),
    }
    rec.priority, rec.priority_reason = tri["priority"], tri["reason"][:200]


def _engine_line(out: dict) -> str:
    e = out["engine"]
    site = e.get("site_config")
    return f"MED-AI ECG engine {e['version']} (models {e['models_version']})" + (
        f", thresholds {site['site_id']} v{site['config_version']}" if site else ""
    )


def analyze(db: Session, rec: EcgRecording) -> EcgRecording:
    """Run the engine on the stored file. Raises AppError when the file cannot be analysed."""
    from ecg_engine.api import InputError

    eng = ecg_engine.for_hospital(db)
    parsed = _read(storage.read(rec.file_path), None, None, eng)
    try:
        out = eng.analyze_parsed(parsed)
    except InputError as exc:
        raise AppError(f"The ECG could not be analysed: {exc}", status_code=422, code="ecg_unreadable") from None
    folder = Path(rec.file_path).parent
    if rec.kind == "ecg12":
        _store_ecg12(rec, out, parsed, folder)
    else:
        _store_holter(rec, out, parsed, folder)
    rec.status, rec.error = "new", None
    raise_alert(db, rec)
    db.commit()
    return rec


def raise_alert(db: Session, rec: EcgRecording) -> EcgAlert | None:
    """A critical (or, if the hospital asks, urgent) result alert. An unreadable tracing is not a result to alert on."""
    levels = runtime_config.load(db).ecg.alert_levels
    if rec.priority not in levels or len(rec.summary.get("unusable_leads") or []) >= 6:
        return None
    alert = EcgAlert(
        recording_id=rec.id,
        patient_id=rec.patient_id,
        level=rec.priority,
        reason=rec.priority_reason or "",
        location=rec.location or "",
    )
    from app.services.ecg import notify

    if notify.wanted(db, alert.level):
        alert.email_status = "pending"
    db.add(alert)
    return alert


def analyze_in_background(recording_id: str, hospital_id: str) -> None:
    db = hospital_session(hospital_id)
    try:
        rec = db.get(EcgRecording, recording_id)
        if rec is None:
            return
        try:
            analyze(db, rec)
            audit.record(
                db,
                None,
                "ecg.analyze",
                f"Analysed {rec.number}: {rec.priority_reason}",
                entity_type="ecg_recording",
                entity_id=rec.id,
                patient_id=rec.patient_id,
                details={"priority": rec.priority},
            )
        except AppError as exc:
            db.rollback()
            rec = db.get(EcgRecording, recording_id)
            rec.status, rec.error = "failed", exc.message
            db.commit()
        except Exception as exc:
            logger.warning("ECG analysis failed for %s", recording_id, exc_info=True)
            db.rollback()
            rec = db.get(EcgRecording, recording_id)
            if rec is not None:
                rec.status, rec.error = "failed", (str(exc)[:500] or exc.__class__.__name__)
                db.commit()
    finally:
        db.close()


def delete_files(rec: EcgRecording) -> None:
    for p in (rec.file_path, rec.detail_path, rec.signal_path):
        if p:
            storage.delete(p)
