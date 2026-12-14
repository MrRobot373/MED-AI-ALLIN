"""Per-hospital site customization (M2.10): what the package allows, the hospital's own words for menu items,
its own fields on registration and visits, and the branding people see.

Everything here stays inside the med-ai design: words, pictures, colours (through the contrast-safe colour maths
in the web app) and fields — never markup, styles or scripts.
"""

from __future__ import annotations

from datetime import date

from sqlalchemy.orm import Session

from app.core import modules as catalog
from app.core.errors import AppError
from app.models import Hospital, Package
from app.services import runtime_config
from app.tenancy import require_hospital, unscoped

PRODUCT = "MED-AI"
# Menu items a hospital may rename (by path), and those it may hide. Home, Administration, Audit log and
# Settings always stay: without them nobody could undo a change.
MENU_ITEMS = (
    "/",
    "/patients",
    "/worklist",
    "/imaging",
    "/assistant",
    "/inbox",
    "/tools",
    "/library",
    "/admin",
    "/audit",
    "/settings",
)
HIDEABLE = ("/patients", "/worklist", "/imaging", "/assistant", "/inbox", "/tools", "/library")
MAX_LABEL = 30

# Which settings section (and which fields of it) each customization covers.
_GATED_BRANDING = ("product_name", "tagline")


def allowed(db: Session, hospital_id: str | None = None) -> frozenset[str]:
    """Customizations the hospital's package allows. Without a package: everything (as for modules)."""
    hid = hospital_id or require_hospital(db)
    with unscoped(db):
        h = db.get(Hospital, hid)
        pkg = db.get(Package, h.package_id) if h is not None and h.package_id else None
    if pkg is None:
        return frozenset(catalog.CUSTOMIZATION_KEYS)
    return frozenset(pkg.customization or [])


def _refuse(what: str) -> AppError:
    return AppError(
        f"Your package does not include {what}. Ask MED-AI to change your package.",
        status_code=403,
        code="customization_not_in_package",
    )


def check_update(db: Session, section: str, patch: dict) -> None:
    """Refuse a settings change the package does not allow, and anything outside the safe limits."""
    ok = allowed(db)
    if section == "branding" and "white_label" not in ok:
        defaults = runtime_config.BrandingConfig()
        for name in _GATED_BRANDING:
            if name in patch and (patch[name] or "") != getattr(defaults, name):
                raise _refuse("your own product name")
    if section == "menus":
        if "menus" not in ok and (patch.get("labels") or patch.get("hidden")):
            raise _refuse("renaming or hiding menu items")
        for key, label in (patch.get("labels") or {}).items():
            if key not in MENU_ITEMS:
                raise AppError(f"Unknown menu item '{key}'.", status_code=422)
            if not isinstance(label, str) or len(label.strip()) > MAX_LABEL:
                raise AppError(f"A menu name can be at most {MAX_LABEL} characters.", status_code=422)
        for key in patch.get("hidden") or []:
            if key not in HIDEABLE:
                raise AppError(f"The menu item '{key}' cannot be hidden.", status_code=422)
    if section == "fields":
        if "custom_fields" not in ok and (patch.get("patient") or patch.get("visit")):
            raise _refuse("your own fields")
        for form in ("patient", "visit"):
            keys = [f.get("key") for f in patch.get(form) or [] if isinstance(f, dict)]
            if len(keys) != len(set(keys)):
                raise AppError("Two fields on the same form have the same key.", status_code=422)
            for f in patch.get(form) or []:
                if isinstance(f, dict) and f.get("type") == "select" and not [o for o in f.get("options") or [] if o]:
                    raise AppError(f"The list field '{f.get('label')}' needs at least one choice.", status_code=422)


def clean_menus(patch: dict) -> dict:
    """Blank names are dropped (the item keeps its usual name)."""
    if "labels" in patch:
        patch = {**patch, "labels": {k: v.strip() for k, v in (patch["labels"] or {}).items() if (v or "").strip()}}
    return patch


