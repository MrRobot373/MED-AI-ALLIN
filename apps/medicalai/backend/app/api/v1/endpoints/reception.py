"""
Phase 5 REST API Endpoints for Reception Admissions Desk.
Handles live doctor availability directory, patient check-in / admissions intake,
scan ingestion during triage, queue telemetry, and fast reassignments.
"""

from datetime import datetime
import hashlib
import re
from pathlib import Path
import shutil
from typing import Optional, List, Dict, Any
import uuid

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile, status
from pydantic import BaseModel
from sqlalchemy import select, desc, func, or_
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.database import get_db
from app.models.doctor import Doctor
from app.models.hospital import Hospital
from app.models.encounter import ClinicalEncounter
from app.models.radiology import (
    Patient,
    RadiologyScan,
    AuditLog,
    VerificationStatus,
)
from app.services.radiology.dicom_processor import dicom_processor
from app.services.radiology.image_enhancer import image_enhancer
from app.services.radiology.pdf_ocr_engine import pdf_ocr_engine
from app.services.radiology.context_builder import context_builder
from app.utils.rbac import require_role
from app.utils.operating_hours import evaluate_queue_status
from app.api.v1.endpoints.events import event_hub

router = APIRouter(prefix="/reception", tags=["Reception Admissions Desk"])

require_reception = require_role("receptionist", "admin", "superadmin", "doctor")


def compute_sha256(file_path: Path) -> str:
    sha = hashlib.sha256()
    with open(file_path, "rb") as f:
        while chunk := f.read(8192):
            sha.update(chunk)
    return sha.hexdigest()


class ReassignDoctorRequest(BaseModel):
    patient_id: str
    target_doctor_id: str


# ── Helper: Save and Ingest Radiology Scan ──

from app.utils.security import (
    ALLOWED_REPORT_EXTENSIONS,
    ALLOWED_SCAN_EXTENSIONS,
    MAX_REPORT_UPLOAD_BYTES,
    MAX_SCAN_UPLOAD_BYTES,
    resolve_within_base,
    sanitize_upload_filename,
    save_validated_upload,
)


