"""
Pydantic schemas for Doctor authentication, registration, and practitioner profiles.
"""

from datetime import datetime
from typing import Optional, List, Dict
from pydantic import BaseModel, EmailStr, Field


class DoctorLoginRequest(BaseModel):
    username_or_email: str = Field(..., description="Doctor username or registered email address")
    password: str = Field(..., min_length=4, description="Account password")


class DoctorRegisterRequest(BaseModel):
    email: EmailStr = Field(..., description="Official medical email address")
    username: str = Field(..., min_length=3, max_length=64, description="Unique login handle")
    password: str = Field(..., min_length=6, description="Account password (min 6 characters)")
    full_name: str = Field(..., min_length=2, max_length=128, description="Doctor full name with title, e.g. Dr. Jane Doe, MD")
    specialty: str = Field("Diagnostic Radiology", description="Clinical medical specialty")
    license_number: Optional[str] = Field(None, description="Medical council or state board registration ID")
    department: Optional[str] = Field("Medical Imaging & AI Diagnostics", description="Hospital department")
    contact_phone: Optional[str] = Field(None, description="Direct clinical telephone")
    role: str = Field("doctor", description="Practitioner role (doctor, radiologist, admin, receptionist)")
    hospital_id: Optional[str] = Field(None, description="Hospital identifier to bind user to")


class DoctorBriefResponse(BaseModel):
    id: str
    full_name: str
    specialty: str
    department: Optional[str] = None
    email: Optional[str] = None

    class Config:
        from_attributes = True


class DoctorResponse(BaseModel):
    id: str
    email: str
    username: str
    full_name: str
    specialty: str
    license_number: Optional[str] = None
    department: Optional[str] = None
    contact_phone: Optional[str] = None
    role: str = "doctor"
    is_active: bool = True
    hospital_id: Optional[str] = None
    hospital_name: Optional[str] = None
    ai_name: Optional[str] = None
    subscription_tier: Optional[str] = "STARTER"
    enabled_modules: Optional[List[str]] = Field(default_factory=list)
    feature_matrix: Optional[Dict[str, Dict[str, bool]]] = None
    is_hospital_active: Optional[bool] = True
    availability_status: str = "offline"
    patient_count: Optional[int] = 0
    created_at: datetime

    class Config:
        from_attributes = True


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    doctor: DoctorResponse


class DoctorUpdateRequest(BaseModel):
    full_name: Optional[str] = None
    email: Optional[EmailStr] = None
    specialty: Optional[str] = None
    department: Optional[str] = None
    license_number: Optional[str] = None
    contact_phone: Optional[str] = None
    password: Optional[str] = Field(None, min_length=6, description="Optional new password")
    availability_status: Optional[str] = Field(None, description="Clinical availability (available, in_consultation, offline)")
    hospital_id: Optional[str] = None



