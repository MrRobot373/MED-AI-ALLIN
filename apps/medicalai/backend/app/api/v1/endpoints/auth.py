"""
Doctor Authentication & Practitioner Management API Endpoints.
Provides JWT-based registration, login, profile retrieval, and doctor listing.
"""

from typing import List, Optional, Dict
from fastapi import APIRouter, Depends, HTTPException, status, Header, Request, Response
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, func, or_

from app.config import settings

from app.database import get_db
from app.models.doctor import Doctor
from app.models.radiology import Patient
from app.schemas.auth import (
    DoctorLoginRequest,
    DoctorRegisterRequest,
    DoctorResponse,
    DoctorUpdateRequest,
    TokenResponse,
)
from app.utils.auth import hash_password, verify_password, create_access_token, decode_access_token

router = APIRouter(prefix="/auth", tags=["Doctor Authentication"])


async def get_current_doctor(
    request: Request,
    authorization: Optional[str] = Header(None),
    db: AsyncSession = Depends(get_db),
) -> Doctor:
    """Dependency: Extract and validate Bearer JWT token (or HttpOnly session cookie) to return authenticated Doctor."""
    token = None
    if authorization and authorization.startswith("Bearer "):
        token = authorization.split(" ", 1)[1].strip()
    elif request is not None:
        token = request.cookies.get("medai_session")

    if not token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing or invalid authentication token. Header must be 'Bearer <token>'.",
            headers={"WWW-Authenticate": "Bearer"},
        )
    payload = decode_access_token(token)
    if not payload or "sub" not in payload:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication token has expired or is invalid.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    doctor_id = payload["sub"]
    res = await db.execute(select(Doctor).where(Doctor.id == doctor_id))
    doctor = res.scalar_one_or_none()
    if not doctor or not doctor.is_active:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Doctor profile not found or account is deactivated.",
        )

    # Check facility active status if not superadmin
    if doctor.hospital_id and doctor.role != "superadmin":
        from app.models.hospital import Hospital
        h_res = await db.execute(select(Hospital).where(Hospital.id == doctor.hospital_id))
        h_obj = h_res.scalar_one_or_none()
        if h_obj and not h_obj.is_active:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Facility access for '{h_obj.name}' has been suspended by Platform SuperAdmin.",
            )

    return doctor


async def _build_doctor_response(doctor: Doctor, patient_count: int, db: AsyncSession) -> DoctorResponse:
    """Helper: Assemble complete DoctorResponse including tenant hospital tier & active module entitlements."""
    from app.models.hospital import Hospital
    from app.services.features_catalog import merge_feature_matrix

    h_name = None
    h_ai_name = "Info care AI"
    h_tier = "STARTER"
    h_modules = ["admissions", "workstation", "radiology", "scan_chat"]
    h_matrix = merge_feature_matrix()
    h_active = True

    if doctor.role == "superadmin":
        h_name = "Platform Root Infrastructure"
        h_tier = "ENTERPRISE"
        h_modules = [
            "admissions",
            "workstation",
            "radiology",
            "scan_chat",
            "rag_chat",
            "audit_governance",
        ]
        h_active = True
    elif doctor.hospital_id:
        h_res = await db.execute(select(Hospital).where(Hospital.id == doctor.hospital_id))
        h_obj = h_res.scalar_one_or_none()
        if h_obj:
            h_name = h_obj.name
            h_ai_name = h_obj.ai_name or "Info care AI"
            h_tier = (h_obj.subscription_tier or "STARTER").upper()
            h_modules = h_obj.enabled_modules or []
            h_matrix = merge_feature_matrix(h_obj.feature_matrix)
            h_active = h_obj.is_active

    return DoctorResponse(
        id=doctor.id,
        email=doctor.email,
        username=doctor.username,
        full_name=doctor.full_name,
        specialty=doctor.specialty,
        license_number=doctor.license_number,
        department=doctor.department,
        contact_phone=doctor.contact_phone,
        role=doctor.role,
        is_active=doctor.is_active,
        hospital_id=doctor.hospital_id,
        hospital_name=h_name,
        ai_name=h_ai_name,
        subscription_tier=h_tier,
        enabled_modules=h_modules,
        feature_matrix=h_matrix,
        is_hospital_active=h_active,
        availability_status=doctor.availability_status,
        patient_count=patient_count,
        created_at=doctor.created_at,
    )


