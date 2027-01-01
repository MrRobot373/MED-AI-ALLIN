"""The cardiologist's reading (M7.4, rules ported from Cardiotic AI): a decision on every AI statement, statements
added, measurements corrected, a note; send for reading or ask for a repeat; sign with the password re-entered;
amend after signing with a reason. Every saved state is kept, so an amendment shows exactly what changed."""

from __future__ import annotations

import math

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.errors import AppError, Conflict
from app.db import utcnow
from app.models import EcgAlert, EcgBeatLabel, EcgRecording, EcgReview, EcgReviewVersion, User
from app.services import audit, runtime_config
from app.services import orders as orders_svc
from app.services.ecg import engine as ecg_engine
from app.services.ecg import intake
from app.services.signing import reauthenticate

EDITABLE = ("decisions", "added", "edits", "note")
MEASURE_KEYS = (
    "heart_rate_bpm",
    "pr_ms",
    "qrs_ms",
    "qt_ms",
    "qtc_bazett_ms",
    "p_axis_deg",
    "qrs_axis_deg",
    "t_axis_deg",
)
BEAT_CLASSES = ("N", "S", "V", "F")


# ---------------------------------------------------------------------------------------------
# Who may do what
# ---------------------------------------------------------------------------------------------


def _in_department(db: Session, user: User, rec: EcgRecording) -> bool:
    if rec.department_id is None or user.can("admin.manage"):
        return True
    return orders_svc.member_of(db, user, rec.department_id)


def may_review(db: Session, user: User, rec: EcgRecording) -> bool:
    return user.can("ecg.review") and _in_department(db, user, rec)


def may_sign(db: Session, user: User, rec: EcgRecording) -> bool:
    return user.can("ecg.sign") and _in_department(db, user, rec)


def may_send(db: Session, user: User, rec: EcgRecording) -> bool:
    """Technicians send an ECG for reading or ask for a repeat; the decisions are the cardiologist's."""
    return may_review(db, user, rec) or (user.can("ecg.upload") and _in_department(db, user, rec))


def require(ok: bool, message: str) -> None:
    if not ok:
        raise AppError(message, status_code=403)


# ---------------------------------------------------------------------------------------------
# Reading
# ---------------------------------------------------------------------------------------------


def review_of(db: Session, rec: EcgRecording) -> EcgReview:
    rv = rec.review
    if rv is None:
        rv = EcgReview(recording_id=rec.id)
        db.add(rv)
        db.flush()
    return rv


def review_out(rv: EcgReview) -> dict:
    return {
        "version": rv.version,
        "decisions": rv.decisions or {},
        "added": rv.added or [],
        "edits": rv.edits or {},
        "note": rv.note or "",
        "amend_reason": rv.amend_reason,
    }


def ai_statements(rec: EcgRecording) -> list[str]:
    return [s["statement"] for s in rec.summary.get("statements") or [] if not s["statement"].startswith("SUPER_")]


def final_statements(rec: EcgRecording, rv: EcgReview) -> list[str]:
    ai = ai_statements(rec)
    decisions = rv.decisions or {}
    return [s for s in ai if decisions.get(s) != "rejected"] + [s for s in rv.added or [] if s not in ai]


def final_measurements(rec: EcgRecording, rv: EcgReview) -> dict:
    m = dict(rec.summary.get("measurements") or {})
    for k, v in (rv.edits or {}).items():
        m[k] = v
    if "qt_ms" in (rv.edits or {}) and m.get("qt_ms") and m.get("rr_ms"):
        m["qtc_bazett_ms"] = m["qt_ms"] / math.sqrt(m["rr_ms"] / 1000)
    return m


def _check(patch: dict) -> dict:
    unknown = set(patch) - set(EDITABLE)
    if unknown:
        raise AppError(f"Unknown review fields: {', '.join(sorted(unknown))}.", status_code=422)
    if "decisions" in patch:
        d = patch["decisions"]
        if not isinstance(d, dict) or any(v not in ("accepted", "rejected") for v in d.values()):
            raise AppError("Each decision is 'accepted' or 'rejected'.", status_code=422)
    if "added" in patch:
        a = patch["added"]
        if not isinstance(a, list) or any(x not in ecg_engine.STATEMENT_NAMES for x in a):
            raise AppError("Added findings must be ECG statement codes.", status_code=422)
        patch["added"] = list(dict.fromkeys(a))
    if "edits" in patch:
        e = patch["edits"]
        if not isinstance(e, dict) or any(
            not (isinstance(k, str) and (k in MEASURE_KEYS or k.startswith("cal."))) for k in e
        ):
            raise AppError("Only the ECG measurements can be corrected.", status_code=422)
        if any(v is not None and not (isinstance(v, int | float) and -1000 <= v <= 5000) for v in e.values()):
            raise AppError("A corrected measurement must be a number.", status_code=422)
    if "note" in patch and (not isinstance(patch["note"], str) or len(patch["note"]) > 4000):
        raise AppError("The comment is at most 4000 characters.", status_code=422)
    return patch


