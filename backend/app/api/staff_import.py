"""Bulk import of staff from a spreadsheet (M2.5).

One row per person. Recognised headings (case and spacing ignored):

* ``name`` / ``full name`` (required), ``email`` (required)
* ``role``: a built-in role (Administrator, Clinician, Read-only / Viewer, Front desk) or one of the hospital's own
  roles by name; default Clinician
* ``title``, ``specialty``, ``phone``
* ``departments``: department names separated by ``;``
* ``works for``: the emails of the doctors they work for, separated by ``;`` (doctors in the same file count). A
  person with doctors or departments listed here works ``only assigned`` (see app.services.scope); add a ``scope``
  column with ``hospital`` to keep them hospital-wide.

``dry_run`` checks every row without saving. Each person gets a temporary password, shown once in the result, and
must choose their own at first sign-in.
"""

from __future__ import annotations

import re

from fastapi import APIRouter, File, Form, HTTPException, Request, UploadFile
from sqlalchemy import func, select

from app.api.deps import DB, AdminUser, client_ip
from app.core import permissions
from app.core.errors import AppError
from app.core.security import hash_password
from app.models import Department, Role, User
from app.services import audit, dedupe
from app.services import branches as branches_service
from app.services import departments as departments_service
from app.services.platform import temporary_password

router = APIRouter(prefix="/api", tags=["users"])

_EMAIL = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
_HEAD = {
    "full_name": ("name", "full name", "fullname", "staff name"),
    "email": ("email", "e-mail", "email address"),
    "role": ("role", "role name"),
    "title": ("title",),
    "specialty": ("specialty", "speciality", "specialisation", "specialization"),
    "phone": ("phone", "mobile", "phone number"),
    "departments": ("department", "departments"),
    "works_for": ("works for", "doctors", "works for doctors"),
    "scope": ("scope",),
}
_BUILTIN = {
    "administrator": "admin",
    "admin": "admin",
    "doctor + administrator": "doctor_admin",
    "doctor and administrator": "doctor_admin",
    "doctor admin": "doctor_admin",
    "doctor_admin": "doctor_admin",
    "clinician": "clinician",
    "doctor": "clinician",
    "read-only": "viewer",
    "read only": "viewer",
    "viewer": "viewer",
    "front desk": "front_desk",
    "front_desk": "front_desk",
    "reception": "front_desk",
}


def _norm(h: str) -> str:
    return re.sub(r"[\s_]+", " ", (h or "").strip().lower())


def _columns(headers: list[str]) -> dict[str, int]:
    out: dict[str, int] = {}
    for i, h in enumerate(headers):
        for key, names in _HEAD.items():
            if _norm(h) in names and key not in out:
                out[key] = i
    if "full_name" not in out or "email" not in out:
        raise HTTPException(422, "The file needs a “Name” and an “Email” column.")
    return out


def _split(v: str) -> list[str]:
    return [x.strip() for x in re.split(r"[;\n]", v or "") if x.strip()]