async def _ingest_scan(
    patient: Patient,
    scan_file: UploadFile,
    report_file: Optional[UploadFile],
    modality: str,
    anatomical_region: str,
    clinical_indication: Optional[str],
    db: AsyncSession,
) -> RadiologyScan:
    scan_id = str(uuid.uuid4())
    vault_dir = resolve_within_base(settings.STORAGE_VAULT_DIR, patient.patient_id, scan_id)
    vault_dir.mkdir(parents=True, exist_ok=True)
    safe_patient_seg = vault_dir.parent.name

    # Validate & save scan binary
    scan_filename, _ = sanitize_upload_filename(
        scan_file.filename, f"scan_{scan_id}", ALLOWED_SCAN_EXTENSIONS
    )
    raw_scan_path = vault_dir / scan_filename
    await save_validated_upload(
        scan_file,
        raw_scan_path,
        allowed_extensions=ALLOWED_SCAN_EXTENSIONS,
        max_bytes=MAX_SCAN_UPLOAD_BYTES,
    )

    file_sha256 = compute_sha256(raw_scan_path)

    # Process image/DICOM & CLAHE
    preview_path = vault_dir / "preview.png"
    enhanced_path = vault_dir / "enhanced_clahe.png"
    dicom_meta = {}

    if dicom_processor.is_dicom_file(raw_scan_path) or raw_scan_path.suffix.lower() == ".dcm":
        try:
            _, dicom_meta = dicom_processor.process_dicom_file(raw_scan_path, preview_path)
            image_enhancer.apply_clahe(preview_path, enhanced_path)
        except Exception:
            preview_path = raw_scan_path
            enhanced_path = raw_scan_path
    else:
        preview_path = raw_scan_path
        try:
            image_enhancer.apply_clahe(preview_path, enhanced_path)
        except Exception:
            enhanced_path = raw_scan_path

    # Validate & save report PDF if provided
    pdf_rel_path = None
    report_sections = {}
    if report_file and hasattr(report_file, "filename") and report_file.filename:
        safe_pdf_name, _ = sanitize_upload_filename(
            report_file.filename, f"report_{scan_id}", ALLOWED_REPORT_EXTENSIONS
        )
        pdf_path = vault_dir / safe_pdf_name
        await save_validated_upload(
            report_file,
            pdf_path,
            allowed_extensions=ALLOWED_REPORT_EXTENSIONS,
            max_bytes=MAX_REPORT_UPLOAD_BYTES,
        )
        pdf_rel_path = f"{safe_patient_seg}/{scan_id}/{safe_pdf_name}"
        try:
            raw_text = pdf_ocr_engine.extract_text_from_pdf(pdf_path)
            report_sections = pdf_ocr_engine.segment_report(raw_text)
        except Exception as e:
            print(f"[Reception Ingest] PDF extraction warning: {e}")

    # Relative paths
    rel_scan = f"{safe_patient_seg}/{scan_id}/{scan_filename}"
    rel_preview = f"{safe_patient_seg}/{scan_id}/{preview_path.name}"
    rel_enhanced = f"{safe_patient_seg}/{scan_id}/{enhanced_path.name}" if enhanced_path.exists() else None

    # Context builder
    medgemma_ctx = context_builder.build_medgemma_context(
        modality=modality,
        anatomical_region=anatomical_region,
        patient_name=patient.full_name,
        patient_id=patient.patient_id,
        age=patient.age,
        gender=patient.gender,
        clinical_indication=clinical_indication,
        report_text_sections=report_sections,
    )

    new_scan = RadiologyScan(
        id=scan_id,
        patient_id=patient.patient_id,
        modality=modality,
        anatomical_region=anatomical_region,
        clinical_indication=clinical_indication,
        status=VerificationStatus.UPLOADED.value,
        scan_file_path=rel_scan,
        preview_image_path=rel_preview,
        enhanced_file_path=rel_enhanced,
        report_pdf_path=pdf_rel_path,
        sha256_hash=file_sha256,
        dicom_headers=dicom_meta,
        extracted_report_text=report_sections,
        file_metadata={
            "original_filename": scan_filename,
            "uploaded_by_role": "receptionist",
            "ingested_at": datetime.utcnow().isoformat(),
        },
        medgemma_context=medgemma_ctx,
    )
    db.add(new_scan)
    await db.flush()

    # Create/link initial clinical encounter
    encounter = ClinicalEncounter(
        id=str(uuid.uuid4()),
        patient_id=patient.patient_id,
        doctor_id=patient.doctor_id,
        hospital_id=patient.hospital_id,
        chief_complaint=clinical_indication or patient.clinical_notes or "Admission triage consult",
        clinical_story=f"Admitted via Reception Intake. Indication: {clinical_indication or 'Routine'}. Modality: {modality} ({anatomical_region}).",
        status="IN_PROGRESS",
    )
    db.add(encounter)
    await db.flush()

    return new_scan


# ── 1. Live Doctor Availability Board ──

@router.get("/doctors/available")
async def get_available_doctors(
    current_user: Doctor = Depends(require_reception),
    db: AsyncSession = Depends(get_db),
):
    """
    Returns active clinical doctors in the receptionist's hospital with availability badges
    and their current patient queue depth.
    """
    filters = [Doctor.role == "doctor", Doctor.is_active == True]
    if current_user.role != "superadmin" and current_user.hospital_id:
        filters.append(Doctor.hospital_id == current_user.hospital_id)

    res = await db.execute(select(Doctor).where(*filters).order_by(Doctor.full_name.asc()))
    doctors = res.scalars().all()

    # Compute active queue count (patients admitted or in diagnosis)
    pat_filter = [Patient.admission_status.in_(["ADMITTED", "IN_DIAGNOSIS"])]
    if current_user.role != "superadmin" and current_user.hospital_id:
        pat_filter.append(Patient.hospital_id == current_user.hospital_id)

    q_res = await db.execute(
        select(Patient.doctor_id, func.count(Patient.id))
        .where(*pat_filter)
        .group_by(Patient.doctor_id)
    )
    queue_map = {doc_id: count for doc_id, count in q_res.all()}

    output = []
    for d in doctors:
        status_val = d.availability_status or "available"
        output.append({
            "id": d.id,
            "full_name": d.full_name,
            "username": d.username,
            "specialty": d.specialty,
            "department": d.department,
            "availability_status": status_val,
            "active_queue_count": queue_map.get(d.id, 0),
        })

    return output


