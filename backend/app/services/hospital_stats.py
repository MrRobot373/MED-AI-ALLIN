"""The hospital dashboard (M9.4): patients seen, tokens waiting, department workloads, turnaround times and AI use.

Everything is counted inside the current hospital (the session is hospital-scoped); days are the clinic's local
days (``APP_TIMEZONE``). Turnaround is the median, with the 90th percentile, so one forgotten report does not hide
how a department usually does. Modules that are switched off are left out of the answer.
"""

from __future__ import annotations

from collections import Counter, defaultdict
from datetime import UTC, date, datetime, timedelta
from statistics import median
from zoneinfo import ZoneInfo

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.models import (
    AIRun,
    Appointment,
    Branch,
    Department,
    EcgRecording,
    Encounter,
    ImagingStudy,
    Message,
    Order,
    Patient,
)
from app.services import entitlements
from app.services import orders as orders_svc

PERIODS = (7, 30, 90)


def _tz():
    try:
        return ZoneInfo(get_settings().timezone)
    except Exception:  # noqa: BLE001 — an unknown zone name falls back to UTC
        return UTC


def _aware(dt: datetime | None) -> datetime | None:
    if dt is None:
        return None
    return dt if dt.tzinfo else dt.replace(tzinfo=UTC)


def _minutes(a, b) -> float | None:
    a, b = _aware(a), _aware(b)
    if a is None or b is None or b < a:
        return None
    return (b - a).total_seconds() / 60


def _spread(values: list[float]) -> dict:
    """Median and 90th percentile in minutes, and how many cases."""
    v = sorted(x for x in values if x is not None)
    if not v:
        return {"n": 0, "median_min": None, "p90_min": None}
    p90 = v[min(len(v) - 1, int(round(0.9 * (len(v) - 1))))]
    return {"n": len(v), "median_min": round(median(v), 1), "p90_min": round(p90, 1)}


