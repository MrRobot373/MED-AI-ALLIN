"""
SuperAdmin Multi-Tenant Governance & Platform Administration API.
Provides hospital onboarding, subscription tier management, module gating,
and global platform telemetry.
"""

import json
from datetime import datetime
from typing import List, Optional, Dict, Any
from pydantic import BaseModel, EmailStr, Field
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, func, desc, update, delete

from app.config import settings
from app.database import get_db
from app.models.hospital import Hospital
from app.models.doctor import Doctor
from app.models.radiology import Patient, RadiologyScan, AuditLog, ChatSession
from app.models.encounter import ClinicalEncounter
from app.utils.auth import hash_password
from app.utils.rbac import Role, require_role
from app.services.features_catalog import FEATURE_CATALOG, get_default_feature_matrix, merge_feature_matrix
from app.schemas.prescription_layout import (
    PrescriptionLayoutSchema,
    PrescriptionLayoutUpdateRequest,
    PrescriptionLayoutResponse,
    get_default_prescription_layout,
)


router = APIRouter(
    prefix="/superadmin",
    tags=["SuperAdmin Multi-Tenant Management"],
    dependencies=[Depends(require_role(Role.SUPERADMIN))],
)


# ── Comprehensive Multi-Tenant Subscription Tier Boundaries ──
TIER_BOUNDARIES = {
    "STARTER": {
        "tier": "STARTER",
        "name": "Starter Clinical Tier",
        "max_doctors": 5,
        "max_daily_scans": 50,
        "allowed_modules": ["admissions", "workstation", "radiology", "scan_chat"],
        "default_modules": ["admissions", "workstation", "radiology", "scan_chat"],
        "locked_modules": ["rag_chat", "audit_governance"],
        "description": "Essential diagnostic intake, physician queue, plain film radiology, and single-scan AI chat.",
    },
    "PRO": {
        "tier": "PRO",
        "name": "Professional Multimodal Tier",
        "max_doctors": 25,
        "max_daily_scans": 250,
        "allowed_modules": ["admissions", "workstation", "radiology", "scan_chat", "rag_chat"],
        "default_modules": ["admissions", "workstation", "radiology", "scan_chat", "rag_chat"],
        "locked_modules": ["audit_governance"],
        "description": "Advanced diagnostic suite with Multimodal AI, RAG Medical Knowledge Base, and priority queuing.",
    },
    "ENTERPRISE": {
        "tier": "ENTERPRISE",
        "name": "Enterprise Academic Medical Center",
        "max_doctors": 999999,
        "max_daily_scans": 999999,
        "allowed_modules": [
            "admissions",
            "workstation",
            "radiology",
            "scan_chat",
            "rag_chat",
            "audit_governance",
        ],
        "default_modules": [
            "admissions",
            "workstation",
            "radiology",
            "scan_chat",
            "rag_chat",
            "audit_governance",
        ],
        "locked_modules": [],
        "description": "Full platform access: multimodal diagnostic AI, statutory HIPAA audit ledger, and automated DB backups.",
    },
}

TIER_MODULES = {k: v["default_modules"] for k, v in TIER_BOUNDARIES.items()}


# ── Pydantic Request / Response Schemas ──

class HospitalOnboardRequest(BaseModel):
    name: str = Field(..., min_length=2, max_length=256, description="Official Hospital Name")
    code: Optional[str] = Field(None, max_length=32, description="Unique hospital code e.g. MH-NYC-001")
    subscription_tier: str = Field("STARTER", description="STARTER | PRO | ENTERPRISE")
    enabled_modules: Optional[List[str]] = None
    contact_email: Optional[EmailStr] = None
    contact_phone: Optional[str] = None
    address: Optional[str] = None
    # Root Hospital Admin Credentials
    admin_full_name: str = Field(..., min_length=2, max_length=128)
    admin_username: str = Field(..., min_length=3, max_length=64)
    admin_email: EmailStr
    admin_password: str = Field(..., min_length=6)


class HospitalUpdateRequest(BaseModel):
    name: Optional[str] = None
    subscription_tier: Optional[str] = None
    enabled_modules: Optional[List[str]] = None
    feature_matrix: Optional[Dict[str, Dict[str, bool]]] = None
    contact_email: Optional[EmailStr] = None
    contact_phone: Optional[str] = None
    address: Optional[str] = None
    is_active: Optional[bool] = None
    ai_deployment: Optional[str] = None
    on_premises_url: Optional[str] = None


