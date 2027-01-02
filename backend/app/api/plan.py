"""The hospital's plan as its administrator sees it: the package (read-only), its usage against the package's limits
(warnings only — nothing is ever blocked), and the switches that turn allowed modules off for the hospital or, for
the AI helpers, for one person."""

from __future__ import annotations

from fastapi import APIRouter, Request
from pydantic import BaseModel
from sqlalchemy import select

from app.api.deps import DB, AdminUser, CurrentUser, client_ip
from app.core import modules as catalog
from app.models import Hospital, Package, User
from app.services import audit, entitlements, hospitals, platform
from app.tenancy import require_hospital, unscoped

router = APIRouter(prefix="/api/plan", tags=["plan"])


def _package(db) -> tuple[Hospital, Package | None]:
    with unscoped(db):
        h = db.get(Hospital, require_hospital(db))
        return h, (db.get(Package, h.package_id) if h.package_id else None)


def _limits(db) -> list[dict]:
    _, pkg = _package(db)
    if pkg is None:
        return []
    return platform.limit_status(pkg.limits, platform.usage(require_hospital(db)))


@router.get("")
def plan(db: DB, _: AdminUser):
    h, pkg = _package(db)
    allowed = entitlements.package_modules(db)
    sw = entitlements.switches(db)
    off = set(sw["off"])
    people = []
    for u in db.scalars(
        select(User).where(User.is_active.is_(True), User.is_support.is_(False)).order_by(User.full_name)
    ):
        if not u.can("ai.use"):
            continue
        people.append(
            {
                "id": u.id,
                "full_name": u.full_name,
                "role": u.role,
                "off": sw["people"].get(u.id) or [],
                "own_off": sorted(entitlements.own_off(u)),
            }
        )
    return {
        "hospital": {"code": h.code, "name": hospitals.display_name(db, h), "since": h.created_at},
        # For information only: nothing changes when the period ends (decided with the product owner).
        "subscription": {"start": h.subscription_start, "end": h.subscription_end},
        "source": "package" if pkg else "licence",
        "package": {"name": pkg.name, "description": pkg.description} if pkg else None,
        "modules": [
            {
                "key": m.key,
                "label": m.label,
                "description": m.description,
                "planned": m.planned,
                "allowed": m.key in allowed,
                "on": m.key in allowed and m.key not in off,
                "locked": m.key in entitlements.LOCKED_ON,
                "personal": m.key in entitlements.PERSONAL,
            }
            for m in catalog.CATALOG
        ],
        "people": people,
        "limits": _limits(db),
    }


@router.get("/warnings")
def warnings(db: DB, _: AdminUser):
    """Limits the hospital is near or over, for the administrator's banner. Never blocks anything."""
    return [x for x in _limits(db) if x["near"] or x["over"]]


class SwitchesIn(BaseModel):
    off: list[str] = []
    people: dict[str, list[str]] = {}


@router.put("/modules")
def save_modules(body: SwitchesIn, request: Request, db: DB, admin: AdminUser):
    before = entitlements.switches(db)
    known = {u for u in db.scalars(select(User.id))}
    people = {uid: ms for uid, ms in body.people.items() if uid in known}
    saved = entitlements.save_switches(db, body.off, people, admin.id)
    turned_off = sorted(set(saved["off"]) - set(before["off"]))
    turned_on = sorted(set(before["off"]) - set(saved["off"]))
    parts = [f"off: {', '.join(turned_off)}"] if turned_off else []
    parts += [f"on: {', '.join(turned_on)}"] if turned_on else []
    audit.record(
        db,
        admin,
        "settings.modules",
        "Changed modules" + (f" ({'; '.join(parts)})" if parts else " for individual people"),
        details={"before": before, "after": saved},
        ip=client_ip(request),
    )
    return {"ok": True, "switches": saved}


@router.get("/me")
def my_modules(db: DB, user: CurrentUser):
    """Modules the signed-in person can use (the same list /auth/me carries)."""
    on = entitlements.user_modules(db, user)
    return {"modules": [k for k in catalog.KEYS if k in on], "personal": entitlements.personal(db, user)}
