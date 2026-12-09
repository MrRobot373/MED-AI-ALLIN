"""
Pydantic API response models for timeline views, alert summaries, and ingestion responses.
"""

from datetime import date, datetime
from typing import List, Optional, Any
from pydantic import BaseModel

from app.schemas.report_schemas import (
    StructuredRadiologyReport,
    ClinicalVisualAnalysis,
    ExtractedMeasurement,
    ExtractedFinding,
    FollowUpRecommendation,
)


class AlertResponse(BaseModel):
    alert_id: str
    report_id: str
    patient_id: str
    alert_type: str
    severity: str
    title: str
    explanation: str
    source_quote: Optional[str] = None
    due_date: Optional[date] = None
    is_acknowledged: bool
    acknowledged_by: Optional[str] = None
    acknowledged_at: Optional[datetime] = None
    created_at: datetime


class MetricHistoryPoint(BaseModel):
    study_date: date
    value: float
    unit: str
    delta_prev_pct: Optional[float] = None
    delta_baseline_pct: Optional[float] = None
    alert_level: str
    raw_text_quote: str


class TrackedMetricTimeline(BaseModel):
    canonical_metric: str
    display_name: str
    modality: str
    anatomical_site: str
    laterality: str
    unit: str
    ref_min: Optional[float] = None
    ref_max: Optional[float] = None
    normal_range_str: str
    history: List[MetricHistoryPoint]
    overall_baseline_delta_pct: Optional[float] = None
    clinical_trajectory_summary: str


class PatientTimelineResponse(BaseModel):
    patient_id: str
    patient_name: str
    total_reports: int
    tracked_parameters: List[TrackedMetricTimeline]
    active_alerts: List[AlertResponse]


class IngestionUploadResponse(BaseModel):
    report_id: str
    patient_id: str
    study_date: date
    modality: str
    raw_ocr_preview: str
    ocr_confidence: Optional[float] = None
    word_bboxes_count: int
    slices_saved: int
    structured_report: Optional[StructuredRadiologyReport] = None
    visual_analysis: Optional[ClinicalVisualAnalysis] = None
    generated_alerts: List[AlertResponse] = []
    message: str