def _snapshot(db: Session, rec: EcgRecording, rv: EcgReview, user: User, action: str) -> EcgReviewVersion:
    row = EcgReviewVersion(
        recording_id=rec.id,
        version=rv.version,
        action=action,
        snapshot={**review_out(rv), "status": rec.status, "signed_by": rec.signed_by},
        user_id=user.id,
    )
    db.add(row)
    db.flush()
    return row


def _check_version(rv: EcgReview, version: int | None) -> None:
    if version is not None and version != rv.version:
        raise Conflict("This ECG was changed by someone else. Reload it.", code="stale")


def save(db: Session, user: User, rec: EcgRecording, patch: dict, version: int | None = None) -> EcgReview:
    require(may_review(db, user, rec), "Only the cardiology team of this department can review this ECG.")
    if rec.status == "signed":
        raise Conflict("This report is signed. Amend it to change it.", code="signed")
    if rec.status in ("processing", "failed"):
        raise Conflict("This recording has no analysis to review yet.")
    patch = _check(dict(patch))
    rv = review_of(db, rec)
    _check_version(rv, version)
    for k, v in patch.items():
        setattr(rv, k, v)
    rv.version += 1
    rv.updated_by = user.id
    if rec.status == "new":
        rec.status = "in_review"
    _snapshot(db, rec, rv, user, "Saved")
    db.commit()
    audit.record(
        db, user, "ecg.review", f"Updated the review of {rec.number}", entity_type="ecg_recording",
        entity_id=rec.id, patient_id=rec.patient_id, details={"fields": sorted(patch)},
    )  # fmt: skip
    return rv


def set_status(db: Session, user: User, rec: EcgRecording, status: str, note: str | None = None) -> None:
    """Send for reading (in_review), ask for the ECG to be taken again (repeat), or put back (new)."""
    require(may_send(db, user, rec), "You cannot change this ECG's state.")
    if status not in ("new", "in_review", "repeat"):
        raise AppError("The state is new, in_review or repeat.", status_code=422)
    if rec.status in ("signed", "processing", "failed"):
        raise Conflict("This ECG's state cannot be changed now.")
    rv = review_of(db, rec)
    if note is not None:
        _check({"note": note})
        rv.note = note
    rec.status = status
    rv.version += 1
    label = {"new": "Put back", "in_review": "Sent for reading", "repeat": "Repeat requested"}[status]
    _snapshot(db, rec, rv, user, label)
    db.commit()
    audit.record(
        db, user, "ecg.status", f"{label}: {rec.number}", entity_type="ecg_recording", entity_id=rec.id,
        patient_id=rec.patient_id,
    )  # fmt: skip


def _ready_to_sign(db: Session, rec: EcgRecording, rv: EcgReview) -> None:
    if rec.status in ("processing", "failed"):
        raise Conflict("This recording has no analysis to sign.")
    if rec.kind == "ecg12" and runtime_config.load(db).ecg.decide_every_statement:
        undecided = [s for s in ai_statements(rec) if s not in (rv.decisions or {})]
        if undecided:
            names = ", ".join(ecg_engine.statement_name(s) for s in undecided[:5])
            raise Conflict(
                f"Accept or reject every AI finding before signing ({len(undecided)} left: {names}).",
                code="undecided",
            )


def _close_alerts(db: Session, user: User, rec: EcgRecording) -> None:
    """Signing means the cardiologist has read it: its open alerts are acknowledged with the signature."""
    for a in db.scalars(select(EcgAlert).where(EcgAlert.recording_id == rec.id, EcgAlert.acknowledged_at.is_(None))):
        a.acknowledged_at, a.acknowledged_by = utcnow(), user.id


