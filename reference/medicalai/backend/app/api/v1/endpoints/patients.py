"""
Patient Management API Endpoints.
Local SQLite database operations for creating, updating, assigning, and managing patients connected to doctors.
"""

from typing import List, Optional
import json
import uuid
import re
from datetime import datetime
from pydantic import BaseModel
from fastapi import APIRouter, Depends, HTTPException, status, Query
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, desc, or_, func

from app.database import get_db
from app.models.doctor import Doctor
from app.models.radiology import Patient, RadiologyScan, AuditLog
from app.models.encounter import ClinicalEncounter
from app.api.v1.endpoints.auth import get_current_doctor
from app.utils.rbac import Role, require_role
from app.utils.security import assert_same_hospital_or_superadmin, enforce_hospital_feature
from app.schemas.radiology import (
    PatientProfileResponse,
    PatientCreateRequest,
    PatientUpdateRequest,
    PatientScanSummary,
    AuditLogItem,
    DoctorBriefResponse,
    PatientPrescriptionResponse,
    PrescriptionCreatePayload,
    MedicationAddPayload,
    VisitAuditItem,
)
from app.api.v1.endpoints.events import event_hub

router = APIRouter(prefix="/patients", tags=["Patient Registry"])


async def generate_next_patient_id(db: AsyncSession) -> str:
    """
    Generate next sequential patient ID based on previous patient IDs in the database.
    Inspects existing IDs matching 'PT-####' or similar numeric patterns and calculates max + 1.
    """
    res_pat = await db.execute(select(Patient.patient_id))
    pat_ids = [r[0] for r in res_pat.fetchall() if r[0]]

    res_scan = await db.execute(select(RadiologyScan.patient_id).distinct())
    scan_ids = [r[0] for r in res_scan.fetchall() if r[0]]

    all_ids = set(pat_ids + scan_ids)

    pattern = re.compile(r"^(?:PT|PAT|P)[-_](\d+)$", re.IGNORECASE)
    pure_num = re.compile(r"^(\d+)$")

    numbers = []
    max_len = 4

    for pid in all_ids:
        m = pattern.match(pid)
        if m:
            num_str = m.group(1)
            numbers.append(int(num_str))
            if len(num_str) > max_len:
                max_len = len(num_str)
        else:
            m2 = pure_num.match(pid)
            if m2:
                num_str = m2.group(1)
                numbers.append(int(num_str))
                if len(num_str) > max_len:
                    max_len = len(num_str)

    if numbers:
        next_num = max(numbers) + 1
    else:
        next_num = 1001

    candidate_id = f"PT-{next_num:0{max_len}d}"

    # Ensure no collision with any existing records
    while True:
        check = await db.execute(select(Patient).where(Patient.patient_id == candidate_id))
        if not check.scalar_one_or_none():
            break
        next_num += 1
        candidate_id = f"PT-{next_num:0{max_len}d}"

    return candidate_id



def serialize_encounter_to_prescription(enc: ClinicalEncounter) -> dict:
    """Helper to convert a ClinicalEncounter ORM model into a client-ready prescription and visit audit dictionary."""
    doc_name = enc.doctor_name or (enc.doctor.full_name if enc.doctor else "Attending Physician")
    doc_specialty = enc.doctor_specialty or (enc.doctor.specialty if enc.doctor else "Diagnostic Medicine")
    visit_dt = enc.visit_date or enc.created_at or datetime.utcnow()
    date_str = visit_dt.strftime("%b %d, %Y") if hasattr(visit_dt, "strftime") else datetime.utcnow().strftime("%b %d, %Y")
    return {
        "id": enc.id,
        "patient_id": enc.patient_id,
        "patientId": enc.patient_id,
        "doctor_id": enc.doctor_id,
        "doctorName": doc_name,
        "doctor_name": doc_name,
        "doctorSpecialty": doc_specialty,
        "doctor_specialty": doc_specialty,
        "licenseNumber": "MD-84920-CA",
        "date": date_str,
        "created_at": enc.created_at or datetime.utcnow(),
        "status": enc.status or "COMPLETED",
        "aiImpression": enc.diagnosis_impression or "",
        "diagnosis": enc.diagnosis_impression or "",
        "doctorNotes": enc.clinical_story or enc.chief_complaint or "",
        "doctor_notes": enc.clinical_story or enc.chief_complaint or "",
        "medications": enc.prescriptions or [],
        # Extended Visit Audit Trail Metadata
        "visit_type": enc.visit_type or "NEW",
        "visit_number": enc.visit_number or 1,
        "visit_date": visit_dt.isoformat() if hasattr(visit_dt, "isoformat") else str(visit_dt),
        "next_visit_date": enc.next_visit_date,
        "ai_report": enc.ai_report_snapshot or {},
        "scans": enc.uploaded_scans or [],
        "reports": enc.uploaded_reports or [],
    }


def build_patient_profile(
    pat: Patient,
    scans: List[RadiologyScan],
    encounters: Optional[List[ClinicalEncounter]] = None,
) -> PatientProfileResponse:
    """Helper to assemble a complete PatientProfileResponse with doctor, scan summaries, and prescriptions."""
    doc_brief = None
    if pat.doctor:
        doc_brief = DoctorBriefResponse(
            id=pat.doctor.id,
            full_name=pat.doctor.full_name,
            specialty=pat.doctor.specialty,
            department=pat.doctor.department,
            email=pat.doctor.email,
        )

    scan_summaries = []
    critical_count = 0
    latest_date = scans[0].study_date if scans else None

    for s in scans:
        if s.has_critical_red_flag:
            critical_count += 1
        scan_summaries.append(
            PatientScanSummary(
                scan_id=s.id,
                modality=s.modality,
                anatomical_region=s.anatomical_region,
                clinical_indication=s.clinical_indication,
                study_date=s.study_date,
                status=s.status,
                has_critical_red_flag=s.has_critical_red_flag,
                has_report_discrepancy=s.has_report_discrepancy,
                is_indexed_in_rag=s.is_indexed_in_rag,
                preview_url=f"/storage/radiology_vault/{s.preview_image_path}" if s.preview_image_path else None,
                enhanced_url=f"/storage/radiology_vault/{s.enhanced_file_path}" if s.enhanced_file_path else None,
                report_pdf_url=f"/storage/radiology_vault/{s.report_pdf_path}" if s.report_pdf_path else None,
                verified_by=s.verified_by,
                verified_at=s.verified_at,
                audit_logs=[],
            )
        )

    prescription_list = []
    if encounters:
        prescription_list = [serialize_encounter_to_prescription(e) for e in encounters]

    return PatientProfileResponse(
        patient_id=pat.patient_id,
        full_name=pat.full_name,
        age=pat.age,
        dob=pat.dob,
        gender=pat.gender,
        blood_group=pat.blood_group,
        contact_phone=pat.contact_phone,
        email=pat.email,
        address=pat.address,
        emergency_contact=pat.emergency_contact,
        clinical_notes=pat.clinical_notes,
        doctor_id=pat.doctor_id,
        hospital_id=pat.hospital_id,
        hospital_name=pat.hospital.name if pat.hospital else None,
        department=pat.department or (pat.doctor.department if pat.doctor else None),
        admission_status=pat.admission_status or "ADMITTED",
        admitted_at=pat.admitted_at,
        admitted_by=pat.admitted_by,
        released_at=pat.released_at,
        released_by=pat.released_by,
        doctor=doc_brief,
        created_at=pat.created_at,
        total_scans=len(scans),
        critical_scans_count=critical_count,
        latest_scan_date=latest_date,
        scans=scan_summaries,
        prescriptions=prescription_list,
    )


