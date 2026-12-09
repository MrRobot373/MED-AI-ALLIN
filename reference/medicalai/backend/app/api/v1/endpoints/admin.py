"""
System Administration & Application Governance API Endpoints.
Provides platform telemetry, user/doctor management, patient reassignment,
runtime configuration, and audit logging.
"""

import uuid
from datetime import datetime
from typing import List, Optional, Dict, Any
from pydantic import BaseModel, EmailStr, field_validator
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, func, or_, update, delete

from app.config import settings
from app.database import get_db, async_session
from app.models.doctor import Doctor
from app.models.radiology import Patient, RadiologyScan, AuditLog
from app.models.hospital import Hospital
from app.models.department import Department, DepartmentStaff
from app.schemas.prescription_layout import (
    PrescriptionLayoutSchema,
    PrescriptionLayoutUpdateRequest,
    PrescriptionLayoutResponse,
    TestPrintPayloadResponse,
    get_default_prescription_layout,
)
from app.api.v1.endpoints.auth import get_current_doctor
from app.utils.auth import hash_password


async def require_admin(doctor: Doctor = Depends(get_current_doctor)) -> Doctor:
    """RBAC Dependency: Require the authenticated user to hold an 'admin' or 'superadmin' role."""
    if doctor.role not in ["admin", "superadmin"]:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"Access denied: Account '{doctor.username}' with role '{doctor.role}' does not have Administrator privileges.",
        )
    return doctor


router = APIRouter(
    prefix="/admin",
    tags=["System Administration"],
    dependencies=[Depends(require_admin)],
)


# In-memory runtime application config
_runtime_config = {
    "vision_model": "gemini-2.5-flash",
    "use_cloud_vision": settings.USE_CLOUD_VISION,
    "confidence_threshold": 85,
    "clahe_contrast_enhancement": True,
    "critical_alert_notifications": True,
    "hipaa_local_storage_enforced": True,
    "audit_logging_enabled": True,
}


# ── Schemas ──

class AdminUserCreateRequest(BaseModel):
    full_name: str
    username: str
    email: str
    password: str
    specialty: Optional[str] = "Diagnostic Radiology"
    department: Optional[str] = "Medical Imaging"
    role: Optional[str] = "doctor"  # "doctor" | "admin" | "receptionist"
    license_number: Optional[str] = None
    contact_phone: Optional[str] = None
    hospital_id: Optional[str] = None
    availability_status: Optional[str] = "available"

    @field_validator("email")
    @classmethod
    def validate_email_basic(cls, v: str) -> str:
        cleaned = (v or "").strip()
        if "@" not in cleaned or cleaned.startswith("@") or cleaned.endswith("@") or " " in cleaned:
            raise ValueError("Please enter a valid email address (e.g. doctor@hospital.org).")
        return cleaned

    @field_validator("full_name", "username", "password")
    @classmethod
    def validate_non_empty(cls, v: str) -> str:
        cleaned = (v or "").strip()
        if not cleaned:
            raise ValueError("This field cannot be empty.")
        return cleaned


class AdminUserUpdateRequest(BaseModel):
    full_name: Optional[str] = None
    email: Optional[EmailStr] = None
    specialty: Optional[str] = None
    department: Optional[str] = None
    license_number: Optional[str] = None
    contact_phone: Optional[str] = None
    role: Optional[str] = None
    is_active: Optional[bool] = None


class PasswordResetRequest(BaseModel):
    new_password: str


class PatientReassignRequest(BaseModel):
    patient_id: str
    target_doctor_id: Optional[str] = None


class BatchReassignRequest(BaseModel):
    source_doctor_id: str
    target_doctor_id: str


class SystemConfigUpdate(BaseModel):
    confidence_threshold: Optional[int] = None
    clahe_contrast_enhancement: Optional[bool] = None
    critical_alert_notifications: Optional[bool] = None
    use_cloud_vision: Optional[bool] = None


# ── Overview / Stats ──