def sign(
    db: Session, user: User, rec: EcgRecording, *, password: str | None, code: str | None, note: str | None = None,
    version: int | None = None,
):  # fmt: skip
    from app.services.ecg import report

    require(may_sign(db, user, rec), "Only a cardiologist of this department can sign this ECG.")
    if rec.status == "signed":
        raise Conflict("This report is already signed.")
    rv = review_of(db, rec)
    _check_version(rv, version)
    if note is not None:
        _check({"note": note})
        rv.note = note
    _ready_to_sign(db, rec, rv)
    reauthenticate(user, password, code)
    rec.status, rec.signed_by, rec.signed_at = "signed", user.id, utcnow()
    rv.version += 1
    rv.amend_reason = None
    _close_alerts(db, user, rec)
    snap = _snapshot(db, rec, rv, user, "Signed")
    doc = report.publish(db, user, rec, rv, snap.id)
    db.flush()
    snap.document_id = doc.id
    db.commit()
    audit.record(
        db, user, "ecg.sign", f"Signed {'Holter' if rec.kind == 'holter' else 'ECG'} report {rec.number}",
        entity_type="ecg_recording", entity_id=rec.id, patient_id=rec.patient_id,
        details={"document_id": doc.id, "mfa": bool(user.mfa_enabled)},
    )  # fmt: skip
    return doc


def amend(
    db: Session, user: User, rec: EcgRecording, patch: dict, *, reason: str, password: str | None, code: str | None,
):  # fmt: skip
    """A change after signing: the corrected report is signed again; the earlier report stays, marked replaced."""
    from app.models import Document
    from app.services.ecg import report

    require(may_sign(db, user, rec), "Only a cardiologist of this department can amend this report.")
    if rec.status != "signed":
        raise Conflict("Only a signed report can be amended.")
    reason = (reason or "").strip()
    if len(reason) < 5:
        raise AppError("Say why the report is amended.", status_code=422)
    patch = _check(dict(patch))
    rv = review_of(db, rec)
    for k, v in patch.items():
        setattr(rv, k, v)
    _ready_to_sign(db, rec, rv)
    reauthenticate(user, password, code)
    old = db.get(Document, rec.result_document_id) if rec.result_document_id else None
    rv.amend_reason = reason[:2000]
    rv.version += 1
    rv.updated_by = user.id
    rec.signed_by, rec.signed_at = user.id, utcnow()
    snap = _snapshot(db, rec, rv, user, "Amended and signed")
    doc = report.publish(db, user, rec, rv, snap.id)
    db.flush()
    snap.document_id = doc.id
    if old is not None:
        old.is_active, old.superseded_by = False, doc.id
    db.commit()
    audit.record(
        db, user, "ecg.amend", f"Amended {rec.number}: {reason[:120]}", entity_type="ecg_recording",
        entity_id=rec.id, patient_id=rec.patient_id, details={"document_id": doc.id, "replaces": old.id if old else None},
    )  # fmt: skip
    return doc


# ---------------------------------------------------------------------------------------------
# History
# ---------------------------------------------------------------------------------------------


def _diff(a: dict | None, b: dict) -> list[str]:
    name = ecg_engine.statement_name
    if a is None:
        return ["first saved state"]
    out = []
    if a.get("status") != b.get("status"):
        out.append(f"state {a.get('status')} → {b.get('status')}")
    da, db_ = a.get("decisions") or {}, b.get("decisions") or {}
    for k in sorted(set(da) | set(db_)):
        if da.get(k) != db_.get(k):
            out.append(f"{name(k)}: {da.get(k) or 'undecided'} → {db_.get(k) or 'undecided'}")
    aa, ba = set(a.get("added") or []), set(b.get("added") or [])
    out += [f"added finding {name(k)}" for k in sorted(ba - aa)]
    out += [f"removed finding {name(k)}" for k in sorted(aa - ba)]
    ea, eb = a.get("edits") or {}, b.get("edits") or {}
    for k in sorted(set(ea) | set(eb)):
        if ea.get(k) != eb.get(k):
            out.append(f"measurement {k}: {ea.get(k)} → {eb.get(k)}")
    if (a.get("note") or "") != (b.get("note") or ""):
        out.append("comment changed")
    if b.get("amend_reason") and b.get("amend_reason") != a.get("amend_reason"):
        out.append(f"amended: {b['amend_reason']}")
    return out


