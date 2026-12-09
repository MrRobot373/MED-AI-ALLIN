"""
Radiology contradiction alerts, silent progression warnings, and incidentaloma loop tracking model.
"""

from datetime import date, datetime
from typing import Optional
import uuid
from sqlalchemy import String, Date, DateTime, Text, Boolean, ForeignKey
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base


class RadiologyAlert(Base):
    __tablename__ = "radiology_alerts"

    alert_id: Mapped[str] = mapped_column(
        String(36), primary_key=True, default=lambda: str(uuid.uuid4())
    )
    report_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("radiology_reports.report_id", ondelete="CASCADE"), nullable=False, index=True
    )
    patient_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("patients.patient_id", ondelete="CASCADE"), nullable=False, index=True
    )
    alert_type: Mapped[str] = mapped_column(
        String(40), nullable=False
    )  # 'SILENT_PROGRESSION', 'CRITICAL_VALUE', 'LATERALITY_MISMATCH', 'VISION_DISCREPANCY', 'FOLLOWUP_REQUIRED'
    severity: Mapped[str] = mapped_column(
        String(20), nullable=False
    )  # 'INFO', 'WARNING', 'CRITICAL'
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    explanation: Mapped[str] = mapped_column(Text, nullable=False)
    source_quote: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    due_date: Mapped[Optional[date]] = mapped_column(Date, nullable=True)  # Populated for FOLLOWUP_REQUIRED
    
    # Acknowledgment audit trail
    is_acknowledged: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    acknowledged_by: Mapped[Optional[str]] = mapped_column(String(128), nullable=True)
    acknowledged_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)
    
    created_at: Mapped[datetime] = mapped_column(
        DateTime, default=datetime.utcnow, nullable=False
    )

    # Relationships
    patient: Mapped["Patient"] = relationship("Patient", back_populates="radiology_alerts")
    report: Mapped["RadiologyReport"] = relationship("RadiologyReport", back_populates="alerts")
