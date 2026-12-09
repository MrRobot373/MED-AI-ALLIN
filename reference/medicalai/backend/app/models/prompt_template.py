"""
AI Prompt Template ORM model for MedVision AI.
Supports multi-modal templates (Radiology, Histopathology, Ophthalmology, Dermatology, General Physician)
with multi-tenant hospital scoping (Global Default vs Hospital Override) and strict safety guardrails.
"""

from datetime import datetime
import uuid
from sqlalchemy import Column, String, Boolean, DateTime, Text, JSON, Integer, ForeignKey
from sqlalchemy.orm import relationship

from app.database import Base


class PromptTemplate(Base):
    __tablename__ = "ai_prompt_templates"

    id = Column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    name = Column(String(128), nullable=False)
    modality = Column(String(64), nullable=False, index=True)
    # Supported modalities: "Radiology", "Histopathology", "Ophthalmology", "Dermatology", "General Physician"

    # Scoping: NULL = Global Platform Default; Specific UUID = Hospital-specific override
    hospital_id = Column(
        String(36),
        ForeignKey("hospitals.id", ondelete="CASCADE"),
        nullable=True,
        index=True,
    )

    # Core Prompt Structure & Clinical Persona
    system_instruction = Column(Text, nullable=False)
    clinical_rubric = Column(Text, nullable=False)
    user_prompt_template = Column(Text, nullable=False)

    # Guardrails & Safety Configuration
    forbidden_terms = Column(JSON, default=list, nullable=False)
    required_variables = Column(JSON, default=lambda: ["patient_name", "age", "gender"], nullable=False)
    require_age_for_rx = Column(Boolean, default=True, nullable=False)
    enforce_domain_guardrail = Column(Boolean, default=True, nullable=False)

    # Versioning & Administrative State
    version = Column(Integer, default=1, nullable=False)
    is_active = Column(Boolean, default=True, nullable=False)
    is_default = Column(Boolean, default=False, nullable=False)  # Global baseline for this modality
    created_by = Column(String(128), default="SuperAdmin", nullable=False)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)

    # Relationship to Hospital
    hospital = relationship("Hospital", foreign_keys=[hospital_id], lazy="selectin")