def build(db: Session, days: int = 7, branch_id: str | None = None) -> dict:
    tz = _tz()
    now = datetime.now(UTC)
    today = now.astimezone(tz).date()
    first = today - timedelta(days=days - 1)
    start = datetime.combine(first, datetime.min.time(), tzinfo=tz).astimezone(UTC)
    on = entitlements.hospital_modules(db)

    def local_day(dt) -> date:
        return _aware(dt).astimezone(tz).date()

    series_days = [first + timedelta(days=i) for i in range(days)]

    def series(counter: Counter) -> list[dict]:
        return [{"day": d.isoformat(), "count": counter.get(d, 0)} for d in series_days]

    # ---- patients seen ---------------------------------------------------------------------------------------
    enc = select(Encounter.started_at, Encounter.patient_id).where(Encounter.started_at >= start)
    if branch_id:
        enc = enc.where(Encounter.branch_id == branch_id)
    seen: dict[date, set] = defaultdict(set)
    for at, pid in db.execute(enc):
        seen[local_day(at)].add(pid)
    seen_count = Counter({d: len(p) for d, p in seen.items()})
    reg = Counter(local_day(at) for (at,) in db.execute(select(Patient.created_at).where(Patient.created_at >= start)))
    patients = {
        "seen_today": seen_count.get(today, 0),
        "seen_period": len({p for s in seen.values() for p in s}),
        "registered_today": reg.get(today, 0),
        "registered_period": sum(reg.values()),
        "seen_by_day": series(seen_count),
        "registered_by_day": series(reg),
    }

    # ---- tokens ----------------------------------------------------------------------------------------------
    tokens = None
    if "tokens" in on:
        appts = select(Appointment).where(Appointment.token_no.is_not(None), Appointment.status != "cancelled")
        if branch_id:
            appts = appts.where(Appointment.branch_id == branch_id)
        todays = db.scalars(appts.where(Appointment.day == today)).all()
        status = Counter(a.queue_status or "waiting" for a in todays)
        oldest = min(
            (_aware(a.arrived_at) for a in todays if a.queue_status == "waiting" and a.arrived_at), default=None
        )
        waits = [
            _minutes(a.arrived_at, a.called_at)
            for a in db.scalars(appts.where(Appointment.day >= first))
            if a.called_at
        ]
        tokens = {
            "issued_today": len(todays),
            "waiting": status.get("waiting", 0),
            "with_doctor": status.get("called", 0) + status.get("in_consultation", 0),
            "done": status.get("done", 0),
            "longest_wait_min": round(_minutes(oldest, now), 0) if oldest else None,
            "wait_to_call": _spread(waits),
        }

    # ---- departments: open work and turnaround --------------------------------------------------------------
    depts = {d.id: d for d in db.scalars(select(Department).where(Department.is_active.is_(True)))}
    work: dict[str | None, Counter] = defaultdict(Counter)
    if "orders" in on:
        for dept_id, status, n in db.execute(
            select(Order.department_id, Order.status, func.count())
            .where(Order.status.in_(orders_svc.ACTIVE))
            .group_by(Order.department_id, Order.status)
        ):
            work[dept_id][status] += n
        urgent = dict(
            db.execute(
                select(Order.department_id, func.count())
                .where(Order.status.in_(orders_svc.OPEN), Order.urgency.in_(("urgent", "stat")))
                .group_by(Order.department_id)
            ).all()
        )
    else:
        urgent = {}
    to_result: dict[str | None, list] = defaultdict(list)
    to_verify: dict[str | None, list] = defaultdict(list)
    if "orders" in on:
        for o in db.scalars(select(Order).where(Order.ordered_at >= start)):
            if o.result_at:
                to_result[o.department_id].append(_minutes(o.ordered_at, o.result_at))
            if o.result_at and o.verified_at:
                to_verify[o.department_id].append(_minutes(o.result_at, o.verified_at))
    departments = []
    for dept_id in sorted(set(work) | set(to_result) | set(depts), key=lambda k: depts[k].name if k in depts else "~"):
        c = work.get(dept_id, Counter())
        d = depts.get(dept_id)
        if d is None and not c and not to_result.get(dept_id):
            continue
        departments.append(
            {
                "id": dept_id,
                "name": d.name if d else "No department",
                "kind": d.kind if d else None,
                "waiting": sum(c.get(s, 0) for s in ("ordered", "scheduled")),
                "in_progress": c.get("in_progress", 0),
                "to_verify": c.get("result_ready", 0),
                "urgent_open": urgent.get(dept_id, 0),
                "order_to_result": _spread(to_result.get(dept_id, [])),
                "result_to_verified": _spread(to_verify.get(dept_id, [])),
            }
        )

    # ---- reading turnaround ----------------------------------------------------------------------------------
    reading = {}
    if "imaging" in on:
        rows = db.execute(
            select(ImagingStudy.created_at, ImagingStudy.signed_at, ImagingStudy.status).where(
                ImagingStudy.created_at >= start
            )
        ).all()
        reading["imaging"] = {
            "received": len(rows),
            "signed": sum(1 for r in rows if r.signed_at),
            "awaiting": db.scalar(
                select(func.count()).select_from(ImagingStudy).where(ImagingStudy.status != "signed")
            ),
            "upload_to_signed": _spread([_minutes(r.created_at, r.signed_at) for r in rows if r.signed_at]),
        }
    if "ecg" in on:
        rows = db.execute(
            select(EcgRecording.created_at, EcgRecording.signed_at, EcgRecording.priority).where(
                EcgRecording.created_at >= start
            )
        ).all()
        reading["ecg"] = {
            "received": len(rows),
            "signed": sum(1 for r in rows if r.signed_at),
            "awaiting": db.scalar(
                select(func.count())
                .select_from(EcgRecording)
                .where(EcgRecording.status.in_(("processing", "new", "in_review", "repeat")))
            ),
            "upload_to_signed": _spread([_minutes(r.created_at, r.signed_at) for r in rows if r.signed_at]),
            "critical_to_signed": _spread(
                [_minutes(r.created_at, r.signed_at) for r in rows if r.signed_at and r.priority == "critical"]
            ),
        }

    # ---- AI use ----------------------------------------------------------------------------------------------
    by_tool: Counter = Counter()
    by_day: Counter = Counter()
    accepted = drafts = errors = 0
    for tool, status, at in db.execute(
        select(AIRun.tool, AIRun.status, AIRun.created_at).where(AIRun.created_at >= start)
    ):
        by_tool[tool] += 1
        by_day[local_day(at)] += 1
        accepted += status == "accepted"
        drafts += status == "draft"
        errors += status == "error"
    chats = 0
    for (at,) in db.execute(select(Message.created_at).where(Message.role == "assistant", Message.created_at >= start)):
        chats += 1
        by_day[local_day(at)] += 1
    if chats:
        by_tool["assistant"] += chats
    ecg_reads = 0
    if "ecg" in on:
        ecg_reads = sum(
            1
            for (summary,) in db.execute(select(EcgRecording.summary).where(EcgRecording.created_at >= start))
            if summary
        )
    ai = {
        "total": sum(by_tool.values()),
        "by_day": series(by_day),
        "by_tool": [{"tool": t, "count": n} for t, n in by_tool.most_common()],
        "accepted": accepted,
        "drafts_open": drafts,
        "errors": errors,
        "ecg_pre_reads": ecg_reads,
    }

    branches = [{"id": b.id, "name": b.name} for b in db.scalars(select(Branch).where(Branch.is_active.is_(True)))]
    return {
        "period_days": days,
        "from": first.isoformat(),
        "to": today.isoformat(),
        "generated_at": now,
        "branch_id": branch_id,
        "branches": branches,
        "modules": sorted(on),
        "patients": patients,
        "tokens": tokens,
        "departments": departments,
        "reading": reading,
        "ai": ai,
    }
