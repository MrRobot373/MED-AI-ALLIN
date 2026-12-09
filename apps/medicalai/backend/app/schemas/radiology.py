"""
Phase 3: Strict Pydantic Schemas for Radiology AI Insights, Red Flags & Verification.
Enforces deterministic structured JSON across all modalities (X-Ray, CT, MRI, Sonography).
"""

from typing import List, Optional, Dict, Any, Literal
from datetime import datetime
from pydantic import BaseModel, Field


# ── Granular Component Schemas ──

class CriticalRedFlag(BaseModel):
    flag: str = Field(..., description="High-risk clinical finding e.g., Pneumothorax, Midline Shift, Free Air")
    severity: Literal["CRITICAL", "URGENT", "WARNING"] = Field("CRITICAL")
    detected_in: Literal["SCAN", "REPORT", "BOTH"] = Field("SCAN")
    recommended_action: str = Field(..., description="Immediate clinical recommendation or stat consult")


class DiscrepancyAlert(BaseModel):
    discrepancy_type: Literal[
        "LATERALITY_MISMATCH",
        "MEASUREMENT_CONTRADICTION",
        "DROPPED_FINDING",
        "SEVERITY_DISCORDANCE",
        "MODALITY_MISMATCH"
    ]
    finding_text: str = Field(..., description="Statement extracted from the report body")
    impression_text: str = Field(..., description="Contradictory statement in report conclusion/impression")
    discrepancy_detail: str = Field(..., description="Clear explanation of the detected human contradiction")
    severity: Literal["HIGH", "MEDIUM", "LOW"] = "HIGH"


class KeyMeasurement(BaseModel):
    name: str = Field(..., description="Biometric parameter e.g., CTR (Cardiothoracic Ratio), CBD Caliber, Renal Calculus")
    value_raw: str = Field(..., description="Measurement as stated e.g., '14mm', '0.54', '4.2 cm'")
    normal_reference_range: str = Field(..., description="Normal standard e.g., '< 0.50', '< 6.0 mm'")
    is_abnormal: bool = Field(..., description="True if outside safe reference range")


class SystematicFinding(BaseModel):
    category: str = Field(..., description="Protocol rubric e.g., Airway, Lung Fields, Cardiac, Bones, Pleura, Parenchyma")
    organ_or_region: str = Field(..., description="Specific anatomical focus")
    status: Literal["Normal", "Mild_Abnormality", "Moderate_Abnormality", "Critical", "Diagnostic", "Suboptimal", "Indeterminate", "Abnormal"] = "Normal"
    observation: str = Field(..., description="Objective diagnostic observation")
    source_attribution: Literal["VISUAL_SCAN", "ATTACHED_PDF_REPORT", "PATIENT_RECORD", "HISTORICAL_COMPARISON"] = "VISUAL_SCAN"


# ── Master AI Output Schema ──

class RadiologyAIOutput(BaseModel):
    report_type: Optional[str] = Field(
        None,
        description="Primary clinical discipline: Radiology, Dermatology, Histopathology, or Ophthalmology"
    )
    report_subtype: Optional[str] = Field(
        None,
        description="Clinical subtype/modality: e.g. X-Ray, CT, MRI, Ultrasound, Dermoscopy, H&E Biopsy, Fundus Photography"
    )
    classification_confidence: Optional[float] = Field(
        None,
        description="Confidence score for classification (0.0 to 1.0)"
    )
    classification_rationale: Optional[str] = Field(
        None,
        description="Objective clinical rationale justifying the classification"
    )
    image_quality: Literal["Diagnostic", "Suboptimal", "Poor_NonDiagnostic"] = "Diagnostic"
    examination_technique: Optional[str] = Field(
        None,
        description="Formal examination description e.g. 'Frontal chest radiograph (PA projection)'"
    )
    technical_limitations: Optional[str] = Field(
        None,
        description="Identified technical limitations affecting assessment, e.g. rotation or low inspiratory volume"
    )
    executive_summary: List[str] = Field(
        default_factory=list,
        description="Concise clinical synthesis of the study",
        max_length=5
    )
    findings_paragraphs: List[Dict[str, Any]] = Field(
        default_factory=list,
        description="Detailed findings paragraphs with highlightable clinical terms"
    )
    impression_list: List[Dict[str, Any]] = Field(
        default_factory=list,
        description="Numbered diagnostic impression conclusions"
    )
    recommendation: Optional[str] = Field(
        None,
        description="Actionable guideline-directed clinical recommendations"
    )
    explanations: Dict[str, Any] = Field(
        default_factory=dict,
        description="Plain-language clinical explanations for highlighted terms"
    )
    critical_red_flags: List[CriticalRedFlag] = Field(default_factory=list)
    discrepancy_alerts: List[DiscrepancyAlert] = Field(default_factory=list)
    key_measurements: List[KeyMeasurement] = Field(default_factory=list)
    systematic_findings: List[SystematicFinding] = Field(default_factory=list)
    differential_considerations: List[str] = Field(default_factory=list)
    recommended_next_steps: List[str] = Field(default_factory=list)
    comparison_with_prior: Optional[str] = Field(
        None,
        description="Longitudinal delta comparison against prior patient scans"
    )
    legal_disclaimer: str = Field(
        default="AI-assisted diagnostic observation draft intended exclusively for review by a licensed clinician. Does not constitute a final diagnosis or treatment order.",
        description="Mandatory Clinical Decision Support regulatory notice"
    )
    raw_model_response: Optional[str] = Field(
        None,
        description="Exact raw text output received from the upstream AI vision model before parsing"
    )


