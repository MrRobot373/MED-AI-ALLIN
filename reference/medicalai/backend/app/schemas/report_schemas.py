"""
Pydantic Schemas for Structured Radiology Report, Visual Findings, and Ingestion Results.
"""

from datetime import date, datetime
from typing import List, Optional, Literal, Any
from pydantic import BaseModel, Field


# ── Extracted Quantitative Measurement ──
class ExtractedMeasurement(BaseModel):
    canonical_metric: str = Field(
        ...,
        description="Standardized metric key, e.g., 'liver_span_cm', 'lvef_pct', 'spinal_canal_ap_mm', 'ctr_ratio'",
    )
    anatomical_site: str = Field(
        ..., description="Organ or spinal level, e.g., 'Liver', 'Right Kidney', 'L4-L5', 'Heart'"
    )
    laterality: Literal["Left", "Right", "Bilateral", "Midline", "N/A"] = "N/A"
    numeric_value: float = Field(..., description="Parsed quantitative float measurement")
    unit: str = Field(..., description="Standardized unit: 'mm', 'cm', 'mL', 'cc', '%', 'mmHg', 'ratio', 'HU'")
    raw_text_quote: str = Field(..., description="Exact verbatim substring from report for UI citation")


# ── Extracted Qualitative Clinical Finding ──
class ExtractedFinding(BaseModel):
    condition_name: str = Field(..., description="e.g., 'Cardiomegaly', 'Pleural Effusion', 'Renal Calculus'")
    anatomical_site: str
    laterality: Literal["Left", "Right", "Bilateral", "Midline", "N/A"] = "N/A"
    assertion_status: Literal["PRESENT", "NEGATED", "UNCERTAIN", "HISTORICAL"]
    severity: Optional[Literal["Mild", "Moderate", "Severe", "Critical"]] = None
    raw_text_quote: str


# ── Follow-Up / Incidentaloma Loop ──
class FollowUpRecommendation(BaseModel):
    recommended_modality: str = Field(..., description="e.g., 'Triphasic CT', 'Repeat Ultrasound', 'Brain MRI'")
    target_anatomy: str
    timeframe_days: Optional[int] = Field(None, description="Follow-up window converted to days, e.g., 90")
    reason: str
    raw_text_quote: str


# ── Multi-Modal Visual Output ──
class ClinicalVisualAnalysis(BaseModel):
    modality: Literal["XRAY", "CT", "MRI", "USG", "2D_ECHO"]
    key_slices_evaluated: int
    visual_impression: str
    visual_measurements: List[ExtractedMeasurement] = []
    visual_findings: List[ExtractedFinding] = []
    technical_adequacy: Optional[str] = "Adequate"


# ── Complete Structured Report ──
class StructuredRadiologyReport(BaseModel):
    study_date: date
    modality: Literal["XRAY", "CT", "MRI", "USG", "2D_ECHO"]
    body_region: str
    measurements: List[ExtractedMeasurement] = []
    findings: List[ExtractedFinding] = []
    follow_ups: List[FollowUpRecommendation] = []