@router.get("", response_model=List[PatientProfileResponse])
async def list_patients(
    doctor_id: Optional[str] = Query(None, description="Filter patients connected to a specific doctor ID"),
    search: Optional[str] = Query(None, description="Search by patient ID or full name"),
    current_doc: Doctor = Depends(get_current_doctor),
    db: AsyncSession = Depends(get_db),
):
    """
    List patients stored in database.
    Enforces multi-tenant hospital scoping and doctor-specific filtering when provided.
    """
    stmt = select(Patient).order_by(desc(Patient.created_at))

    if current_doc.role != "superadmin":
        if current_doc.hospital_id:
            stmt = stmt.where(Patient.hospital_id == current_doc.hospital_id)
        else:
            return []

    # Doctor filtering
    if doctor_id and isinstance(doctor_id, str):
        stmt = stmt.where(Patient.doctor_id == doctor_id)

    if search and isinstance(search, str):
        search_term = f"%{search.strip().lower()}%"
        stmt = stmt.where(
            or_(
                Patient.full_name.ilike(search_term),
                Patient.patient_id.ilike(search_term),
                Patient.contact_phone.ilike(search_term),
            )
        )

    res = await db.execute(stmt)
    patients = res.scalars().all()

    result = []
    for pat in patients:
        scans_res = await db.execute(
            select(RadiologyScan)
            .where(RadiologyScan.patient_id == pat.patient_id)
            .order_by(desc(RadiologyScan.study_date), desc(RadiologyScan.created_at))
        )
        scans = scans_res.scalars().all()

        enc_res = await db.execute(
            select(ClinicalEncounter)
            .where(ClinicalEncounter.patient_id == pat.patient_id)
            .order_by(desc(ClinicalEncounter.created_at))
        )
        encounters = enc_res.scalars().all()
        result.append(build_patient_profile(pat, scans, encounters))

    return result


@router.post("", response_model=PatientProfileResponse, status_code=status.HTTP_201_CREATED)
async def create_patient(
    payload: PatientCreateRequest,
    current_doc: Doctor = Depends(get_current_doctor),
    db: AsyncSession = Depends(get_db),
):
    """
    Create a new patient record locally in the database.
    Binds patient to the authenticated user's hospital organization and enforces facility feature permissions.
    """
    await enforce_hospital_feature(
        db, current_doc, "patient_registration", action_label="Patient Intake & Registration"
    )
    # Generate unique sequential patient_id if not given based on previous patient IDs
    pat_id = payload.patient_id.strip() if payload.patient_id else await generate_next_patient_id(db)

    # Check if patient_id already exists
    res = await db.execute(select(Patient).where(Patient.patient_id == pat_id))
    if res.scalar_one_or_none():
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Patient ID '{pat_id}' is already registered in the system.",
        )

    # Determine assigned hospital_id
    assigned_hospital_id = payload.hospital_id
    if current_doc and current_doc.role != "superadmin" and current_doc.hospital_id:
        assigned_hospital_id = current_doc.hospital_id

    # Determine assigned doctor (strictly tenant scoped):
    assigned_doctor_id = None
    if current_doc and current_doc.role == "doctor":
        assigned_doctor_id = current_doc.id
        if not assigned_hospital_id:
            assigned_hospital_id = current_doc.hospital_id
    elif payload.doctor_id:
        doc_stmt = select(Doctor).where(Doctor.id == payload.doctor_id)
        if assigned_hospital_id:
            doc_stmt = doc_stmt.where(Doctor.hospital_id == assigned_hospital_id)
        doc_res = await db.execute(doc_stmt)
        doc_obj = doc_res.scalar_one_or_none()
        if doc_obj:
            assigned_doctor_id = doc_obj.id
            if not assigned_hospital_id:
                assigned_hospital_id = doc_obj.hospital_id

    # Fallback doctor: find an active doctor within the hospital tenant
    if not assigned_doctor_id and assigned_hospital_id:
        doc_stmt = select(Doctor).where(
            Doctor.hospital_id == assigned_hospital_id,
            Doctor.role == "doctor",
            Doctor.is_active == True,
        )
        first_doc = (await db.execute(doc_stmt)).scalars().first()
        if first_doc:
            assigned_doctor_id = first_doc.id
    elif not assigned_doctor_id and not assigned_hospital_id and current_doc and current_doc.role == "superadmin":
        first_doc = (await db.execute(select(Doctor).where(Doctor.role == "doctor"))).scalars().first()
        if first_doc:
            assigned_doctor_id = first_doc.id
            assigned_hospital_id = first_doc.hospital_id

    admitted_by_name = current_doc.full_name if current_doc else "Intake System"

    new_patient = Patient(
        patient_id=pat_id,
        full_name=payload.full_name.strip(),
        age=payload.age,
        dob=payload.dob,
        gender=payload.gender,
        blood_group=payload.blood_group,
        contact_phone=payload.contact_phone,
        email=payload.email,
        address=payload.address,
        emergency_contact=payload.emergency_contact,
        clinical_notes=payload.clinical_notes,
        doctor_id=assigned_doctor_id,
        hospital_id=assigned_hospital_id,
        admission_status=payload.admission_status or "ADMITTED",
        admitted_at=datetime.utcnow(),
        admitted_by=admitted_by_name,
    )
    if assigned_doctor_id:
        assigned_doc = await db.get(Doctor, assigned_doctor_id)
        if assigned_doc and assigned_doc.department:
            new_patient.department = assigned_doc.department

    db.add(new_patient)
    await db.commit()
    await db.refresh(new_patient)

    if assigned_hospital_id:
        await event_hub.broadcast(
            assigned_hospital_id,
            "PATIENT_CREATED",
            {
                "patient_id": pat_id,
                "full_name": new_patient.full_name,
            },
        )
        await event_hub.broadcast(
            assigned_hospital_id,
            "QUEUE_UPDATED",
            {"action": "CREATE_PATIENT", "patient_id": pat_id},
        )

    return build_patient_profile(new_patient, [])


@router.get("/next-id")
async def get_next_patient_id_endpoint(
    current_doc: Doctor = Depends(get_current_doctor),
    db: AsyncSession = Depends(get_db),
):
    """
    Return the next automatically generated patient ID based on previous patient IDs.
    Requires authentication.
    """
    next_id = await generate_next_patient_id(db)
    return {"next_patient_id": next_id}


