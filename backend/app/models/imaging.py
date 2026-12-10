"""Imaging (M5, MED VISION): a study of a patient (X-ray, CT, MRI, ultrasound, fundus photo, slide …), its images,
the AI draft and the signed report versions, and the alerts raised while reading it.

Files are stored encrypted like every other upload (``app.core.storage``) under the hospital's folder; they are not
patient *documents*. The signed report is: it is written as a patient document so the assistant can find and cite it.
"""

from __future__ import annotations

from datetime import date, datetime

from sqlalchemy import JSON, Boolean, Date, ForeignKey, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db import Base, TimestampMixin, UTCDateTime, utcnow
from app.models._ids import new_id
from app.tenancy import HospitalScoped

# uploaded → processing → draft_ready → signed (→ amended, still signed) ; failed when reading did not work.
STUDY_STATUSES = ("uploaded", "processing", "draft_ready", "signed", "failed")
DISCIPLINES = ("radiology", "histopathology", "ophthalmology", "dermatology", "general")


class ImagingStudy(HospitalScoped, TimestampMixin, Base):
    __tablename__ = "imaging_studies"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=new_id)
    patient_id: Mapped[str] = mapped_column(ForeignKey("patients.id", ondelete="CASCADE"), index=True)
    number: Mapped[str | None] = mapped_column(String(40), index=True)  # accession number, IMG-2026-00042
    order_id: Mapped[str | None] = mapped_column(ForeignKey("orders.id", ondelete="SET NULL"), index=True)
    encounter_id: Mapped[str | None] = mapped_column(ForeignKey("encounters.id", ondelete="SET NULL"))
    department_id: Mapped[str | None] = mapped_column(ForeignKey("departments.id", ondelete="SET NULL"), index=True)
    discipline: Mapped[str] = mapped_column(String(20), default="radiology")
    modality: Mapped[str] = mapped_column(String(20), default="other")  # xray | ct | mri | ultrasound | …
    body_part: Mapped[str | None] = mapped_column(String(80))
    title: Mapped[str] = mapped_column(String(200))
    clinical_question: Mapped[str | None] = mapped_column(Text)
    study_date: Mapped[date | None] = mapped_column(Date)
    status: Mapped[str] = mapped_column(String(20), default="uploaded", index=True)
    error: Mapped[str | None] = mapped_column(Text)
    # How the modality and body part were decided: {"modality": {"value", "source", "confidence"}, …}
    detection: Mapped[dict] = mapped_column(JSON, default=dict)
    dicom: Mapped[dict] = mapped_column(JSON, default=dict)  # header fields of the first DICOM file
    report_text: Mapped[str | None] = mapped_column(Text)  # text of a report that came with the images
    has_red_flag: Mapped[bool] = mapped_column(Boolean, default=False, index=True)
    has_discrepancy: Mapped[bool] = mapped_column(Boolean, default=False)
    uploaded_by: Mapped[str | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    assigned_to: Mapped[str | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    signed_at: Mapped[datetime | None] = mapped_column(UTCDateTime())
    signed_by: Mapped[str | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    result_document_id: Mapped[str | None] = mapped_column(ForeignKey("documents.id", ondelete="SET NULL"))

    images: Mapped[list[ImagingImage]] = relationship(
        back_populates="study", cascade="all, delete-orphan", order_by="ImagingImage.position"
    )
    reports: Mapped[list[ImagingReport]] = relationship(
        back_populates="study", cascade="all, delete-orphan", order_by="ImagingReport.version"
    )


class ImagingImage(HospitalScoped, Base):
    """One uploaded file of a study: an image, a DICOM file (one or many frames) or the PDF of a report."""

    __tablename__ = "imaging_images"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=new_id)
    study_id: Mapped[str] = mapped_column(ForeignKey("imaging_studies.id", ondelete="CASCADE"), index=True)
    position: Mapped[int] = mapped_column(Integer, default=0)
    kind: Mapped[str] = mapped_column(String(16))  # image | dicom | report
    filename: Mapped[str] = mapped_column(String(300))
    mime_type: Mapped[str] = mapped_column(String(100))
    size_bytes: Mapped[int] = mapped_column(Integer)
    sha256: Mapped[str] = mapped_column(String(64), index=True)
    storage_path: Mapped[str] = mapped_column(String(500))
    frames: Mapped[int] = mapped_column(Integer, default=1)
    key_frames: Mapped[list] = mapped_column(JSON, default=list)  # frame numbers worth showing / sending to AI
    meta: Mapped[dict] = mapped_column(JSON, default=dict)  # DICOM header fields, pixel size, window
    created_at: Mapped[datetime] = mapped_column(UTCDateTime(), default=utcnow)

    study: Mapped[ImagingStudy] = relationship(back_populates="images")


class ImagingReport(HospitalScoped, Base):
    """A version of the report. Version 1 is usually the AI draft; each save by a person is a new version, so what
    the AI said and what the radiologist changed are both kept. Signing freezes a version; an amendment after
    signing is a new signed version with a reason, and the earlier one is marked superseded."""

    __tablename__ = "imaging_reports"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=new_id)
    study_id: Mapped[str] = mapped_column(ForeignKey("imaging_studies.id", ondelete="CASCADE"), index=True)
    version: Mapped[int] = mapped_column(Integer, default=1)
    source: Mapped[str] = mapped_column(String(10), default="ai")  # ai | person
    status: Mapped[str] = mapped_column(String(12), default="draft")  # draft | signed | superseded
    technique: Mapped[str | None] = mapped_column(Text)
    image_quality: Mapped[str | None] = mapped_column(String(20))  # diagnostic | limited | non_diagnostic
    findings: Mapped[list] = mapped_column(JSON, default=list)  # [{area, status, text}]
    findings_text: Mapped[str | None] = mapped_column(Text)
    impression: Mapped[str | None] = mapped_column(Text)
    recommendation: Mapped[str | None] = mapped_column(Text)
    comparison: Mapped[str | None] = mapped_column(Text)
    red_flags: Mapped[list] = mapped_column(JSON, default=list)  # [{flag, severity, action}]
    measurements: Mapped[list] = mapped_column(JSON, default=list)  # [{name, value, unit, normal, abnormal}]
    differentials: Mapped[list] = mapped_column(JSON, default=list)
    checks: Mapped[list] = mapped_column(JSON, default=list)  # what the guardrails found in this version
    answers_question: Mapped[str | None] = mapped_column(Text)  # the order's question, answered
    ai_run_id: Mapped[str | None] = mapped_column(ForeignKey("ai_runs.id", ondelete="SET NULL"))
    author_id: Mapped[str | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    signed_by: Mapped[str | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    signed_at: Mapped[datetime | None] = mapped_column(UTCDateTime())
    amend_reason: Mapped[str | None] = mapped_column(String(500))
    created_at: Mapped[datetime] = mapped_column(UTCDateTime(), default=utcnow)

    study: Mapped[ImagingStudy] = relationship(back_populates="reports")


class ImagingAlert(HospitalScoped, Base):
    """Something a person must look at: a critical finding, findings and impression that disagree, a scan that does
    not look like what was ordered."""

    __tablename__ = "imaging_alerts"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=new_id)
    study_id: Mapped[str] = mapped_column(ForeignKey("imaging_studies.id", ondelete="CASCADE"), index=True)
    patient_id: Mapped[str] = mapped_column(ForeignKey("patients.id", ondelete="CASCADE"), index=True)
    report_id: Mapped[str | None] = mapped_column(ForeignKey("imaging_reports.id", ondelete="SET NULL"))
    kind: Mapped[str] = mapped_column(String(30))  # critical | laterality | measurement | dropped_finding | modality …
    severity: Mapped[str] = mapped_column(String(10), default="warning")  # info | warning | critical
    title: Mapped[str] = mapped_column(String(255))
    detail: Mapped[str | None] = mapped_column(Text)
    acknowledged_by: Mapped[str | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    acknowledged_at: Mapped[datetime | None] = mapped_column(UTCDateTime())
    created_at: Mapped[datetime] = mapped_column(UTCDateTime(), default=utcnow)


class ImagingPrompt(HospitalScoped, TimestampMixin, Base):
    """A hospital's own instructions for reading one kind of study (M5.4). The built-in instructions are in code
    (``app.services.imaging.prompts``); a row here replaces or extends them for the hospital or one department."""

    __tablename__ = "imaging_prompts"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=new_id)
    discipline: Mapped[str] = mapped_column(String(20))
    modality: Mapped[str | None] = mapped_column(String(20))  # None: every modality of the discipline
    department_id: Mapped[str | None] = mapped_column(ForeignKey("departments.id", ondelete="CASCADE"))
    mode: Mapped[str] = mapped_column(String(10), default="extend")  # extend: added to the built-in | replace
    instructions: Mapped[str] = mapped_column(Text)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    version: Mapped[int] = mapped_column(Integer, default=1)
    updated_by: Mapped[str | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
