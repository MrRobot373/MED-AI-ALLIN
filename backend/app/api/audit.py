from __future__ import annotations

import csv
import io
from datetime import datetime

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field
from sqlalchemy import func, or_, select
from sqlalchemy.orm.attributes import flag_modified

from app.api.deps import DB, AdminUser, client_ip
from app.models import AuditLog, Message, Patient, UserDepartment
from app.services import audit as audit_service

router = APIRouter(prefix="/api/audit", tags=["audit"])


def _query(q, action, user_email, patient_id, outcome, since, until, department_id=None, db=None):
    stmt = select(AuditLog)
    if department_id and db is not None:
        # Entries by the people who work in this department (M2.6).
        ids = [
            u
            for (u,) in db.execute(select(UserDepartment.user_id).where(UserDepartment.department_id == department_id))
        ]
        stmt = stmt.where(AuditLog.user_id.in_(ids))
    if q:
        stmt = stmt.where(or_(AuditLog.summary.ilike(f"%{q}%"), AuditLog.user_email.ilike(f"%{q}%")))
    if action:
        stmt = stmt.where(AuditLog.action.like(f"{action}%"))
    if user_email:
        stmt = stmt.where(AuditLog.user_email == user_email)
    if patient_id:
        stmt = stmt.where(AuditLog.patient_id == patient_id)
    if outcome:
        stmt = stmt.where(AuditLog.outcome == outcome)
    if since:
        stmt = stmt.where(AuditLog.at >= since)
    if until:
        stmt = stmt.where(AuditLog.at <= until)
    return stmt


@router.get("")
def list_audit(
    db: DB,
    _: AdminUser,
    q: str | None = None,
    action: str | None = None,
    user_email: str | None = None,
    patient_id: str | None = None,
    outcome: str | None = None,
    since: datetime | None = None,
    until: datetime | None = None,
    department_id: str | None = None,
    page: int = 1,
    page_size: int = 50,
):
    stmt = _query(q, action, user_email, patient_id, outcome, since, until, department_id, db)
    total = db.scalar(select(func.count()).select_from(stmt.subquery()))
    rows = db.scalars(stmt.order_by(AuditLog.at.desc()).offset((page - 1) * page_size).limit(min(page_size, 200))).all()
    return {
        "total": total,
        "page": page,
        "page_size": page_size,
        "items": [
            {
                "id": r.id,
                "at": r.at,
                "user_email": r.user_email,
                "action": r.action,
                "entity_type": r.entity_type,
                "entity_id": r.entity_id,
                "patient_id": r.patient_id,
                "summary": r.summary,
                "details": r.details,
                "ip": r.ip,
                "outcome": r.outcome,
            }
            for r in rows
        ],
    }


@router.get("/facets")
def facets(db: DB, _: AdminUser):
    actions = [a for (a,) in db.execute(select(AuditLog.action).distinct().order_by(AuditLog.action))]
    users = [u for (u,) in db.execute(select(AuditLog.user_email).where(AuditLog.user_email.is_not(None)).distinct())]
    return {"actions": actions, "users": sorted(users)}


