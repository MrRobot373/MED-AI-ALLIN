"""Live Assist (M7b): advisory review flags from bedside-monitor ECG streams (OT / ICU / ER / ward).

A monitor gateway posts each bed's ECG (and, if it has them, the monitor's own SpO2 / blood pressure) to
``POST /api/ecg/live/ingest`` with the bed's device key. Every few seconds the last minute of each bed is analysed
with the same engine as recorded ECGs (signal quality, beats, rhythm). Flags are advisory and never replace, delay
or silence the monitor's alarms:

    possible AF        two consecutive 30 s rhythm windows called atrial fibrillation (high probability)
    ventricular run    three or more ventricular beats in a row
    pause              no beat for 3 s or more
    slow / fast rate   heart rate < 40 or > 150 bpm

While the signal is unusable or noisy (diathermy, movement, lead off) analysis pauses and says so instead of
flagging. Silent mode (per bed, or for the whole hospital, on by default) records every flag but shows it only to
the people who manage Live Assist: the silent-mode study a hospital runs before flags are shown to clinicians.

The last five minutes of each bed are kept in memory only (nothing of the stream is stored); flags are stored and
audit-logged. Beds and their device keys belong to one hospital; a key reaches only its own bed.
"""

from __future__ import annotations

import hashlib
import secrets
import threading
import time
from collections import deque

import numpy as np
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.errors import AppError, NotFound
from app.core.logging import get_logger
from app.db import hospital_session, utcnow
from app.models import EcgLiveBed, EcgLiveFlag, Hospital, Patient, User
from app.models.ecg import LIVE_UNITS
from app.services import audit, entitlements, runtime_config
from app.tenancy import unscoped

logger = get_logger("ecg.live")
BUFFER_S = 300  # each bed keeps the last 5 minutes
WINDOW_S = 60  # analysed over the last minute
TICK_S = 5
OFFLINE_S = 10  # no data for this long: the bed shows "stream lost", nothing else
RULES = {"pause_s": 3.0, "slow_bpm": 40, "fast_bpm": 150, "run_beats": 3, "af_windows": 2, "af_prob": 0.8}
FLAG_KINDS = ("af", "vrun", "pause", "slow", "fast")


def token_hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


class Stream:
    """One bed's recent signal and what the analysis last said (memory only)."""

    def __init__(self, bed_id: str, hospital_id: str):
        self.bed_id, self.hospital_id = bed_id, hospital_id
        self.fs: float | None = None
        self.samples: deque = deque()
        self.t_end = 0.0  # stream time (s) of the newest sample
        self.received_at = 0.0  # wall clock of the last post
        self.vitals: dict = {}
        self.state: dict = {"status": "waiting", "hr": None, "rhythm": None, "quality": None, "reason": None}
        self.analysed_to = 0.0
        self.lock = threading.Lock()

    def add(self, fs: float, samples: list[float], vitals: dict | None) -> None:
        with self.lock:
            if self.fs and abs(self.fs - fs) > 1e-6:
                self.samples.clear()
            self.fs = fs
            self.samples.extend(float(v) for v in samples)
            self.t_end += len(samples) / fs
            excess = len(self.samples) - int(BUFFER_S * fs)
            for _ in range(max(0, excess)):
                self.samples.popleft()
            self.received_at = time.time()
            if vitals:
                self.vitals = {
                    k: vitals[k]
                    for k in ("spo2", "abp_sys", "abp_dia", "hr_monitor")
                    if isinstance(vitals.get(k), int | float)
                }

    def window(self, seconds: float) -> tuple[np.ndarray, float]:
        with self.lock:
            fs = self.fs or 1
            n = int(min(len(self.samples), seconds * fs))
            x = np.fromiter((self.samples[i] for i in range(len(self.samples) - n, len(self.samples))), np.float32, n)
            return x, self.t_end - n / fs

    @property
    def offline(self) -> bool:
        return self.fs is None or time.time() - self.received_at > OFFLINE_S