class HospitalResponse(BaseModel):
    id: str
    name: str
    code: str
    subscription_tier: str
    enabled_modules: List[str]
    feature_matrix: Optional[Dict[str, Dict[str, bool]]] = None
    contact_email: Optional[str] = None
    contact_phone: Optional[str] = None
    address: Optional[str] = None
    is_active: bool
    ai_deployment: str = "on_premises_server"
    on_premises_url: Optional[str] = None
    created_at: datetime
    staff_count: int = 0
    doctor_count: int = 0
    patient_count: int = 0
    scan_count: int = 0


# ── Endpoints ──

@router.get("/hospitals", response_model=List[HospitalResponse])
async def list_all_hospitals(db: AsyncSession = Depends(get_db)):
    """List all registered hospitals with aggregated staff, patient, and scan counts."""
    res = await db.execute(select(Hospital).order_by(desc(Hospital.created_at)))
    hospitals = res.scalars().all()

    result = []
    for h in hospitals:
        # Count staff & doctors
        staff_c = (await db.execute(
            select(func.count(Doctor.id)).where(Doctor.hospital_id == h.id)
        )).scalar() or 0
        doc_c = (await db.execute(
            select(func.count(Doctor.id)).where(Doctor.hospital_id == h.id, Doctor.role == "doctor")
        )).scalar() or 0

        # Count patients & scans
        pat_c = (await db.execute(
            select(func.count(Patient.id)).where(Patient.hospital_id == h.id)
        )).scalar() or 0
        
        # Scans belong to patients who belong to hospital
        scan_c = (await db.execute(
            select(func.count(RadiologyScan.id))
            .join(Patient, RadiologyScan.patient_id == Patient.patient_id)
            .where(Patient.hospital_id == h.id)
        )).scalar() or 0

        result.append(
            HospitalResponse(
                id=h.id,
                name=h.name,
                code=h.code,
                subscription_tier=h.subscription_tier,
                enabled_modules=h.enabled_modules or [],
                feature_matrix=merge_feature_matrix(h.feature_matrix),
                contact_email=h.contact_email,
                contact_phone=h.contact_phone,
                address=h.address,
                is_active=h.is_active,
                ai_deployment=h.ai_deployment or "on_premises_server",
                on_premises_url=h.on_premises_url,
                created_at=h.created_at,
                staff_count=staff_c,
                doctor_count=doc_c,
                patient_count=pat_c,
                scan_count=scan_c,
            )
        )
    return result


@router.post("/hospitals", status_code=status.HTTP_201_CREATED)
async def onboard_hospital(payload: HospitalOnboardRequest, db: AsyncSession = Depends(get_db)):
    """
    Onboard a brand new hospital facility and provision its initial Root Hospital Administrator.
    """
    tier_upper = payload.subscription_tier.upper()
    if tier_upper not in TIER_MODULES:
        tier_upper = "STARTER"

    # Generate hospital code if not provided
    h_code = payload.code.strip().upper() if payload.code else f"MH-{payload.name[:3].upper()}-001"
    
    # Check duplicate code
    existing_h = (await db.execute(select(Hospital).where(Hospital.code == h_code))).scalar_one_or_none()
    if existing_h:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Hospital code '{h_code}' is already registered.",
        )

    # Check root admin credentials
    adm_user_clean = payload.admin_username.strip().lower()
    existing_u = (await db.execute(select(Doctor).where(func.lower(Doctor.username) == adm_user_clean))).scalar_one_or_none()
    if existing_u:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Admin username '{payload.admin_username}' is already taken.",
        )

    adm_email_clean = payload.admin_email.strip().lower()
    existing_e = (await db.execute(select(Doctor).where(func.lower(Doctor.email) == adm_email_clean))).scalar_one_or_none()
    if existing_e:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Admin email '{payload.admin_email}' is already registered.",
        )

    tier_upper = (payload.subscription_tier or "STARTER").upper()
    if tier_upper not in TIER_BOUNDARIES:
        tier_upper = "STARTER"

    allowed_for_tier = set(TIER_BOUNDARIES[tier_upper]["allowed_modules"])
    if payload.enabled_modules is not None:
        clamped_modules = [m for m in payload.enabled_modules if m in allowed_for_tier]
    else:
        clamped_modules = TIER_BOUNDARIES[tier_upper]["default_modules"]

    # 1. Create Hospital
    new_hospital = Hospital(
        name=payload.name.strip(),
        code=h_code,
        subscription_tier=tier_upper,
        enabled_modules=clamped_modules,
        contact_email=payload.contact_email,
        contact_phone=payload.contact_phone,
        address=payload.address,
        is_active=True,
    )
    db.add(new_hospital)
    await db.commit()
    await db.refresh(new_hospital)

    # 2. Provision Root Hospital Administrator
    root_admin = Doctor(
        username=adm_user_clean,
        email=adm_email_clean,
        full_name=payload.admin_full_name.strip(),
        hashed_password=hash_password(payload.admin_password),
        specialty="Hospital Administration",
        department="Executive Management",
        role="admin",
        hospital_id=new_hospital.id,
        availability_status="offline",
        is_active=True,
    )
    db.add(root_admin)
    await db.commit()
    await db.refresh(root_admin)

    return {
        "message": f"Hospital '{new_hospital.name}' onboarded successfully.",
        "hospital": {
            "id": new_hospital.id,
            "name": new_hospital.name,
            "code": new_hospital.code,
            "tier": new_hospital.subscription_tier,
            "enabled_modules": new_hospital.enabled_modules,
        },
        "root_admin": {
            "id": root_admin.id,
            "username": root_admin.username,
            "email": root_admin.email,
            "role": root_admin.role,
        },
    }


