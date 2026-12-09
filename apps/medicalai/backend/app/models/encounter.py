"""
Clinical Encounter ORM model.
Represents a single doctor-patient consultation session with clinical notes,
diagnosis impression, and prescriptions. Linked to the admission lifecycle.
"""

from datetime import datetime
import uuid
from sqlalchemy import Column, String, DateTime, Text, JSON, ForeignKey, Index, Integer
from sqlalchemy.orm import relationship

from app.database import Base


class ClinicalEncounter(Base):
    __tablename__ = "clinical_encounters"

    id = Column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    patient_id = Column(
        String(64),
        ForeignKey("patients.patient_id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    doctor_id = Column(
        String(36),
        ForeignKey("doctors.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    hospital_id = Column(
        String(36),
        ForeignKey("hospitals.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )

    # Doctor snapshots at visit time
    doctor_name = Column(String(128), nullable=True)
    doctor_specialty = Column(String(128), nullable=True)

    # Visit classification & timeline tracking
    visit_type = Column(String(32), default="NEW", nullable=False)  # NEW | FOLLOW_UP
    visit_number = Column(Integer, default=1, nullable=False)
    visit_date = Column(DateTime, default=datetime.utcnow, nullable=False)
    next_visit_date = Column(String(64), nullable=True)

    # Clinical narrative
    chief_complaint = Column(Text, nullable=True)
    history_of_present_illness = Column(Text, nullable=True)
    physical_exam = Column(Text, nullable=True)
    clinical_story = Column(Text, nullable=True)  # Free-form combined clinical narrative
    diagnosis_impression = Column(Text, nullable=True)  # Final diagnostic impression

    # Structured prescription data
    # Each entry: {drug_name, dosage, frequency, duration, instructions}
    prescriptions = Column(JSON, default=list, nullable=False)

    # Audit Snapshots for this visit
    ai_report_snapshot = Column(JSON, default=dict, nullable=False)
    uploaded_scans = Column(JSON, default=list, nullable=False)
    uploaded_reports = Column(JSON, default=list, nullable=False)

    # Encounter lifecycle
    status = Column(
        String(32), default="IN_PROGRESS", nullable=False
    )  # IN_PROGRESS | COMPLETED | CANCELLED
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)
    completed_at = Column(DateTime, nullable=True)

    # Relationships
    patient = relationship("Patient", back_populates="encounters")
    doctor = relationship("Doctor", back_populates="encounters", foreign_keys=[doctor_id])

    # Composite index for fast history lookups
    __table_args__ = (
        Index("idx_encounter_patient_date", "patient_id", "created_at"),
        Index("idx_encounter_doctor_date", "doctor_id", "created_at"),
    )