_streams: dict[str, Stream] = {}
_lock = threading.Lock()


def _stream(bed: EcgLiveBed) -> Stream:
    with _lock:
        s = _streams.get(bed.id)
        if s is None:
            s = _streams[bed.id] = Stream(bed.id, bed.hospital_id)
        return s


def reset() -> None:
    with _lock:
        _streams.clear()


# ---------------------------------------------------------------------------------------------
# Beds (managed in Settings → ECG → Live Assist)
# ---------------------------------------------------------------------------------------------


def _new_token() -> str:
    return "lv_" + secrets.token_urlsafe(24)


def add_bed(db: Session, user: User, bed: str, unit: str, label: str = "", patient_id: str | None = None,
            silent: bool | None = None) -> tuple[EcgLiveBed, str]:  # fmt: skip
    bed = bed.strip().upper()
    if not bed or len(bed) > 20 or unit not in LIVE_UNITS:
        raise AppError("A bed needs an ID (up to 20 characters) and a unit: OT, ICU, ER or WARD.", status_code=422)
    if db.scalars(select(EcgLiveBed).where(EcgLiveBed.bed == bed)).first():
        raise AppError(f"Bed {bed} already exists.", status_code=409)
    _check_patient(db, patient_id)
    token = _new_token()
    row = EcgLiveBed(bed=bed, unit=unit, label=label.strip()[:60], patient_id=patient_id or None, silent=silent,
                     token_sha256=token_hash(token), created_by=user.id)  # fmt: skip
    db.add(row)
    db.commit()
    audit.record(db, user, "ecg.live_bed", f"Added Live Assist bed {bed} ({unit})", entity_type="ecg_live_bed",
                 entity_id=row.id)  # fmt: skip
    return row, token


def _check_patient(db: Session, patient_id: str | None) -> None:
    if patient_id and db.get(Patient, patient_id) is None:
        raise NotFound("Patient not found")


def update_bed(db: Session, user: User, bed_id: str, patch: dict) -> EcgLiveBed:
    row = get_bed(db, bed_id)
    if "unit" in patch and patch["unit"] not in LIVE_UNITS:
        raise AppError("The unit must be OT, ICU, ER or WARD.", status_code=422)
    if "patient_id" in patch:
        _check_patient(db, patch["patient_id"])
    for k in ("unit", "label", "patient_id", "silent"):
        if k in patch:
            setattr(row, k, (patch[k] or "")[:60] if k == "label" else patch[k])
    db.commit()
    audit.record(db, user, "ecg.live_bed", f"Changed Live Assist bed {row.bed}", entity_type="ecg_live_bed",
                 entity_id=row.id, details={"fields": sorted(patch)})  # fmt: skip
    return row


def new_key(db: Session, user: User, bed_id: str) -> str:
    row = get_bed(db, bed_id)
    token = _new_token()
    row.token_sha256 = token_hash(token)
    db.commit()
    audit.record(db, user, "ecg.live_bed", f"New device key for Live Assist bed {row.bed} (the old one stops)",
                 entity_type="ecg_live_bed", entity_id=row.id)  # fmt: skip
    return token


def remove_bed(db: Session, user: User, bed_id: str) -> None:
    row = get_bed(db, bed_id)
    db.delete(row)
    db.commit()
    with _lock:
        _streams.pop(bed_id, None)
    audit.record(db, user, "ecg.live_bed", f"Removed Live Assist bed {row.bed}", entity_type="ecg_live_bed",
                 entity_id=bed_id)  # fmt: skip


def get_bed(db: Session, bed_id: str) -> EcgLiveBed:
    row = db.get(EcgLiveBed, bed_id)
    if row is None:
        raise NotFound("Bed not found")
    return row


def site_silent(db: Session) -> bool:
    return runtime_config.load(db).ecg.live_silent


def is_silent(db: Session, bed: EcgLiveBed) -> bool:
    return site_silent(db) if bed.silent is None else bool(bed.silent)