@router.patch("/hospitals/{hospital_id}")
async def update_hospital(
    hospital_id: str,
    payload: HospitalUpdateRequest,
    db: AsyncSession = Depends(get_db),
):
    """Update hospital tier, active status, contact details, or toggle modules."""
    res = await db.execute(select(Hospital).where(Hospital.id == hospital_id))
    hospital = res.scalar_one_or_none()
    if not hospital:
        raise HTTPException(status_code=404, detail=f"Hospital ID '{hospital_id}' not found.")

    if payload.name is not None and payload.name.strip():
        hospital.name = payload.name.strip()

    if payload.subscription_tier is not None:
        tier_upper = payload.subscription_tier.upper()
        if tier_upper in TIER_BOUNDARIES:
            hospital.subscription_tier = tier_upper
            # Automatically upgrade/downgrade default modules if not explicitly specified
            if payload.enabled_modules is None:
                hospital.enabled_modules = TIER_BOUNDARIES[tier_upper]["default_modules"]

    current_tier = (hospital.subscription_tier or "STARTER").upper()
    allowed_for_tier = set(TIER_BOUNDARIES.get(current_tier, TIER_BOUNDARIES["STARTER"])["allowed_modules"])

    if payload.enabled_modules is not None:
        # Strictly clamp modules to tier ceiling while allowing SuperAdmin selective revocation
        hospital.enabled_modules = [m for m in payload.enabled_modules if m in allowed_for_tier]
    else:
        hospital.enabled_modules = [m for m in (hospital.enabled_modules or []) if m in allowed_for_tier]

    if payload.contact_email is not None:
        hospital.contact_email = payload.contact_email
    if payload.contact_phone is not None:
        hospital.contact_phone = payload.contact_phone
    if payload.address is not None:
        hospital.address = payload.address
    if payload.is_active is not None:
        hospital.is_active = payload.is_active
    if payload.feature_matrix is not None:
        hospital.feature_matrix = merge_feature_matrix(payload.feature_matrix)
    if payload.ai_deployment is not None:
        # Enforce self-deployed on-premises / Tailscale routing only (external cloud disabled)
        hospital.ai_deployment = "on_premises_server"
    if payload.on_premises_url is not None:
        cleaned_url = payload.on_premises_url.strip()
        if cleaned_url:
            from app.utils.security import validate_outbound_url
            hospital.on_premises_url = validate_outbound_url(cleaned_url, allow_private_network=True)
        else:
            hospital.on_premises_url = None

    await db.commit()
    await db.refresh(hospital)

    return {
        "message": f"Hospital '{hospital.name}' updated successfully.",
        "hospital": {
            "id": hospital.id,
            "name": hospital.name,
            "code": hospital.code,
            "subscription_tier": hospital.subscription_tier,
            "enabled_modules": hospital.enabled_modules,
            "feature_matrix": merge_feature_matrix(hospital.feature_matrix),
            "is_active": hospital.is_active,
            "ai_deployment": hospital.ai_deployment,
            "on_premises_url": hospital.on_premises_url,
        },
    }


