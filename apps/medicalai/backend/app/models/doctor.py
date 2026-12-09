"""
Doctor and Medical Staff ORM model for authentication and patient association.
Supports 4-tier RBAC: superadmin, admin, receptionist, doctor.
"""

from datetime import datetime
import uuid
from sqlalchemy import Column, String, Boolean, DateTime, ForeignKey
from sqlalchemy.orm import relationship

from app.database import Base


class Doctor(Base):
    __tablename__ = "doctors"

    id = Column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    email = Column(String(128), unique=True, nullable=False, index=True)
    username = Column(String(64), unique=True, nullable=False, index=True)
    hashed_password = Column(String(256), nullable=False)
    full_name = Column(String(128), nullable=False)
    specialty = Column(String(64), default="Diagnostic Radiology", nullable=False)
    license_number = Column(String(64), nullable=True)
    department = Column(String(64), default="Medical Imaging & AI Diagnostics", nullable=True)
    contact_phone = Column(String(32), nullable=True)
    avatar_url = Column(String(256), nullable=True)
    role = Column(String(32), default="doctor", nullable=False)
    is_active = Column(Boolean, default=True, nullable=False)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)

    # ── Multi-Tenant Hospital Binding ──
    hospital_id = Column(
        String(36),
        ForeignKey("hospitals.id", ondelete="SET NULL"),
        nullable=True,  # Nullable for SuperAdmin who isn't bound to any hospital
        index=True,
    )

    # ── Real-Time Clinical Availability ──
    # Drives the receptionist's doctor selection dropdown
    availability_status = Column(
        String(32), default="offline", nullable=False
    )  # available | in_consultation | offline

    # Relationships: One Doctor has many Patients
    patients = relationship(
        "Patient",
        back_populates="doctor",
        foreign_keys="Patient.doctor_id",
        lazy="selectin",
    )
    hospital = relationship(
        "Hospital",
        back_populates="staff",
        foreign_keys=[hospital_id],
        lazy="selectin",
    )
    encounters = relationship(
        "ClinicalEncounter",
        back_populates="doctor",
        foreign_keys="ClinicalEncounter.doctor_id",
        lazy="selectin",
    )
