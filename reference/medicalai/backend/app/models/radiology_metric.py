"""
Longitudinal quantitative radiology metrics ORM model.
Indexed for fast time-series trend calculation.
"""

from datetime import date
from typing import Optional
import uuid
from sqlalchemy import String, Date, Float, Text, ForeignKey, Index
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base


class RadiologyMetric(Base):
    __tablename__ = "radiology_metrics"

    metric_id: Mapped[str] = mapped_column(
        String(36), primary_key=True, default=lambda: str(uuid.uuid4())
    )
    report_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("radiology_reports.report_id", ondelete="CASCADE"), nullable=False, index=True
    )
    patient_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("patients.patient_id", ondelete="CASCADE"), nullable=False, index=True
    )
    study_date: Mapped[date] = mapped_column(Date, nullable=False)
    canonical_metric: Mapped[str] = mapped_column(String(100), nullable=False)  # e.g., 'liver_span_cm', 'lvef_pct'
    anatomical_site: Mapped[str] = mapped_column(String(100), nullable=False)
    laterality: Mapped[str] = mapped_column(String(20), default="N/A", nullable=False)  # 'Left', 'Right', 'Bilateral', 'Midline', 'N/A'
    numeric_value: Mapped[float] = mapped_column(Float, nullable=False)
    unit: Mapped[str] = mapped_column(String(20), nullable=False)
    
    # Clinical reference bounds
    ref_min: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    ref_max: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    
    # Deterministic trend deltas computed on insert
    delta_prev_pct: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    delta_baseline_pct: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    annualized_velocity: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    
    alert_level: Mapped[str] = mapped_column(
        String(20), default="NORMAL", nullable=False
    )  # 'NORMAL', 'SILENT_SHIFT', 'ABNORMAL', 'CRITICAL'
    
    raw_text_quote: Mapped[str] = mapped_column(Text, nullable=False)

    # Relationships
    patient: Mapped["Patient"] = relationship("Patient", back_populates="radiology_metrics")
    report: Mapped["RadiologyReport"] = relationship("RadiologyReport", back_populates="metrics")

    # Composite Index for fast historical trend queries
    __table_args__ = (
        Index("idx_rad_metrics_patient_trend", "patient_id", "canonical_metric", "laterality", "study_date"),
    )