@router.get("/export.csv")
def export_csv(
    request: Request,
    db: DB,
    admin: AdminUser,
    q: str | None = None,
    action: str | None = None,
    user_email: str | None = None,
    patient_id: str | None = None,
    outcome: str | None = None,
    since: datetime | None = None,
    until: datetime | None = None,
    department_id: str | None = None,
):
    filters = {
        k: v
        for k, v in dict(
            q=q,
            action=action,
            user_email=user_email,
            patient_id=patient_id,
            outcome=outcome,
            since=since,
            until=until,
            department_id=department_id,
        ).items()
        if v
    }
    filters = {k: v.isoformat() if isinstance(v, datetime) else v for k, v in filters.items()}
    stmt = _query(q, action, user_email, patient_id, outcome, since, until, department_id, db)
    stmt = stmt.order_by(AuditLog.at.desc()).limit(50000)
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(["time", "user", "action", "summary", "entity_type", "entity_id", "patient_id", "outcome", "ip"])
    for r in db.scalars(stmt):
        w.writerow(
            [
                r.at.isoformat(),
                r.user_email or "",
                r.action,
                r.summary,
                r.entity_type or "",
                r.entity_id or "",
                r.patient_id or "",
                r.outcome,
                r.ip or "",
            ]
        )
    buf.seek(0)
    # Exporting the log is itself logged (after reading, so the export does not include itself).
    audit_service.record(
        db, admin, "audit.export", "Exported the audit log", details={"filters": filters}, ip=client_ip(request)
    )
    return StreamingResponse(
        iter([buf.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": 'attachment; filename="audit-log.csv"'},
    )


@router.get("/feedback")
def feedback(db: DB, _: AdminUser):
    rows = db.scalars(
        select(Message).where(Message.feedback.is_not(None)).order_by(Message.created_at.desc()).limit(200)
    ).all()
    up = sum(1 for m in rows if m.feedback == "up")
    return {
        "summary": {"up": up, "down": len(rows) - up},
        "items": [
            {
                "id": m.id,
                "rating": m.feedback,
                "note": m.feedback_note,
                "content": m.content[:400],
                "model": m.model,
                "conversation_id": m.conversation_id,
                "at": m.created_at,
            }
            for m in rows
        ],
    }


@router.get("/verify")
def verify(db: DB, _: AdminUser, anchor: str | None = None):
    """Recomputes the tamper-evident hash chain of the audit log (and checks an anchor recorded earlier)."""
    r = audit_service.verify_chain(db, anchor=anchor)
    return {
        "ok": r.ok,
        "entries_checked": r.checked,
        "entries_before_chain": r.unchained,
        "first_bad_entry": r.first_bad_id,
        "latest_hash": r.last_hash,
        "message": r.message,
    }


@router.get("/anchor")
def get_anchor(request: Request, db: DB, admin: AdminUser):
    """A line to keep outside MED-AI (print it, e-mail it to yourself). Verifying with it later proves that no
    entry up to it was changed or removed."""
    out = audit_service.anchor(db)
    audit_service.record(
        db, admin, "audit.anchor", "Took an audit log anchor", details={"line": out["line"]}, ip=client_ip(request)
    )
    return out


@router.get("/alerts")
def get_alerts(db: DB, _: AdminUser, days: int = 7):
    return audit_service.alerts(db, days=max(1, min(days, 90)))


@router.get("/patients/{patient_id}/access")
def patient_access(patient_id: str, request: Request, db: DB, admin: AdminUser):
    """Who viewed or changed this patient's chart."""
    p = db.get(Patient, patient_id)
    if p is None:
        raise HTTPException(404, "Patient not found")
    out = audit_service.patient_access(db, patient_id)
    audit_service.record(
        db,
        admin,
        "audit.patient_access",
        f"Checked who opened the chart of {p.full_name}",
        entity_type="patient",
        entity_id=p.id,
        ip=client_ip(request),
    )
    return out


class AuditSettingsIn(BaseModel):
    retention_days: int | None = None
    after_hours_start: str | None = None
    after_hours_end: str | None = None
    failed_signin_threshold: int | None = None


@router.get("/settings")
def get_audit_settings(db: DB, _: AdminUser):
    return {**audit_service.get_settings(db), "min_retention_days": audit_service.MIN_RETENTION_DAYS}


@router.put("/settings")
def put_audit_settings(body: AuditSettingsIn, request: Request, db: DB, admin: AdminUser):
    changes = body.model_dump(exclude_unset=True)
    value = audit_service.save_settings(db, changes, admin.id)
    audit_service.record(
        db, admin, "settings.audit", "Changed audit log settings", details=changes, ip=client_ip(request)
    )
    return {**value, "min_retention_days": audit_service.MIN_RETENTION_DAYS}


class SavedView(BaseModel):
    name: str = Field(min_length=1, max_length=60)
    filters: dict = {}


@router.get("/views")
def get_views(admin: AdminUser):
    """The administrator's own saved filters for the log."""
    return (admin.preferences or {}).get("audit_views", [])


@router.put("/views")
def put_views(body: list[SavedView], db: DB, admin: AdminUser):
    if len(body) > 30:
        raise HTTPException(422, "Keep at most 30 saved views.")
    allowed = {"q", "action", "user_email", "patient_id", "outcome", "since", "until", "department_id"}
    views = [
        {"name": v.name.strip(), "filters": {k: x for k, x in v.filters.items() if k in allowed and x}} for v in body
    ]
    prefs = dict(admin.preferences or {})
    prefs["audit_views"] = views
    admin.preferences = prefs
    flag_modified(admin, "preferences")
    db.commit()
    return views