async def get_optional_doctor(
    request: Request,
    authorization: Optional[str] = Header(None),
    db: AsyncSession = Depends(get_db),
) -> Optional[Doctor]:
    """Dependency: Optionally returns active authenticated Doctor from Bearer token or cookie."""
    token = None
    if authorization and authorization.startswith("Bearer "):
        token = authorization.split(" ", 1)[1].strip()
    elif request is not None:
        token = request.cookies.get("medai_session")
    if not token:
        return None
    payload = decode_access_token(token)
    if not payload or "sub" not in payload:
        return None
    doctor_id = payload.get("sub")
    res = await db.execute(select(Doctor).where(Doctor.id == doctor_id))
    doc = res.scalar_one_or_none()
    if not doc or not doc.is_active:
        return None
    return doc


@router.post("/login", response_model=TokenResponse)
async def login_doctor(
    payload: DoctorLoginRequest,
    request: Request,
    response: Response,
    db: AsyncSession = Depends(get_db),
):
    """
    Authenticate doctor using email or username + password.
    Returns signed JWT access token and sets an HttpOnly session cookie for protected vault media.
    Enforces per-IP and per-account sliding-window rate limiting against brute force.
    """
    from app.utils.security import login_rate_limiter

    identifier = payload.username_or_email.strip().lower()
    client_ip = request.client.host if request.client else "unknown"
    ip_key = f"ip:{client_ip}"
    acct_key = f"acct:{identifier}"
    login_rate_limiter.check_allowed(ip_key)
    login_rate_limiter.check_allowed(acct_key)
    res = await db.execute(
        select(Doctor).where(
            or_(
                func.lower(Doctor.email) == identifier,
                func.lower(Doctor.username) == identifier,
            )
        )
    )
    doctor = res.scalar_one_or_none()
    if not doctor or not verify_password(payload.password, doctor.hashed_password):
        login_rate_limiter.record_failure(ip_key)
        login_rate_limiter.record_failure(acct_key)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid username/email or password.",
        )

    if not doctor.is_active:
        login_rate_limiter.record_failure(ip_key)
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Practitioner account is deactivated. Contact hospital system admin.",
        )

    login_rate_limiter.reset(ip_key)
    login_rate_limiter.reset(acct_key)

    # Count assigned patients
    p_res = await db.execute(
        select(func.count(Patient.id)).where(Patient.doctor_id == doctor.id)
    )
    patient_count = p_res.scalar() or 0

    token = create_access_token(
        data={
            "sub": doctor.id,
            "username": doctor.username,
            "email": doctor.email,
            "role": doctor.role,
            "hospital_id": doctor.hospital_id,
        }
    )

    response.set_cookie(
        key="medai_session",
        value=token,
        httponly=True,
        samesite="lax",
        secure=settings.COOKIE_SECURE,
        path="/",
        max_age=settings.ACCESS_TOKEN_EXPIRE_MINUTES * 60,
    )

    doc_resp = await _build_doctor_response(doctor, patient_count, db)
    return TokenResponse(access_token=token, token_type="bearer", doctor=doc_resp)


@router.post("/logout")
async def logout_doctor(response: Response):
    """Clears the HttpOnly authentication session cookie."""
    response.delete_cookie(key="medai_session", path="/")
    return {"status": "logged_out"}