@router.get("/{patient_id}", response_model=PatientProfileResponse)
async def get_patient_detail(
    patient_id: str,
    current_doc: Doctor = Depends(get_current_doctor),
    db: AsyncSession = Depends(get_db),
):
    """Retrieve full details of a single patient, including attending doctor and all scans."""
    res = await db.execute(select(Patient).where(Patient.patient_id == patient_id))
    patient = res.scalar_one_or_none()
    if not patient:
        raise HTTPException(status_code=404, detail=f"Patient '{patient_id}' not found.")

    assert_same_hospital_or_superadmin(current_doc, patient.hospital_id, resource_label="patient record")

    scans_res = await db.execute(
        select(RadiologyScan)
        .where(RadiologyScan.patient_id == patient.patient_id)
        .order_by(desc(RadiologyScan.study_date), desc(RadiologyScan.created_at))
    )
    scans = scans_res.scalars().all()

    enc_res = await db.execute(
        select(ClinicalEncounter)
        .where(ClinicalEncounter.patient_id == patient.patient_id)
        .order_by(desc(ClinicalEncounter.created_at))
    )
    encounters = enc_res.scalars().all()
    return build_patient_profile(patient, scans, encounters)


@router.patch("/{patient_id}", response_model=PatientProfileResponse)
async def update_patient(
    patient_id: str,
    payload: PatientUpdateRequest,
    current_doc: Doctor = Depends(get_current_doctor),
    db: AsyncSession = Depends(get_db),
):
    """
    Update patient details, admission status, or re-assign attending doctor.
    Enforces multi-tenant hospital scoping and SuperAdmin feature-matrix permissions.
    """
    res = await db.execute(select(Patient).where(Patient.patient_id == patient_id))
    patient = res.scalar_one_or_none()
    if not patient:
        raise HTTPException(status_code=404, detail=f"Patient '{patient_id}' not found.")

    assert_same_hospital_or_superadmin(current_doc, patient.hospital_id, resource_label="patient record")

    has_demographic_edit = any(
        getattr(payload, field) is not None
        for field in (
            "full_name", "age", "dob", "gender", "blood_group",
            "contact_phone", "email", "address", "emergency_contact",
        )
    )
    if has_demographic_edit:
        await enforce_hospital_feature(
            db, current_doc, "patient_demographic_edit", action_label="Edit Patient Profiles"
        )
    if payload.doctor_id is not None:
        await enforce_hospital_feature(
            db, current_doc, "patient_queue_reassignment", action_label="Patient Queue Reassignment"
        )

    if payload.full_name is not None and payload.full_name.strip():
        patient.full_name = payload.full_name.strip()
    if payload.age is not None:
        patient.age = payload.age
    if payload.dob is not None:
        patient.dob = payload.dob
    if payload.gender is not None:
        patient.gender = payload.gender
    if payload.blood_group is not None:
        patient.blood_group = payload.blood_group
    demographic_changes = []
    if payload.contact_phone is not None:
        phone_digits = re.sub(r"\D", "", payload.contact_phone or "")
        if len(phone_digits) < 7:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Phone number must be at least 7 digits.",
            )
        new_phone = payload.contact_phone.strip()
        old_phone = (patient.contact_phone or "").strip()
        if new_phone != old_phone:
            demographic_changes.append(f"phone {old_phone or 'none'} → {new_phone}")
        patient.contact_phone = new_phone
    if payload.email is not None:
        patient.email = payload.email
    if payload.address is not None:
        patient.address = payload.address
    if payload.emergency_contact is not None:
        patient.emergency_contact = payload.emergency_contact
    if payload.clinical_notes is not None:
        old_match = re.search(r"\[Allergies:\s*([^\]]+)\]", patient.clinical_notes or "", re.I)
        new_match = re.search(r"\[Allergies:\s*([^\]]+)\]", payload.clinical_notes or "", re.I)
        old_allergies = old_match.group(1).strip() if old_match else "none"
        new_allergies = new_match.group(1).strip() if new_match else "none"
        if old_allergies != new_allergies:
            demographic_changes.append(f"allergies {old_allergies} → {new_allergies}")
        patient.clinical_notes = payload.clinical_notes
    if demographic_changes:
        events = list(patient.demographic_audit or [])
        events.append({
            "time": datetime.utcnow().isoformat(),
            "title": (
                f"Demographic update for {patient.full_name} ({patient.patient_id}): "
                + "; ".join(demographic_changes)
            ),
            "actor": current_doc.full_name or current_doc.username or "Clinician",
            "type": "DEMOGRAPHICS",
            "patient_id": patient.patient_id,
        })
        patient.demographic_audit = events
    if payload.admission_status is not None:
        patient.admission_status = payload.admission_status
        if payload.admission_status == "DIAGNOSED_RELEASED" and not patient.released_at:
            patient.released_at = datetime.utcnow()
            if current_doc:
                patient.released_by = current_doc.full_name

    if payload.doctor_id is not None:
        if payload.doctor_id:
            doc_res = await db.execute(select(Doctor).where(Doctor.id == payload.doctor_id))
            assigned_doc = doc_res.scalar_one_or_none()
            if not assigned_doc:
                raise HTTPException(status_code=400, detail="Specified doctor does not exist.")
            if current_doc.role != "superadmin" and current_doc.hospital_id and assigned_doc.hospital_id != current_doc.hospital_id:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Cannot assign a patient to a practitioner from another hospital.",
                )
            patient.doctor_id = payload.doctor_id
            patient.department = assigned_doc.department or patient.department
        else:
            patient.doctor_id = None
            patient.department = None

    await db.commit()
    await db.refresh(patient)

    scans_res = await db.execute(
        select(RadiologyScan)
        .where(RadiologyScan.patient_id == patient.patient_id)
        .order_by(desc(RadiologyScan.study_date), desc(RadiologyScan.created_at))
    )
    scans = scans_res.scalars().all()

    enc_res = await db.execute(
        select(ClinicalEncounter)
        .where(ClinicalEncounter.patient_id == patient.patient_id)
        .order_by(desc(ClinicalEncounter.created_at))
    )
    encounters = enc_res.scalars().all()
    return build_patient_profile(patient, scans, encounters)


@router.get("/{patient_id}/prescriptions", response_model=List[PatientPrescriptionResponse])
async def get_patient_prescriptions_endpoint(
    patient_id: str,
    current_doc: Doctor = Depends(get_current_doctor),
    db: AsyncSession = Depends(get_db),
):
    """
    Retrieve all prescriptions / clinical encounters for a patient from SQLite database.
    Enforces hospital tenant scoping.
    """
    res = await db.execute(select(Patient).where(Patient.patient_id == patient_id))
    patient = res.scalar_one_or_none()
    if not patient:
        raise HTTPException(status_code=404, detail=f"Patient '{patient_id}' not found.")

    assert_same_hospital_or_superadmin(current_doc, patient.hospital_id, resource_label="patient prescriptions")

    enc_res = await db.execute(
        select(ClinicalEncounter)
        .where(ClinicalEncounter.patient_id == patient_id)
        .order_by(desc(ClinicalEncounter.created_at))
    )
    encounters = enc_res.scalars().all()
    return [serialize_encounter_to_prescription(enc) for enc in encounters]