# ── 2. Admissions Queue Directory ──

@router.get("/admissions")
async def list_admissions_queue(
    search: Optional[str] = None,
    doctor_id: Optional[str] = None,
    admission_status: Optional[str] = None,
    current_user: Doctor = Depends(require_reception),
    db: AsyncSession = Depends(get_db),
):
    """
    Returns admitted patients belonging to the receptionist's hospital,
    including scan counts and assigned doctor details.
    """
    filters = []
    if current_user.role != "superadmin" and current_user.hospital_id:
        filters.append(Patient.hospital_id == current_user.hospital_id)

    if doctor_id:
        if doctor_id == "UNASSIGNED":
            filters.append(Patient.doctor_id == None)
        else:
            filters.append(Patient.doctor_id == doctor_id)

    if admission_status and admission_status != "ALL":
        filters.append(Patient.admission_status == admission_status)
    else:
        # Default active queue: exclude patients who were removed or discharged
        filters.append(
            or_(
                Patient.admission_status == None,
                ~Patient.admission_status.in_(["REMOVED_FROM_QUEUE", "DISCHARGED"])
            )
        )

    if search:
        s = f"%{search.strip().lower()}%"
        filters.append(
            or_(
                func.lower(Patient.full_name).like(s),
                func.lower(Patient.patient_id).like(s),
                func.lower(Patient.contact_phone).like(s),
            )
        )

    stmt = select(Patient).where(*filters).order_by(
        func.coalesce(Patient.admitted_at, Patient.created_at).desc(),
        Patient.created_at.desc(),
    )
    res = await db.execute(stmt)
    patients = res.scalars().all()

    # Pre-fetch doctor map
    doc_res = await db.execute(select(Doctor))
    doc_map = {d.id: d for d in doc_res.scalars().all()}

    # Pre-fetch encounter counts per patient for repeat/follow-up badges
    enc_counts_res = await db.execute(
        select(ClinicalEncounter.patient_id, func.count(ClinicalEncounter.id))
        .group_by(ClinicalEncounter.patient_id)
    )
    enc_count_map = {pid: cnt for pid, cnt in enc_counts_res.all()}

    output = []
    for p in patients:
        doc = doc_map.get(p.doctor_id) if p.doctor_id else None
        enc_count = enc_count_map.get(p.patient_id, 0)
        
        sorted_scans = sorted(
            p.scans or [],
            key=lambda s: s.study_date or s.created_at or datetime.min,
            reverse=True,
        )
        patient_scans = [
            {
                "id": s.id,
                "scan_id": s.id,
                "modality": s.modality,
                "anatomical_region": s.anatomical_region,
                "clinical_indication": s.clinical_indication,
                "study_date": s.study_date.isoformat() if s.study_date else None,
                "status": s.status,
                "preview_url": f"/storage/radiology_vault/{s.preview_image_path}" if s.preview_image_path else None,
                "enhanced_url": f"/storage/radiology_vault/{s.enhanced_file_path}" if s.enhanced_file_path else None,
                "report_pdf_url": f"/storage/radiology_vault/{s.report_pdf_path}" if s.report_pdf_path else None,
                "imageSrc": f"/storage/radiology_vault/{s.preview_image_path}" if s.preview_image_path else None,
                "enhancedSrc": f"/storage/radiology_vault/{s.enhanced_file_path}" if s.enhanced_file_path else None,
            }
            for s in sorted_scans
        ]
        first_scan = patient_scans[0] if patient_scans else None

        output.append({
            "id": p.id,
            "patient_id": p.patient_id,
            "full_name": p.full_name,
            "age": p.age,
            "dob": p.dob,
            "gender": p.gender,
            "blood_group": p.blood_group,
            "contact_phone": p.contact_phone,
            "email": p.email,
            "emergency_contact": p.emergency_contact,
            "clinical_notes": p.clinical_notes,
            "doctor_id": p.doctor_id,
            "doctor": {
                "id": doc.id,
                "full_name": doc.full_name,
                "specialty": doc.specialty,
                "availability_status": doc.availability_status or "available",
            } if doc else None,
            "hospital_id": p.hospital_id,
            "admission_status": p.admission_status or "ADMITTED",
            "admitted_at": p.admitted_at.isoformat() if p.admitted_at else (p.created_at.isoformat() if p.created_at else None),
            "created_at": p.created_at.isoformat() if p.created_at else None,
            "scheduled_date": p.admitted_at.strftime("%Y-%m-%d") if p.admitted_at else (p.created_at.strftime("%Y-%m-%d") if p.created_at else None),
            "scheduledDate": p.admitted_at.strftime("%Y-%m-%d") if p.admitted_at else (p.created_at.strftime("%Y-%m-%d") if p.created_at else None),
            "date": p.admitted_at.strftime("%Y-%m-%d") if p.admitted_at else (p.created_at.strftime("%Y-%m-%d") if p.created_at else None),
            "admitted_by": p.admitted_by or "Reception Desk",
            "released_at": p.released_at.isoformat() if p.released_at else None,
            "released_by": p.released_by,
            "is_repeating": enc_count > 0,
            "visit_number": enc_count + 1,
            "prior_visits_count": enc_count,
            "scans": patient_scans,
            "total_scans": len(patient_scans),
            "preview_url": first_scan["preview_url"] if first_scan else None,
            "imageSrc": first_scan["imageSrc"] if first_scan else None,
            "enhanced_url": first_scan["enhanced_url"] if first_scan else None,
            "enhancedSrc": first_scan["enhancedSrc"] if first_scan else None,
            "modality": first_scan["modality"] if first_scan else "X-Ray",
        })

    return output


