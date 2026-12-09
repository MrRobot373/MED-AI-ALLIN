"""Departments (M2.1): who works where, which doctors a person works for, and where orders go."""

from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core import modules as catalog
from app.core.errors import AppError
from app.models import Branch, Department, User, UserDepartment, UserDoctor
from app.models.org import DEPARTMENT_KINDS, ORDER_ROUTING

KIND_LABEL = {
    "opd": "Outpatients (OPD)",
    "radiology": "Radiology",
    "lab": "Laboratory",
    "cardiology": "Cardiology",
    "ward": "Ward",
    "emergency": "Emergency",
    "pharmacy": "Pharmacy",
    "other": "Other",
}


def validate(db: Session, data: dict, current: Department | None = None) -> dict:
    out = dict(data)
    if "name" in out and out["name"] is not None:
        out["name"] = out["name"].strip()
        if not out["name"]:
            raise AppError("Give the department a name.", status_code=422)
        clash = db.scalars(select(Department).where(Department.name == out["name"])).first()
        if clash is not None and clash is not current:
            raise AppError("A department with this name already exists.", status_code=409)
    if out.get("kind") is not None and out["kind"] not in DEPARTMENT_KINDS:
        raise AppError("Unknown kind of department.", status_code=422)
    if out.get("branch_id") and db.get(Branch, out["branch_id"]) is None:
        raise AppError("That branch does not exist.", status_code=422)
    if out.get("modules_off") is not None:
        bad = sorted(set(out["modules_off"]) - set(catalog.KEYS))
        if bad:
            raise AppError(f"Unknown module(s): {', '.join(bad)}", status_code=422)
        if set(out["modules_off"]) & catalog.ALWAYS_ON:
            raise AppError("Patients and records cannot be switched off.", status_code=422)
        out["modules_off"] = sorted(set(out["modules_off"]), key=catalog.KEYS.index)
    return out


def members(db: Session, department_id: str) -> list[User]:
    ids = select(UserDepartment.user_id).where(UserDepartment.department_id == department_id)
    return list(db.scalars(select(User).where(User.id.in_(ids), User.is_support.is_(False)).order_by(User.full_name)))


def of_user(db: Session, user_id: str) -> list[Department]:
    ids = select(UserDepartment.department_id).where(UserDepartment.user_id == user_id)
    return list(db.scalars(select(Department).where(Department.id.in_(ids)).order_by(Department.name)))


def doctors_of(db: Session, user_id: str) -> list[User]:
    ids = select(UserDoctor.doctor_id).where(UserDoctor.user_id == user_id)
    return list(db.scalars(select(User).where(User.id.in_(ids)).order_by(User.full_name)))


def assign_departments(db: Session, user: User, department_ids: list[str]) -> None:
    valid = {d.id for d in db.scalars(select(Department))}
    for row in db.scalars(select(UserDepartment).where(UserDepartment.user_id == user.id)):
        db.delete(row)
    db.flush()
    for d in dict.fromkeys(department_ids):
        if d not in valid:
            raise AppError("One of the departments does not exist.", status_code=422)
        db.add(UserDepartment(user_id=user.id, department_id=d))


def assign_doctors(db: Session, user: User, doctor_ids: list[str]) -> None:
    doctors = {u.id: u for u in db.scalars(select(User).where(User.id.in_(doctor_ids)))}
    for row in db.scalars(select(UserDoctor).where(UserDoctor.user_id == user.id)):
        db.delete(row)
    db.flush()
    for d in dict.fromkeys(doctor_ids):
        doc = doctors.get(d)
        if doc is None or d == user.id:
            raise AppError("Choose doctors of this hospital (not the person themselves).", status_code=422)
        if not doc.can("clinical.treating"):
            raise AppError(f"{doc.full_name} is not a treating doctor.", status_code=422)
        db.add(UserDoctor(user_id=user.id, doctor_id=d))


def set_members(db: Session, department: Department, user_ids: list[str]) -> None:
    valid = {u.id for u in db.scalars(select(User).where(User.id.in_(user_ids)))}
    for row in db.scalars(select(UserDepartment).where(UserDepartment.department_id == department.id)):
        db.delete(row)
    db.flush()
    for uid in dict.fromkeys(user_ids):
        if uid in valid:
            db.add(UserDepartment(user_id=uid, department_id=department.id))


def route_order(db: Session, category: str, branch_id: str | None = None) -> str | None:
    """The department an order of this category goes to: one of the right kind, at the same branch if there is one."""
    kind = ORDER_ROUTING.get(category)
    if kind is None:
        return None
    options = list(
        db.scalars(
            select(Department)
            .where(Department.kind == kind, Department.is_active.is_(True))
            .order_by(Department.created_at)
        )
    )
    for d in options:
        if branch_id and d.branch_id == branch_id:
            return d.id
    for d in options:
        if d.branch_id is None:
            return d.id
    return options[0].id if options else None


def modules_off_for(db: Session, user: User) -> set[str]:
    """Department layer of the module switches: off for a person when every department they work in has it off.
    People in no department are not affected."""
    deps = of_user(db, user.id)
    if not deps:
        return set()
    off = set(deps[0].modules_off or [])
    for d in deps[1:]:
        off &= set(d.modules_off or [])
    return off