def branding(db: Session, hospital_id: str | None = None) -> dict:
    """The branding people see: the hospital's own, within what its package allows."""
    cfg = runtime_config.load(db).branding
    out = cfg.model_dump()
    white = "white_label" in allowed(db, hospital_id)
    if not white:
        defaults = runtime_config.BrandingConfig()
        for name in _GATED_BRANDING:
            out[name] = getattr(defaults, name)
    out["powered_by"] = None if white else PRODUCT
    return out


def public(db: Session) -> dict:
    """What every signed-in person's screens need: menu words, hidden items and the hospital's own fields."""
    cfg = runtime_config.load(db)
    ok = allowed(db)
    menus = cfg.menus if "menus" in ok else runtime_config.MenusConfig()
    fields = cfg.fields if "custom_fields" in ok else runtime_config.FieldsConfig()
    return {
        "labels": {k: v for k, v in menus.labels.items() if k in MENU_ITEMS},
        "hidden": [k for k in menus.hidden if k in HIDEABLE],
        "fields": {
            "patient": [f.model_dump() for f in fields.patient if f.active],
            "visit": [f.model_dump() for f in fields.visit if f.active],
        },
        "customization": sorted(ok),
        "consent": cfg.consent.model_dump(),
    }


def _value(f: runtime_config.CustomField, raw):
    if raw is None or raw == "":
        return None
    if f.type == "number":
        try:
            n = float(raw)
        except (TypeError, ValueError):
            raise AppError(f"{f.label} must be a number.", status_code=422) from None
        return int(n) if n.is_integer() else n
    if f.type == "date":
        try:
            return date.fromisoformat(str(raw)[:10]).isoformat()
        except ValueError:
            raise AppError(f"{f.label} must be a date.", status_code=422) from None
    if f.type == "yes_no":
        if isinstance(raw, bool):
            return raw
        if str(raw).lower() in ("yes", "true", "1"):
            return True
        if str(raw).lower() in ("no", "false", "0"):
            return False
        raise AppError(f"{f.label} must be yes or no.", status_code=422)
    text = str(raw).strip()[:300]
    if f.type == "select" and text not in f.options:
        raise AppError(f"{f.label}: choose one of {', '.join(f.options)}.", status_code=422)
    return text or None


# Answers MED-AI itself asks on a form, whatever fields the hospital defines (yes/no).
BUILTIN_EXTRA = {"patient": {"no_messages"}}  # the patient asked not to get SMS / WhatsApp


def clean_extra(
    db: Session, form: str, values: dict | None, current: dict | None = None, *, require: bool = True
) -> dict:
    """Check answers against the hospital's fields. Answers to fields no longer asked are kept as they were;
    keys the hospital never defined are dropped. With ``require``, every required field must have an answer."""
    if not isinstance(values, dict):
        values = {}
    defs = {f.key: f for f in getattr(runtime_config.load(db).fields, form)}
    out = dict(current or {})
    for key, raw in values.items():
        if key in BUILTIN_EXTRA.get(form, set()):
            if raw in (None, False, "", "false", 0):
                out.pop(key, None)
            else:
                out[key] = True
            continue
        f = defs.get(key)
        if f is None or not f.active:
            continue
        v = _value(f, raw)
        if v is None:
            out.pop(key, None)
        else:
            out[key] = v
    if require:
        check_required(db, form, out)
    return out


def check_required(db: Session, form: str, values: dict | None) -> None:
    if "custom_fields" not in allowed(db):
        return
    values = values or {}
    defs = getattr(runtime_config.load(db).fields, form)
    missing = [f.label for f in defs if f.active and f.required and values.get(f.key) in (None, "")]
    if missing:
        raise AppError(f"Please fill in: {', '.join(missing)}.", status_code=422, code="field_required")


def printable(db: Session, form: str, values: dict | None) -> list[tuple[str, str]]:
    """(label, value) of the answers the hospital wants on paper."""
    if not values or "custom_fields" not in allowed(db):
        return []
    out = []
    for f in getattr(runtime_config.load(db).fields, form):
        if not f.print or values.get(f.key) in (None, ""):
            continue
        v = values[f.key]
        out.append((f.label, ("Yes" if v else "No") if f.type == "yes_no" else str(v)))
    return out
