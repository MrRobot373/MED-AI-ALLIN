"""
Patient registry ORM model.
"""

from datetime import date, datetime
from typing import List, Optional
import uuid
from sqlalchemy import String, Date, DateTime
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base


class Patient(Base):
    __tablename__ = "patients"

    patient_id: Mapped[str] = mapped_column(
        String(36), primary_key=True, default=lambda: str(uuid.uuid4())
    )
    mrn: Mapped[str] = mapped_column(String(64), unique=True, index=True, nullable=False)
    full_name: Mapped[str] = mapped_column(String(128), nullable=False)
    dob: Mapped[Optional[date]] = mapped_column(Date, nullable=True)
    gender: Mapped[Optional[str]] = mapped_column(String(16), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime, default=datetime.utcnow, nullable=False
    )

    # Relationships
    radiology_reports: Mapped[List["RadiologyReport"]] = relationship(
        "RadiologyReport", back_populates="patient", cascade="all, delete-orphan"
    )
    radiology_metrics: Mapped[List["RadiologyMetric"]] = relationship(
        "RadiologyMetric", back_populates="patient", cascade="all, delete-orphan"
    )
    radiology_alerts: Mapped[List["RadiologyAlert"]] = relationship(
        "RadiologyAlert", back_populates="patient", cascade="all, delete-orphan"
    )