@router.post("/register", response_model=TokenResponse, status_code=status.HTTP_201_CREATED)
async def register_doctor(
    payload: DoctorRegisterRequest,
    response: Response,
    caller: Optional[Doctor] = Depends(get_optional_doctor),
    db: AsyncSession = Depends(get_db),
):
    """
    Register a new practitioner in the hospital database.
    Strict RBAC on role assignment:
    - Unauthenticated self-registration can only create standard 'doctor' accounts.
    - Hospital Admins can create 'doctor' or 'receptionist' accounts strictly inside their hospital.
    - Only SuperAdmins may provision 'admin' or 'superadmin' accounts.
    """
    requested_role = (payload.role or "doctor").strip().lower()
    if caller is None:
        if requested_role != "doctor":
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Public registration is limited to practitioner ('doctor') accounts.",
            )
        assigned_role = "doctor"
    elif caller.role == "superadmin":
        if requested_role not in {"doctor", "receptionist", "admin", "superadmin"}:
            raise HTTPException(status_code=400, detail="Unsupported account role.")
        assigned_role = requested_role
    elif caller.role == "admin":
        if requested_role not in {"doctor", "receptionist"}:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Hospital Admins may only register 'doctor' or 'receptionist' accounts.",
            )
        assigned_role = requested_role
    else:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only Administrators or SuperAdmins can register new staff accounts.",
        )

    # Check duplicate email
    email_clean = payload.email.strip().lower()
    res = await db.execute(select(Doctor).where(func.lower(Doctor.email) == email_clean))
    if res.scalar_one_or_none():
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"A doctor with email '{payload.email}' already exists in the system.",
        )

    # Check duplicate username
    user_clean = payload.username.strip().lower()
    res_u = await db.execute(select(Doctor).where(func.lower(Doctor.username) == user_clean))
    if res_u.scalar_one_or_none():
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Username '{payload.username}' is already taken. Please choose another.",
        )

    target_hospital_id = payload.hospital_id
    if caller and caller.role != "superadmin" and caller.hospital_id:
        target_hospital_id = caller.hospital_id
    elif caller is None:
        from app.models.hospital import Hospital
        default_h = (await db.execute(select(Hospital))).scalars().first()
        target_hospital_id = default_h.id if default_h else None
    elif not target_hospital_id and assigned_role != "superadmin":
        from app.models.hospital import Hospital
        default_h = (await db.execute(select(Hospital))).scalars().first()
        if default_h:
            target_hospital_id = default_h.id

    new_doc = Doctor(
        email=email_clean,
        username=user_clean,
        hashed_password=hash_password(payload.password),
        full_name=payload.full_name.strip(),
        specialty=payload.specialty.strip(),
        license_number=payload.license_number.strip() if payload.license_number else None,
        department=payload.department.strip() if payload.department else "Medical Imaging",
        contact_phone=payload.contact_phone.strip() if payload.contact_phone else None,
        role=assigned_role,
        hospital_id=target_hospital_id,
        availability_status="available",
        is_active=True,
    )
    db.add(new_doc)
    await db.commit()
    await db.refresh(new_doc)

    if target_hospital_id:
        try:
            from app.api.v1.endpoints.events import event_hub
            await event_hub.broadcast(
                target_hospital_id,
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

    token = create_access_token(
        data={
            "sub": new_doc.id,
            "username": new_doc.username,
            "email": new_doc.email,
            "role": new_doc.role,
            "hospital_id": new_doc.hospital_id,
        }
    )

    if caller is None:
        response.set_cookie(
            key="medai_session",
            value=token,
            httponly=True,
            samesite="lax",
            secure=settings.COOKIE_SECURE,
            path="/",
            max_age=settings.ACCESS_TOKEN_EXPIRE_MINUTES * 60,
        )

    doc_resp = await _build_doctor_response(new_doc, 0, db)
    return TokenResponse(access_token=token, token_type="bearer", doctor=doc_resp)


@router.get("/me", response_model=DoctorResponse)
async def get_my_profile(
    request: Request,
    response: Response,
    authorization: Optional[str] = Header(None),
    doctor: Doctor = Depends(get_current_doctor),
    db: AsyncSession = Depends(get_db),
):
    """Retrieve the currently authenticated doctor's full profile and patient count."""
    if authorization and authorization.startswith("Bearer "):
        bearer_token = authorization.split(" ", 1)[1].strip()
        if bearer_token and request.cookies.get("medai_session") != bearer_token:
            response.set_cookie(
                key="medai_session",
                value=bearer_token,
                httponly=True,
                samesite="lax",
                secure=settings.COOKIE_SECURE,
                path="/",
                max_age=settings.ACCESS_TOKEN_EXPIRE_MINUTES * 60,
            )
    p_res = await db.execute(
        select(func.count(Patient.id)).where(Patient.doctor_id == doctor.id)
    )
    patient_count = p_res.scalar() or 0
    return await _build_doctor_response(doctor, patient_count, db)


@router.get("/doctors", response_model=List[DoctorResponse])
async def list_all_doctors(
    current_doc: Doctor = Depends(get_current_doctor),
    db: AsyncSession = Depends(get_db),
):
    """
    List registered doctors and practitioners in the authenticated caller's hospital organization.
    SuperAdmins see all hospitals. Optimized with batched queries.
    """
    stmt = select(Doctor).order_by(Doctor.full_name.asc())
    if current_doc.role != "superadmin":
        if current_doc.hospital_id:
            stmt = stmt.where(Doctor.hospital_id == current_doc.hospital_id)
        else:
            stmt = stmt.where(Doctor.id == current_doc.id)

    res = await db.execute(stmt)
    doctors = res.scalars().all()

    if not doctors:
        return []

    # Batch patient counts in a single query
    doc_ids = [d.id for d in doctors]
    p_counts_res = await db.execute(
        select(Patient.doctor_id, func.count(Patient.id))
        .where(Patient.doctor_id.in_(doc_ids))
        .group_by(Patient.doctor_id)
    )
    p_counts = dict(p_counts_res.all())

    # Pre-fetch unique hospitals in a single query
    h_ids = list({d.hospital_id for d in doctors if d.hospital_id})
    hospitals_by_id = {}
    if h_ids:
        from app.models.hospital import Hospital
        h_res = await db.execute(select(Hospital).where(Hospital.id.in_(h_ids)))
        for h in h_res.scalars().all():
            hospitals_by_id[h.id] = h

    result = []
    for doc in doctors:
        p_count = p_counts.get(doc.id, 0)
        h_obj = hospitals_by_id.get(doc.hospital_id) if doc.hospital_id else None

        h_name = None
        h_tier = "STARTER"
        h_modules = ["admissions", "workstation", "radiology", "scan_chat"]
        h_active = True

        if doc.role == "superadmin":
            h_name = "Platform Root Infrastructure"
            h_tier = "ENTERPRISE"
            h_modules = [
                "admissions",
                "workstation",
                "radiology",
                "scan_chat",
                "rag_chat",
                "audit_governance",
            ]
        elif h_obj:
            h_name = h_obj.name
            h_tier = (h_obj.subscription_tier or "STARTER").upper()
            h_modules = h_obj.enabled_modules or []
            h_active = h_obj.is_active

        result.append(
            DoctorResponse(
                id=doc.id,
                email=doc.email,
                username=doc.username,
                full_name=doc.full_name,
                specialty=doc.specialty,
                license_number=doc.license_number,
                department=doc.department,
                contact_phone=doc.contact_phone,
                role=doc.role,
                is_active=doc.is_active,
                hospital_id=doc.hospital_id,
                hospital_name=h_name,
                subscription_tier=h_tier,
                enabled_modules=h_modules,
                is_hospital_active=h_active,
                availability_status=doc.availability_status,
                patient_count=p_count,
                created_at=doc.created_at,
            )
        )
    return result


@router.patch("/doctors/{doctor_id}", response_model=DoctorResponse)
async def update_doctor_profile(
    doctor_id: str,
    payload: DoctorUpdateRequest,
    current_doc: Doctor = Depends(get_current_doctor),
    db: AsyncSession = Depends(get_db),
):
    """
    Update practitioner profile credentials, department, contact info, or password.
    Enforces strict authorization: self-update, Hospital Admin (same hospital), or SuperAdmin.
    """
    res = await db.execute(select(Doctor).where(Doctor.id == doctor_id))
    doctor = res.scalar_one_or_none()
    if not doctor:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Doctor with ID '{doctor_id}' not found.",
        )

    is_self = current_doc.id == doctor.id
    is_super = current_doc.role == "superadmin"
    is_hospital_admin = (
        current_doc.role == "admin"
        and bool(current_doc.hospital_id)
        and doctor.hospital_id == current_doc.hospital_id
        and doctor.role != "superadmin"
    )
    if not (is_self or is_super or is_hospital_admin):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access denied: You are not authorized to modify this practitioner profile.",
        )

    if payload.full_name is not None and payload.full_name.strip():
        doctor.full_name = payload.full_name.strip()
    if payload.email is not None and str(payload.email).strip():
        email_str = str(payload.email).strip().lower()
        existing_res = await db.execute(
            select(Doctor).where(Doctor.email == email_str, Doctor.id != doctor_id)
        )
        if existing_res.scalar_one_or_none():
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Email is already in use by another practitioner.",
            )
        doctor.email = email_str
    if payload.specialty is not None:
        doctor.specialty = payload.specialty.strip()
    if payload.department is not None:
        doctor.department = payload.department.strip()
    if payload.license_number is not None:
        doctor.license_number = payload.license_number.strip()
    if payload.contact_phone is not None:
        doctor.contact_phone = payload.contact_phone.strip()
    if payload.availability_status is not None:
        doctor.availability_status = payload.availability_status
    if payload.hospital_id is not None:
        if not is_super and payload.hospital_id != doctor.hospital_id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Only SuperAdmins may reassign staff across hospitals.",
            )
        doctor.hospital_id = payload.hospital_id
    if payload.password is not None and len(payload.password) >= 6:
        doctor.hashed_password = hash_password(payload.password)

    await db.commit()
    await db.refresh(doctor)

    p_res = await db.execute(
        select(func.count(Patient.id)).where(Patient.doctor_id == doctor.id)
    )
    patient_count = p_res.scalar() or 0
    return await _build_doctor_response(doctor, patient_count, db)