@router.post("/{patient_id}/prescriptions", response_model=PatientPrescriptionResponse, status_code=status.HTTP_201_CREATED)
async def create_patient_prescription_endpoint(
    patient_id: str,
    payload: PrescriptionCreatePayload,
    current_doc: Doctor = Depends(get_current_doctor),
    db: AsyncSession = Depends(get_db),
):
    """
    Save or append a complete signed prescription record directly into SQLite database (clinical_encounters).
    Also snapshots active AI report, scans, PDF reports, and follow-up next visit date for the immutable audit trail.
    """
    if current_doc.role == "receptionist":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Receptionists are not authorized to issue clinical prescriptions.",
        )

    res = await db.execute(select(Patient).where(Patient.patient_id == patient_id))
    patient = res.scalar_one_or_none()
    if not patient:
        raise HTTPException(status_code=404, detail=f"Patient '{patient_id}' not found.")

    assert_same_hospital_or_superadmin(current_doc, patient.hospital_id, resource_label="patient prescription")

    doc_id = payload.doctor_id or (current_doc.id if current_doc else patient.doctor_id)

    # Resolve doctor display metadata
    doc_name = payload.doctor_name
    doc_spec = payload.doctor_specialty
    if not doc_name and current_doc:
        doc_name = current_doc.full_name or current_doc.username
        doc_spec = doc_spec or current_doc.specialty
    if not doc_name and patient.doctor:
        doc_name = patient.doctor.full_name
        doc_spec = doc_spec or patient.doctor.specialty

    # Snapshot uploaded scans for this visit
    scans_snapshot = payload.scans
    if scans_snapshot is None:
        scans_res = await db.execute(
            select(RadiologyScan)
            .where(RadiologyScan.patient_id == patient.patient_id)
            .order_by(desc(RadiologyScan.study_date))
        )
        scans_list = scans_res.scalars().all()
        scans_snapshot = [
            {
                "id": s.id,
                "scan_id": s.id,
                "modality": s.modality,
                "anatomical_region": s.anatomical_region,
                "clinical_indication": s.clinical_indication,
                "study_date": s.study_date.isoformat() if s.study_date else None,
                "preview_url": f"/storage/radiology_vault/{s.preview_image_path}" if s.preview_image_path else None,
                "enhanced_url": f"/storage/radiology_vault/{s.enhanced_file_path}" if s.enhanced_file_path else None,
                "report_pdf_url": f"/storage/radiology_vault/{s.report_pdf_path}" if s.report_pdf_path else None,
            }
            for s in scans_list
        ]

    # Snapshot uploaded PDF reports
    reports_snapshot = payload.reports or []
    if not reports_snapshot and scans_snapshot:
        for s in scans_snapshot:
            if s.get("report_pdf_url"):
                reports_snapshot.append({
                    "title": f"Radiology Report ({s.get('modality', 'Study')})",
                    "pdf_url": s.get("report_pdf_url"),
                    "modality": s.get("modality"),
                    "study_date": s.get("study_date"),
                })

    # Check if an encounter already exists for the current diagnosis session
    latest_enc_res = await db.execute(
        select(ClinicalEncounter)
        .where(ClinicalEncounter.patient_id == patient_id)
        .order_by(desc(ClinicalEncounter.created_at))
    )
    latest_enc = latest_enc_res.scalars().first()

    session_start = patient.admitted_at or patient.created_at
    same_session = bool(
        latest_enc
        and (
            latest_enc.status != "COMPLETED"
            or session_start is None
            or (latest_enc.created_at and latest_enc.created_at >= session_start)
        )
    )

    if same_session and latest_enc:
        enc_id = latest_enc.id
        visit_num = latest_enc.visit_number
        visit_t = latest_enc.visit_type
        latest_enc.doctor_id = doc_id or latest_enc.doctor_id
        latest_enc.doctor_name = doc_name or latest_enc.doctor_name
        latest_enc.doctor_specialty = doc_spec or latest_enc.doctor_specialty
        latest_enc.diagnosis_impression = payload.diagnosis or latest_enc.diagnosis_impression or "Multimodal diagnostic synthesis completed."
        latest_enc.clinical_story = payload.doctor_notes or latest_enc.clinical_story or "Prescription finalized and signed by attending clinician."
        latest_enc.prescriptions = list(payload.medications or [])
        latest_enc.next_visit_date = payload.next_visit_date
        latest_enc.ai_report_snapshot = payload.ai_report or latest_enc.ai_report_snapshot or {}
        if scans_snapshot:
            latest_enc.uploaded_scans = scans_snapshot
        if reports_snapshot:
            latest_enc.uploaded_reports = reports_snapshot
        latest_enc.status = "COMPLETED"
        latest_enc.completed_at = datetime.utcnow()
        encounter = latest_enc
    else:
        # Calculate visit number & visit type for new visit
        prev_count_res = await db.execute(
            select(func.count(ClinicalEncounter.id)).where(ClinicalEncounter.patient_id == patient_id)
        )
        prev_count = prev_count_res.scalar() or 0
        visit_num = payload.visit_number or (prev_count + 1)
        visit_t = payload.visit_type or ("NEW" if visit_num == 1 else "FOLLOW_UP")
        enc_id = f"RX-{str(uuid.uuid4())[:8].upper()}"

        encounter = ClinicalEncounter(
            id=enc_id,
            patient_id=patient.patient_id,
            doctor_id=doc_id,
            doctor_name=doc_name or "Attending Physician",
            doctor_specialty=doc_spec or "Diagnostic Medicine",
            visit_type=visit_t,
            visit_number=visit_num,
            visit_date=datetime.utcnow(),
            next_visit_date=payload.next_visit_date,
            hospital_id=patient.hospital_id,
            diagnosis_impression=payload.diagnosis or "Multimodal diagnostic synthesis completed.",
            clinical_story=payload.doctor_notes or "Prescription finalized and signed by attending clinician.",
            prescriptions=list(payload.medications or []),
            ai_report_snapshot=payload.ai_report or {},
            uploaded_scans=scans_snapshot or [],
            uploaded_reports=reports_snapshot or [],
            status="COMPLETED",
            created_at=datetime.utcnow(),
            completed_at=datetime.utcnow(),
        )
        db.add(encounter)

    # Automatically advance patient queue admission status to COMPLETED upon prescription finalization
    patient.admission_status = "COMPLETED"
    patient.released_at = datetime.utcnow()
    if current_doc:
        patient.released_by = current_doc.full_name or current_doc.username

    # Update existing audit log for this encounter or insert a new one if none exists
    if scans_snapshot and len(scans_snapshot) > 0 and scans_snapshot[0].get("id"):
        existing_audit_res = await db.execute(
            select(AuditLog).where(
                AuditLog.scan_id == scans_snapshot[0]["id"],
                AuditLog.action == "VISIT_COMPLETED_AND_PRESCRIBED",
            ).order_by(desc(AuditLog.timestamp))
        )
        matching_audit = next(
            (a for a in existing_audit_res.scalars().all() if isinstance(a.details, dict) and a.details.get("encounter_id") == enc_id),
            None,
        )
        audit_details = {
            "encounter_id": enc_id,
            "visit_number": visit_num,
            "visit_type": visit_t,
            "next_visit_date": payload.next_visit_date,
            "medications_count": len(payload.medications or []),
            "diagnosis": payload.diagnosis,
            "ai_report": payload.ai_report or {},
        }
        if matching_audit:
            matching_audit.actor = doc_name or matching_audit.actor
            matching_audit.timestamp = datetime.utcnow()
            matching_audit.details = audit_details
        else:
            visit_audit = AuditLog(
                id=str(uuid.uuid4()),
                scan_id=scans_snapshot[0]["id"],
                action="VISIT_COMPLETED_AND_PRESCRIBED",
                actor=doc_name or "Attending Physician",
                timestamp=datetime.utcnow(),
                details=audit_details,
            )
            db.add(visit_audit)

    await db.commit()
    await db.refresh(encounter)

    if patient.hospital_id:
        await event_hub.broadcast(
            patient.hospital_id,
            "PRESCRIPTION_UPDATED",
            {
                "patient_id": patient.patient_id,
                "prescription_id": enc_id,
                "doctor_name": current_doc.full_name if current_doc else "Attending Physician",
            },
        )
        await event_hub.broadcast(
            patient.hospital_id,
            "QUEUE_UPDATED",
            {"action": "COMPLETED", "patient_id": patient.patient_id},
        )
        await event_hub.broadcast(
            patient.hospital_id,
            "AUDIT_TRAIL_UPDATED",
            {"patient_id": patient.patient_id, "visit_number": visit_num},
        )

    # Re-fetch to load relationship for doctor metadata
    refetched = await db.execute(
        select(ClinicalEncounter).where(ClinicalEncounter.id == enc_id)
    )
    enc_obj = refetched.scalar_one()
    return serialize_encounter_to_prescription(enc_obj)