@router.get("/queue-status")
async def get_reception_queue_status(
    current_user: Doctor = Depends(require_reception),
    db: AsyncSession = Depends(get_db),
):
    """Return whether the hospital intake queue is currently open based on hospital operating hours."""
    hospital = None
    if current_user.hospital_id:
        h_res = await db.execute(select(Hospital).where(Hospital.id == current_user.hospital_id))
        hospital = h_res.scalar_one_or_none()
    return evaluate_queue_status(hospital.operating_hours if hospital else None)


# ── 3. Check-In & Admit Patient (with optional scan upload) ──

@router.post("/admit", status_code=status.HTTP_201_CREATED)
async def admit_patient(
    full_name: str = Form(...),
    patient_id: Optional[str] = Form(None),
    is_repeating: bool = Form(False),
    age: Optional[int] = Form(None),
    dob: Optional[str] = Form(None),
    gender: Optional[str] = Form("Male"),
    blood_group: Optional[str] = Form(None),
    contact_phone: Optional[str] = Form(None),
    email: Optional[str] = Form(None),
    emergency_contact: Optional[str] = Form(None),
    clinical_notes: Optional[str] = Form(None),
    doctor_id: Optional[str] = Form(None),
    # Scan upload params
    modality: str = Form("X-Ray"),
    anatomical_region: str = Form("Chest"),
    clinical_indication: Optional[str] = Form(None),
    scan_file: Optional[UploadFile] = File(None),
    report_file: Optional[UploadFile] = File(None),
    current_user: Doctor = Depends(require_reception),
    db: AsyncSession = Depends(get_db),
):
    """
    Intake and admit a patient into today's active queue.
    Supports both NEW patient registration and REPEATING (follow-up) patient admission.
    Binds patient to the receptionist's hospital tenant, assigns attending physician,
    and optionally ingests initial scan/report files.
    """
    final_patient_id = (patient_id or "").strip()
    phone_digits = re.sub(r"\D", "", contact_phone or "")
    if (not is_repeating) or (contact_phone and contact_phone.strip()):
        if len(phone_digits) < 7:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Phone number must be at least 7 digits.",
            )

    # Enforce hospital operating hours if auto-close is enabled
    target_hospital_id = current_user.hospital_id
    doc_obj = None
    if doctor_id:
        doc_res = await db.execute(select(Doctor).where(Doctor.id == doctor_id))
        doc_obj = doc_res.scalar_one_or_none()
        if not doc_obj:
            raise HTTPException(status_code=404, detail="Assigned doctor not found.")
        if current_user.role != "superadmin" and current_user.hospital_id:
            if doc_obj.hospital_id != current_user.hospital_id:
                raise HTTPException(status_code=403, detail="Assigned doctor must belong to your hospital.")
        if not target_hospital_id:
            target_hospital_id = doc_obj.hospital_id

    if target_hospital_id:
        h_res = await db.execute(select(Hospital).where(Hospital.id == target_hospital_id))
        target_hospital = h_res.scalar_one_or_none()
        if target_hospital and target_hospital.operating_hours is not None:
            q_status = evaluate_queue_status(target_hospital.operating_hours)
            if not q_status["is_open"]:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail=q_status["message"],
                )

    # ── CASE A: REPEATING (FOLLOW-UP) PATIENT ──
    if is_repeating:
        existing_res = None
        if final_patient_id:
            existing_res = await db.execute(select(Patient).where(Patient.patient_id == final_patient_id))
            patient = existing_res.scalar_one_or_none()
        else:
            # Try finding by exact full name or contact phone
            search_cond = [Patient.full_name.ilike(full_name.strip())]
            if contact_phone:
                search_cond.append(Patient.contact_phone == contact_phone.strip())
            existing_res = await db.execute(select(Patient).where(or_(*search_cond)))
            patient = existing_res.scalars().first()

        if not patient:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Repeating patient '{final_patient_id or full_name}' not found in registry.",
            )

        # Update patient status for today's follow-up admission
        patient.admission_status = "ADMITTED"
        patient.admitted_at = datetime.utcnow()
        patient.admitted_by = current_user.full_name or current_user.username
        patient.released_at = None
        patient.released_by = None
        if doctor_id:
            patient.doctor_id = doctor_id
            target_doc_res = await db.execute(select(Doctor).where(Doctor.id == doctor_id))
            target_doc = target_doc_res.scalar_one_or_none()
            if target_doc:
                patient.department = target_doc.department or target_doc.specialty
        if clinical_notes and clinical_notes.strip():
            existing_notes = patient.clinical_notes or ""
            today_str = datetime.utcnow().strftime("%Y-%m-%d")
            patient.clinical_notes = f"{existing_notes}\n[Follow-Up {today_str}]: {clinical_notes.strip()}".strip()
        if contact_phone and not patient.contact_phone:
            patient.contact_phone = contact_phone
        if email and not patient.email:
            patient.email = email

        # Create fresh ClinicalEncounter for this follow-up visit (if not creating one via _ingest_scan)
        if not (scan_file and hasattr(scan_file, "filename") and scan_file.filename):
            enc_count_res = await db.execute(
                select(func.count(ClinicalEncounter.id)).where(ClinicalEncounter.patient_id == patient.patient_id)
            )
            prior_encs = enc_count_res.scalar() or 0
            doc_obj = await db.get(Doctor, patient.doctor_id) if patient.doctor_id else None
            new_encounter = ClinicalEncounter(
                id=str(uuid.uuid4()),
                patient_id=patient.patient_id,
                doctor_id=patient.doctor_id,
                hospital_id=patient.hospital_id,
                doctor_name=doc_obj.full_name if doc_obj else None,
                doctor_specialty=doc_obj.specialty if doc_obj else None,
                visit_type="FOLLOW_UP",
                visit_number=prior_encs + 1,
                visit_date=datetime.utcnow(),
                chief_complaint=clinical_notes or "Follow-up consultation",
                clinical_story=f"Admitted via Reception Intake for Follow-up Consult (#{prior_encs + 1}). Chief complaint: {clinical_notes or 'Routine follow-up'}",
                status="IN_PROGRESS",
            )
            db.add(new_encounter)
            await db.flush()

    # ── CASE B: NEW PATIENT ──
    else:
        if not final_patient_id:
            final_patient_id = f"PT-{uuid.uuid4().hex[:6].upper()}"

        # Verify uniqueness for new patient
        existing_res = await db.execute(select(Patient).where(Patient.patient_id == final_patient_id))
        if existing_res.scalar_one_or_none():
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Patient MRN '{final_patient_id}' already exists. Select 'Repeating Patient' to admit an existing patient.",
            )

        patient = Patient(
            id=str(uuid.uuid4()),
            patient_id=final_patient_id,
            full_name=full_name.strip(),
            age=age,
            dob=dob,
            gender=gender,
            blood_group=blood_group,
            contact_phone=contact_phone,
            email=email,
            emergency_contact=emergency_contact,
            clinical_notes=clinical_notes,
            doctor_id=doctor_id,
            hospital_id=current_user.hospital_id,
            admission_status="ADMITTED",
            admitted_at=datetime.utcnow(),
            admitted_by=current_user.full_name or current_user.username,
        )
        db.add(patient)
        await db.flush()

    uploaded_scan_id = None
    if scan_file and hasattr(scan_file, "filename") and scan_file.filename:
        new_scan = await _ingest_scan(
            patient=patient,
            scan_file=scan_file,
            report_file=report_file,
            modality=modality,
            anatomical_region=anatomical_region,
            clinical_indication=clinical_indication,
            db=db,
        )
        uploaded_scan_id = new_scan.id

    # Create immutable audit log for admission
    action_name = "FOLLOW_UP_PATIENT_ADMITTED" if is_repeating else "NEW_PATIENT_ADMITTED"
    if uploaded_scan_id:
        action_name += "_WITH_SCAN"
        audit = AuditLog(
            id=str(uuid.uuid4()),
            scan_id=uploaded_scan_id,
            action=action_name,
            actor=current_user.full_name or current_user.username,
            details={
                "patient_id": patient.patient_id,
                "patient_name": patient.full_name,
                "doctor_id": patient.doctor_id,
                "is_repeating": is_repeating,
                "admitted_by": current_user.username,
            },
            timestamp=datetime.utcnow(),
        )
        db.add(audit)

    await db.commit()

    if current_user.hospital_id:
        await event_hub.broadcast(
            current_user.hospital_id,
            "PATIENT_ADMITTED",
            {
                "patient_id": patient.patient_id,
                "full_name": patient.full_name,
                "doctor_id": patient.doctor_id,
                "is_repeating": is_repeating,
                "admitted_at": (patient.admitted_at.isoformat() + "Z") if patient.admitted_at else None,
            },
        )
        await event_hub.broadcast(
            current_user.hospital_id,
            "QUEUE_UPDATED",
            {"action": "ADMIT", "patient_id": patient.patient_id, "is_repeating": is_repeating},
        )

    return {
        "message": f"Patient '{patient.full_name}' admitted successfully as {'follow-up' if is_repeating else 'new'} patient.",
        "patient": {
            "patient_id": patient.patient_id,
            "full_name": patient.full_name,
            "doctor_id": patient.doctor_id,
            "admission_status": patient.admission_status,
            "admitted_at": patient.admitted_at.isoformat() if patient.admitted_at else None,
            "is_repeating": is_repeating,
            "has_scan": bool(uploaded_scan_id),
            "scan_id": uploaded_scan_id,
        },
    }