@router.get("/hospital-access")
async def get_hospital_access(
    doctor: Doctor = Depends(get_current_doctor),
    db: AsyncSession = Depends(get_db),
):
    """
    Return active facility subscription tier, module entitlements, and locked boundaries
    for the calling authenticated practitioner's hospital.
    """
    from app.api.v1.endpoints.superadmin import TIER_BOUNDARIES
    from app.models.hospital import Hospital
    from app.services.features_catalog import merge_feature_matrix

    if doctor.role == "superadmin":
        return {
            "hospital_id": doctor.hospital_id,
            "hospital_name": "Platform Root Infrastructure",
            "subscription_tier": "ENTERPRISE",
            "enabled_modules": [
                "admissions",
                "workstation",
                "radiology",
                "scan_chat",
                "rag_chat",
                "audit_governance",
            ],
            "feature_matrix": merge_feature_matrix(),
            "is_active": True,
            "tier_boundaries": TIER_BOUNDARIES["ENTERPRISE"],
        }

    if not doctor.hospital_id:
        return {
            "hospital_id": None,
            "hospital_name": "Unassigned Hospital",
            "subscription_tier": "STARTER",
            "enabled_modules": ["admissions", "workstation", "radiology", "scan_chat"],
            "feature_matrix": merge_feature_matrix(),
            "is_active": True,
            "tier_boundaries": TIER_BOUNDARIES["STARTER"],
        }

    h_res = await db.execute(select(Hospital).where(Hospital.id == doctor.hospital_id))
    h_obj = h_res.scalar_one_or_none()
    if not h_obj:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Hospital record associated with practitioner not found.",
        )

    tier = (h_obj.subscription_tier or "STARTER").upper()
    boundary = TIER_BOUNDARIES.get(tier, TIER_BOUNDARIES["STARTER"])
    allowed = boundary.get("allowed_modules", [])
    raw_modules = h_obj.enabled_modules or []
    effective_modules = [m for m in raw_modules if m in allowed]

    return {
        "hospital_id": h_obj.id,
        "hospital_name": h_obj.name,
        "ai_name": h_obj.ai_name or "Info care AI",
        "subscription_tier": tier,
        "enabled_modules": effective_modules,
        "feature_matrix": merge_feature_matrix(h_obj.feature_matrix),
        "is_active": h_obj.is_active,
        "tier_boundaries": boundary,
    }


@router.delete("/doctors/{doctor_id}")
async def delete_doctor_or_staff(
    doctor_id: str,
    current_doc: Doctor = Depends(get_current_doctor),
    db: AsyncSession = Depends(get_db),
):
    """Delete a doctor or receptionist staff member from the database. Restricted to Admins/SuperAdmins within hospital scope."""
    if current_doc.role not in {"admin", "superadmin"}:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only Hospital Admins or SuperAdmins may delete staff accounts.",
        )
    if current_doc.id == doctor_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Cannot delete your own active administrator account.",
        )

    res = await db.execute(select(Doctor).where(Doctor.id == doctor_id))
    doc = res.scalar_one_or_none()
    if not doc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Staff member with ID '{doctor_id}' not found.",
        )

    if current_doc.role != "superadmin":
        if doc.role in {"superadmin", "admin"} or (
            current_doc.hospital_id and doc.hospital_id != current_doc.hospital_id
        ):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Access denied: Cannot delete accounts outside your hospital or with equal/higher privilege.",
            )

    await db.delete(doc)
    await db.commit()
    return {"message": f"Staff member '{doc.full_name}' deleted successfully.", "id": doctor_id}