class PatientReschedulePayload(BaseModel):
    scheduled_date: Optional[str] = None
    scheduled_time: Optional[str] = None
    reason: Optional[str] = None


@router.post("/{patient_id}/reschedule", status_code=status.HTTP_201_CREATED)
async def reschedule_patient_visit_endpoint(
    patient_id: str,
    payload: PatientReschedulePayload,
    current_doc: Doctor = Depends(get_current_doctor),
    db: AsyncSession = Depends(get_db),
):
    """
    Reschedule a patient for a new visit session and generate a fresh visit log entry.
    """
    res = await db.execute(select(Patient).where(Patient.patient_id == patient_id))
    patient = res.scalar_one_or_none()
    if not patient:
        raise HTTPException(status_code=404, detail=f"Patient '{patient_id}' not found.")

    assert_same_hospital_or_superadmin(current_doc, patient.hospital_id, resource_label="patient reschedule")

    now = datetime.utcnow()
    patient.admission_status = "ADMITTED"
    patient.admitted_at = now
    patient.released_at = None
    patient.released_by = None

    prev_count_res = await db.execute(
        select(func.count(ClinicalEncounter.id)).where(ClinicalEncounter.patient_id == patient_id)
    )
    prev_count = prev_count_res.scalar() or 0
    visit_num = prev_count + 1
    enc_id = f"RX-{str(uuid.uuid4())[:8].upper()}"

    doc_name = current_doc.full_name if current_doc else (patient.doctor.full_name if patient.doctor else "Attending Physician")
    doc_spec = current_doc.specialty if current_doc else (patient.doctor.specialty if patient.doctor else "Diagnostic Medicine")
    slot_label = f"{payload.scheduled_date or ''} {payload.scheduled_time or ''}".strip()

    encounter = ClinicalEncounter(
        id=enc_id,
        patient_id=patient.patient_id,
        doctor_id=patient.doctor_id or (current_doc.id if current_doc else None),
        doctor_name=doc_name or "Attending Physician",
        doctor_specialty=doc_spec or "Diagnostic Medicine",
        visit_type="FOLLOW_UP" if visit_num > 1 else "NEW",
        visit_number=visit_num,
        visit_date=now,
        hospital_id=patient.hospital_id,
        diagnosis_impression=f"Rescheduled visit ({slot_label})" if slot_label else "Rescheduled follow-up visit",
        clinical_story=payload.reason or f"Patient rescheduled{f' to {slot_label}' if slot_label else ''} for consultation.",
        prescriptions=[],
        ai_report_snapshot={},
        uploaded_scans=[],
        uploaded_reports=[],
        status="SCHEDULED",
        created_at=now,
    )
    db.add(encounter)
    await db.commit()
    await db.refresh(encounter)

    if patient.hospital_id:
        await event_hub.broadcast(
            patient.hospital_id,
            "QUEUE_UPDATED",
            {"action": "RESCHEDULED", "patient_id": patient.patient_id},
        )
        await event_hub.broadcast(
            patient.hospital_id,
            "AUDIT_TRAIL_UPDATED",
            {"patient_id": patient.patient_id, "visit_number": visit_num},
        )

    return {"encounter_id": enc_id, "visit_number": visit_num, "status": "SCHEDULED"}


def _demographic_audit_events(patient) -> list:
    """Demographic edits stored on the patient, shown on every visit card."""
    raw = getattr(patient, "demographic_audit", None) or []
    if isinstance(raw, str):
        try:
            raw = json.loads(raw)
        except Exception:
            return []
    if not isinstance(raw, list):
        return []
    events = []
    for item in raw:
        if not isinstance(item, dict) or not item.get("title"):
            continue
        events.append({
            "time": item.get("time") or datetime.utcnow().isoformat(),
            "title": item.get("title"),
            "actor": item.get("actor") or "Clinician",
            "type": "DEMOGRAPHICS",
        })
    return events


