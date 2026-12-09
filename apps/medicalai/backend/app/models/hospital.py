"""
Hospital entity ORM model.
Represents a registered healthcare facility in the MedicalAI platform.
Supports multi-tenant isolation and subscription-based feature gating.
"""

from datetime import datetime
import uuid
from sqlalchemy import Column, String, Boolean, DateTime, JSON
from sqlalchemy.orm import relationship

from app.database import Base


class Hospital(Base):
    __tablename__ = "hospitals"

    id = Column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    name = Column(String(256), nullable=False)
    code = Column(String(32), unique=True, nullable=False, index=True)  # Unique facility code e.g. "MH-PUNE-001"
    subscription_tier = Column(
        String(32), default="STARTER", nullable=False
    )  # STARTER | PRO | ENTERPRISE
    enabled_modules = Column(
        JSON, default=lambda: ["admissions", "workstation", "radiology", "scan_chat"], nullable=False
    )  # List of enabled feature module keys
    feature_matrix = Column(JSON, nullable=True)  # Per-role feature permission toggles matrix
    prescription_layout = Column(JSON, nullable=True)  # Stores Prescription Layout Studio JSON schema
    departments_config = Column(JSON, nullable=True)  # Mirrored roster for older readers
    operational_policies = Column(JSON, nullable=True)  # Admin operational policy set
    operating_hours = Column(JSON, nullable=True)  # Morning/evening timings + autoCloseQueue policy
    ai_name = Column(String(128), nullable=True)
    ai_deployment = Column(String(32), nullable=False, default="on_premises_server")
    on_premises_url = Column(String(256), nullable=True)
    contact_email = Column(String(128), nullable=True)
    contact_phone = Column(String(32), nullable=True)
    address = Column(String(512), nullable=True)
    is_active = Column(Boolean, default=True, nullable=False)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)

    # Relationships: One Hospital has many Staff (Doctors/Admins/Receptionists) and Patients
    staff = relationship(
        "Doctor",
        back_populates="hospital",
        foreign_keys="Doctor.hospital_id",
        lazy="selectin",
    )
    patients = relationship(
        "Patient",
        back_populates="hospital",
        foreign_keys="Patient.hospital_id",
        lazy="selectin",
    )
