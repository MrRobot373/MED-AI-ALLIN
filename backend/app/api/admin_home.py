"""The hospital administrator's home (M2.7) and first-run setup (M2.8).

``/api/admin/overview`` gathers on one screen what an administrator looks after: people, roles, departments,
branches, modules, the plan, things in the audit log that need a look, and recent administrative changes.
``setup`` is the first-run checklist; the onboarding wizard walks through it and ``/api/admin/setup/done`` marks it
finished (or skipped) so the wizard does not open again.
"""

from __future__ import annotations

from fastapi import APIRouter
from sqlalchemy import func, or_, select

from app.api.deps import DB, AdminUser, mfa_required_for
from app.core import modules as catalog
from app.core.permissions import BUILTIN_LABEL
from app.models import AuditLog, Branch, Department, Hospital, HospitalSetting, Package, Role, User
from app.services import audit, entitlements, platform, runtime_config
from app.tenancy import require_hospital

router = APIRouter(prefix="/api/admin", tags=["admin"])

SETUP_KEY = "setup"
_ADMIN_ACTIONS = ("settings.", "user.", "role.", "department.", "branch.", "plan.", "integration")


def setup_state(db) -> dict:
    """First-run checklist: what a new hospital usually sets up, and whether it is done."""
    cfg = runtime_config.load(db)
    people = [u for u in db.scalars(select(User).where(User.is_active.is_(True), User.is_support.is_(False)))]
    doctors = sum(1 for u in people if u.can("clinical.treating"))
    others = sum(1 for u in people if not u.can("admin.manage") and not u.can("clinical.treating"))
    p = cfg.print
    steps = [
        {
            "key": "details",
            "label": "Hospital name and logo",
            "done": bool(cfg.branding.organization.strip()) and bool(cfg.branding.logo_data_url),
            "section": "branding",
        },
        {
            "key": "print",
            "label": "Address and registration for prescriptions",
            "done": bool(p.address.strip() or p.phone.strip()) and bool(p.clinic_registration.strip()),
            "section": "print",
        },
        {
            "key": "departments",
            "label": "Departments (optional)",
            "done": (db.scalar(select(func.count()).select_from(Department)) or 0) > 0,
            "optional": True,
            "section": "departments",
        },
        {"key": "doctors", "label": "Doctors", "done": doctors > 0, "section": "users"},
        {"key": "staff", "label": "Other staff (optional)", "done": others > 0, "optional": True, "section": "users"},
    ]
    row = db.get(HospitalSetting, (require_hospital(db), SETUP_KEY))
    state = (row.value or {}) if row else {}
    return {
        "steps": steps,
        "complete": all(s["done"] for s in steps if not s.get("optional")),
        "finished": bool(state.get("finished")),
        "finished_at": state.get("finished_at"),
    }


def _aware(dt):
    from datetime import UTC

    return dt if dt.tzinfo else dt.replace(tzinfo=UTC)


@router.get("/setup")
def get_setup(db: DB, _: AdminUser):
    return setup_state(db)


@router.post("/setup/done")
def finish_setup(db: DB, admin: AdminUser):
    from app.db import utcnow

    hid = require_hospital(db)
    row = db.get(HospitalSetting, (hid, SETUP_KEY))
    value = {"finished": True, "finished_at": utcnow().isoformat(), "by": admin.id}
    if row is None:
        db.add(HospitalSetting(key=SETUP_KEY, value=value, updated_by=admin.id))
    else:
        row.value, row.updated_by = value, admin.id
    db.commit()
    audit.record(db, admin, "settings.setup", "Finished first-run setup")
    return setup_state(db)


@router.get("/overview")
def overview(db: DB, admin: AdminUser):
    hid = require_hospital(db)
    h = db.get(Hospital, hid)
    pkg = db.get(Package, h.package_id) if h and h.package_id else None

    people = list(db.scalars(select(User).where(User.is_support.is_(False))))
    active = [u for u in people if u.is_active]
    by_role: dict[str, int] = {}
    for u in active:
        name = u.role_ref.name if u.role_ref else BUILTIN_LABEL.get(u.role, u.role)
        by_role[name] = by_role.get(name, 0) + 1
    from app.db import utcnow

    now = utcnow()
    users = {
        "active": len(active),
        "inactive": len(people) - len(active),
        "by_role": sorted(({"role": k, "count": v} for k, v in by_role.items()), key=lambda x: -x["count"]),
        "first_sign_in_pending": sum(1 for u in active if u.must_change_password),
        "locked": sum(1 for u in active if u.locked_until and _aware(u.locked_until) > now),
        "no_two_step": sum(1 for u in active if mfa_required_for(u, db) and not u.mfa_enabled),
        "assigned": sum(1 for u in active if (u.scope or "hospital") == "assigned" and not u.can("admin.manage")),
    }

    allowed = entitlements.package_modules(db)
    off = set(entitlements.switches(db)["off"])
    usable = [m for m in catalog.CATALOG if m.key in allowed and not m.planned]
    modules = {
        "on": [m.label for m in usable if m.key not in off],
        "off": [m.label for m in usable if m.key in off],
    }

    alerts = audit.alerts(db, days=7)
    recent = list(
        db.scalars(
            select(AuditLog)
            .where(or_(*[AuditLog.action.like(f"{a}%") for a in _ADMIN_ACTIONS]))
            .order_by(AuditLog.id.desc())
            .limit(8)
        )
    )
    return {
        # The hospital's own name (Branding) rather than the provider's record of it.
        "hospital": {
            "name": runtime_config.load(db).branding.organization.strip() or h.name,
            "code": h.code,
            "since": h.created_at,
        }
        if h
        else None,
        "plan": {
            "package": pkg.name if pkg else None,
            "subscription": {"start": h.subscription_start, "end": h.subscription_end} if h else None,
            "limits": platform.limit_status(pkg.limits, platform.usage(hid)) if pkg else [],
        },
        "users": users,
        "roles": {"custom": db.scalar(select(func.count()).select_from(Role)) or 0},
        "departments": {
            "active": db.scalar(select(func.count()).select_from(Department).where(Department.is_active.is_(True))) or 0
        },
        "branches": {
            "active": db.scalar(select(func.count()).select_from(Branch).where(Branch.is_active.is_(True))) or 0
        },
        "modules": modules,
        "alerts": alerts[:5],
        "alert_count": len(alerts),
        "recent": [{"at": r.at, "user_email": r.user_email, "action": r.action, "summary": r.summary} for r in recent],
        "setup": setup_state(db),
    }


@router.get("/dashboard")
def hospital_dashboard(db: DB, _: AdminUser, days: int = 7, branch_id: str | None = None):
    """The hospital dashboard (M9.4): patients seen, tokens, department workloads, turnaround and AI use."""
    from app.core.errors import AppError
    from app.services import hospital_stats

    if days not in hospital_stats.PERIODS:
        raise AppError("Choose 7, 30 or 90 days.", status_code=422)
    return hospital_stats.build(db, days, branch_id or None)