# ---------------------------------------------------------------------------------------------
# Ingest (from the monitor gateway, with the bed's device key)
# ---------------------------------------------------------------------------------------------


def ingest(db: Session, token: str, payload: dict) -> dict:
    """``db`` is an unbound session: the key says which hospital and bed."""
    if not token:
        raise AppError("Send the bed's device key in X-Device-Token.", status_code=401)
    with unscoped(db):
        bed = db.scalars(select(EcgLiveBed).where(EcgLiveBed.token_sha256 == token_hash(token))).first()
        hospital = db.get(Hospital, bed.hospital_id) if bed is not None else None
    if bed is None:
        raise AppError("Unknown device key.", status_code=401)
    if hospital is None or hospital.status != "active":
        raise AppError("Access for this hospital is suspended.", status_code=403)
    if "ecg_live" not in entitlements.hospital_modules(db, bed.hospital_id):
        raise AppError("Live Assist is not turned on for this hospital.", status_code=403, code="module_disabled")
    try:
        fs = float(payload["fs"])
        samples = payload["samples"]
    except (KeyError, TypeError, ValueError):
        raise AppError("The body needs fs (Hz) and samples (mV).", status_code=422) from None
    if not 100 <= fs <= 1000 or not isinstance(samples, list) or not samples or len(samples) > 60 * fs:
        raise AppError("fs must be 100-1000 Hz and samples 1 to 60 s of values.", status_code=422)
    units = str(payload.get("units", "mV")).lower()
    scale = 1 / 1000 if units in ("uv", "µv") else 1.0
    limit = 20 / scale
    if not all(isinstance(v, int | float) and not isinstance(v, bool) and abs(v) < limit for v in samples):
        raise AppError("Samples must be numbers in mV (or µV with units).", status_code=422)
    s = _stream(bed)
    s.add(fs, [v * scale for v in samples], payload.get("vitals") if isinstance(payload.get("vitals"), dict) else None)
    return {"bed": bed.bed, "buffered_s": round(len(s.samples) / fs, 1)}


# ---------------------------------------------------------------------------------------------
# Analysis
# ---------------------------------------------------------------------------------------------


def _analyse_signal(x: np.ndarray, fs: float) -> dict:
    from app.services.ecg import engine as ecg_engine
    from ecg_engine.core import pipeline

    return pipeline.analyze(x, fs, ecg_engine.base()._m.single)


def analyse(stream: Stream, force: bool = False) -> list[tuple[str, str, float]]:
    """Update the stream's state; returns the findings of this pass (kind, text, stream time)."""
    st = stream.state
    if stream.fs is None:
        return []
    if stream.offline:
        st.update(status="offline", hr=None, rhythm=None)
        return []
    if not force and stream.t_end - stream.analysed_to < TICK_S * 0.8 and st["status"] != "waiting":
        return []
    x, t0 = stream.window(WINDOW_S)
    if len(x) < 15 * stream.fs:
        st.update(status="starting")
        return []
    res = _analyse_signal(x, stream.fs)
    stream.analysed_to = stream.t_end
    q = [s["quality"] for s in res["quality_segments"][-4:]]  # the last 10 s
    if q.count("unusable") >= 2 or (res["findings"] and str(res["findings"][0]).startswith("Not analysable")):
        st.update(status="paused", quality="unusable", hr=None, rhythm=None,
                  reason="Signal unusable (diathermy, movement or lead off): analysis paused.")  # fmt: skip
        return []
    if q.count("noisy") >= 3:
        st.update(
            status="paused", quality="noisy", hr=None, rhythm=None, reason="Signal noisy: analysis paused, no flags."
        )
        return []
    beats = res["beats"]
    times = np.array([b["time_s"] for b in beats])
    cls = [b["class"] for b in beats]
    recent = times > times[-1] - 15 if len(times) else np.zeros(0, bool)
    hr = float(60 / np.median(np.diff(times[recent]))) if recent.sum() >= 3 else None
    rhythm = res["rhythm_segments"][-1]["rhythm"] if res["rhythm_segments"] else None
    st.update(
        status="analysing", quality="good" if not q.count("noisy") else "noisy", hr=hr, rhythm=rhythm, reason=None
    )
    return _findings(res, times, cls, hr, t0)