# ── 4. Upload Additional Scan for Admitted Patient ──

@router.post("/upload-scan", status_code=status.HTTP_201_CREATED)
async def upload_additional_scan(
    patient_id: str = Form(...),
    modality: str = Form("X-Ray"),
    anatomical_region: str = Form("Chest"),
    clinical_indication: Optional[str] = Form(None),
    scan_file: UploadFile = File(...),
    report_file: Optional[UploadFile] = File(None),
    current_user: Doctor = Depends(require_reception),
    db: AsyncSession = Depends(get_db),
):
    """
    Attach an additional radiology image or DICOM study to an existing patient record.
    """
    res = await db.execute(select(Patient).where(Patient.patient_id == patient_id))
    patient = res.scalar_one_or_none()
    if not patient:
        raise HTTPException(status_code=404, detail=f"Patient '{patient_id}' not found.")

    if current_user.role != "superadmin" and current_user.hospital_id:
        if patient.hospital_id != current_user.hospital_id:
            raise HTTPException(status_code=403, detail="Patient belongs to another hospital tenant.")

    new_scan = await _ingest_scan(
        patient=patient,
        scan_file=scan_file,
        report_file=report_file,
        modality=modality,
        anatomical_region=anatomical_region,
        clinical_indication=clinical_indication,
        db=db,
    )

    audit = AuditLog(
        id=str(uuid.uuid4()),
        scan_id=new_scan.id,
        actor=current_user.full_name or current_user.username,
        action="SCAN_UPLOADED_BY_RECEPTION",
        details={
            "patient_id": patient.patient_id,
            "modality": modality,
            "scan_id": new_scan.id,
            "uploaded_by": current_user.username,
        },
        timestamp=datetime.utcnow(),
    )
    db.add(audit)
    await db.commit()

    return {
        "message": f"Scan uploaded and routed to attending doctor for patient '{patient.full_name}'.",
        "scan_id": new_scan.id,
        "patient_id": patient.patient_id,
        "modality": modality,
        "preview_url": f"/storage/radiology_vault/{new_scan.preview_image_path}" if new_scan.preview_image_path else None,
        "imageSrc": f"/storage/radiology_vault/{new_scan.preview_image_path}" if new_scan.preview_image_path else None,
        "enhanced_url": f"/storage/radiology_vault/{new_scan.enhanced_file_path}" if new_scan.enhanced_file_path else None,
        "enhancedSrc": f"/storage/radiology_vault/{new_scan.enhanced_file_path}" if new_scan.enhanced_file_path else None,
    }


