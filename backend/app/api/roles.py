"""Roles and permissions: the hospital administrator builds roles by ticking permissions."""

from __future__ import annotations

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import func, select

from app.api.deps import DB, AdminUser, CurrentUser
from app.core import permissions
from app.models import Role, User
from app.services import audit

router = APIRouter(prefix="/api", tags=["roles"])


class RoleIn(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    description: str | None = Field(None, max_length=500)
    base_role: str = "viewer"
    permissions: list[str] = []
    is_active: bool = True


class RoleUpdate(BaseModel):
    name: str | None = Field(None, min_length=1, max_length=80)
    description: str | None = Field(None, max_length=500)
    base_role: str | None = None
    permissions: list[str] | None = None
    is_active: bool | None = None


def _people(db, *where) -> list[dict]:
    """Who is in a role (for the roles screen); the first 100 by name."""
    stmt = select(User).where(User.is_support.is_(False), *where).order_by(User.full_name).limit(100)
    return [{"id": u.id, "full_name": u.full_name, "is_active": u.is_active} for u in db.scalars(stmt)]


def _out(db, r: Role) -> dict:
    users = db.scalar(select(func.count()).select_from(User).where(User.role_id == r.id)) or 0
    return {
        "people": _people(db, User.role_id == r.id),
        "id": r.id,
        "name": r.name,
        "description": r.description,
        "base_role": r.base_role,
        "permissions": list(r.permissions or []),
        "is_active": r.is_active,
        "user_count": users,
        "builtin": False,
    }


@router.get("/permissions")
def permission_catalog(_: CurrentUser):
    """Every permission that can be put into a role, grouped by module."""
    return [{"key": p.key, "module": p.module, "label": p.label, "planned": p.planned} for p in permissions.CATALOG]


@router.get("/roles")
def list_roles(admin: AdminUser, db: DB):
    """The four built-in roles (fixed) followed by the hospital's own roles."""
    builtin = [
        {
            "id": None,
            "key": key,
            "name": permissions.BUILTIN_LABEL[key],
            "description": None,
            "base_role": key,
            "permissions": sorted(perms),
            "is_active": True,
            "user_count": db.scalar(
                select(func.count())
                .select_from(User)
                .where(User.role == key, User.role_id.is_(None), User.is_support.is_(False))
            )
            or 0,
            "builtin": True,
            "people": _people(db, User.role == key, User.role_id.is_(None)),
        }
        for key, perms in permissions.BUILTIN.items()
    ]
    custom = [_out(db, r) for r in db.scalars(select(Role).order_by(Role.name))]
    return builtin + custom


@router.get("/roles/templates")
def role_templates(admin: AdminUser):
    """Starting points (nurse, radiologist, receptionist…) that can be copied into editable roles."""
    return list(permissions.TEMPLATES)


def _check(perms: list[str], base_role: str) -> list[str]:
    try:
        return permissions.validate(perms, base_role)
    except ValueError as e:
        raise HTTPException(400, str(e)) from e


@router.post("/roles", status_code=201)
def create_role(body: RoleIn, admin: AdminUser, db: DB):
    name = body.name.strip()
    if db.scalars(select(Role).where(func.lower(Role.name) == name.lower())).first() or name.lower() in {
        v.lower() for v in permissions.BUILTIN_LABEL.values()
    }:
        raise HTTPException(409, "A role with this name already exists.")
    role = Role(
        name=name,
        description=body.description,
        base_role=body.base_role,
        permissions=_check(body.permissions, body.base_role),
        is_active=body.is_active,
    )
    db.add(role)
    db.commit()
    audit.record(
        db,
        admin,
        "role.create",
        f"Created role {name}",
        entity_type="role",
        entity_id=role.id,
        details={"permissions": role.permissions},
    )
    return _out(db, role)


@router.patch("/roles/{role_id}")
def update_role(role_id: str, body: RoleUpdate, admin: AdminUser, db: DB):
    role = db.get(Role, role_id)
    if role is None:
        raise HTTPException(404, "Role not found")
    changes = body.model_dump(exclude_unset=True)
    if "name" in changes:
        taken = db.scalars(select(Role).where(func.lower(Role.name) == changes["name"].strip().lower())).first()
        if (taken and taken.id != role.id) or changes["name"].strip().lower() in {
            v.lower() for v in permissions.BUILTIN_LABEL.values()
        }:
            raise HTTPException(409, "A role with this name already exists.")
        role.name = changes["name"].strip()
    base = changes.get("base_role", role.base_role)
    perms = _check(changes.get("permissions", list(role.permissions or [])), base)
    members = list(db.scalars(select(User).where(User.role_id == role.id)))
    if admin.role_id == role.id and "admin.manage" not in perms:
        raise HTTPException(400, "You can't remove administrator access from your own role.")
    if changes.get("is_active") is False and members:
        raise HTTPException(400, "Move the people in this role to another role before switching it off.")
    if members and (base != role.base_role or set(perms) != set(role.permissions or [])):
        from app.services import licensing

        old_cls = licensing.seat_class(role.base_role, role.permissions or [])
        new_cls = licensing.seat_class(base, perms)
        active = [u for u in members if u.is_active]
        if active and new_cls and new_cls != old_cls:
            # every member moves into the new seat class at once
            current = licensing._seat_counts(db)[new_cls]
            licensing._enforce(db, new_cls, current + len(active) - 1, new_cls)
    role.base_role, role.permissions = base, perms
    if "description" in changes:
        role.description = changes["description"]
    if "is_active" in changes:
        role.is_active = changes["is_active"]
    for u in members:  # keep the seat / MFA class in step with the role
        u.role = base
    db.commit()
    audit.record(
        db,
        admin,
        "role.update",
        f"Updated role {role.name}",
        entity_type="role",
        entity_id=role.id,
        details={k: v for k, v in changes.items()},
    )
    return _out(db, role)


@router.delete("/roles/{role_id}", status_code=204)
def delete_role(role_id: str, admin: AdminUser, db: DB):
    role = db.get(Role, role_id)
    if role is None:
        raise HTTPException(404, "Role not found")
    if db.scalar(select(func.count()).select_from(User).where(User.role_id == role.id)):
        raise HTTPException(400, "People are still in this role. Move them to another role first.")
    name = role.name
    db.delete(role)
    db.commit()
    audit.record(db, admin, "role.delete", f"Deleted role {name}", entity_type="role", entity_id=role_id)