class HospitalFeaturesUpdateRequest(BaseModel):
    feature_matrix: Dict[str, Dict[str, bool]]


@router.get("/hospitals/{hospital_id}/features")
async def get_hospital_features(
    hospital_id: str,
    db: AsyncSession = Depends(get_db),
):
    """Retrieve full catalog and per-role feature matrix for a specific hospital facility."""
    res = await db.execute(select(Hospital).where(Hospital.id == hospital_id))
    hospital = res.scalar_one_or_none()
    if not hospital:
        raise HTTPException(status_code=404, detail=f"Hospital ID '{hospital_id}' not found.")

    return {
        "hospital_id": hospital.id,
        "hospital_name": hospital.name,
        "feature_matrix": merge_feature_matrix(hospital.feature_matrix),
        "catalog": FEATURE_CATALOG,
    }


@router.put("/hospitals/{hospital_id}/features")
async def update_hospital_features(
    hospital_id: str,
    payload: HospitalFeaturesUpdateRequest,
    db: AsyncSession = Depends(get_db),
):
    """Update role feature toggle matrix for a specific hospital facility."""
    res = await db.execute(select(Hospital).where(Hospital.id == hospital_id))
    hospital = res.scalar_one_or_none()
    if not hospital:
        raise HTTPException(status_code=404, detail=f"Hospital ID '{hospital_id}' not found.")

    hospital.feature_matrix = merge_feature_matrix(payload.feature_matrix)
    await db.commit()
    await db.refresh(hospital)

    return {
        "message": f"Feature matrix for '{hospital.name}' updated successfully.",
        "hospital_id": hospital.id,
        "feature_matrix": merge_feature_matrix(hospital.feature_matrix),
    }


@router.delete("/hospitals/{hospital_id}")
async def delete_hospital(
    hospital_id: str,
    hard: bool = False,
    db: AsyncSession = Depends(get_db),
):
    """Deactivate (soft-delete) or permanently delete a hospital facility."""
    res = await db.execute(select(Hospital).where(Hospital.id == hospital_id))
    hospital = res.scalar_one_or_none()
    if not hospital:
        raise HTTPException(status_code=404, detail="Hospital not found.")

    hospital_name = hospital.name
    if hard:
        # Unlink any associated staff/patients so no foreign key constraint is violated
        await db.execute(
            update(Doctor).where(Doctor.hospital_id == hospital_id).values(hospital_id=None)
        )
        await db.execute(
            update(Patient).where(Patient.hospital_id == hospital_id).values(hospital_id=None)
        )
        await db.delete(hospital)
        await db.commit()
        return {"message": f"Hospital '{hospital_name}' was permanently deleted.", "deleted": True}
    else:
        hospital.is_active = False
        await db.commit()
        return {"message": f"Hospital '{hospital_name}' deactivated successfully.", "deactivated": True}