# ── 5. Reassign Attending Doctor ──

@router.post("/reassign")
async def reassign_doctor(
    payload: ReassignDoctorRequest,
    current_user: Doctor = Depends(require_reception),
    db: AsyncSession = Depends(get_db),
):
    """
    Quickly reassign an admitted patient to a different attending physician.
    """
    res = await db.execute(select(Patient).where(Patient.patient_id == payload.patient_id))
    patient = res.scalar_one_or_none()
    if not patient:
        res2 = await db.execute(select(Patient).where(Patient.id == payload.patient_id))
        patient = res2.scalar_one_or_none()
    if not patient:
        raise HTTPException(status_code=404, detail="Patient not found.")

    if current_user.role != "superadmin" and current_user.hospital_id:
        if patient.hospital_id and patient.hospital_id != current_user.hospital_id:
            raise HTTPException(status_code=403, detail="Patient belongs to another hospital organization.")
        if not patient.hospital_id:
            patient.hospital_id = current_user.hospital_id

    doc_res = await db.execute(select(Doctor).where(Doctor.id == payload.target_doctor_id))
    target_doc = doc_res.scalar_one_or_none()
    if not target_doc:
        raise HTTPException(status_code=404, detail="Target physician not found.")

    if current_user.role != "superadmin" and current_user.hospital_id:
        if target_doc.hospital_id and target_doc.hospital_id != current_user.hospital_id:
            raise HTTPException(status_code=403, detail="Target physician must belong to your hospital.")

    patient.doctor_id = target_doc.id
    await db.commit()

    if current_user.hospital_id:
        await event_hub.broadcast(
            current_user.hospital_id,
            "QUEUE_UPDATED",
            {
                "action": "REASSIGN",
                "patient_id": patient.patient_id,
                "doctor_id": target_doc.id,
                "doctor_name": target_doc.full_name,
            },
        )

    return {
        "message": f"Patient '{patient.full_name}' reassigned to {target_doc.full_name}.",
        "patient_id": patient.patient_id,
        "doctor_id": target_doc.id,
        "doctor_name": target_doc.full_name,
    }