def _findings(
    res: dict, times: np.ndarray, cls: list[str], hr: float | None, t0: float
) -> list[tuple[str, str, float]]:
    found = []
    rs = res["rhythm_segments"]
    af = [s for s in rs if s["rhythm"] == "A" and s.get("probability", 0) >= RULES["af_prob"]]
    n_af = RULES["af_windows"]
    if len(af) >= n_af and len(rs) >= n_af and all(s["rhythm"] == "A" for s in rs[-n_af:]):
        found.append(("af", "Possible atrial fibrillation", t0 + af[0]["start_s"]))
    run = 0
    for i, c in enumerate(cls):
        run = run + 1 if c == "V" else 0
        if run == RULES["run_beats"]:
            found.append(("vrun", f"Ventricular run ({run}+ beats)", t0 + float(times[i])))
    if len(times) > 1:
        gaps = np.diff(times)
        k = int(np.argmax(gaps))
        if gaps[k] >= RULES["pause_s"]:
            found.append(("pause", f"Pause {gaps[k]:.1f} s", t0 + float(times[k])))
    if hr is not None and hr < RULES["slow_bpm"]:
        found.append(("slow", f"Slow rate {hr:.0f} bpm", t0 + float(times[-1])))
    if hr is not None and hr > RULES["fast_bpm"]:
        found.append(("fast", f"Fast rate {hr:.0f} bpm", t0 + float(times[-1])))
    return found


def record_flags(db: Session, bed: EcgLiveBed, found: list[tuple[str, str, float]]) -> list[EcgLiveFlag]:
    """Store new flags; the same ongoing finding (unacknowledged, within two minutes) extends one flag."""
    new = []
    for kind, text, at in found:
        open_same = db.scalars(
            select(EcgLiveFlag).where(
                EcgLiveFlag.bed_id == bed.id,
                EcgLiveFlag.kind == kind,
                EcgLiveFlag.acknowledged_at.is_(None),
                EcgLiveFlag.last_seen_stream_s > at - 120,
            )
        ).first()
        if open_same is not None:
            open_same.last_seen_stream_s = max(open_same.last_seen_stream_s, at)
            open_same.last_seen_at = utcnow()
            continue
        silent = is_silent(db, bed)
        flag = EcgLiveFlag(bed_id=bed.id, patient_id=bed.patient_id, kind=kind, text=text, silent=silent,
                           stream_s=round(at, 1), last_seen_stream_s=at)  # fmt: skip
        db.add(flag)
        new.append(flag)
    db.commit()
    for f in new:
        audit.record(db, None, "ecg.live_flag", f"Advisory flag{' (silent mode)' if f.silent else ''} at {bed.bed}: "
                     f"{f.text}", entity_type="ecg_live_bed", entity_id=bed.id, patient_id=bed.patient_id)  # fmt: skip
    return new


def tick() -> int:
    """Analyse every bed with a live stream. Returns the number of new flags."""
    with _lock:
        streams = list(_streams.values())
    raised = 0
    for s in streams:
        try:
            found = analyse(s)
        except Exception:
            logger.warning("Live analysis failed for bed %s", s.bed_id, exc_info=True)
            continue
        if not found:
            continue
        db = hospital_session(s.hospital_id)
        try:
            bed = db.get(EcgLiveBed, s.bed_id)
            if bed is not None:
                raised += len(record_flags(db, bed, found))
        finally:
            db.close()
    return raised


# ---------------------------------------------------------------------------------------------
# What the board shows
# ---------------------------------------------------------------------------------------------


