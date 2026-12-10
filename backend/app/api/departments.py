"""Departments: OPD, radiology, lab, cardiology, wards… (M2.1). Administrators manage them; everyone signed in can
list them (booking and ordering pick a department)."""

from __future__ import annotations

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field
from sqlalchemy import func, select

from app.api.deps import DB, AdminUser, CurrentUser, client_ip
from app.models import Appointment, Department, Order, User, UserDepartment
from app.models.org import DEPARTMENT_KINDS
from app.services import audit, scope
from app.services import departments as svc
from app.services import orders as orders_svc

router = APIRouter(prefix="/api/departments", tags=["departments"])


class DepartmentIn(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    kind: str = "opd"
    branch_id: str | None = None
    rooms: str | None = Field(default=None, max_length=300)
    hours: str | None = Field(default=None, max_length=200)
    phone: str | None = Field(default=None, max_length=60)
    modules_off: list[str] = []
    member_ids: list[str] | None = None


class DepartmentUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=120)
    kind: str | None = None
    branch_id: str | None = None
    clear_branch: bool = False
    rooms: str | None = None
    hours: str | None = None
    phone: str | None = None
    modules_off: list[str] | None = None
    is_active: bool | None = None
    member_ids: list[str] | None = None


def department_out(db, d: Department, full: bool = False) -> dict:
    out = {
        "id": d.id,
        "name": d.name,
        "kind": d.kind,
        "kind_label": svc.KIND_LABEL.get(d.kind, d.kind),
        "branch_id": d.branch_id,
        "rooms": d.rooms,
        "hours": d.hours,
        "phone": d.phone,
        "modules_off": d.modules_off or [],
        "is_active": d.is_active,
        "members": db.scalar(
            select(func.count()).select_from(UserDepartment).where(UserDepartment.department_id == d.id)
        )
        or 0,
    }
    if full:
        out["people"] = [
            {"id": u.id, "full_name": u.full_name, "role": u.role, "role_name": u.role_ref.name if u.role_ref else None}
            for u in svc.members(db, d.id)
        ]
        out["open_orders"] = (
            db.scalar(
                select(func.count())
                .select_from(Order)
                .where(Order.department_id == d.id, Order.status.in_(orders_svc.ACTIVE))
            )
            or 0
        )
    return out


def _get(db, department_id: str) -> Department:
    d = db.get(Department, department_id)
    if d is None:
        raise HTTPException(404, "No such department")
    return d


@router.get("/kinds")
def kinds(_: CurrentUser):
    return [{"value": k, "label": svc.KIND_LABEL[k]} for k in DEPARTMENT_KINDS]


@router.get("")
def list_departments(db: DB, _: CurrentUser, include_inactive: bool = False):
    stmt = select(Department).order_by(Department.name)
    if not include_inactive:
        stmt = stmt.where(Department.is_active.is_(True))
    return [department_out(db, d) for d in db.scalars(stmt)]


@router.get("/bookable")
def bookable(db: DB, user: CurrentUser):
    """Doctors and departments this person can book patients with: everyone for hospital-wide staff, only their own
    doctors and departments for assigned staff (M2.2). ``default`` is what a booking without a choice goes to."""
    sc = scope.current(db)
    doctors = [
        u
        for u in db.scalars(select(User).where(User.is_active.is_(True)).order_by(User.full_name))
        if u.can("clinical.treating") and (sc is None or u.id in sc.doctors)
    ]
    stmt = select(Department).where(Department.is_active.is_(True)).order_by(Department.name)
    depts = [d for d in db.scalars(stmt) if sc is None or d.id in sc.departments]
    default = None
    if user.can("clinical.treating"):
        default = {"clinician_id": user.id}
    elif sc is not None and len(doctors) == 1:
        default = {"clinician_id": doctors[0].id}
    elif sc is not None and not doctors and len(depts) == 1:
        default = {"department_id": depts[0].id}
    return {
        "scoped": sc is not None,
        "doctors": [{"id": u.id, "full_name": u.full_name, "specialty": u.specialty} for u in doctors],
        "departments": [{"id": d.id, "name": d.name, "kind": d.kind} for d in depts],
        "default": default,
    }


@router.get("/{department_id}")
def get_department(department_id: str, db: DB, _: AdminUser):
    return department_out(db, _get(db, department_id), full=True)


@router.post("", status_code=201)
def create_department(body: DepartmentIn, request: Request, db: DB, admin: AdminUser):
    data = svc.validate(db, body.model_dump(exclude={"member_ids"}))
    d = Department(**data)
    db.add(d)
    db.flush()
    if body.member_ids is not None:
        svc.set_members(db, d, body.member_ids)
    db.commit()
    audit.record(
        db,
        admin,
        "department.create",
        f"Created department {d.name}",
        entity_type="department",
        entity_id=d.id,
        ip=client_ip(request),
    )
    return department_out(db, d, full=True)


@router.patch("/{department_id}")
def update_department(department_id: str, body: DepartmentUpdate, request: Request, db: DB, admin: AdminUser):
    d = _get(db, department_id)
    changes = body.model_dump(exclude_unset=True, exclude={"member_ids", "clear_branch"})
    changes = svc.validate(db, changes, current=d)
    for k, v in changes.items():
        if v is not None or k in ("rooms", "hours", "phone"):
            setattr(d, k, v)
    if body.clear_branch:
        d.branch_id = None
    if body.member_ids is not None:
        svc.set_members(db, d, body.member_ids)
        changes["members"] = len(body.member_ids)
    db.commit()
    audit.record(
        db,
        admin,
        "department.update",
        f"Updated department {d.name}",
        entity_type="department",
        entity_id=d.id,
        details=changes,
        ip=client_ip(request),
    )
    return department_out(db, d, full=True)


@router.delete("/{department_id}", status_code=204)
def delete_department(department_id: str, request: Request, db: DB, admin: AdminUser):
    """Only an unused department can be deleted; otherwise switch it off (history keeps pointing at it)."""
    d = _get(db, department_id)
    used = (db.scalar(select(func.count()).select_from(Order).where(Order.department_id == d.id)) or 0) + (
        db.scalar(select(func.count()).select_from(Appointment).where(Appointment.department_id == d.id)) or 0
    )
    if used:
        raise HTTPException(409, "This department has appointments or orders. Switch it off instead of deleting it.")
    name = d.name
    db.delete(d)
    db.commit()
    audit.record(
        db, admin, "department.delete", f"Deleted department {name}", entity_type="department", entity_id=department_id
    )