@router.get("/hospitals/{hospital_id}/ops")
async def get_hospital_ops_supervision(hospital_id: str, db: AsyncSession = Depends(get_db)):
    """
    SuperAdmin Individual Hospital Operations Supervision Endpoint.
    Returns granular operational data for a single hospital:
    - Staff directory (Doctors, Receptionists, Admins)
    - Patient admissions & active queues
    - Recent diagnostic scans & AI verifications
    - Facility telemetry metrics
    - Chronological audit logs
    """
    h_res = await db.execute(select(Hospital).where(Hospital.id == hospital_id))
    hospital = h_res.scalar_one_or_none()
    if not hospital:
        raise HTTPException(status_code=404, detail="Hospital not found.")

    # 1. Staff roster for this hospital
    staff_res = await db.execute(
        select(Doctor).where(Doctor.hospital_id == hospital_id).order_by(Doctor.role, Doctor.full_name)
    )
    staff_members = staff_res.scalars().all()

    serialized_staff = [
        {
            "id": d.id,
            "full_name": d.full_name,
            "username": d.username,
            "email": d.email,
            "role": d.role,
            "specialty": d.specialty,
            "department": d.department,
            "availability_status": d.availability_status or "available",
            "room": getattr(d, "room", getattr(d, "cabin_room", getattr(d, "cabin", None))),
            "is_active": d.is_active,
            "created_at": d.created_at.isoformat() if d.created_at else None,
        }
        for d in staff_members
    ]

    # 2. Patients registered under this hospital
    patients_res = await db.execute(
        select(Patient).where(Patient.hospital_id == hospital_id).order_by(desc(Patient.created_at))
    )
    patients = patients_res.scalars().all()

    serialized_patients = []
    active_queue = []
    active_queue_count = 0

    for p in patients:
        s_count_res = await db.execute(
            select(func.count(RadiologyScan.id)).where(RadiologyScan.patient_id == p.patient_id)
        )
        s_count = s_count_res.scalar() or 0

        crit_count_res = await db.execute(
            select(func.count(RadiologyScan.id)).where(
                RadiologyScan.patient_id == p.patient_id,
                RadiologyScan.has_critical_red_flag == True,
            )
        )
        crit_count = crit_count_res.scalar() or 0

        doc_name = "Unassigned"
        if p.doctor_id:
            d_match = next((d for d in staff_members if d.id == p.doctor_id), None)
            if d_match:
                doc_name = d_match.full_name

        p_dict = {
            "id": p.id,
            "patient_id": p.patient_id,
            "full_name": p.full_name,
            "age": p.age,
            "gender": p.gender,
            "blood_group": p.blood_group,
            "admission_status": p.admission_status or "ADMITTED",
            "admitted_at": p.admitted_at.isoformat() if p.admitted_at else (p.created_at.isoformat() if p.created_at else None),
            "admitted_by": p.admitted_by or "Reception Desk",
            "doctor_id": p.doctor_id,
            "doctor_name": doc_name,
            "total_scans": s_count,
            "critical_scans_count": crit_count,
            "clinical_notes": p.clinical_notes,
        }
        serialized_patients.append(p_dict)

        if p.admission_status in ["WAITING", "CALLED", "IN_CONSULTATION", "ADMITTED", "ROUTINE", "STAT", "PRIORITY"] or not p.admission_status:
            active_queue_count += 1
            active_queue.append(p_dict)

    # 3. Scans for this hospital
    scans_res = await db.execute(
        select(RadiologyScan, Patient.full_name)
        .join(Patient, RadiologyScan.patient_id == Patient.patient_id)
        .where(Patient.hospital_id == hospital_id)
        .order_by(desc(RadiologyScan.study_date))
        .limit(50)
    )
    scan_rows = scans_res.all()

    serialized_scans = [
        {
            "id": s.id,
            "scan_id": s.id,
            "patient_id": s.patient_id,
            "patient_name": p_name or "Patient",
            "modality": s.modality,
            "anatomical_region": s.anatomical_region,
            "clinical_indication": s.clinical_indication,
            "study_date": s.study_date.isoformat() if s.study_date else None,
            "status": s.status,
            "has_critical_red_flag": s.has_critical_red_flag,
            "has_report_discrepancy": s.has_report_discrepancy,
            "verified_by": s.verified_by,
            "verified_at": s.verified_at.isoformat() if s.verified_at else None,
            "preview_url": f"/storage/radiology_vault/{s.preview_image_path}" if s.preview_image_path else None,
        }
        for s, p_name in scan_rows
    ]

    # 4. Audit logs for this hospital's scans
    audit_res = await db.execute(
        select(AuditLog)
        .join(RadiologyScan, AuditLog.scan_id == RadiologyScan.id)
        .join(Patient, RadiologyScan.patient_id == Patient.patient_id)
        .where(Patient.hospital_id == hospital_id)
        .order_by(desc(AuditLog.timestamp))
        .limit(50)
    )
    audit_logs = audit_res.scalars().all()

    serialized_audits = [
        {
            "id": a.id,
            "scan_id": a.scan_id,
            "action": a.action,
            "actor": a.actor,
            "timestamp": a.timestamp.isoformat() if a.timestamp else None,
            "details": a.details or {},
        }
        for a in audit_logs
    ]

    total_doctors = sum(1 for d in staff_members if d.role == "doctor")
    total_receptionists = sum(1 for d in staff_members if d.role == "receptionist")
    total_admins = sum(1 for d in staff_members if d.role == "admin")
    total_scans_count = len(serialized_scans)
    critical_scans_count = sum(1 for s in serialized_scans if s["has_critical_red_flag"])

    return {
        "hospital": {
            "id": hospital.id,
            "name": hospital.name,
            "code": hospital.code,
            "subscription_tier": hospital.subscription_tier,
            "enabled_modules": hospital.enabled_modules or [],
            "feature_matrix": merge_feature_matrix(hospital.feature_matrix),
            "contact_email": hospital.contact_email,
            "contact_phone": hospital.contact_phone,
            "address": hospital.address,
            "is_active": hospital.is_active,
            "created_at": hospital.created_at.isoformat() if hospital.created_at else None,
        },
        "metrics": {
            "total_staff": len(staff_members),
            "doctors_count": total_doctors,
            "receptionists_count": total_receptionists,
            "admins_count": total_admins,
            "total_patients": len(patients),
            "active_queue_count": active_queue_count,
            "total_scans": total_scans_count,
            "critical_scans": critical_scans_count,
        },
        "staff": serialized_staff,
        "patients": serialized_patients,
        "active_queue": active_queue,
        "scans": serialized_scans,
        "audit_logs": serialized_audits,
    }