def flag_out(f: EcgLiveFlag, names: dict[str, str]) -> dict:
    return {
        "id": f.id, "kind": f.kind, "text": f.text, "silent": f.silent, "raised_at": f.raised_at,
        "last_seen_at": f.last_seen_at, "acknowledged_at": f.acknowledged_at,
        "acknowledged_by": names.get(f.acknowledged_by or ""),
    }  # fmt: skip


def board(db: Session, user: User) -> dict:
    manage = user.can("ecg.live.manage")
    beds = db.scalars(select(EcgLiveBed).order_by(EcgLiveBed.unit, EcgLiveBed.bed)).all()
    flags = db.scalars(select(EcgLiveFlag).where(EcgLiveFlag.acknowledged_at.is_(None))).all()
    pats = {
        p.id: p for p in db.scalars(select(Patient).where(Patient.id.in_({b.patient_id for b in beds if b.patient_id})))
    }
    out = []
    for b in beds:
        s = _streams.get(b.id)
        offline = s is None or s.offline
        silent = is_silent(db, b)
        own = [flag_out(f, {}) for f in flags if f.bed_id == b.id and (manage or not f.silent)]
        p = pats.get(b.patient_id or "")
        status = "waiting" if s is None or s.fs is None else ("offline" if offline else s.state["status"])
        out.append({
            "id": b.id, "bed": b.bed, "unit": b.unit, "label": b.label, "silent": silent, "bed_silent": b.silent,
            "patient": {"id": p.id, "name": p.full_name, "mrn": p.mrn} if p else None,
            "status": status,
            "offline_for_s": round(time.time() - s.received_at) if s is not None and s.fs and offline else None,
            "hr": None if offline else s.state.get("hr"),
            "rhythm": None if offline else s.state.get("rhythm"),
            "quality": None if offline else s.state.get("quality"),
            "reason": None if offline else s.state.get("reason"),
            "vitals": {} if offline else dict(s.vitals),
            "flags": own,
        })  # fmt: skip
    return {"silent_site": site_silent(db), "beds": out, "rules": RULES, "can_manage": manage}


def trace(db: Session, bed_id: str, seconds: float = 10) -> dict:
    get_bed(db, bed_id)
    s = _streams.get(bed_id)
    if s is None or s.offline:
        return {"bed_id": bed_id, "fs": 0, "samples": []}
    x, _ = s.window(min(max(seconds, 2), 30))
    step = max(1, int(round(s.fs / 125)))  # 125 Hz is plenty for a strip on screen
    return {"bed_id": bed_id, "fs": s.fs / step, "samples": [round(float(v), 3) for v in x[::step]]}


def acknowledge(db: Session, user: User, flag_id: str) -> EcgLiveFlag:
    f = db.get(EcgLiveFlag, flag_id)
    if f is None or (f.silent and not user.can("ecg.live.manage")):
        raise NotFound("Flag not found")
    if f.acknowledged_at is None:
        f.acknowledged_at, f.acknowledged_by = utcnow(), user.id
        db.commit()
        bed = db.get(EcgLiveBed, f.bed_id)
        audit.record(db, user, "ecg.live_ack", f"Reviewed advisory flag at {bed.bed if bed else '-'}: {f.text}",
                     entity_type="ecg_live_bed", entity_id=f.bed_id, patient_id=f.patient_id)  # fmt: skip
    return f


def history(db: Session, user: User, limit: int = 100) -> list[dict]:
    stmt = select(EcgLiveFlag).order_by(EcgLiveFlag.raised_at.desc()).limit(limit)
    if not user.can("ecg.live.manage"):
        stmt = stmt.where(EcgLiveFlag.silent.is_(False))
    rows = db.scalars(stmt).all()
    beds = {b.id: b.bed for b in db.scalars(select(EcgLiveBed))}
    names = {
        u.id: u.full_name
        for u in db.scalars(select(User).where(User.id.in_({r.acknowledged_by for r in rows if r.acknowledged_by})))
    }
    return [{**flag_out(r, names), "bed": beds.get(r.bed_id, "-")} for r in rows]
