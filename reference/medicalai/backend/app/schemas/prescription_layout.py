"""
Prescription Layout Studio Schema Definitions.
Implements the multi-tenant reactive layout configuration schema inspired by rxresu.me.
Supports custom margins, pre-printed stationery mode, modular drag-and-drop sections,
and typography styling.
"""

from typing import List, Optional, Dict, Any
from pydantic import BaseModel, Field


class PaperMarginsSchema(BaseModel):
    top: str = Field("16mm", description="Top print margin with unit e.g. 16mm or 0.6in")
    bottom: str = Field("16mm", description="Bottom print margin")
    left: str = Field("14mm", description="Left print margin")
    right: str = Field("14mm", description="Right print margin")


class PaperSettingsSchema(BaseModel):
    size: str = Field("A4", description="Paper size: A4 | Letter | A5")
    orientation: str = Field("portrait", description="Paper orientation: portrait | landscape")
    margins: PaperMarginsSchema = Field(default_factory=PaperMarginsSchema)


class HeaderSettingsSchema(BaseModel):
    mode: str = Field("digital", description="Header mode: 'digital' (print digital header) | 'preprinted' (suppress digital header)")
    preprintedTopOffset: str = Field("45mm", description="Top offset margin in mm when preprinted letterhead mode is enabled")
    showLogo: bool = Field(True, description="Render hospital emblem/crest logo")
    logoPosition: str = Field("left", description="Logo position: left | center | right")
    logoSize: str = Field("medium", description="Logo size: small | medium | large")
    showTagline: bool = Field(True, description="Display hospital department or facility tagline")
    showAccreditation: bool = Field(True, description="Display accreditation badges (NABH, JCI, ISO)")
    showContactInfo: bool = Field(True, description="Display clinic phone, email, address, and helpline")
    customTagline: Optional[str] = Field("Center for Diagnostic Medicine & Clinical AI", description="Custom clinic tagline")
    customAccreditation: Optional[str] = Field("NABH Accredited Healthcare Facility", description="Custom accreditation text")
    customHelpline: Optional[str] = Field("+1 (555) 019-2000", description="24x7 emergency helpline or appointment desk")


class SectionItemSchema(BaseModel):
    id: str = Field(..., description="Section key: demographics | physician | impression | medications | investigations | advice | footer_signatures")
    visible: bool = Field(True, description="Whether this section is printed")
    title: Optional[str] = Field(None, description="Custom section header title")
    showVitals: Optional[bool] = Field(None, description="Demographics section: show BP, pulse, temp, weight")
    showAllergies: Optional[bool] = Field(None, description="Demographics section: show highlighted allergy banner")
    showLicense: Optional[bool] = Field(None, description="Physician section: show registration number")
    showDegree: Optional[bool] = Field(None, description="Physician section: show medical degree qualifications")
    customNotes: Optional[str] = Field(None, description="Optional custom text or instructions for section")
    align: Optional[str] = Field("full", description="Where the section sits: full | left | right")


class MedicationTableSchema(BaseModel):
    showIndex: bool = Field(True, description="Render row numbering (#)")
    showDosage: bool = Field(True, description="Render dosage/strength column (e.g. 500mg)")
    showFrequency: bool = Field(True, description="Render frequency & timing (e.g. 1-0-1, BID)")
    showDuration: bool = Field(True, description="Render course duration (e.g. 5 days)")
    showMealTiming: bool = Field(True, description="Render relation to food (Before meals, After food)")
    showInstructions: bool = Field(True, description="Render special administration instructions")
    showGenericName: bool = Field(False, description="Render generic formulation / molecule subtitle")
    density: str = Field("standard", description="Row padding density: compact | standard | comfortable")


class FooterSettingsSchema(BaseModel):
    showCdsDisclaimer: bool = Field(False, description="Unused. The clinician-review disclaimer is not printed.")
    customCdsText: Optional[str] = Field("", description="Unused. The clinician-review disclaimer is not printed.")
    showPharmacyNote: bool = Field(False, description="Unused. The dispensary note is not printed.")
    showDigitalSignature: bool = Field(True, description="Print physician electronic script signature")
    showDoctorStampBox: bool = Field(True, description="Print doctor seal / medical council verified box")
    showQrVerification: bool = Field(False, description="Unused. The QR mark is not printed.")