@router.get("/overview")
async def get_admin_overview(
    current_admin: Doctor = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    """Return comprehensive system stats, hospital capacity metrics, and clinical telemetry."""
    from app.models.hospital import Hospital

    doc_filter = [Doctor.hospital_id == current_admin.hospital_id] if (current_admin.role != "superadmin" and current_admin.hospital_id) else []
    pat_filter = [Patient.hospital_id == current_admin.hospital_id] if (current_admin.role != "superadmin" and current_admin.hospital_id) else []

    # Hospital details
    h_info = {"name": "All Hospitals (SuperAdmin)", "code": "GLOBAL", "tier": "ENTERPRISE"}
    if current_admin.hospital_id:
        h_res = await db.execute(select(Hospital).where(Hospital.id == current_admin.hospital_id))
        h_obj = h_res.scalar_one_or_none()
        if h_obj:
            h_info = {"name": h_obj.name, "code": h_obj.code, "tier": h_obj.subscription_tier}

    # Doctors duty & role breakdown
    d_total = (await db.execute(select(func.count(Doctor.id)).where(*doc_filter))).scalar() or 0
    d_active = (await db.execute(select(func.count(Doctor.id)).where(Doctor.is_active == True, *doc_filter))).scalar() or 0
    d_admins = (await db.execute(select(func.count(Doctor.id)).where(Doctor.role == "admin", *doc_filter))).scalar() or 0
    d_physicians = (await db.execute(select(func.count(Doctor.id)).where(Doctor.role == "doctor", *doc_filter))).scalar() or 0
    d_receptionists = (await db.execute(select(func.count(Doctor.id)).where(Doctor.role == "receptionist", *doc_filter))).scalar() or 0

    # Availability statuses for doctors
    d_available = (await db.execute(select(func.count(Doctor.id)).where(Doctor.role == "doctor", Doctor.availability_status == "available", Doctor.is_active == True, *doc_filter))).scalar() or 0
    d_in_consult = (await db.execute(select(func.count(Doctor.id)).where(Doctor.role == "doctor", Doctor.availability_status == "in_consultation", Doctor.is_active == True, *doc_filter))).scalar() or 0
    d_offline = (await db.execute(select(func.count(Doctor.id)).where(Doctor.role == "doctor", Doctor.availability_status == "offline", *doc_filter))).scalar() or 0

    # Patients lifecycle & queue depth
    p_total = (await db.execute(select(func.count(Patient.id)).where(*pat_filter))).scalar() or 0
    p_assigned = (await db.execute(select(func.count(Patient.id)).where(Patient.doctor_id != None, *pat_filter))).scalar() or 0
    p_unassigned = p_total - p_assigned
    p_queue = (await db.execute(select(func.count(Patient.id)).where(Patient.admission_status.in_(["ADMITTED", "IN_DIAGNOSIS"]), *pat_filter))).scalar() or 0
    p_diagnosed = (await db.execute(select(func.count(Patient.id)).where(Patient.admission_status == "DIAGNOSED_RELEASED", *pat_filter))).scalar() or 0

    # Studies / Scans stats (scans for patients belonging to this hospital)
    if current_admin.role != "superadmin" and current_admin.hospital_id:
        s_total = (await db.execute(
            select(func.count(RadiologyScan.id))
            .join(Patient, RadiologyScan.patient_id == Patient.patient_id)
            .where(Patient.hospital_id == current_admin.hospital_id)
        )).scalar() or 0
        s_verified = (await db.execute(
            select(func.count(RadiologyScan.id))
            .join(Patient, RadiologyScan.patient_id == Patient.patient_id)
            .where(RadiologyScan.status == "VERIFIED", Patient.hospital_id == current_admin.hospital_id)
        )).scalar() or 0
        s_red_flags = (await db.execute(
            select(func.count(RadiologyScan.id))
            .join(Patient, RadiologyScan.patient_id == Patient.patient_id)
            .where(RadiologyScan.has_critical_red_flag == True, Patient.hospital_id == current_admin.hospital_id)
        )).scalar() or 0
        s_discrepancies = (await db.execute(
            select(func.count(RadiologyScan.id))
            .join(Patient, RadiologyScan.patient_id == Patient.patient_id)
            .where(RadiologyScan.has_report_discrepancy == True, Patient.hospital_id == current_admin.hospital_id)
        )).scalar() or 0
    else:
        s_total = (await db.execute(select(func.count(RadiologyScan.id)))).scalar() or 0
        s_verified = (await db.execute(select(func.count(RadiologyScan.id)).where(RadiologyScan.status == "VERIFIED"))).scalar() or 0
        s_red_flags = (await db.execute(select(func.count(RadiologyScan.id)).where(RadiologyScan.has_critical_red_flag == True))).scalar() or 0
        s_discrepancies = (await db.execute(select(func.count(RadiologyScan.id)).where(RadiologyScan.has_report_discrepancy == True))).scalar() or 0

    # Modality counts
    modalities_raw = (await db.execute(select(RadiologyScan.modality, func.count(RadiologyScan.id)).group_by(RadiologyScan.modality))).all()
    modality_breakdown = {m: count for m, count in modalities_raw}

    # DB Storage info
    db_path = settings.DATABASE_PATH
    db_exists = db_path.exists()
    db_size_kb = round(db_path.stat().st_size / 1024, 2) if db_exists else 0

    # Vault info
    vault_dir = settings.STORAGE_VAULT_DIR
    vault_file_count = 0
    vault_size_mb = 0.0
    if vault_dir.exists():
        files = list(vault_dir.rglob("*"))
        vault_file_count = sum(1 for f in files if f.is_file())
        vault_size_mb = round(sum(f.stat().st_size for f in files if f.is_file()) / (1024 * 1024), 2)

    return {
        "status": "healthy",
        "timestamp": datetime.utcnow().isoformat(),
        "hospital": h_info,
        "counts": {
            "doctors_total": d_total,
            "doctors_active": d_active,
            "doctors_inactive": d_total - d_active,
            "physicians_total": d_physicians,
            "receptionists_total": d_receptionists,
            "doctors_available": d_available,
            "doctors_in_consultation": d_in_consult,
            "doctors_offline": d_offline,
            "admins_total": d_admins,
            "patients_total": p_total,
            "patients_assigned": p_assigned,
            "patients_unassigned": p_unassigned,
            "queue_depth": p_queue,
            "diagnosed_today": p_diagnosed,
            "scans_total": s_total,
            "scans_verified": s_verified,
            "scans_awaiting_review": s_total - s_verified,
            "scans_critical_red_flags": s_red_flags,
            "scans_report_discrepancies": s_discrepancies,
        },
        "modality_breakdown": modality_breakdown,
        "database": {
            "type": "SQLite 3 (aiosqlite)",
            "file": str(db_path),
            "size_kb": db_size_kb,
            "tables": ["doctors", "patients", "radiology_scans", "audit_logs", "chat_sessions", "chat_messages", "hospitals", "clinical_encounters"],
        },
        "vault": {
            "path": str(vault_dir),
            "file_count": vault_file_count,
            "size_mb": vault_size_mb,
        },
        "ai_engine": {
            "active_model": _runtime_config["vision_model"],
            "use_cloud_vision": _runtime_config["use_cloud_vision"],
            "has_api_key": bool(settings.GEMINI_API_KEY),
            "confidence_threshold": _runtime_config["confidence_threshold"],
        },
    }


# ── Users & Doctors Management ──

@router.get("/users")
async def list_admin_users(
    current_admin: Doctor = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    """List all registered clinical practitioners and system administrators for this hospital."""
    stmt = select(Doctor).order_by(Doctor.role.desc(), Doctor.full_name.asc())
    if current_admin.role != "superadmin" and current_admin.hospital_id:
        stmt = stmt.where(Doctor.hospital_id == current_admin.hospital_id)

    res = await db.execute(stmt)
    doctors = res.scalars().all()

    users_data = []
    for doc in doctors:
        # Patient count
        p_count = (await db.execute(select(func.count(Patient.id)).where(Patient.doctor_id == doc.id))).scalar() or 0
        # Verified studies count
        s_count = (await db.execute(select(func.count(RadiologyScan.id)).where(RadiologyScan.verified_by.ilike(f"%{doc.full_name}%")))).scalar() or 0

        users_data.append({
            "id": doc.id,
            "username": doc.username,
            "email": doc.email,
            "full_name": doc.full_name,
            "specialty": doc.specialty,
            "department": doc.department,
            "license_number": doc.license_number,
            "contact_phone": doc.contact_phone,
            "role": doc.role,
            "is_active": doc.is_active,
            "hospital_id": doc.hospital_id,
            "availability_status": doc.availability_status,
            "patient_count": p_count,
            "verified_studies_count": s_count,
            "created_at": doc.created_at.isoformat() if doc.created_at else None,
            "updated_at": doc.updated_at.isoformat() if doc.updated_at else None,
        })
    return users_data


@router.post("/users", status_code=status.HTTP_201_CREATED)
async def create_admin_user(
    payload: AdminUserCreateRequest,
    current_admin: Doctor = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    """Create a new doctor or system admin directly from admin panel."""
    # Check duplicate email
    email_clean = payload.email.strip().lower()
    res = await db.execute(select(Doctor).where(func.lower(Doctor.email) == email_clean))
    if res.scalar_one_or_none():
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Email '{payload.email}' already exists.",
        )

    # Check duplicate username
    user_clean = payload.username.strip().lower()
    res_u = await db.execute(select(Doctor).where(func.lower(Doctor.username) == user_clean))
    if res_u.scalar_one_or_none():
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Username '{payload.username}' is already taken.",
        )

    h_id = current_admin.hospital_id if current_admin.role != "superadmin" else (payload.hospital_id or current_admin.hospital_id)

    new_doc = Doctor(
        email=email_clean,
        username=user_clean,
        hashed_password=hash_password(payload.password),
        full_name=payload.full_name.strip(),
        specialty=(payload.specialty or "Diagnostic Radiology").strip(),
        department=(payload.department or "Medical Imaging").strip(),
        role=(payload.role or "doctor").strip(),
        license_number=payload.license_number.strip() if payload.license_number else None,
        contact_phone=payload.contact_phone.strip() if payload.contact_phone else None,
        hospital_id=h_id,
        availability_status=payload.availability_status or "available",
        is_active=True,
    )
    db.add(new_doc)
    await db.flush()
    await _ensure_staff_membership(db, new_doc)
    await db.commit()
    await db.refresh(new_doc)

    if h_id:
        try:
            from app.api.v1.endpoints.events import event_hub
            await event_hub.broadcast(
                h_id,
                "STAFF_ADDED",
                {
                    "user_id": new_doc.id,
                    "full_name": new_doc.full_name,
                    "role": new_doc.role,
                    "hospital_id": new_doc.hospital_id,
                    "availability_status": new_doc.availability_status,
                },
            )
        except Exception:
            pass

    return {
        "message": f"Practitioner '{new_doc.full_name}' created successfully.",
        "user_id": new_doc.id,
        "username": new_doc.username,
        "role": new_doc.role,
        "hospital_id": new_doc.hospital_id,
        "availability_status": new_doc.availability_status,
    }


@router.patch("/users/{user_id}")
async def update_admin_user(
    user_id: str,
    payload: AdminUserUpdateRequest,
    current_admin: Doctor = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    """Update user role, status (activate/suspend), department or info."""
    res = await db.execute(select(Doctor).where(Doctor.id == user_id))
    doc = res.scalar_one_or_none()
    if not doc:
        raise HTTPException(status_code=404, detail="User not found.")

    if current_admin.role != "superadmin" and current_admin.hospital_id:
        if doc.hospital_id != current_admin.hospital_id:
            raise HTTPException(status_code=403, detail="Cannot manage practitioners from another hospital.")

    if payload.full_name is not None:
        doc.full_name = payload.full_name.strip()
    if payload.email is not None:
        doc.email = str(payload.email).strip().lower()
    if payload.specialty is not None:
        doc.specialty = payload.specialty.strip()
    if payload.department is not None:
        doc.department = payload.department.strip()
        await _ensure_staff_membership(db, doc)
    if payload.license_number is not None:
        doc.license_number = payload.license_number.strip()
    if payload.contact_phone is not None:
        doc.contact_phone = payload.contact_phone.strip()
    if payload.role is not None:
        doc.role = payload.role
    if payload.is_active is not None:
        doc.is_active = payload.is_active

    await db.commit()
    await db.refresh(doc)
    return {
        "message": "User updated successfully.",
        "id": doc.id,
        "is_active": doc.is_active,
        "role": doc.role,
    }


@router.patch("/users/{user_id}/toggle-status")
async def toggle_user_active_status(
    user_id: str,
    current_admin: Doctor = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    """Quick 1-click toggle to activate or suspend a doctor account."""
    res = await db.execute(select(Doctor).where(Doctor.id == user_id))
    doc = res.scalar_one_or_none()
    if not doc:
        raise HTTPException(status_code=404, detail="User not found.")

    if current_admin.role != "superadmin" and current_admin.hospital_id:
        if doc.hospital_id != current_admin.hospital_id:
            raise HTTPException(status_code=403, detail="Cannot manage practitioners from another hospital.")

    doc.is_active = not doc.is_active
    await db.commit()
    return {
        "id": doc.id,
        "full_name": doc.full_name,
        "is_active": doc.is_active,
        "message": f"Account '{doc.full_name}' is now {'Active' if doc.is_active else 'Suspended'}.",
    }


@router.patch("/users/{user_id}/toggle-role")
async def toggle_user_role(
    user_id: str,
    current_admin: Doctor = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    """Toggle a user's role between 'doctor' and 'admin'."""
    res = await db.execute(select(Doctor).where(Doctor.id == user_id))
    doc = res.scalar_one_or_none()
    if not doc:
        raise HTTPException(status_code=404, detail="User not found.")

    if current_admin.role != "superadmin" and current_admin.hospital_id:
        if doc.hospital_id != current_admin.hospital_id:
            raise HTTPException(status_code=403, detail="Cannot manage practitioners from another hospital.")

    doc.role = "admin" if doc.role == "doctor" else "doctor"
    await db.commit()
    return {
        "id": doc.id,
        "full_name": doc.full_name,
        "role": doc.role,
        "message": f"Role for '{doc.full_name}' changed to {doc.role}.",
    }


@router.post("/users/{user_id}/reset-password")
async def reset_user_password(
    user_id: str,
    payload: PasswordResetRequest,
    current_admin: Doctor = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    """Admin password reset for a practitioner."""
    if len(payload.new_password) < 6:
        raise HTTPException(status_code=400, detail="Password must be at least 6 characters.")

    res = await db.execute(select(Doctor).where(Doctor.id == user_id))
    doc = res.scalar_one_or_none()
    if not doc:
        raise HTTPException(status_code=404, detail="User not found.")

    if current_admin.role != "superadmin" and current_admin.hospital_id:
        if doc.hospital_id != current_admin.hospital_id:
            raise HTTPException(status_code=403, detail="Cannot manage practitioners from another hospital.")

    doc.hashed_password = hash_password(payload.new_password)
    await db.commit()
    return {"message": f"Password reset successfully for {doc.full_name}."}


@router.delete("/users/{user_id}")
async def delete_or_deactivate_user(
    user_id: str,
    reassign_to_id: Optional[str] = None,
    current_admin: Doctor = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    """Deactivate or remove a user and reassign their patients to another practitioner."""
    res = await db.execute(select(Doctor).where(Doctor.id == user_id))
    doc = res.scalar_one_or_none()
    if not doc:
        raise HTTPException(status_code=404, detail="User not found.")

    if current_admin.role != "superadmin" and current_admin.hospital_id:
        if doc.hospital_id != current_admin.hospital_id:
            raise HTTPException(status_code=403, detail="Cannot manage practitioners from another hospital.")

    # Reassign patients if target provided
    if reassign_to_id:
        await db.execute(
            update(Patient)
            .where(Patient.doctor_id == user_id)
            .values(doctor_id=reassign_to_id)
        )
    else:
        # Detach patients
        await db.execute(
            update(Patient)
            .where(Patient.doctor_id == user_id)
            .values(doctor_id=None)
        )

    # Deactivate account instead of hard deletion to maintain audit integrity
    doc.is_active = False
    await db.commit()

    return {"message": f"Doctor '{doc.full_name}' has been archived and patients reassigned."}


# ── Patient Allocation & Governance ──

@router.get("/patients")
async def list_admin_patients(
    current_admin: Doctor = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    """List all hospital patients with assigned doctor information and scan counts."""
    stmt = select(Patient).order_by(Patient.full_name.asc())
    if current_admin.role != "superadmin" and current_admin.hospital_id:
        stmt = stmt.where(Patient.hospital_id == current_admin.hospital_id)

    res = await db.execute(stmt)
    patients = res.scalars().all()

    # Get doctors map for fast lookup
    doc_stmt = select(Doctor)
    if current_admin.role != "superadmin" and current_admin.hospital_id:
        doc_stmt = doc_stmt.where(Doctor.hospital_id == current_admin.hospital_id)
    doc_res = await db.execute(doc_stmt)
    doc_map = {d.id: d.full_name for d in doc_res.scalars().all()}

    output = []
    for p in patients:
        s_count = (await db.execute(select(func.count(RadiologyScan.id)).where(RadiologyScan.patient_id == p.patient_id))).scalar() or 0
        output.append({
            "id": p.id,
            "patient_id": p.patient_id,
            "full_name": p.full_name,
            "dob": p.dob,
            "gender": p.gender,
            "blood_group": p.blood_group,
            "contact_phone": p.contact_phone,
            "email": p.email,
            "admission_status": p.admission_status or "ADMITTED",
            "doctor_id": p.doctor_id,
            "doctor_name": doc_map.get(p.doctor_id, "Unassigned"),
            "scans_count": s_count,
            "created_at": p.created_at.isoformat() if p.created_at else None,
        })
    return output


@router.post("/patients/reassign")
async def reassign_patient(
    payload: PatientReassignRequest,
    current_admin: Doctor = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    """Reassign a single patient to another doctor."""
    res = await db.execute(select(Patient).where(Patient.patient_id == payload.patient_id))
    patient = res.scalar_one_or_none()
    if not patient:
        raise HTTPException(status_code=404, detail="Patient not found.")

    if current_admin.role != "superadmin" and current_admin.hospital_id:
        if patient.hospital_id != current_admin.hospital_id:
            raise HTTPException(status_code=403, detail="Cannot reassign patients from another hospital.")

    target_doc_name = "Unassigned"
    if payload.target_doctor_id:
        d_res = await db.execute(select(Doctor).where(Doctor.id == payload.target_doctor_id))
        target_doc = d_res.scalar_one_or_none()
        if not target_doc:
            raise HTTPException(status_code=404, detail="Target doctor not found.")
        if current_admin.role != "superadmin" and current_admin.hospital_id:
            if target_doc.hospital_id != current_admin.hospital_id:
                raise HTTPException(status_code=403, detail="Target doctor must belong to your hospital.")
        target_doc_name = target_doc.full_name

    patient.doctor_id = payload.target_doctor_id
    await db.commit()

    return {
        "message": f"Patient '{patient.full_name}' successfully reassigned to {target_doc_name}.",
        "patient_id": patient.patient_id,
        "doctor_id": patient.doctor_id,
        "doctor_name": target_doc_name,
    }


@router.post("/patients/batch-reassign")
async def batch_reassign_patients(
    payload: BatchReassignRequest,
    current_admin: Doctor = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    """Batch reassign all patients from one practitioner to another."""
    where_clauses = [Patient.doctor_id == payload.source_doctor_id]
    if current_admin.role != "superadmin" and current_admin.hospital_id:
        where_clauses.append(Patient.hospital_id == current_admin.hospital_id)

    res = await db.execute(
        update(Patient)
        .where(*where_clauses)
        .values(doctor_id=payload.target_doctor_id)
    )
    await db.commit()
    return {
        "message": "Patients successfully transferred to new attending physician.",
        "patients_reassigned": res.rowcount,
    }


# ── Audit Trail & Activity Log ──

@router.get("/audit-logs")
async def get_admin_audit_logs(
    limit: int = 50,
    current_admin: Doctor = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    """Return chronological clinical audit trail scoped to the administrator's hospital."""
    stmt = (
        select(AuditLog)
        .join(RadiologyScan, AuditLog.scan_id == RadiologyScan.id)
        .join(Patient, RadiologyScan.patient_id == Patient.patient_id)
        .order_by(AuditLog.timestamp.desc())
        .limit(min(max(1, limit), 200))
    )
    if current_admin.role != "superadmin" and current_admin.hospital_id:
        stmt = stmt.where(Patient.hospital_id == current_admin.hospital_id)
    res = await db.execute(stmt)
    logs = res.scalars().all()

    return [
        {
            "id": log.id,
            "action": log.action,
            "actor": log.actor,
            "timestamp": log.timestamp.isoformat() if log.timestamp else None,
            "scan_id": log.scan_id,
            "details": log.details,
        }
        for log in logs
    ]


# ── System Runtime Configuration ──

@router.get("/settings")
async def get_system_settings():
    """Return runtime system settings."""
    return _runtime_config


@router.patch("/settings")
async def update_system_settings(payload: SystemConfigUpdate):
    """Update runtime system settings (AI confidence threshold, vision pipeline, etc.)."""
    if payload.confidence_threshold is not None:
        _runtime_config["confidence_threshold"] = max(50, min(99, payload.confidence_threshold))
    if payload.clahe_contrast_enhancement is not None:
        _runtime_config["clahe_contrast_enhancement"] = payload.clahe_contrast_enhancement
    if payload.critical_alert_notifications is not None:
        _runtime_config["critical_alert_notifications"] = payload.critical_alert_notifications
    # External cloud vision remains disabled to enforce strict local/Tailscale PHI isolation
    _runtime_config["use_cloud_vision"] = False

    return {
        "message": "System settings updated successfully.",
        "settings": _runtime_config,
    }


# ── Hospital Prescription Layout Studio Endpoints (Multi-Tenant) ──

async def _get_admin_hospital(current_admin: Doctor, db: AsyncSession) -> Hospital:
    """Helper to locate the hospital record scoped to the authenticated administrator."""
    if current_admin.hospital_id:
        res = await db.execute(select(Hospital).where(Hospital.id == current_admin.hospital_id))
        hospital = res.scalar_one_or_none()
        if hospital:
            return hospital

    # If superadmin or missing hospital_id, retrieve the first registered hospital
    res = await db.execute(select(Hospital).order_by(Hospital.created_at.asc()))
    hospital = res.scalars().first()
    if not hospital:
        hospital = Hospital(
            id="default-hospital-id",
            name="Life Care Medico Hospital",
            code="LCM-DEFAULT",
            subscription_tier="ENTERPRISE",
            enabled_modules=["admissions", "workstation", "radiology", "scan_chat"],
            prescription_layout=get_default_prescription_layout(),
        )
        db.add(hospital)
        await db.commit()
        await db.refresh(hospital)
    return hospital


@router.get("/hospital/prescription-layout", response_model=PrescriptionLayoutResponse)
async def get_hospital_prescription_layout(
    admin: Doctor = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    """
    Returns the active hospital's prescription layout configuration.
    Falls back to the canonical Apollo Standard template if not previously configured.
    """
    hospital = await _get_admin_hospital(admin, db)
    layout = hospital.prescription_layout or get_default_prescription_layout()
    return PrescriptionLayoutResponse(
        status="success",
        hospital_id=hospital.id,
        hospital_name=hospital.name,
        layout=layout,
    )


@router.put("/hospital/prescription-layout", response_model=PrescriptionLayoutResponse)
async def update_hospital_prescription_layout(
    payload: PrescriptionLayoutUpdateRequest,
    admin: Doctor = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    """
    Updates and persists the prescription layout for the administrator's assigned hospital.
    Validates layout structure before saving.
    """
    hospital = await _get_admin_hospital(admin, db)

    # Validate layout dictionary via Pydantic model
    validated_schema = PrescriptionLayoutSchema(**payload.layout)
    layout_dict = (
        validated_schema.model_dump()
        if hasattr(validated_schema, "model_dump")
        else validated_schema.dict()
    )

    hospital.prescription_layout = layout_dict
    await db.commit()
    await db.refresh(hospital)

    return PrescriptionLayoutResponse(
        status="success",
        hospital_id=hospital.id,
        hospital_name=hospital.name,
        layout=hospital.prescription_layout,
    )


@router.post("/hospital/prescription-layout/reset", response_model=PrescriptionLayoutResponse)
async def reset_hospital_prescription_layout(
    admin: Doctor = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    """
    Resets the hospital's prescription layout back to standard default template.
    """
    hospital = await _get_admin_hospital(admin, db)
    default_layout = get_default_prescription_layout()
    hospital.prescription_layout = default_layout
    await db.commit()
    await db.refresh(hospital)

    return PrescriptionLayoutResponse(
        status="success",
        hospital_id=hospital.id,
        hospital_name=hospital.name,
        layout=default_layout,
    )


@router.post("/hospital/prescription-layout/test-print", response_model=TestPrintPayloadResponse)
async def get_test_print_payload(
    payload: Optional[PrescriptionLayoutUpdateRequest] = None,
    admin: Doctor = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    """
    Validates a layout and returns a hydrated mock clinical dataset for interactive test printing.
    """
    hospital = await _get_admin_hospital(admin, db)
    if payload and payload.layout:
        validated_schema = PrescriptionLayoutSchema(**payload.layout)
        layout = (
            validated_schema.model_dump()
            if hasattr(validated_schema, "model_dump")
            else validated_schema.dict()
        )
    else:
        layout = hospital.prescription_layout or get_default_prescription_layout()

    mock_clinical_data = {
        "hospital": {
            "name": hospital.name or "Life Care Medico Hospital",
            "tagline": layout.get("header", {}).get("customTagline") or "Center for Diagnostic Medicine & Clinical AI",
            "accreditation": layout.get("header", {}).get("customAccreditation") or "NABH & ISO-9001 Accredited Healthcare Facility",
            "helpline": layout.get("header", {}).get("customHelpline") or "+1 (555) 019-2000",
            "email": hospital.contact_email or "outpatient@lifecare.org",
            "address": hospital.address or "742 Healthcare Boulevard, Medical District, Suite 400",
        },
        "doctor": {
            "full_name": admin.full_name or "Dr. Robert Chen, MD",
            "specialty": admin.specialty or "Internal Medicine & Diagnostics",
            "department": admin.department or "General OPD",
            "license_number": admin.license_number or "SMC-2018-84920",
            "room": getattr(admin, "room", "Room 104 - OPD"),
        },
        "patient": {
            "patient_id": "PT-SAMPLE-9402",
            "full_name": "Sarah Connor",
            "age": 38,
            "gender": "Female",
            "blood_group": "B+",
            "contact_phone": "+1 (555) 019-4821",
            "allergies": ["Penicillin (Severe Angioedema)", "Sulfa Drugs"],
            "vitals": {
                "blood_pressure": "120/80 mmHg",
                "pulse": "74 bpm",
                "temperature": "98.6 °F",
                "spo2": "99%",
                "weight": "62 kg",
            },
        },
        "visit": {
            "rx_number": "RX-2026-94821",
            "date": datetime.utcnow().strftime("%Y-%m-%d"),
            "diagnosis": "Acute Upper Respiratory Infection with Bronchospasm. Rule out secondary bacterial infection.",
            "next_visit": "After 5 days for clinical review or if symptoms worsen.",
            "advice": [
                "Warm saline gargles 3 times daily.",
                "Steam inhalation twice daily before bedtime.",
                "Maintain adequate hydration with warm fluids (2.5L daily).",
                "Avoid cold beverages, dust, and allergen exposure.",
            ],
            "medications": [
                {
                    "name": "Amoxicillin & Clavulanate (Augmentin 625mg)",
                    "generic_name": "Amoxicillin (500mg) + Clavulanic Acid (125mg)",
                    "dosage": "625 mg",
                    "frequency": "BID (1-0-1)",
                    "duration": "5 Days",
                    "meal_timing": "After meals",
                    "instructions": "Complete full course even if symptoms resolve.",
                },
                {
                    "name": "Levocetirizine + Montelukast (Montair-LC)",
                    "generic_name": "Levocetirizine (5mg) + Montelukast (10mg)",
                    "dosage": "1 Tablet",
                    "frequency": "Once daily (0-0-1)",
                    "duration": "5 Days",
                    "meal_timing": "Night after food",
                    "instructions": "May cause mild drowsiness. Avoid driving.",
                },
                {
                    "name": "Paracetamol (Dolo 650mg)",
                    "generic_name": "Acetaminophen / Paracetamol",
                    "dosage": "650 mg",
                    "frequency": "SOS / PRN (Max 3/day)",
                    "duration": "3 Days",
                    "meal_timing": "After food",
                    "instructions": "Take only if fever > 100°F or severe body ache.",
                },
            ],
            "investigations": [
                "Complete Blood Count (CBC) with ESR",
                "Chest X-Ray PA View (if persistent cough > 7 days)",
            ],
        },
    }

    return TestPrintPayloadResponse(
        status="success",
        layout=layout,
        mock_data=mock_clinical_data,
    )


# ── Hospital Profile & Facility Identity ──

class HospitalProfileUpdateRequest(BaseModel):
    name: Optional[str] = None
    contact_email: Optional[str] = None
    contact_phone: Optional[str] = None
    address: Optional[str] = None
    ai_name: Optional[str] = None
    operating_hours: Optional[Dict[str, Any]] = None


@router.get("/hospital/profile")
async def get_hospital_profile(
    admin: Doctor = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    """Returns the profile information for the active administrator's hospital."""
    from app.utils.operating_hours import normalize_operating_hours

    hospital = await _get_admin_hospital(admin, db)
    return {
        "status": "success",
        "id": hospital.id,
        "name": hospital.name,
        "code": hospital.code,
        "subscription_tier": hospital.subscription_tier,
        "contact_email": hospital.contact_email or "",
        "contact_phone": hospital.contact_phone or "",
        "address": hospital.address or "",
        "ai_name": hospital.ai_name or "Info care AI",
        "operating_hours": normalize_operating_hours(hospital.operating_hours),
        "is_active": hospital.is_active,
    }


@router.put("/hospital/profile")
async def update_hospital_profile(
    payload: HospitalProfileUpdateRequest,
    admin: Doctor = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    """Updates and persists the hospital profile (name, phone, email, address, operating_hours)."""
    from app.utils.operating_hours import normalize_operating_hours

    hospital = await _get_admin_hospital(admin, db)
    if payload.name is not None and payload.name.strip():
        hospital.name = payload.name.strip()
    if payload.contact_email is not None:
        hospital.contact_email = payload.contact_email.strip()
    if payload.contact_phone is not None:
        hospital.contact_phone = payload.contact_phone.strip()
    if payload.address is not None:
        hospital.address = payload.address.strip()
    if payload.ai_name is not None and payload.ai_name.strip():
        hospital.ai_name = payload.ai_name.strip()
    if payload.operating_hours is not None:
        hospital.operating_hours = normalize_operating_hours(payload.operating_hours)

    await db.commit()
    await db.refresh(hospital)

    return {
        "status": "success",
        "message": f"Hospital '{hospital.name}' profile updated successfully.",
        "hospital": {
            "id": hospital.id,
            "name": hospital.name,
            "code": hospital.code,
            "subscription_tier": hospital.subscription_tier,
            "contact_email": hospital.contact_email or "",
            "contact_phone": hospital.contact_phone or "",
            "address": hospital.address or "",
            "ai_name": hospital.ai_name or "Info care AI",
            "operating_hours": normalize_operating_hours(hospital.operating_hours),
            "is_active": hospital.is_active,
        },
    }


# ── Hospital Policies, Departments & Backup Endpoints ──

class HospitalPoliciesPayload(BaseModel):
    policies: Dict[str, Any]


class HospitalDepartmentsPayload(BaseModel):
    departments: List[Dict[str, Any]]


# In-memory hospital policies and departments cache for multi-tenant isolation
_hospital_policies_cache: Dict[str, Dict[str, Any]] = {}
_hospital_departments_cache: Dict[str, List[Dict[str, Any]]] = {}


@router.get("/policies")
async def get_hospital_policies(
    admin: Doctor = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    """Returns the operational policies configured for this hospital."""
    hospital = await _get_admin_hospital(admin, db)
    stored = hospital.operational_policies if isinstance(hospital.operational_policies, dict) else None
    if stored:
        _hospital_policies_cache[hospital.id] = stored
        return {"status": "success", "policies": stored}
    cached = _hospital_policies_cache.get(hospital.id)
    if cached:
        return {"status": "success", "policies": cached}

    default_policies = {
        "noteEditGracePeriod": "15 mins",
        "defaultTreatmentDuration": 5,
        "rapidIntakeMode": True,
        "duplicateDetectionRule": "Phone + Name",
        "queueOrderingStrategy": "Acuity / Triage First",
        "emergencyPriorityBypass": True,
        "doctorStatusOverride": True,
        "crossDoctorReassignment": True,
        "noShowGracePeriod": 15,
        "defaultPrescriptionLayout": "apollo-standard",
        "patientDemographicEditing": "Contact Info Only",
        "rawDicomExport": "Audit Logged",
    }
    return {"status": "success", "policies": default_policies}


@router.put("/policies")
async def update_hospital_policies(
    payload: HospitalPoliciesPayload,
    admin: Doctor = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    """Updates operational policies for this hospital."""
    hospital = await _get_admin_hospital(admin, db)
    hospital.operational_policies = payload.policies
    _hospital_policies_cache[hospital.id] = payload.policies
    await db.commit()

    return {
        "status": "success",
        "message": "Hospital operational policies updated successfully.",
        "policies": payload.policies,
    }


async def _ensure_staff_membership(db: AsyncSession, doc: Doctor) -> None:
    """Keep a doctor's department string and the department roster in step, and stamp their patients."""
    if not doc or not doc.hospital_id or not (doc.department or "").strip():
        return
    name = doc.department.strip()
    rows = (
        await db.execute(select(Department).where(Department.hospital_id == doc.hospital_id))
    ).scalars().all()
    match = next((row for row in rows if (row.name or "").lower() == name.lower()), None)
    if match is None:
        match = Department(
            id=str(uuid.uuid4()),
            hospital_id=doc.hospital_id,
            name=name,
            rooms="",
            head="",
            active=True,
        )
        db.add(match)
        await db.flush()
    already = (
        await db.execute(
            select(DepartmentStaff).where(
                DepartmentStaff.department_id == match.id,
                DepartmentStaff.staff_id == doc.id,
            )
        )
    ).scalar_one_or_none()
    if already is None:
        db.add(DepartmentStaff(department_id=match.id, staff_id=doc.id))
    await db.execute(
        update(Patient)
        .where(Patient.doctor_id == doc.id, Patient.hospital_id == doc.hospital_id)
        .values(department=name)
    )


async def _replace_department_roster(db: AsyncSession, hospital: Hospital, items: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Write departments and their staff into SQLite, then mirror the same names onto doctors and patients."""
    staff_rows = (
        await db.execute(select(Doctor).where(Doctor.hospital_id == hospital.id))
    ).scalars().all()
    staff_by_id = {person.id: person for person in staff_rows}
    existing = (
        await db.execute(select(Department).where(Department.hospital_id == hospital.id))
    ).scalars().all()
    existing_by_id = {row.id: row for row in existing}
    kept_ids = set()
    normalized: List[Dict[str, Any]] = []

    for item in items or []:
        if not isinstance(item, dict):
            continue
        name = str(item.get("name") or "").strip()
        if not name:
            continue
        dept_id = str(item.get("id") or "").strip() or str(uuid.uuid4())
        kept_ids.add(dept_id)
        row = existing_by_id.get(dept_id)
        if row is None:
            row = Department(id=dept_id, hospital_id=hospital.id)
            db.add(row)
            existing_by_id[dept_id] = row
        row.name = name
        row.rooms = str(item.get("rooms") or "").strip()
        row.head = str(item.get("head") or "").strip()
        row.active = item.get("active", True) is not False
        await db.flush()

        if "staffIds" in item and isinstance(item.get("staffIds"), list):
            wanted = {sid for sid in item.get("staffIds") or [] if sid in staff_by_id}
        else:
            wanted = {
                person.id
                for person in staff_rows
                if (person.department or "").strip().lower() == name.lower()
            }
        if row.head:
            for person in staff_rows:
                if (person.full_name or "") == row.head:
                    wanted.add(person.id)

        await db.execute(delete(DepartmentStaff).where(DepartmentStaff.department_id == dept_id))
        await db.flush()
        for sid in wanted:
            db.add(DepartmentStaff(department_id=dept_id, staff_id=sid))
        normalized.append({
            "id": dept_id,
            "name": name,
            "rooms": row.rooms or "",
            "head": row.head or "",
            "active": bool(row.active),
            "staffIds": sorted(wanted),
        })

    for row in existing:
        if row.id not in kept_ids:
            await db.execute(delete(DepartmentStaff).where(DepartmentStaff.department_id == row.id))
            await db.delete(row)

    assigned: Dict[str, str] = {}
    for item in normalized:
        for sid in item["staffIds"]:
            assigned[sid] = item["name"]
    for person in staff_rows:
        if person.id in assigned:
            person.department = assigned[person.id]
            await db.execute(
                update(Patient)
                .where(Patient.doctor_id == person.id, Patient.hospital_id == hospital.id)
                .values(department=assigned[person.id])
            )
        elif person.department and not any(
            item["name"].lower() == person.department.strip().lower() for item in normalized
        ):
            person.department = ""
            await db.execute(
                update(Patient)
                .where(Patient.doctor_id == person.id, Patient.hospital_id == hospital.id)
                .values(department="")
            )

    hospital.departments_config = [
        {
            "id": item["id"],
            "name": item["name"],
            "rooms": item["rooms"],
            "head": item["head"],
            "active": item["active"],
        }
        for item in normalized
    ]
    _hospital_departments_cache[hospital.id] = hospital.departments_config
    return normalized


async def _read_departments(db: AsyncSession, hospital: Hospital) -> List[Dict[str, Any]]:
    rows = (
        await db.execute(
            select(Department).where(Department.hospital_id == hospital.id).order_by(Department.name)
        )
    ).scalars().all()
    if not rows and hospital.departments_config:
        seeded = []
        for item in hospital.departments_config:
            if isinstance(item, dict) and str(item.get("name") or "").strip():
                seeded.append({
                    "id": item.get("id") or str(uuid.uuid4()),
                    "name": item.get("name"),
                    "rooms": item.get("rooms") or "",
                    "head": item.get("head") or "",
                    "active": item.get("active", True) is not False,
                    "staffIds": item.get("staffIds") or [],
                })
        if seeded:
            return await _replace_department_roster(db, hospital, seeded)

    if not rows:
        staff_rows = (
            await db.execute(select(Doctor).where(Doctor.hospital_id == hospital.id))
        ).scalars().all()
        seen = set()
        seeded_from_staff = []
        for person in staff_rows:
            label = (person.department or "").strip()
            key = label.lower()
            if not label or key in seen:
                continue
            seen.add(key)
            seeded_from_staff.append({
                "id": str(uuid.uuid4()),
                "name": label,
                "rooms": "",
                "head": "",
                "active": True,
            })
        if seeded_from_staff:
            return await _replace_department_roster(db, hospital, seeded_from_staff)
        return []

    links = (
        await db.execute(
            select(DepartmentStaff).where(DepartmentStaff.department_id.in_([row.id for row in rows]))
        )
    ).scalars().all()
    by_dept: Dict[str, set] = {}
    for link in links:
        by_dept.setdefault(link.department_id, set()).add(link.staff_id)

    staff_rows = (
        await db.execute(select(Doctor).where(Doctor.hospital_id == hospital.id))
    ).scalars().all()
    changed = False
    for person in staff_rows:
        label = (person.department or "").strip()
        if not label:
            continue
        match = next((row for row in rows if (row.name or "").lower() == label.lower()), None)
        if match and person.id not in by_dept.get(match.id, set()):
            db.add(DepartmentStaff(department_id=match.id, staff_id=person.id))
            by_dept.setdefault(match.id, set()).add(person.id)
            changed = True
            await db.execute(
                update(Patient)
                .where(Patient.doctor_id == person.id, Patient.hospital_id == hospital.id)
                .values(department=match.name)
            )
    if changed:
        await db.flush()

    return [
        {
            "id": row.id,
            "name": row.name,
            "rooms": row.rooms or "",
            "head": row.head or "",
            "active": bool(row.active),
            "staffIds": sorted(by_dept.get(row.id, set())),
        }
        for row in rows
    ]


@router.get("/departments")
async def get_hospital_departments(
    admin: Doctor = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    """Returns departments stored in SQLite, including every staff member assigned to each one."""
    hospital = await _get_admin_hospital(admin, db)
    departments = await _read_departments(db, hospital)
    await db.commit()
    return {"status": "success", "departments": departments}


@router.put("/departments")
async def update_hospital_departments(
    payload: HospitalDepartmentsPayload,
    admin: Doctor = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    """Stores departments and their staff, then copies the department onto those doctors and their patients."""
    hospital = await _get_admin_hospital(admin, db)
    departments = await _replace_department_roster(db, hospital, payload.departments)
    await db.commit()

    return {
        "status": "success",
        "message": "Hospital departments and room allocations updated.",
        "departments": departments,
    }


@router.post("/backup/snapshot")
async def create_database_snapshot(
    admin: Doctor = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    """Generates an immediate timestamped snapshot of the SQLite clinical database."""
    import asyncio
    import sqlite3

    db_path = settings.DATABASE_PATH
    if not db_path.exists():
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Clinical database file was not found.")

    snapshot_id = f"snap-{uuid.uuid4().hex[:8]}"
    now_iso = datetime.utcnow().isoformat()
    backup_dir = db_path.parent / "backups"
    backup_dir.mkdir(parents=True, exist_ok=True)
    dest = backup_dir / f"medicalai-backup-{snapshot_id}.db"

    def _copy_database() -> None:
        source = sqlite3.connect(str(db_path))
        target = sqlite3.connect(str(dest))
        try:
            source.backup(target)
        finally:
            target.close()
            source.close()

    try:
        await asyncio.to_thread(_copy_database)
    except Exception as exc:
        if dest.exists():
            dest.unlink()
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Database snapshot could not be written: {exc}",
        ) from exc

    db_size_kb = round(dest.stat().st_size / 1024, 2)

    return {
        "status": "success",
        "snapshot_id": snapshot_id,
        "timestamp": now_iso,
        "size_kb": db_size_kb,
        "file": f"medicalai-backup-{snapshot_id}.db",
        "message": f"Immediate database snapshot created ({db_size_kb} KB).",
    }