# ── 6. Update Patient Queue / Admission Status ──

class UpdateAdmissionStatusRequest(BaseModel):
    patient_id: str
    admission_status: str
    clinical_notes: Optional[str] = None


@router.post("/status")
async def update_admission_status(
    payload: UpdateAdmissionStatusRequest,
    current_user: Doctor = Depends(require_reception),
    db: AsyncSession = Depends(get_db),
):
    """
    Update queue/admission lifecycle status for an admitted patient.
    Status values: WAITING | CALLED | IN_CONSULTATION | COMPLETED | NO_SHOW | DIAGNOSED_RELEASED | REMOVED_FROM_QUEUE
    """
    res = await db.execute(select(Patient).where(Patient.patient_id == payload.patient_id))
    patient = res.scalar_one_or_none()
    if not patient:
        res2 = await db.execute(select(Patient).where(Patient.id == payload.patient_id))
        patient = res2.scalar_one_or_none()
    if not patient:
        raise HTTPException(status_code=404, detail="Patient not found.")

    if current_user.role != "superadmin" and current_user.hospital_id:
        if patient.hospital_id and patient.hospital_id != current_user.hospital_id:
            raise HTTPException(status_code=403, detail="Patient belongs to another hospital organization.")
        if not patient.hospital_id:
            patient.hospital_id = current_user.hospital_id

    patient.admission_status = payload.admission_status
    if payload.clinical_notes is not None:
        patient.clinical_notes = payload.clinical_notes

    if payload.admission_status in ["COMPLETED", "DIAGNOSED_RELEASED", "REMOVED_FROM_QUEUE"]:
        patient.released_at = datetime.utcnow()
        patient.released_by = current_user.full_name or current_user.username

    await db.commit()

    if current_user.hospital_id:
        await event_hub.broadcast(
            current_user.hospital_id,
            "STATUS_UPDATED",
            {
                "patient_id": patient.patient_id,
                "admission_status": patient.admission_status,
            },
        )
        if payload.admission_status == "CALLED":
            await event_hub.broadcast(
                current_user.hospital_id,
                "PATIENT_CALLED",
                {
                    "patient_id": patient.patient_id,
                    "patient_name": patient.full_name,
                    "called_by": current_user.full_name,
                },
            )
        await event_hub.broadcast(
            current_user.hospital_id,
            "QUEUE_UPDATED",
            {
                "action": "STATUS_CHANGE",
                "patient_id": patient.patient_id,
                "status": patient.admission_status,
            },
        )

    return {
        "message": f"Patient '{patient.full_name}' status updated to {patient.admission_status}.",
        "patient_id": patient.patient_id,
        "admission_status": patient.admission_status,
    }