@router.post("/users/import")
async def import_staff(
    request: Request,
    db: DB,
    admin: AdminUser,
    file: UploadFile = File(...),
    dry_run: bool = Form(True),
):
    from app.services import licensing

    headers, rows = dedupe.read_table(file.filename or "", await file.read(), what="person")
    cols = _columns(headers)
    cell = lambda r, k: r[cols[k]].strip() if k in cols and cols[k] < len(r) else ""  # noqa: E731

    custom = {r.name.strip().lower(): r for r in db.scalars(select(Role).where(Role.is_active.is_(True)))}
    depts = {d.name.strip().lower(): d for d in db.scalars(select(Department))}
    existing = {e for (e,) in db.execute(select(func.lower(User.email)))}
    seen: set[str] = set()
    results: list[dict] = []
    planned: list[tuple[dict, dict]] = []  # (result, data) for the rows that pass

    for n, r in enumerate(rows, start=2):
        res: dict = {"row": n, "email": cell(r, "email").lower(), "full_name": cell(r, "full_name"), "status": "ok"}
        results.append(res)
        try:
            if not res["full_name"]:
                raise ValueError("Name is missing.")
            if not _EMAIL.match(res["email"]):
                raise ValueError("Email is missing or not valid.")
            if res["email"] in existing:
                res["status"] = "exists"
                continue
            if res["email"] in seen:
                raise ValueError("This email appears twice in the file.")
            role_text = cell(r, "role").lower() or "clinician"
            role_key, role = _BUILTIN.get(role_text), None
            if role_key is None:
                role = custom.get(role_text)
                if role is None:
                    raise ValueError(f"Unknown role “{cell(r, 'role')}”.")
                role_key = role.base_role
            res["role"] = role.name if role else permissions.BUILTIN_LABEL[role_key]
            dep_ids = []
            for name in _split(cell(r, "departments")):
                d = depts.get(name.lower())
                if d is None:
                    raise ValueError(f"No department called “{name}”.")
                dep_ids.append(d.id)
            works_for = [e.lower() for e in _split(cell(r, "works_for"))]
            scope_text = cell(r, "scope").lower()
            scope = (
                "hospital"
                if scope_text.startswith("hosp") or scope_text.startswith("whole")
                else "assigned"
                if (dep_ids or works_for or scope_text.startswith("assign") or scope_text.startswith("only"))
                else "hospital"
            )
            if role_key in ("admin", "doctor_admin"):
                scope = "hospital"
            res["scope"] = scope
            seen.add(res["email"])
            planned.append(
                (
                    res,
                    {
                        "role_key": role_key,
                        "role": role,
                        "title": cell(r, "title") or None,
                        "specialty": cell(r, "specialty") or None,
                        "phone": cell(r, "phone") or None,
                        "dep_ids": dep_ids,
                        "works_for": works_for,
                        "scope": scope,
                    },
                )
            )
        except ValueError as e:
            res["status"], res["error"] = "error", str(e)

    # Doctors named in "works for" must be treating doctors, here already or in this file.
    doctors = {u.email.lower(): u for u in db.scalars(select(User)) if u.can("clinical.treating")}
    new_doctors = {
        res["email"]
        for res, d in planned
        if "clinical.treating"
        in permissions.expand(
            set(d["role"].permissions or []) if d["role"] else permissions.BUILTIN.get(d["role_key"], frozenset())
        )
    }
    for res, d in planned:
        bad = [e for e in d["works_for"] if (e not in doctors and e not in new_doctors) or e == res["email"]]
        if bad:
            res["status"], res["error"] = "error", f"Not a doctor of this hospital: {', '.join(bad)}."
    planned = [(res, d) for res, d in planned if res["status"] == "ok"]

    if dry_run:
        return {"dry_run": True, "rows": results, "will_create": len(planned)}

    created: dict[str, User] = {}
    for res, d in planned:
        role = d["role"]
        try:
            licensing.assert_can_add_user(db, d["role_key"], permissions=list(role.permissions or []) if role else None)
        except (AppError, HTTPException) as e:
            res["status"], res["error"] = "error", getattr(e, "message", None) or getattr(e, "detail", str(e))
            continue
        pw = temporary_password()
        u = User(
            email=res["email"],
            full_name=res["full_name"],
            title=d["title"],
            specialty=d["specialty"],
            phone=d["phone"],
            role=d["role_key"],
            role_id=role.id if role else None,
            scope=d["scope"],
            password_hash=hash_password(pw),
            must_change_password=True,
        )
        db.add(u)
        db.flush()
        branches_service.ensure_membership(db, u)
        departments_service.assign_departments(db, u, d["dep_ids"])
        created[u.email] = u
        res["status"], res["temporary_password"] = "created", pw
    db.flush()
    doctors.update({e: u for e, u in created.items() if u.can("clinical.treating")})
    for res, d in planned:
        if res["status"] == "created" and d["works_for"]:
            ids = [doctors[e].id for e in d["works_for"] if e in doctors]
            departments_service.assign_doctors(db, created[res["email"]], ids)
    db.commit()
    n = sum(1 for r in results if r["status"] == "created")
    audit.record(
        db,
        admin,
        "user.import",
        f"Imported {n} staff from a spreadsheet",
        entity_type="user",
        details={"created": [r["email"] for r in results if r["status"] == "created"]},
        ip=client_ip(request),
    )
    return {"dry_run": False, "rows": results, "created": n}