# ── API Request / Response Schemas ──

class ScanUploadResponse(BaseModel):
    scan_id: str
    patient_id: str
    modality: str
    anatomical_region: str
    status: str
    preview_url: Optional[str]
    report_url: Optional[str]
    has_enhanced_layer: bool
    created_at: datetime
    extracted_report_text: Optional[Dict[str, Any]] = None
    document_extraction: Optional[Dict[str, Any]] = None


class ScanDetailResponse(BaseModel):
    scan_id: str
    patient_id: str
    patient_name: str
    age: Optional[int]
    gender: Optional[str]
    report_type: Optional[str] = None
    report_subtype: Optional[str] = None
    classification_confidence: Optional[float] = None
    classification_rationale: Optional[str] = None
    modality: str
    anatomical_region: str
    clinical_indication: Optional[str]
    study_date: datetime
    status: str
    has_critical_red_flag: bool
    has_report_discrepancy: bool
    is_indexed_in_rag: bool
    preview_url: Optional[str]
    enhanced_url: Optional[str]
    report_pdf_url: Optional[str]
    file_metadata: Dict[str, Any]
    dicom_headers: Dict[str, Any]
    extracted_report_text: Dict[str, Any]
    ai_structured_output: Optional[RadiologyAIOutput]
    doctor_verified_output: Optional[Dict[str, Any]]
    verified_by: Optional[str]
    verified_at: Optional[datetime]
    doctor_notes: Optional[str]


class DoctorVerificationRequest(BaseModel):
    verified_by: str = Field(..., description="Doctor's name and designation e.g., 'Dr. A. Sharma, MD Radiology'")
    doctor_notes: Optional[str] = Field(None, description="Clinical addendum or comments")
    accepted_findings: List[SystematicFinding]
    overridden_measurements: Optional[List[KeyMeasurement]] = None
    verification_status: Literal["VERIFIED", "REJECTED"] = "VERIFIED"


class RagSummaryResponse(BaseModel):
    scan_id: str
    patient_id: str
    study_date: str
    rag_markdown: str
    indexed_timestamp: datetime


class AuditLogItem(BaseModel):
    id: str
    scan_id: str
    action: str
    actor: str
    timestamp: datetime
    details: Dict[str, Any] = {}


class PatientScanSummary(BaseModel):
    scan_id: str
    report_type: Optional[str] = None
    report_subtype: Optional[str] = None
    modality: str
    anatomical_region: str
    clinical_indication: Optional[str]
    study_date: datetime
    status: str
    has_critical_red_flag: bool
    has_report_discrepancy: bool
    is_indexed_in_rag: bool
    preview_url: Optional[str]
    enhanced_url: Optional[str]
    report_pdf_url: Optional[str]
    verified_by: Optional[str] = None
    verified_at: Optional[datetime] = None
    audit_logs: List[AuditLogItem] = []


class ReportClassificationResponse(BaseModel):
    report_type: str
    report_subtype: str
    canonical_modality: str
    anatomical_region: str
    view_or_plane: str
    confidence_score: float
    classification_rationale: str
    is_mismatch: bool
    mismatch_warning: Optional[str] = None
    declared_type: Optional[str] = None
    declared_subtype: Optional[str] = None


class DoctorBriefResponse(BaseModel):
    id: str
    full_name: str
    specialty: str
    department: Optional[str] = None
    email: Optional[str] = None

    class Config:
        from_attributes = True


class PatientProfileResponse(BaseModel):
    patient_id: str
    full_name: str
    age: Optional[int] = None
    dob: Optional[str] = None
    gender: Optional[str] = None
    blood_group: Optional[str] = None
    contact_phone: Optional[str] = None
    email: Optional[str] = None
    address: Optional[str] = None
    emergency_contact: Optional[str] = None
    clinical_notes: Optional[str] = None
    doctor_id: Optional[str] = None
    hospital_id: Optional[str] = None
    hospital_name: Optional[str] = None
    department: Optional[str] = None
    admission_status: str = "ADMITTED"
    admitted_at: Optional[datetime] = None
    admitted_by: Optional[str] = None
    released_at: Optional[datetime] = None
    released_by: Optional[str] = None
    doctor: Optional[DoctorBriefResponse] = None
    created_at: datetime
    total_scans: int
    critical_scans_count: int
    latest_scan_date: Optional[datetime]
    scans: List[PatientScanSummary]
    prescriptions: List[Dict[str, Any]] = []


