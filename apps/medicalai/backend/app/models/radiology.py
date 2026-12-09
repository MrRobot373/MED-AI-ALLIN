"""
SQLAlchemy ORM Models for Module 1: Radiology Scans & Structured Insights.
Supports both PostgreSQL and SQLite.
"""

import enum
from datetime import datetime
import uuid
from sqlalchemy import (
    Column,
    String,
    Integer,
    Boolean,
    DateTime,
    Enum,
    Text,
    JSON,
    ForeignKey,
    Index,
)
from sqlalchemy.orm import relationship
from app.database import Base


class ModalityEnum(str, enum.Enum):
    XRAY = "X-Ray"
    CT = "CT"
    MRI = "MRI"
    SONOGRAPHY = "Sonography"


class VerificationStatus(str, enum.Enum):
    UPLOADED = "UPLOADED"
    PROCESSING = "PROCESSING"
    AWAITING_REVIEW = "AWAITING_REVIEW"
    VERIFIED = "VERIFIED"
    FAILED = "FAILED"


class Patient(Base):
    __tablename__ = "patients"

    id = Column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    patient_id = Column(String(64), unique=True, nullable=False, index=True)
    full_name = Column(String(128), nullable=False)
    age = Column(Integer, nullable=True)
    dob = Column(String(32), nullable=True)
    gender = Column(String(16), nullable=True)
    blood_group = Column(String(8), nullable=True)
    contact_phone = Column(String(32), nullable=True)
    email = Column(String(128), nullable=True)
    address = Column(String(256), nullable=True)
    emergency_contact = Column(String(128), nullable=True)
    clinical_notes = Column(Text, nullable=True)
    demographic_audit = Column(JSON, nullable=True)
    doctor_id = Column(String(36), ForeignKey("doctors.id", ondelete="SET NULL"), nullable=True, index=True)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)

    # ── Multi-Tenant Hospital Binding ──
    hospital_id = Column(
        String(36),
        ForeignKey("hospitals.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    department = Column(String(128), nullable=True)

    # ── Admission Lifecycle ──
    admission_status = Column(
        String(32), default="ADMITTED", nullable=False
    )  # ADMITTED | IN_DIAGNOSIS | DIAGNOSED_RELEASED
    admitted_at = Column(DateTime, nullable=True)
    admitted_by = Column(String(128), nullable=True)  # Receptionist/staff name who admitted
    released_at = Column(DateTime, nullable=True)
    released_by = Column(String(128), nullable=True)  # Doctor name who released

    doctor = relationship("Doctor", back_populates="patients", foreign_keys=[doctor_id], lazy="selectin")
    hospital = relationship("Hospital", back_populates="patients", foreign_keys=[hospital_id], lazy="selectin")
    scans = relationship("RadiologyScan", back_populates="patient", cascade="all, delete-orphan", lazy="selectin")
    encounters = relationship(
        "ClinicalEncounter",
        back_populates="patient",
        foreign_keys="ClinicalEncounter.patient_id",
        cascade="all, delete-orphan",
        lazy="selectin",
    )


class RadiologyScan(Base):
    __tablename__ = "radiology_scans"

    id = Column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    patient_id = Column(String(64), ForeignKey("patients.patient_id", ondelete="CASCADE"), nullable=False, index=True)
    
    # Study Metadata
    modality = Column(String(32), default=ModalityEnum.XRAY.value, nullable=False)
    anatomical_region = Column(String(64), nullable=False)  # Chest, Abdomen, Brain, Spine, etc.
    clinical_indication = Column(Text, nullable=True)
    study_date = Column(DateTime, default=datetime.utcnow, nullable=False)

    # Verification Lifecycle & Safety Indexes
    status = Column(String(32), default=VerificationStatus.UPLOADED.value, nullable=False, index=True)
    has_critical_red_flag = Column(Boolean, default=False, index=True)
    has_report_discrepancy = Column(Boolean, default=False, index=True)
    is_indexed_in_rag = Column(Boolean, default=False, index=True)

    # Isolated Storage Vault file paths (relative to storage/radiology_vault/{patient_id}/{scan_id}/)
    scan_file_path = Column(String(256), nullable=True)       # Raw DICOM or image
    enhanced_file_path = Column(String(256), nullable=True)   # OpenCV CLAHE layer
    report_pdf_path = Column(String(256), nullable=True)      # Attached narrative lab report
    preview_image_path = Column(String(256), nullable=True)   # Web-compatible preview (PNG/JPEG)
    sha256_hash = Column(String(64), nullable=True, index=True)

    # Structured Data & Inference Headers (JSON for SQLite/Postgres)
    file_metadata = Column(JSON, default=dict, nullable=False)
    dicom_headers = Column(JSON, default=dict, nullable=False)
    extracted_report_text = Column(JSON, default=dict, nullable=False)  # segmented clinical indication, findings, impression
    ai_structured_output = Column(JSON, default=dict, nullable=False)   # Strict Pydantic output
    doctor_verified_output = Column(JSON, default=dict, nullable=False) # HITL overrides & approval

    # HITL Governance Sign-Off
    verified_by = Column(String(128), nullable=True)
    verified_at = Column(DateTime, nullable=True)
    doctor_notes = Column(Text, nullable=True)

    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)

    patient = relationship("Patient", back_populates="scans")
    audit_logs = relationship("AuditLog", back_populates="scan", cascade="all, delete-orphan")
    chat_sessions = relationship("ChatSession", back_populates="scan", cascade="all, delete-orphan")


class AuditLog(Base):
    __tablename__ = "audit_logs"

    id = Column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    scan_id = Column(String(36), ForeignKey("radiology_scans.id", ondelete="CASCADE"), nullable=False, index=True)
    action = Column(String(64), nullable=False)  # e.g., "AI_ANALYSIS_COMPLETED", "DOCTOR_VERIFIED", "STUDY_UPLOADED"
    actor = Column(String(128), nullable=False)   # e.g. "Dr. Sarah Jenkins (MD)", "System Ingestion Engine"
    timestamp = Column(DateTime, default=datetime.utcnow, nullable=False)
    details = Column(JSON, default=dict, nullable=False)

    scan = relationship("RadiologyScan", back_populates="audit_logs")


class ChatSession(Base):
    __tablename__ = "chat_sessions"

    id = Column(String(64), primary_key=True, default=lambda: f"session-{uuid.uuid4().hex[:12]}")
    scan_id = Column(String(36), ForeignKey("radiology_scans.id", ondelete="CASCADE"), nullable=False, index=True)
    patient_id = Column(String(64), ForeignKey("patients.patient_id", ondelete="CASCADE"), nullable=False, index=True)
    title = Column(String(128), default="Clinical Consultation", nullable=False)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)

    scan = relationship("RadiologyScan", back_populates="chat_sessions")
    messages = relationship("ChatMessage", back_populates="session", cascade="all, delete-orphan")


class ChatMessage(Base):
    __tablename__ = "chat_messages"

    id = Column(String(64), primary_key=True, default=lambda: f"msg-{uuid.uuid4().hex[:12]}")
    session_id = Column(String(64), ForeignKey("chat_sessions.id", ondelete="CASCADE"), nullable=False, index=True)
    role = Column(String(16), nullable=False)  # "user" or "assistant"
    content = Column(Text, nullable=False)
    sources = Column(JSON, default=list, nullable=False)
    clinical_recommendations = Column(JSON, default=list, nullable=False)
    timestamp = Column(DateTime, default=datetime.utcnow, nullable=False)

    session = relationship("ChatSession", back_populates="messages")