# ── 7. Remove Patient From Active Queue (Preserves Patient in Database) ──

@router.delete("/queue/{patient_id}")
@router.post("/queue/{patient_id}/remove")
async def remove_patient_from_queue(
    patient_id: str,
    current_user: Doctor = Depends(require_reception),
    db: AsyncSession = Depends(get_db),
):
    """
    Remove patient from active reception queue without deleting from patient database.
    Marks admission status as REMOVED_FROM_QUEUE while preserving all demographics, scans,
    and clinical records.
    """
    # Enforce Hospital Access Feature Matrix for patient_queue_delete
    if current_user.role != "superadmin" and current_user.hospital_id:
        h_res = await db.execute(select(Hospital).where(Hospital.id == current_user.hospital_id))
        user_hospital = h_res.scalar_one_or_none()
        if user_hospital:
            from app.services.features_catalog import merge_feature_matrix
            merged_matrix = merge_feature_matrix(user_hospital.feature_matrix)
            role_key = (current_user.role or "doctor").lower()
            allowed = merged_matrix.get("patient_queue_delete", {}).get(role_key, True)
            if not allowed:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Queue deletion is not permitted for your role by hospital access policy.",
                )

    clean_id = patient_id.strip()
    res = await db.execute(select(Patient).where(Patient.patient_id == clean_id))
    patient = res.scalar_one_or_none()
    if not patient:
        res2 = await db.execute(select(Patient).where(Patient.id == clean_id))
        patient = res2.scalar_one_or_none()

    if not patient:
        res3 = await db.execute(select(Patient).where(func.lower(Patient.patient_id) == clean_id.lower()))
        patient = res3.scalar_one_or_none()

    if not patient:
        raise HTTPException(status_code=404, detail="Patient not found in queue.")

    if current_user.role != "superadmin" and current_user.hospital_id:
        if patient.hospital_id and patient.hospital_id != current_user.hospital_id:
            raise HTTPException(status_code=403, detail="Patient belongs to another hospital organization.")
        if not patient.hospital_id:
            patient.hospital_id = current_user.hospital_id

    patient.admission_status = "REMOVED_FROM_QUEUE"
    patient.released_at = datetime.utcnow()
    patient.released_by = current_user.full_name or current_user.username
    await db.commit()

    if current_user.hospital_id:
        await event_hub.broadcast(
            current_user.hospital_id,
            "QUEUE_UPDATED",
            {"action": "REMOVE", "patient_id": patient.patient_id},
        )

    return {
        "message": f"Patient '{patient.full_name}' removed from queue. Patient record preserved in database.",
        "patient_id": patient.patient_id,
        "admission_status": "REMOVED_FROM_QUEUE",
    }