def history(db: Session, rec: EcgRecording) -> list[dict]:
    rows = db.scalars(
        select(EcgReviewVersion).where(EcgReviewVersion.recording_id == rec.id).order_by(EcgReviewVersion.created_at)
    ).all()
    names = {u.id: u.full_name for u in db.scalars(select(User).where(User.id.in_({r.user_id for r in rows})))}
    out, prev = [], None
    for r in rows:
        out.append(
            {
                "version": r.version,
                "at": r.created_at,
                "user": names.get(r.user_id),
                "action": r.action,
                "changes": _diff(prev, r.snapshot),
                "document_id": r.document_id,
            }
        )
        prev = r.snapshot
    return out


# ---------------------------------------------------------------------------------------------
# Holter beats (M7.6)
# ---------------------------------------------------------------------------------------------


def relabels(db: Session, rec: EcgRecording) -> dict[float, str]:
    rows = db.scalars(select(EcgBeatLabel).where(EcgBeatLabel.recording_id == rec.id))
    return {round(r.beat_time, 3): r.label for r in rows}


def beat_counts(det: dict, labels: dict[float, str]) -> dict:
    out = {k: 0 for k in BEAT_CLASSES}
    changed = 0
    for b in det["analysis"]["result"]["beats"]:
        lab = labels.get(round(float(b["time_s"]), 3), b["class"])
        out[lab if lab in out else "N"] += 1
        changed += lab != b["class"]
    out["total"] = sum(out[k] for k in BEAT_CLASSES)
    out["changed"] = changed
    return out


_COUNT_LINES = {
    "V": "Premature ventricular complexes",
    "S": "Supraventricular ectopic beats",
    "F": "Fusion beats",
}


def _beats(n: int) -> str:
    return f"{n} beat" if n == 1 else f"{n} beats"


def holter_findings(findings: list[str], counts: dict) -> list[str]:
    """The engine's findings with its beat counts brought up to date after the cardiologist relabelled beats
    (Round 1, BUG-007: the Findings still said 24 after one V beat became N)."""
    out, seen = [], set()
    for f in findings:
        key = next((k for k, name in _COUNT_LINES.items() if f.lower().startswith(name.lower() + ":")), None)
        if key is None:
            out.append(f)
            continue
        seen.add(key)
        if counts.get(key):
            out.append(f"{_COUNT_LINES[key]}: {_beats(counts[key])}")
    for key, name in _COUNT_LINES.items():  # a beat class that appeared only through relabelling
        if key not in seen and counts.get(key):
            out.append(f"{name}: {_beats(counts[key])}")
    return out


def relabel_beat(db: Session, user: User, rec: EcgRecording, time_s: float, label: str | None) -> dict:
    require(may_review(db, user, rec), "Only the cardiology team of this department can relabel beats.")
    if rec.kind != "holter":
        raise AppError("Beats are relabelled on Holter recordings.", status_code=422)
    if rec.status == "signed":
        raise Conflict("This report is signed. Amend it to change it.", code="signed")
    if label is not None and label not in BEAT_CLASSES:
        raise AppError("A beat is N, S, V or F.", status_code=422)
    det = intake.detail(rec)
    t = round(float(time_s), 3)
    beats = {round(float(b["time_s"]), 3): b["class"] for b in det["analysis"]["result"]["beats"]}
    if t not in beats:
        raise AppError(f"There is no beat at {t} s in this recording.", status_code=422)
    row = db.scalars(
        select(EcgBeatLabel).where(EcgBeatLabel.recording_id == rec.id, EcgBeatLabel.beat_time == t)
    ).first()
    if label is None or label == beats[t]:
        if row is not None:
            db.delete(row)
    elif row is None:
        db.add(EcgBeatLabel(recording_id=rec.id, beat_time=t, label=label, user_id=user.id))
    else:
        row.label, row.user_id = label, user.id
    rv = review_of(db, rec)
    rv.version += 1
    if rec.status == "new":
        rec.status = "in_review"
    db.flush()
    counts = beat_counts(det, relabels(db, rec))
    summary = dict(rec.summary or {})
    original = summary.get("engine_findings") or summary.get("findings") or []
    summary["engine_findings"] = original  # what the engine said, kept as it was
    summary["findings"] = holter_findings(original, counts)
    rec.summary = summary
    db.commit()
    audit.record(
        db, user, "ecg.relabel", f"Relabelled a beat of {rec.number} at {t:.3f} s: {beats[t]} → {label or beats[t]}",
        entity_type="ecg_recording", entity_id=rec.id, patient_id=rec.patient_id,
    )  # fmt: skip
    return {
        "labels": {f"{k:.3f}": v for k, v in relabels(db, rec).items()},
        "counts": beat_counts(det, relabels(db, rec)),
    }