class PatientCreateRequest(BaseModel):
    patient_id: Optional[str] = None
    full_name: str
    age: Optional[int] = None
    dob: Optional[str] = None
    gender: Optional[str] = "Male"
    blood_group: Optional[str] = None
    contact_phone: Optional[str] = None
    email: Optional[str] = None
    address: Optional[str] = None
    emergency_contact: Optional[str] = None
    clinical_notes: Optional[str] = None
    doctor_id: Optional[str] = None
    hospital_id: Optional[str] = None
    admission_status: Optional[str] = "ADMITTED"


class PatientUpdateRequest(BaseModel):
    full_name: Optional[str] = None
    age: Optional[int] = None
    dob: Optional[str] = None
    gender: Optional[str] = None
    blood_group: Optional[str] = None
    contact_phone: Optional[str] = None
    email: Optional[str] = None
    address: Optional[str] = None
    emergency_contact: Optional[str] = None
    clinical_notes: Optional[str] = None
    doctor_id: Optional[str] = None
    hospital_id: Optional[str] = None
    admission_status: Optional[str] = None


class PrescriptionSafetyRequest(BaseModel):
    medications: List[Dict[str, Any]]
    patient_allergies: Optional[List[str]] = Field(default_factory=list)
    patient_age: Optional[int] = None
    is_signed_by_physician: bool = False
    license_number: Optional[str] = None


class PrescriptionSafetyResponse(BaseModel):
    is_safe: bool
    requires_clinician_override: bool
    warnings: List[str]
    contraindications: List[str]
    blocked_medications: List[str]
    allergy_matches: List[Dict[str, str]]
    mandatory_legal_notice: str


class PatientPrescriptionResponse(BaseModel):
    id: str
    patient_id: str
    doctor_id: Optional[str] = None
    doctor_name: Optional[str] = None
    doctor_specialty: Optional[str] = None
    visit_type: Optional[str] = "NEW"
    visit_number: Optional[int] = 1
    visit_date: Optional[str] = None
    next_visit_date: Optional[str] = None
    date: str
    created_at: datetime
    status: str = "COMPLETED"
    diagnosis: Optional[str] = None
    doctor_notes: Optional[str] = None
    department: Optional[str] = "radiology"
    medications: List[Dict[str, Any]] = []
    ai_report: Optional[Dict[str, Any]] = None
    scans: Optional[List[Dict[str, Any]]] = None
    reports: Optional[List[Dict[str, Any]]] = None


class PrescriptionCreatePayload(BaseModel):
    doctor_notes: Optional[str] = None
    diagnosis: Optional[str] = None
    department: Optional[str] = "radiology"
    doctor_id: Optional[str] = None
    doctor_name: Optional[str] = None
    doctor_specialty: Optional[str] = None
    visit_type: Optional[str] = None
    visit_number: Optional[int] = None
    next_visit_date: Optional[str] = None
    ai_report: Optional[Dict[str, Any]] = None
    scans: Optional[List[Dict[str, Any]]] = None
    reports: Optional[List[Dict[str, Any]]] = None
    medications: List[Dict[str, Any]] = []


class VisitAuditItem(BaseModel):
    id: str
    visit_number: int = 1
    visit_type: str = "NEW"  # 'NEW' | 'FOLLOW_UP'
    visit_date: str
    next_visit_date: Optional[str] = None
    doctor_id: Optional[str] = None
    doctor_name: Optional[str] = None
    doctor_specialty: Optional[str] = None
    doctor: Optional[Dict[str, Any]] = None
    diagnosis: Optional[str] = None
    doctor_notes: Optional[str] = None
    medications: List[Dict[str, Any]] = []
    medications_count: int = 0
    scans: List[Dict[str, Any]] = []
    scans_count: int = 0
    reports: List[Dict[str, Any]] = []
    reports_count: int = 0
    ai_report: Optional[Dict[str, Any]] = None
    has_ai_report: bool = False
    status: str = "COMPLETED"
    created_at: str
    audit_events: List[Dict[str, Any]] = []


class MedicationAddPayload(BaseModel):
    name: str
    dosage: Optional[str] = "Standard"
    frequency: Optional[str] = "Oral • Twice daily (BID)"
    duration: Optional[str] = "5 days"
    instructions: Optional[str] = "Take after meals"
    timesPerDay: Optional[str] = "2 times a day"
    mealTiming: Optional[str] = "After eating"
    route: Optional[str] = "Oral"
    specialty: Optional[str] = None