def _is_ai_report(raw) -> bool:
    if isinstance(raw, str):
        text = raw.strip()
        if not text or text in ("{}", "null", "[]"):
            return False
        try:
            raw = json.loads(text)
        except json.JSONDecodeError:
            return False
    if not isinstance(raw, dict) or not raw:
        return False
    return bool(raw.get("impression") or raw.get("key_findings") or raw.get("findings"))


def _stamp(value):
    if isinstance(value, datetime):
        return value
    if isinstance(value, str) and value:
        cleaned = value.replace("T", " ")[:26]
        for fmt in ("%Y-%m-%d %H:%M:%S.%f", "%Y-%m-%d %H:%M:%S"):
            try:
                return datetime.strptime(cleaned, fmt)
            except ValueError:
                continue
    return None


async def _platform_activity(db: AsyncSession) -> Dict[str, Any]:
    """Counts a developer can chart: reports, patients, arrival density, and study health."""
    hospitals = (await db.execute(select(Hospital.id, Hospital.name).order_by(Hospital.name))).all()
    reports = {hid: 0 for hid, _name in hospitals}
    studies = {hid: 0 for hid, _name in hospitals}
    patients = {hid: 0 for hid, _name in hospitals}
    visits_done = {hid: 0 for hid, _name in hospitals}
    visits_open = {hid: 0 for hid, _name in hospitals}

    for hid, count in (await db.execute(
        select(Patient.hospital_id, func.count(Patient.id)).group_by(Patient.hospital_id)
    )).all():
        if hid in patients:
            patients[hid] = count

    for hid, count in (await db.execute(
        select(Patient.hospital_id, func.count(RadiologyScan.id))
        .join(Patient, RadiologyScan.patient_id == Patient.patient_id)
        .group_by(Patient.hospital_id)
    )).all():
        if hid in studies:
            studies[hid] = count

    encounter_rows = (await db.execute(
        select(
            ClinicalEncounter.hospital_id,
            Patient.hospital_id,
            ClinicalEncounter.status,
            ClinicalEncounter.ai_report_snapshot,
        ).outerjoin(Patient, ClinicalEncounter.patient_id == Patient.patient_id)
    )).all()
    for enc_hospital, patient_hospital, status, snapshot in encounter_rows:
        hid = patient_hospital or enc_hospital
        if hid not in reports:
            continue
        if (status or "").upper() == "COMPLETED":
            visits_done[hid] += 1
        else:
            visits_open[hid] += 1
        if _is_ai_report(snapshot):
            reports[hid] += 1

    scan_ai = (await db.execute(
        select(Patient.hospital_id, RadiologyScan.ai_structured_output)
        .join(Patient, RadiologyScan.patient_id == Patient.patient_id)
    )).all()
    for hid, output in scan_ai:
        if hid in reports and _is_ai_report(output):
            reports[hid] += 1

    hours = [0] * 24
    weekdays = [0] * 7
    now = datetime.utcnow()
    month_keys = []
    year, month = now.year, now.month
    for _ in range(12):
        month_keys.append((year, month))
        month -= 1
        if month == 0:
            month = 12
            year -= 1
    month_keys.reverse()
    month_counts = {key: 0 for key in month_keys}
    for raw in (await db.execute(select(func.coalesce(Patient.admitted_at, Patient.created_at)))).scalars().all():
        stamp = _stamp(raw)
        if not stamp:
            continue
        hours[stamp.hour] += 1
        weekdays[stamp.weekday()] += 1
        key = (stamp.year, stamp.month)
        if key in month_counts:
            month_counts[key] = month_counts[key] + 1

    status_order = ["UPLOADED", "PROCESSING", "AWAITING_REVIEW", "VERIFIED", "FAILED"]
    status_counts = {key: 0 for key in status_order}
    for status, count in (await db.execute(
        select(RadiologyScan.status, func.count(RadiologyScan.id)).group_by(RadiologyScan.status)
    )).all():
        status_counts[(status or "UPLOADED").upper()] = count

    modality_rows = (await db.execute(
        select(RadiologyScan.modality, func.count(RadiologyScan.id)).group_by(RadiologyScan.modality)
    )).all()

    verified_rows = (await db.execute(
        select(RadiologyScan.created_at, RadiologyScan.verified_at).where(RadiologyScan.verified_at.isnot(None))
    )).all()
    verify_hours = []
    for created, verified in verified_rows:
        start, end = _stamp(created), _stamp(verified)
        if start and end and end >= start:
            verify_hours.append((end - start).total_seconds() / 3600)
    critical = (await db.execute(
        select(func.count(RadiologyScan.id)).where(RadiologyScan.has_critical_red_flag == True)
    )).scalar() or 0
    chats = (await db.execute(select(func.count(ChatSession.id)))).scalar() or 0

    return {
        "ai_reports": [
            {"id": hid, "name": name, "reports": reports.get(hid, 0), "studies": studies.get(hid, 0)}
            for hid, name in hospitals
        ],
        "patients": [
            {"id": hid, "name": name, "value": patients.get(hid, 0)}
            for hid, name in hospitals
        ],
        "visits": [
            {"id": hid, "name": name, "completed": visits_done.get(hid, 0), "open": visits_open.get(hid, 0)}
            for hid, name in hospitals
        ],
        "density": {
            "hour": hours,
            "weekday": weekdays,
            "month": [
                {"key": f"{year}-{month:02d}", "label": datetime(year, month, 1).strftime("%b '%y"), "value": month_counts[(year, month)]}
                for year, month in month_keys
            ],
        },
        "scan_status": [{"key": key, "value": status_counts.get(key, 0)} for key in status_order],
        "modality": [{"label": modality or "Unknown", "value": count} for modality, count in modality_rows],
        "performance": {
            "ai_reports": sum(reports.values()),
            "studies": sum(studies.values()),
            "critical": critical,
            "chats": chats,
            "open_visits": sum(visits_open.values()),
            "completed_visits": sum(visits_done.values()),
            "mean_verify_hours": round(sum(verify_hours) / len(verify_hours), 1) if verify_hours else None,
        },
    }


