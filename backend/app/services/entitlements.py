"""Which modules a hospital — and a person in it — may use.

Layers, each able only to narrow what the one above allows:

1. **Package** chosen by the MED-AI provider (console). A hospital without a package falls back to the installation's
   licence: its ``modules`` list if the licence names one, otherwise every module (an isolated install that was never
   given a package or a module list keeps everything it had).
2. **Hospital switches** set by the hospital administrator (Settings → Plan & modules).
3. **Department switches** (Settings → Departments): off for a person when every department they work in has it
   off. People in no department are not affected.
4. **Person** — for the AI helpers only (``PERSONAL``): the administrator can switch one off for a person, and each
   person can hide it for themselves (for example a doctor who does not want medicine suggestions).

A module that is off returns 403 ``module_disabled`` from the API and disappears from the menus.
Package limits never block anything: they are shown as warnings to the hospital administrator and the console.
"""

from __future__ import annotations

import json
from typing import TYPE_CHECKING

from sqlalchemy.orm import Session

from app.core import modules as catalog
from app.core.errors import AppError
from app.models import AppSetting, Hospital, HospitalSetting, Package
from app.tenancy import require_hospital, unscoped

if TYPE_CHECKING:
    from app.models import User

SETTING_KEY = "modules"
# Switches a person can have of their own. Everything else is all-or-nothing for the hospital.
PERSONAL = ("medicine_ai", "ai_consult", "ai_assistant")
# The hospital cannot switch these off: without them there is no product.
LOCKED_ON = catalog.ALWAYS_ON

_licence_cache: tuple[str, frozenset[str]] | None = None
_MEMO = "entitlements"


def _licence_modules(db: Session) -> frozenset[str]:
    """Modules the installation's licence allows (every module when the licence does not say)."""
    global _licence_cache
    row = db.get(AppSetting, "licence")
    raw = json.dumps(row.value, sort_keys=True) if row is not None and row.value else ""
    if _licence_cache is not None and _licence_cache[0] == raw:
        return _licence_cache[1]
    allowed = frozenset(catalog.KEYS)
    if raw:
        from app.services import licensing

        try:
            listed = licensing.verify(row.value).get("modules")
        except AppError:
            listed = None  # an invalid licence limits seats (licensing.state), not what already works
        if isinstance(listed, list):
            allowed = frozenset(k for k in listed if k in catalog.BY_KEY) | catalog.ALWAYS_ON
    _licence_cache = (raw, allowed)
    return allowed


def package_modules(db: Session, hospital_id: str | None = None) -> frozenset[str]:
    hid = hospital_id or require_hospital(db)
    with unscoped(db):
        h = db.get(Hospital, hid)
        pkg = db.get(Package, h.package_id) if h is not None and h.package_id else None
    if pkg is not None:
        return frozenset(pkg.modules) | catalog.ALWAYS_ON
    return _licence_modules(db)


def switches(db: Session) -> dict:
    """The hospital's own switches: ``{"off": [module…], "people": {user_id: [module…]}}``."""
    row = db.get(HospitalSetting, (require_hospital(db), SETTING_KEY))
    v = dict(row.value) if row is not None and isinstance(row.value, dict) else {}
    return {"off": list(v.get("off") or []), "people": dict(v.get("people") or {})}


def save_switches(db: Session, off: list[str], people: dict[str, list[str]], by: str | None) -> dict:
    unknown = sorted((set(off) | {m for ms in people.values() for m in ms}) - set(catalog.KEYS))
    if unknown:
        raise AppError(f"Unknown module(s): {', '.join(unknown)}", status_code=422)
    if set(off) & LOCKED_ON:
        raise AppError("Patients and records cannot be switched off.", status_code=422)
    if bad := sorted({m for ms in people.values() for m in ms} - set(PERSONAL)):
        raise AppError(f"These modules cannot be switched per person: {', '.join(bad)}", status_code=422)
    value = {
        "off": sorted(set(off), key=catalog.KEYS.index),
        "people": {uid: sorted(set(ms), key=catalog.KEYS.index) for uid, ms in people.items() if ms},
    }
    hid = require_hospital(db)
    row = db.get(HospitalSetting, (hid, SETTING_KEY))
    if row is None:
        db.add(HospitalSetting(key=SETTING_KEY, value=value, updated_by=by))
    else:
        row.value, row.updated_by = value, by
    db.commit()
    db.info.pop(_MEMO, None)
    return value


def hospital_modules(db: Session, hospital_id: str | None = None) -> frozenset[str]:
    """What the hospital has switched on, within its package."""
    if hospital_id is not None and hospital_id != db.info.get("hospital_id"):
        from app.db import hospital_session

        other = hospital_session(hospital_id)
        try:
            return hospital_modules(other)
        finally:
            other.close()
    memo = db.info.setdefault(_MEMO, {})
    if "hospital" not in memo:  # one request = one session: work it out once
        memo["hospital"] = package_modules(db) - (frozenset(switches(db)["off"]) - LOCKED_ON)
    return memo["hospital"]


def own_off(user: User) -> set[str]:
    """Modules this person has hidden for themselves."""
    return {m for m in ((user.preferences or {}).get("modules_off") or []) if m in PERSONAL}


def department_off(db: Session, user: User) -> set[str]:
    from app.services import departments

    return departments.modules_off_for(db, user) - set(LOCKED_ON)


def user_modules(db: Session, user: User) -> frozenset[str]:
    on = hospital_modules(db) - department_off(db, user)
    admin_off = set(switches(db)["people"].get(user.id) or [])
    return on - ((admin_off | own_off(user)) & set(PERSONAL))


def is_on(db: Session, user: User | None, key: str) -> bool:
    return key in (user_modules(db, user) if user is not None else hospital_modules(db))


def require(db: Session, user: User | None, key: str) -> None:
    if key in LOCKED_ON:
        return
    if key not in hospital_modules(db):
        label = catalog.BY_KEY[key].label
        allowed = key in package_modules(db)
        raise AppError(
            f"{label} is switched off for your hospital."
            if allowed
            else f"{label} is not part of your hospital's MED-AI package. Ask your MED-AI provider.",
            status_code=403,
            code="module_disabled",
        )
    if user is not None and key in department_off(db, user):
        raise AppError(
            f"{catalog.BY_KEY[key].label} is switched off for your department.",
            status_code=403,
            code="module_disabled",
        )
    if user is not None and key not in user_modules(db, user):
        raise AppError(
            f"{catalog.BY_KEY[key].label} is switched off for you. It can be switched back on in your profile "
            "or by your administrator.",
            status_code=403,
            code="module_disabled",
        )


def personal(db: Session, user: User) -> list[dict]:
    """The AI helpers this person can switch for themselves, as the profile page shows them."""
    on = hospital_modules(db) - department_off(db, user)
    admin_off = set(switches(db)["people"].get(user.id) or [])
    mine = own_off(user)
    return [
        {
            "key": k,
            "label": catalog.BY_KEY[k].label,
            "description": catalog.BY_KEY[k].description,
            "on": k not in mine,
            # Not offered: the hospital has it off, or the administrator switched it off for this person.
            "locked": k not in on or k in admin_off,
            "reason": None if k in on and k not in admin_off else ("hospital" if k not in on else "administrator"),
        }
        for k in PERSONAL
    ]