@router.get("/{patient_id}/audit-trail", response_model=List[VisitAuditItem])
async def get_patient_audit_trail_endpoint(
    patient_id: str,
    current_doc: Doctor = Depends(get_current_doctor),
    db: AsyncSession = Depends(get_db),
):
    """
    Retrieve comprehensive chronological clinical audit trail and visit history for a patient.
    Formats visits with GitHub-style graph tree metadata, including scans, reports, AI outputs,
    prescriptions, and scheduled follow-ups.
    """
    res = await db.execute(select(Patient).where(Patient.patient_id == patient_id))
    patient = res.scalar_one_or_none()
    if not patient:
        raise HTTPException(status_code=404, detail=f"Patient '{patient_id}' not found.")

    assert_same_hospital_or_superadmin(current_doc, patient.hospital_id, resource_label="patient audit trail")

    enc_res = await db.execute(
        select(ClinicalEncounter)
        .where(ClinicalEncounter.patient_id == patient_id)
        .order_by(desc(ClinicalEncounter.created_at))
    )
    encounters = enc_res.scalars().all()

    is_receptionist = bool(current_doc and getattr(current_doc, "role", "").lower() == "receptionist")

    # If no encounters exist yet, create a baseline virtual or triage visit if patient was admitted
    if not encounters:
        scans_res = await db.execute(
            select(RadiologyScan)
            .where(RadiologyScan.patient_id == patient_id)
            .order_by(desc(RadiologyScan.study_date))
        )
        scans = scans_res.scalars().all()
        scans_data = []
        for s in scans:
            is_pdf_only = bool(
                (s.file_metadata and s.file_metadata.get("is_pdf_only")) or
                (s.report_pdf_path and not s.preview_image_path and not s.scan_file_path) or
                (s.scan_file_path and s.scan_file_path.lower().endswith(".pdf")) or
                (s.preview_image_path and s.preview_image_path.lower().endswith(".pdf"))
            )
            if not is_pdf_only and (s.preview_image_path or s.scan_file_path):
                scans_data.append({
                    "id": s.id,
                    "scan_id": s.id,
                    "modality": s.modality,
                    "anatomical_region": s.anatomical_region,
                    "clinical_indication": s.clinical_indication,
                    "study_date": s.study_date.isoformat() if s.study_date else None,
                    "preview_url": f"/storage/radiology_vault/{s.preview_image_path}" if s.preview_image_path else None,
                    "enhanced_url": f"/storage/radiology_vault/{s.enhanced_file_path}" if s.enhanced_file_path else None,
                    "report_pdf_url": f"/storage/radiology_vault/{s.report_pdf_path}" if s.report_pdf_path else None,
                })
        doc_info = {
            "id": patient.doctor.id if patient.doctor else None,
            "name": patient.doctor.full_name if patient.doctor else "Attending Physician",
            "specialty": patient.doctor.specialty if patient.doctor else "Radiology / Clinical Care",
        }
        intake_time = patient.admitted_at or patient.created_at or datetime.utcnow()

        # Check for AI report from scans
        active_ai_report = {}
        has_ai = False
        if not is_receptionist:
            for s in scans:
                if s.ai_structured_output and isinstance(s.ai_structured_output, dict) and len(s.ai_structured_output) > 0:
                    out = s.ai_structured_output
                    active_ai_report = {
                        "impression": out.get("primary_impression") or (out.get("impression_list")[0].get("text") if out.get("impression_list") and isinstance(out.get("impression_list")[0], dict) else None) or out.get("impression") or "",
                        "impression_list": out.get("impression_list") or [],
                        "summary": out.get("executive_summary") or [],
                        "executive_summary": out.get("executive_summary") or [],
                        "systematic_findings": out.get("systematic_findings") or [],
                        "critical_red_flags": out.get("critical_red_flags") or [],
                        "discrepancy_alerts": out.get("discrepancy_alerts") or [],
                        "differential_considerations": out.get("differential_considerations") or [],
                        "recommendations": out.get("recommended_next_steps") or [],
                        "confidence": out.get("classification_confidence") or None,
                        "modality": s.modality,
                        "region": s.anatomical_region,
                    }
                    has_ai = True
                    break

        reports_data = []
        for s in scans:
            if s.report_pdf_path:
                pdf_fname = s.report_pdf_path.split("/")[-1] if "/" in s.report_pdf_path else s.report_pdf_path
                reports_data.append({
                    "id": f"REP-{s.id[:8]}",
                    "title": f"{s.modality or 'Diagnostic'} Laboratory Report ({pdf_fname})",
                    "name": pdf_fname,
                    "pdf_url": f"/storage/radiology_vault/{s.report_pdf_path}",
                    "url": f"/storage/radiology_vault/{s.report_pdf_path}",
                    "report_pdf_url": f"/storage/radiology_vault/{s.report_pdf_path}",
                    "modality": s.modality,
                    "study_date": s.study_date.isoformat() if s.study_date else None,
                    "date": s.study_date.isoformat() if s.study_date else None,
                })
            elif s.scan_file_path and s.scan_file_path.lower().endswith(".pdf"):
                pdf_fname = s.scan_file_path.split("/")[-1] if "/" in s.scan_file_path else s.scan_file_path
                reports_data.append({
                    "id": f"REP-{s.id[:8]}",
                    "title": f"{s.modality or 'Diagnostic'} PDF Document ({pdf_fname})",
                    "name": pdf_fname,
                    "pdf_url": f"/storage/radiology_vault/{s.scan_file_path}",
                    "url": f"/storage/radiology_vault/{s.scan_file_path}",
                    "report_pdf_url": f"/storage/radiology_vault/{s.scan_file_path}",
                    "modality": s.modality,
                    "study_date": s.study_date.isoformat() if s.study_date else None,
                    "date": s.study_date.isoformat() if s.study_date else None,
                })

        intake_events = [
            {
                "time": intake_time.isoformat(),
                "title": "Patient Admitted at Reception Desk",
                "actor": patient.admitted_by or "Reception Desk",
                "type": "INTAKE",
            }
        ]
        if scans_data:
            intake_events.append({
                "time": intake_time.isoformat(),
                "title": f"{len(scans_data)} Diagnostic Scan(s) Captured ({', '.join(set(s.get('modality', 'Imaging') for s in scans_data))})",
                "actor": "Radiology Department",
                "type": "IMAGING",
            })
        if reports_data:
            intake_events.append({
                "time": intake_time.isoformat(),
                "title": f"{len(reports_data)} Laboratory Report PDF(s) Attached",
                "actor": "Diagnostic Pathology / Laboratory",
                "type": "DOCUMENT",
            })
        if has_ai:
            intake_events.append({
                "time": intake_time.isoformat(),
                "title": "MedGemma Multimodal AI Synthesis Generated",
                "actor": "AI Diagnostic Engine",
                "type": "AI_SYNTHESIS",
            })

        return [
            VisitAuditItem(
                id=f"INTAKE-{patient.patient_id}",
                visit_number=1,
                visit_type="NEW",
                visit_date=intake_time.isoformat(),
                next_visit_date=None,
                doctor_id=doc_info["id"],
                doctor_name=doc_info["name"],
                doctor_specialty=doc_info["specialty"],
                doctor=doc_info,
                diagnosis="Patient admitted to clinical queue.",
                doctor_notes=patient.clinical_notes or "Initial intake consult.",
                medications=[],
                medications_count=0,
                scans=scans_data,
                scans_count=len(scans_data),
                reports=reports_data,
                reports_count=len(reports_data),
                ai_report=active_ai_report,
                has_ai_report=has_ai,
                status=patient.admission_status or "ADMITTED",
                created_at=intake_time.isoformat(),
                audit_events=intake_events + _demographic_audit_events(patient),
            )
        ]

    items = []
    for enc in encounters:
        visit_dt = enc.visit_date or enc.created_at or datetime.utcnow()
        iso_visit_dt = visit_dt.isoformat() if hasattr(visit_dt, "isoformat") else str(visit_dt)
        doc_obj = {
            "id": enc.doctor_id,
            "name": enc.doctor_name or "Attending Physician",
            "specialty": enc.doctor_specialty or "Clinical Specialist",
        }
        meds = enc.prescriptions or []
        raw_scan_list = enc.uploaded_scans or []
        scan_list = []
        for s_item in raw_scan_list:
            is_pdf_item = bool(
                s_item.get("is_pdf_only") or
                (s_item.get("file_metadata") and s_item.get("file_metadata").get("is_pdf_only")) or
                (s_item.get("report_pdf_url") and not s_item.get("preview_url") and not s_item.get("scan_file_path")) or
                (s_item.get("scan_file_path") and str(s_item.get("scan_file_path")).lower().endswith(".pdf")) or
                (s_item.get("preview_url") and str(s_item.get("preview_url")).lower().endswith(".pdf")) or
                (s_item.get("url") and str(s_item.get("url")).lower().endswith(".pdf"))
            )
            if not is_pdf_item:
                scan_list.append(s_item)

        rep_list = list(enc.uploaded_reports or [])
        if not rep_list:
            for s_item in raw_scan_list:
                r_url = s_item.get("report_pdf_url") or s_item.get("pdf_url") or (s_item.get("scan_file_path") if str(s_item.get("scan_file_path", "")).lower().endswith(".pdf") else None)
                if r_url:
                    fname = r_url.split("/")[-1]
                    rep_list.append({
                        "id": f"REP-{s_item.get('id', 'scan')[:8]}",
                        "title": f"{s_item.get('modality', 'Diagnostic')} Report ({fname})",
                        "name": fname,
                        "pdf_url": r_url,
                        "url": r_url,
                        "report_pdf_url": r_url,
                        "modality": s_item.get("modality"),
                        "study_date": s_item.get("study_date"),
                        "date": s_item.get("study_date"),
                    })
            if not rep_list and patient.scans:
                for sc in patient.scans:
                    if sc.report_pdf_path:
                        fname = sc.report_pdf_path.split("/")[-1] if "/" in sc.report_pdf_path else sc.report_pdf_path
                        rep_list.append({
                            "id": f"REP-{sc.id[:8]}",
                            "title": f"{sc.modality or 'Diagnostic'} Laboratory Report ({fname})",
                            "name": fname,
                            "pdf_url": f"/storage/radiology_vault/{sc.report_pdf_path}",
                            "url": f"/storage/radiology_vault/{sc.report_pdf_path}",
                            "report_pdf_url": f"/storage/radiology_vault/{sc.report_pdf_path}",
                            "modality": sc.modality,
                            "study_date": sc.study_date.isoformat() if sc.study_date else None,
                            "date": sc.study_date.isoformat() if sc.study_date else None,
                        })
                    elif sc.scan_file_path and sc.scan_file_path.lower().endswith(".pdf"):
                        fname = sc.scan_file_path.split("/")[-1] if "/" in sc.scan_file_path else sc.scan_file_path
                        rep_list.append({
                            "id": f"REP-{sc.id[:8]}",
                            "title": f"{sc.modality or 'Diagnostic'} PDF Document ({fname})",
                            "name": fname,
                            "pdf_url": f"/storage/radiology_vault/{sc.scan_file_path}",
                            "url": f"/storage/radiology_vault/{sc.scan_file_path}",
                            "report_pdf_url": f"/storage/radiology_vault/{sc.scan_file_path}",
                            "modality": sc.modality,
                            "study_date": sc.study_date.isoformat() if sc.study_date else None,
                            "date": sc.study_date.isoformat() if sc.study_date else None,
                        })
        ai_data = {} if is_receptionist else (enc.ai_report_snapshot or {})
        if not is_receptionist and (not ai_data or len(ai_data) == 0):
            for s_item in scan_list:
                s_id = s_item.get("id") or s_item.get("scan_id")
                if s_id:
                    s_res = await db.execute(select(RadiologyScan).where(RadiologyScan.id == s_id))
                    sc = s_res.scalar_one_or_none()
                    if sc and sc.ai_structured_output and isinstance(sc.ai_structured_output, dict):
                        out = sc.ai_structured_output
                        ai_data = {
                            "impression": out.get("primary_impression") or (out.get("impression_list")[0].get("text") if out.get("impression_list") and isinstance(out.get("impression_list")[0], dict) else None) or out.get("impression") or "",
                            "impression_list": out.get("impression_list") or [],
                            "summary": out.get("executive_summary") or [],
                            "executive_summary": out.get("executive_summary") or [],
                            "systematic_findings": out.get("systematic_findings") or [],
                            "critical_red_flags": out.get("critical_red_flags") or [],
                            "discrepancy_alerts": out.get("discrepancy_alerts") or [],
                            "differential_considerations": out.get("differential_considerations") or [],
                            "recommendations": out.get("recommended_next_steps") or [],
                            "confidence": out.get("classification_confidence") or None,
                            "modality": sc.modality,
                            "region": sc.anatomical_region,
                        }
                        break

        # Construct granular audit events list
        audit_events = [
            {
                "time": iso_visit_dt,
                "title": f"Visit #{enc.visit_number or 1} Registered",
                "actor": "Reception Desk",
                "type": "INTAKE",
            }
        ]
        if scan_list:
            audit_events.append({
                "time": iso_visit_dt,
                "title": f"{len(scan_list)} Diagnostic Scan(s) Captured ({', '.join(set(s.get('modality', 'Imaging') for s in scan_list))})",
                "actor": "Radiology Department",
                "type": "IMAGING",
            })
        if rep_list:
            audit_events.append({
                "time": iso_visit_dt,
                "title": f"{len(rep_list)} Laboratory Report PDF(s) Attached",
                "actor": "Diagnostic Pathology / Laboratory",
                "type": "DOCUMENT",
            })
        if not is_receptionist and ai_data and len(ai_data) > 0:
            audit_events.append({
                "time": iso_visit_dt,
                "title": "MedGemma Multimodal AI Synthesis Generated",
                "actor": "AI Diagnostic Engine",
                "type": "AI_SYNTHESIS",
            })
        if meds:
            audit_events.append({
                "time": enc.completed_at.isoformat() if enc.completed_at else iso_visit_dt,
                "title": f"Clinical Prescription Finalized ({len(meds)} Medications)",
                "actor": enc.doctor_name or "Attending Physician",
                "type": "PRESCRIPTION",
            })
        if enc.next_visit_date:
            audit_events.append({
                "time": enc.completed_at.isoformat() if enc.completed_at else iso_visit_dt,
                "title": f"Next Follow-up Scheduled: {enc.next_visit_date}",
                "actor": enc.doctor_name or "Attending Physician",
                "type": "FOLLOWUP_SCHEDULED",
            })
        audit_events.extend(_demographic_audit_events(patient))

        items.append(
            VisitAuditItem(
                id=enc.id,
                visit_number=enc.visit_number or 1,
                visit_type=enc.visit_type or "NEW",
                visit_date=iso_visit_dt,
                next_visit_date=enc.next_visit_date,
                doctor_id=enc.doctor_id,
                doctor_name=enc.doctor_name,
                doctor_specialty=enc.doctor_specialty,
                doctor=doc_obj,
                diagnosis=enc.diagnosis_impression,
                doctor_notes=enc.clinical_story or enc.chief_complaint,
                medications=meds,
                medications_count=len(meds),
                scans=scan_list,
                scans_count=len(scan_list),
                reports=rep_list,
                reports_count=len(rep_list),
                ai_report=ai_data,
                has_ai_report=bool(ai_data and len(ai_data) > 0),
                status=enc.status or "COMPLETED",
                created_at=enc.created_at.isoformat() if enc.created_at else datetime.utcnow().isoformat(),
                audit_events=audit_events,
            )
        )

    return items