@router.get("/platform/stats")
async def get_platform_telemetry(db: AsyncSession = Depends(get_db)):
    """Global system-wide telemetry across all healthcare organizations."""
    # Hospitals stats
    h_total = (await db.execute(select(func.count(Hospital.id)))).scalar() or 0
    h_active = (await db.execute(select(func.count(Hospital.id)).where(Hospital.is_active == True))).scalar() or 0

    # Tiers breakdown
    tier_rows = (await db.execute(
        select(Hospital.subscription_tier, func.count(Hospital.id)).group_by(Hospital.subscription_tier)
    )).all()
    tier_breakdown = {t: c for t, c in tier_rows}

    # Users breakdown by role
    role_rows = (await db.execute(
        select(Doctor.role, func.count(Doctor.id)).group_by(Doctor.role)
    )).all()
    role_breakdown = {r: c for r, c in role_rows}
    total_users = sum(role_breakdown.values())

    # Patients & Scans stats
    total_patients = (await db.execute(select(func.count(Patient.id)))).scalar() or 0
    total_scans = (await db.execute(select(func.count(RadiologyScan.id)))).scalar() or 0
    verified_scans = (await db.execute(
        select(func.count(RadiologyScan.id)).where(RadiologyScan.status == "VERIFIED")
    )).scalar() or 0

    # Storage telemetry
    db_path = settings.DATABASE_PATH
    db_size_kb = round(db_path.stat().st_size / 1024, 2) if db_path.exists() else 0
    
    vault_dir = settings.STORAGE_VAULT_DIR
    vault_size_mb = 0.0
    if vault_dir.exists():
        files = list(vault_dir.rglob("*"))
        vault_size_mb = round(sum(f.stat().st_size for f in files if f.is_file()) / (1024 * 1024), 2)

    return {
        "status": "online",
        "timestamp": datetime.utcnow().isoformat(),
        "hospitals": {
            "total": h_total,
            "active": h_active,
            "inactive": h_total - h_active,
            "tier_breakdown": tier_breakdown,
        },
        "users": {
            "total": total_users,
            "by_role": role_breakdown,
        },
        "clinical": {
            "total_patients": total_patients,
            "total_scans": total_scans,
            "verified_scans": verified_scans,
        },
        "storage": {
            "database_size_kb": db_size_kb,
            "vault_size_mb": vault_size_mb,
        },
        "activity": await _platform_activity(db),
    }


