"""
Master Radiology Report ORM model supporting dual-input ingestion (Report + Multi-Slice Scans).
"""

from datetime import date, datetime
from typing import List, Optional, Any
import uuid
from sqlalchemy import String, Date, DateTime, Text, Float, JSON, ForeignKey
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base


class RadiologyReport(Base):
    __tablename__ = "radiology_reports"

    report_id: Mapped[str] = mapped_column(
        String(36), primary_key=True, default=lambda: str(uuid.uuid4())
    )
    patient_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("patients.patient_id", ondelete="CASCADE"), nullable=False, index=True
    )
    study_date: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    modality: Mapped[str] = mapped_column(
        String(20), nullable=False
    )  # 'XRAY', 'CT', 'MRI', 'USG', '2D_ECHO'
    body_region: Mapped[str] = mapped_column(String(100), nullable=False)
    
    # Dual-input storage paths
    report_file_path: Mapped[str] = mapped_column(Text, nullable=False)
    scan_image_paths: Mapped[Optional[Any]] = mapped_column(JSON, nullable=True)  # List of 1-5 slice paths
    
    # OCR & Text parsing
    raw_ocr_text: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    ocr_confidence: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    ocr_word_bboxes: Mapped[Optional[Any]] = mapped_column(JSON, nullable=True)  # [{text, bbox: [x0,y0,x1,y1], conf}]
    
    # Multimodal Vision outputs
    multimodal_vision_analysis: Mapped[Optional[Any]] = mapped_column(JSON, nullable=True)
    
    created_at: Mapped[datetime] = mapped_column(
        DateTime, default=datetime.utcnow, nullable=False
    )

    # Relationships
    patient: Mapped["Patient"] = relationship("Patient", back_populates="radiology_reports")
    metrics: Mapped[List["RadiologyMetric"]] = relationship(
        "RadiologyMetric", back_populates="report", cascade="all, delete-orphan"
    )
    alerts: Mapped[List["RadiologyAlert"]] = relationship(
        "RadiologyAlert", back_populates="report", cascade="all, delete-orphan"
    )
