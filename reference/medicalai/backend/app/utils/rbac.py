"""
Role-Based Access Control (RBAC) & Scope Enforcement Utilities.
Defines role constants, permission matrix, and FastAPI dependency guards.
"""

from enum import Enum
from typing import List, Set, Optional, Union
from fastapi import Depends, HTTPException, status

from app.models.doctor import Doctor
from app.api.v1.endpoints.auth import get_current_doctor


class Role(str, Enum):
    SUPERADMIN = "superadmin"
    ADMIN = "admin"
    RECEPTIONIST = "receptionist"
    DOCTOR = "doctor"


# Permission catalog across platform resources
PERMISSIONS = {
    Role.SUPERADMIN.value: {
        "hospitals:read", "hospitals:create", "hospitals:update", "hospitals:delete",
        "platform:telemetry", "platform:config",
        "users:read_all", "users:create", "users:update_all", "users:delete_all",
        "patients:read_all", "patients:write_all", "patients:delete_all",
        "scans:read_all", "scans:verify_all",
        "encounters:read_all", "encounters:create", "encounters:release",
    },
    Role.ADMIN.value: {
        "hospitals:read_own", "hospitals:update_own",
        "hospital:telemetry",
        "users:read_hospital", "users:create_hospital", "users:update_hospital",
        "patients:read_hospital", "patients:write_hospital", "patients:reassign",
        "scans:read_hospital",
        "encounters:read_hospital",
    },
    Role.RECEPTIONIST.value: {
        "doctors:read_availability",
        "patients:read_hospital", "patients:admit", "patients:update_intake",
        "scans:upload",
    },
    Role.DOCTOR.value: {
        "doctors:status_toggle",
        "patients:read_assigned", "patients:read_hospital",
        "scans:read_assigned", "scans:verify", "scans:upload",
        "encounters:read_assigned", "encounters:create", "encounters:release",
        "chat:rag_query",
    },
}


def has_permission(role: str, permission: str) -> bool:
    """Check if a given role possesses a specific permission string."""
    role_normalized = role.lower()
    perms = PERMISSIONS.get(role_normalized, set())
    return permission in perms


def require_role(*allowed_roles: Union[Role, str], allow_superadmin: bool = True):
    """
    FastAPI Dependency Factory that checks if the authenticated user has one of the required roles.
    If allow_superadmin is True (default), SuperAdmin can access the endpoint regardless.
    """
    allowed_set: Set[str] = {
        r.value.lower() if isinstance(r, Role) else str(r).lower()
        for r in allowed_roles
    }
    if allow_superadmin:
        allowed_set.add(Role.SUPERADMIN.value)

    async def _role_guard(current_user: Doctor = Depends(get_current_doctor)) -> Doctor:
        user_role = current_user.role.lower()
        if user_role not in allowed_set:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Access denied: Role '{current_user.role}' is not authorized. Required: {sorted(list(allowed_set))}",
            )
        return current_user

    return _role_guard


async def require_hospital_scope(
    current_user: Doctor = Depends(get_current_doctor),
) -> Optional[str]:
    """
    FastAPI Dependency: Ensures staff users are bound to a valid hospital organization.
    Returns the hospital_id, or None if user is SuperAdmin.
    """
    if current_user.role.lower() == Role.SUPERADMIN.value:
        return current_user.hospital_id  # SuperAdmin can be unassigned (None) or assigned

    if not current_user.hospital_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"Account '{current_user.username}' is not assigned to any hospital organization.",
        )
    return current_user.hospital_id


def check_self_or_admin(target_user_id: str, current_user: Doctor) -> bool:
    """
    Verify whether the current user is operating on their own resource or is an Admin/SuperAdmin.
    """
    if current_user.role.lower() in [Role.SUPERADMIN.value, Role.ADMIN.value]:
        return True
    if current_user.id == target_user_id:
        return True
    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="Permission denied: You can only view or modify your own profile.",
    )