@router.get("/tier-boundaries")
async def get_platform_tier_boundaries():
    """Return platform subscription tiers, resource quotas, and allowed module boundaries."""
    return TIER_BOUNDARIES


# ── SuperAdmin Prescription Layout Multi-Facility Governance ──

@router.get("/hospitals/{hospital_id}/prescription-layout", response_model=PrescriptionLayoutResponse)
async def get_superadmin_hospital_prescription_layout(
    hospital_id: str,
    db: AsyncSession = Depends(get_db),
):
    """SuperAdmin: View the prescription layout configuration for any registered hospital."""
    res = await db.execute(select(Hospital).where(Hospital.id == hospital_id))
    hospital = res.scalar_one_or_none()
    if not hospital:
        raise HTTPException(status_code=404, detail=f"Hospital with id '{hospital_id}' not found.")

    layout = hospital.prescription_layout or get_default_prescription_layout()
    return PrescriptionLayoutResponse(
        status="success",
        hospital_id=hospital.id,
        hospital_name=hospital.name,
        layout=layout,
    )


@router.put("/hospitals/{hospital_id}/prescription-layout", response_model=PrescriptionLayoutResponse)
async def update_superadmin_hospital_prescription_layout(
    hospital_id: str,
    payload: PrescriptionLayoutUpdateRequest,
    db: AsyncSession = Depends(get_db),
):
    """SuperAdmin: Update the prescription layout configuration for any registered hospital."""
    res = await db.execute(select(Hospital).where(Hospital.id == hospital_id))
    hospital = res.scalar_one_or_none()
    if not hospital:
        raise HTTPException(status_code=404, detail=f"Hospital with id '{hospital_id}' not found.")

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


@router.post("/hospitals/{hospital_id}/prescription-layout/reset", response_model=PrescriptionLayoutResponse)
async def reset_superadmin_hospital_prescription_layout(
    hospital_id: str,
    db: AsyncSession = Depends(get_db),
):
    """SuperAdmin: Reset the prescription layout configuration for any registered hospital."""
    res = await db.execute(select(Hospital).where(Hospital.id == hospital_id))
    hospital = res.scalar_one_or_none()
    if not hospital:
        raise HTTPException(status_code=404, detail=f"Hospital with id '{hospital_id}' not found.")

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


class SuperAdminPasswordResetRequest(BaseModel):
    new_password: str = Field(..., min_length=6)


@router.post("/users/{user_id}/reset-password")
async def superadmin_reset_user_password(
    user_id: str,
    payload: SuperAdminPasswordResetRequest,
    db: AsyncSession = Depends(get_db),
):
    """SuperAdmin: Reset the password for any user account across the platform at any time."""
    res = await db.execute(select(Doctor).where(Doctor.id == user_id))
    user = res.scalar_one_or_none()
    if not user:
        raise HTTPException(status_code=404, detail="User not found.")

    user.hashed_password = hash_password(payload.new_password)
    await db.commit()
    return {
        "message": f"Password reset successfully for {user.full_name}.",
        "user_id": user.id,
        "username": user.username,
    }