@router.post("/{patient_id}/medications")
async def add_patient_medication_endpoint(
    patient_id: str,
    payload: MedicationAddPayload,
    current_doc: Doctor = Depends(get_current_doctor),
    db: AsyncSession = Depends(get_db),
):
    """
    Add a new medication directly to the patient's profile in SQLite database.
    Appends to the patient's active encounter or automatically creates one.
    """
    if current_doc.role == "receptionist":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Receptionists are not authorized to prescribe or modify medications.",
        )

    res = await db.execute(select(Patient).where(Patient.patient_id == patient_id))
    patient = res.scalar_one_or_none()
    if not patient:
        raise HTTPException(status_code=404, detail=f"Patient '{patient_id}' not found.")

    assert_same_hospital_or_superadmin(current_doc, patient.hospital_id, resource_label="patient medications")

    enc_res = await db.execute(
        select(ClinicalEncounter)
        .where(ClinicalEncounter.patient_id == patient_id)
        .order_by(desc(ClinicalEncounter.created_at))
    )
    encounter = enc_res.scalars().first()

    med_item = {
        "id": f"med-{str(uuid.uuid4())[:8]}",
        "name": payload.name.strip(),
        "dosage": payload.dosage or "Standard",
        "frequency": payload.frequency or "Oral • Twice daily (BID)",
        "duration": payload.duration or "5 days",
        "instructions": payload.instructions or "Take after meals",
        "timesPerDay": payload.timesPerDay or "2 times a day",
        "mealTiming": payload.mealTiming or "After eating",
        "route": payload.route or "Oral",
        "specialty": payload.specialty or None,
        "addedAt": datetime.utcnow().isoformat(),
    }

    if not encounter:
        enc_id = f"RX-{str(uuid.uuid4())[:8].upper()}"
        encounter = ClinicalEncounter(
            id=enc_id,
            patient_id=patient.patient_id,
            doctor_id=current_doc.id if current_doc else patient.doctor_id,
            hospital_id=patient.hospital_id,
            diagnosis_impression=patient.clinical_notes or "Clinical therapeutic regimen",
            clinical_story="Prescription issued from patient profile.",
            prescriptions=[med_item],
            status="COMPLETED",
            created_at=datetime.utcnow(),
            completed_at=datetime.utcnow(),
        )
        db.add(encounter)
    else:
        current_meds = list(encounter.prescriptions or [])
        current_meds.append(med_item)
        encounter.prescriptions = current_meds
        encounter.updated_at = datetime.utcnow()

    await db.commit()
    await db.refresh(encounter)

    # Re-fetch to ensure relations are loaded
    refetched = await db.execute(
        select(ClinicalEncounter).where(ClinicalEncounter.id == encounter.id)
    )
    enc_obj = refetched.scalar_one()

    return {
        "status": "success",
        "medication": med_item,
        "prescription": serialize_encounter_to_prescription(enc_obj),
    }


