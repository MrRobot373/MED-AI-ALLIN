"""
Pydantic schemas for AI Prompt Templates and SuperAdmin Template Management.
"""

from datetime import datetime
from typing import List, Optional, Dict, Any
from pydantic import BaseModel, ConfigDict, Field


VALID_MODALITIES = [
    "Radiology",
    "Histopathology",
    "Ophthalmology",
    "Dermatology",
    "General Physician",
]


class PromptTemplateBase(BaseModel):
    name: str = Field(..., min_length=3, max_length=128, description="Descriptive template title")
    modality: str = Field(..., description="Clinical discipline / modality")
    hospital_id: Optional[str] = Field(None, description="Hospital UUID for override; None for Global Platform Default")
    system_instruction: str = Field(..., min_length=20, description="System-level clinical persona and guardrail directives")
    clinical_rubric: str = Field(..., min_length=20, description="Specialized systematic diagnostic rubric")
    user_prompt_template: str = Field(..., min_length=20, description="User prompt template containing {{variables}}")
    forbidden_terms: List[str] = Field(default_factory=list, description="Forbidden cross-modality or dismissive terms")
    required_variables: List[str] = Field(
        default_factory=lambda: ["patient_name", "age", "gender"],
        description="Mandatory variable placeholders",
    )
    require_age_for_rx: bool = Field(True, description="Enforce dosage withholding when age is missing")
    enforce_domain_guardrail: bool = Field(True, description="Strictly reject non-medical inquiries")
    is_active: bool = Field(True, description="Whether template is enabled")
    is_default: bool = Field(False, description="Whether this is the platform-wide default for its modality")


class PromptTemplateCreate(PromptTemplateBase):
    pass


class PromptTemplateUpdate(BaseModel):
    name: Optional[str] = Field(None, min_length=3, max_length=128)
    modality: Optional[str] = None
    hospital_id: Optional[str] = None
    system_instruction: Optional[str] = None
    clinical_rubric: Optional[str] = None
    user_prompt_template: Optional[str] = None
    forbidden_terms: Optional[List[str]] = None
    required_variables: Optional[List[str]] = None
    require_age_for_rx: Optional[bool] = None
    enforce_domain_guardrail: Optional[bool] = None
    is_active: Optional[bool] = None
    is_default: Optional[bool] = None


class PromptTemplateResponse(PromptTemplateBase):
    id: str
    version: int
    created_by: str
    created_at: datetime
    updated_at: datetime
    hospital_name: Optional[str] = None

    model_config = ConfigDict(from_attributes=True)


class PromptTemplatePreviewRequest(BaseModel):
    sample_patient: Optional[Dict[str, Any]] = None
    sample_study: Optional[Dict[str, Any]] = None
    sample_query: Optional[str] = "What is the recommended diagnostic workup and medication plan?"


class PromptTemplatePreviewResponse(BaseModel):
    template_id: str
    modality: str
    rendered_system_instruction: str
    rendered_user_prompt: str
    missing_variables: List[str] = Field(default_factory=list)
    guardrail_warnings: List[str] = Field(default_factory=list)
    estimated_tokens: int