class StylingSettingsSchema(BaseModel):
    fontFamily: str = Field("Inter, sans-serif", description="Base typography font family")
    fontSize: str = Field("11pt", description="Base body font size: 10pt | 11pt | 12pt")
    accentColor: str = Field("#1D3463", description="Primary accent color for rules, badges, and Rx symbol")
    customCss: Optional[str] = Field("", description="Advanced CSS overrides for specialized printer drivers")


class SpacingSettingsSchema(BaseModel):
    sectionGap: str = Field("5.5mm", description="Space between prescription sections")


class PrescriptionLayoutSchema(BaseModel):
    version: int = Field(1, description="Layout schema version")
    templateId: str = Field("apollo-standard", description="Base preset template identifier")
    paper: PaperSettingsSchema = Field(default_factory=PaperSettingsSchema)
    header: HeaderSettingsSchema = Field(default_factory=HeaderSettingsSchema)
    sections: List[SectionItemSchema] = Field(default_factory=list)
    medicationTable: MedicationTableSchema = Field(default_factory=MedicationTableSchema)
    footer: FooterSettingsSchema = Field(default_factory=FooterSettingsSchema)
    styling: StylingSettingsSchema = Field(default_factory=StylingSettingsSchema)
    spacing: SpacingSettingsSchema = Field(default_factory=SpacingSettingsSchema)

    class Config:
        extra = "allow"


def get_default_prescription_layout() -> Dict[str, Any]:
    """Returns the canonical Apollo Standard prescription layout dictionary."""
    return {
        "version": 1,
        "templateId": "apollo-standard",
        "paper": {
            "size": "A4",
            "orientation": "portrait",
            "margins": {"top": "16mm", "bottom": "16mm", "left": "14mm", "right": "14mm"},
        },
        "header": {
            "mode": "digital",
            "preprintedTopOffset": "45mm",
            "showLogo": True,
            "logoPosition": "left",
            "logoSize": "medium",
            "showTagline": True,
            "showAccreditation": True,
            "showContactInfo": True,
            "customTagline": "Center for Diagnostic Medicine & Clinical AI",
            "customAccreditation": "NABH & ISO-9001 Accredited Healthcare Facility",
            "customHelpline": "+1 (555) 019-2000",
        },
        "sections": [
            {"id": "demographics", "visible": True, "showVitals": True, "showAllergies": True},
            {"id": "physician", "visible": True, "showLicense": True, "showDegree": True},
            {"id": "impression", "visible": True, "title": "Clinical Diagnosis & Findings"},
            {"id": "medications", "visible": True, "title": "Medications (℞)"},
            {"id": "investigations", "visible": False, "title": "Recommended Diagnostic Tests"},
            {"id": "advice", "visible": True, "title": "General Advice & Dietary Precautions"},
            {"id": "footer_signatures", "visible": True},
        ],
        "medicationTable": {
            "showIndex": True,
            "showDosage": True,
            "showFrequency": True,
            "showDuration": True,
            "showMealTiming": True,
            "showInstructions": True,
            "showGenericName": False,
            "density": "standard",
        },
        "footer": {
            "showCdsDisclaimer": False,
            "customCdsText": "",
            "showPharmacyNote": False,
            "showDigitalSignature": True,
            "showDoctorStampBox": True,
            "showQrVerification": False,
        },
        "styling": {
            "fontFamily": "Inter, sans-serif",
            "fontSize": "11pt",
            "accentColor": "#1D3463",
            "customCss": "",
        },
    }


class PrescriptionLayoutUpdateRequest(BaseModel):
    layout: Dict[str, Any] = Field(..., description="Complete or partial Prescription Layout Studio dictionary")


class PrescriptionLayoutResponse(BaseModel):
    status: str = "success"
    hospital_id: Optional[str] = None
    hospital_name: Optional[str] = None
    layout: Dict[str, Any]


class TestPrintPayloadResponse(BaseModel):
    status: str = "success"
    layout: Dict[str, Any]
    mock_data: Dict[str, Any]