@router.delete("/{patient_id}/medications/{med_id}")
async def delete_patient_medication_endpoint(
    patient_id: str,
    med_id: str,
    current_doc: Doctor = Depends(get_current_doctor),
    db: AsyncSession = Depends(get_db),
):
    """
    Remove a medication from the patient's prescription in SQLite database.
    """
    if current_doc.role == "receptionist":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Receptionists are not authorized to remove prescribed medications.",
        )

    res = await db.execute(select(Patient).where(Patient.patient_id == patient_id))
    patient = res.scalar_one_or_none()
    if not patient:
        raise HTTPException(status_code=404, detail=f"Patient '{patient_id}' not found.")

    assert_same_hospital_or_superadmin(current_doc, patient.hospital_id, resource_label="patient medications")

    enc_res = await db.execute(
        select(ClinicalEncounter)
        .where(ClinicalEncounter.patient_id == patient_id)
        .order_by(desc(ClinicalEncounter.created_at))
    )
    encounters = enc_res.scalars().all()

    found = False
    for enc in encounters:
        current_meds = list(enc.prescriptions or [])
        filtered_meds = [
            m for m in current_meds
            if str(m.get("id")) != med_id and str(m.get("name")).lower() != med_id.lower()
        ]
        if len(filtered_meds) != len(current_meds):
            enc.prescriptions = filtered_meds
            enc.updated_at = datetime.utcnow()
            found = True
            break

    if not found:
        raise HTTPException(status_code=404, detail=f"Medication '{med_id}' not found for patient.")

    await db.commit()
    return {"status": "success", "deleted_med_id": med_id}


@router.delete("/{patient_id}")
async def delete_patient(
    patient_id: str,
    current_doc: Doctor = Depends(require_role(Role.DOCTOR, Role.RECEPTIONIST, Role.ADMIN, Role.SUPERADMIN)),
    db: AsyncSession = Depends(get_db),
):
    """Deletes a patient and cascades removal of all associated scans and audit records. Enforces hospital access feature policy."""
    await enforce_hospital_feature(
        db, current_doc, "patient_data_delete", action_label="Delete Patient Data"
    )
    res = await db.execute(select(Patient).where(Patient.patient_id == patient_id))
    patient = res.scalar_one_or_none()
    if not patient:
        raise HTTPException(status_code=404, detail=f"Patient '{patient_id}' not found.")

    assert_same_hospital_or_superadmin(current_doc, patient.hospital_id, resource_label="patient deletion")

    await db.delete(patient)
    await db.commit()
    return {"status": "deleted", "patient_id": patient_id}
