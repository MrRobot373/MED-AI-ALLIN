"""ECG (M7, from Cardiotic AI): 12-lead ECGs and Holter recordings, the engine's analysis, the cardiologist's review
with every saved state kept, Holter beat relabels, critical-result alerts, and the hospital's own statement thresholds.

The uploaded file, the analysis (waveform for viewing, median beat, measurements, statements) and a Holter's signal
are stored encrypted on disk under the hospital's folder (``app.core.storage``); the table keeps the summary the
worklist needs. The signed report is written as a patient document so the record and the assistant have it.
"""

from __future__ import annotations

from datetime import datetime

from sqlalchemy import JSON, Boolean, Float, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db import Base, TimestampMixin, UTCDateTime, utcnow
from app.models._ids import new_id
from app.tenancy import HospitalScoped

KINDS = ("ecg12", "holter")
# processing → new → in_review → signed ; repeat when the tracing must be taken again ; failed when unreadable.
STATUSES = ("processing", "new", "in_review", "repeat", "signed", "failed")
PRIORITIES = ("critical", "urgent", "routine", "normal")


class EcgRecording(HospitalScoped, TimestampMixin, Base):
    __tablename__ = "ecg_recordings"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=new_id)
    number: Mapped[str | None] = mapped_column(String(40), index=True)  # ECG-2026-00042 / HOL-2026-00007
    kind: Mapped[str] = mapped_column(String(10), default="ecg12")
    patient_id: Mapped[str] = mapped_column(ForeignKey("patients.id", ondelete="CASCADE"), index=True)
    order_id: Mapped[str | None] = mapped_column(ForeignKey("orders.id", ondelete="SET NULL"), index=True)
    encounter_id: Mapped[str | None] = mapped_column(ForeignKey("encounters.id", ondelete="SET NULL"))
    department_id: Mapped[str | None] = mapped_column(ForeignKey("departments.id", ondelete="SET NULL"), index=True)
    status: Mapped[str] = mapped_column(String(20), default="processing", index=True)
    error: Mapped[str | None] = mapped_column(Text)
    source_format: Mapped[str] = mapped_column(
        String(40), default=""
    )  # dicom | hl7-aecg | muse | scp | edf | csv | pdf …
    layout: Mapped[str | None] = mapped_column(String(20))  # recording | print-3x4 | print-12x1
    filename: Mapped[str] = mapped_column(String(300), default="")
    mime_type: Mapped[str] = mapped_column(String(100), default="application/octet-stream")
    size_bytes: Mapped[int] = mapped_column(Integer, default=0)
    # SHA-256 of the samples (not the file): the same ECG exported twice is the same recording.
    signal_sha256: Mapped[str] = mapped_column(String(64), index=True)
    file_path: Mapped[str] = mapped_column(String(500))
    detail_path: Mapped[str | None] = mapped_column(String(500))  # the analysis (+ view waveform), compressed
    signal_path: Mapped[str | None] = mapped_column(String(500))  # Holter: the full signal, int16 µV
    recorded_at: Mapped[datetime | None] = mapped_column(UTCDateTime())
    device: Mapped[str] = mapped_column(String(200), default="")
    location: Mapped[str] = mapped_column(String(120), default="")
    clinical_question: Mapped[str | None] = mapped_column(Text)
    file_patient: Mapped[dict] = mapped_column(
        JSON, default=dict
    )  # who the file says it is: {id, name, sex, birth_date}
    summary: Mapped[dict] = mapped_column(JSON, default=dict)  # statements, measurements, lead quality, findings …
    priority: Mapped[str | None] = mapped_column(String(10), index=True)  # critical | urgent | routine | normal
    priority_reason: Mapped[str | None] = mapped_column(String(200))
    duration_s: Mapped[float | None] = mapped_column(Float)
    uploaded_by: Mapped[str | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    signed_at: Mapped[datetime | None] = mapped_column(UTCDateTime())
    signed_by: Mapped[str | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    result_document_id: Mapped[str | None] = mapped_column(ForeignKey("documents.id", ondelete="SET NULL"))

    review: Mapped[EcgReview | None] = relationship(
        back_populates="recording", cascade="all, delete-orphan", uselist=False
    )


class EcgReview(HospitalScoped, Base):
    """The cardiologist's reading: a decision on each AI statement, statements added, measurements corrected, a note.
    One row per recording, changed in place; every saved state is copied to ``ecg_review_versions``."""

    __tablename__ = "ecg_reviews"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=new_id)
    recording_id: Mapped[str] = mapped_column(
        ForeignKey("ecg_recordings.id", ondelete="CASCADE"), unique=True, index=True
    )
    version: Mapped[int] = mapped_column(Integer, default=0)
    decisions: Mapped[dict] = mapped_column(JSON, default=dict)  # {statement code: accepted | rejected}
    added: Mapped[list] = mapped_column(JSON, default=list)  # statement codes the cardiologist added
    edits: Mapped[dict] = mapped_column(JSON, default=dict)  # {measurement: value | null}
    note: Mapped[str] = mapped_column(Text, default="")
    amend_reason: Mapped[str | None] = mapped_column(Text)
    updated_by: Mapped[str | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    updated_at: Mapped[datetime] = mapped_column(UTCDateTime(), default=utcnow, onupdate=utcnow)

    recording: Mapped[EcgRecording] = relationship(back_populates="review")


class EcgReviewVersion(HospitalScoped, Base):
    __tablename__ = "ecg_review_versions"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=new_id)
    recording_id: Mapped[str] = mapped_column(ForeignKey("ecg_recordings.id", ondelete="CASCADE"), index=True)
    version: Mapped[int] = mapped_column(Integer)
    action: Mapped[str] = mapped_column(String(80))  # Saved | Signed | Amended and signed | Sent for reading …
    snapshot: Mapped[dict] = mapped_column(JSON, default=dict)
    user_id: Mapped[str | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    document_id: Mapped[str | None] = mapped_column(ForeignKey("documents.id", ondelete="SET NULL"))  # when signed
    created_at: Mapped[datetime] = mapped_column(UTCDateTime(), default=utcnow)


class EcgBeatLabel(HospitalScoped, Base):
    """A Holter beat the cardiologist relabelled (N / S / V / F)."""

    __tablename__ = "ecg_beat_labels"
    __table_args__ = (UniqueConstraint("recording_id", "beat_time", name="uq_ecg_beat_label"),)

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=new_id)
    recording_id: Mapped[str] = mapped_column(ForeignKey("ecg_recordings.id", ondelete="CASCADE"), index=True)
    beat_time: Mapped[float] = mapped_column(Float)  # seconds from the start, 3 decimals
    label: Mapped[str] = mapped_column(String(2))
    user_id: Mapped[str | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(UTCDateTime(), default=utcnow)


class EcgAlert(HospitalScoped, Base):
    """A critical (or urgent) result raised the moment the ECG is analysed, open until someone acknowledges it.
    A reading-order aid: it never replaces the hospital's own critical-result procedure."""

    __tablename__ = "ecg_alerts"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=new_id)
    recording_id: Mapped[str] = mapped_column(ForeignKey("ecg_recordings.id", ondelete="CASCADE"), index=True)
    patient_id: Mapped[str] = mapped_column(ForeignKey("patients.id", ondelete="CASCADE"), index=True)
    level: Mapped[str] = mapped_column(String(10))  # critical | urgent | identity (the file names someone else)
    reason: Mapped[str] = mapped_column(String(200))
    location: Mapped[str] = mapped_column(String(120), default="")
    acknowledged_by: Mapped[str | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    acknowledged_at: Mapped[datetime | None] = mapped_column(UTCDateTime())
    created_at: Mapped[datetime] = mapped_column(UTCDateTime(), default=utcnow)
    # E-mail to the ward / on-call address (M7b): off | pending | sent | failed. Carries no patient name or MRN.
    email_status: Mapped[str] = mapped_column(String(10), default="off", index=True)
    email_attempts: Mapped[int] = mapped_column(Integer, default=0)
    email_error: Mapped[str | None] = mapped_column(Text)
    email_next_at: Mapped[datetime | None] = mapped_column(UTCDateTime())


class EcgHisOrder(HospitalScoped, Base):
    """An ECG order the hospital system sent over HL7 (ORM^O01 / OMG^O19). The next ECG of that patient within 24 h
    takes its ordering doctor, location and question when the recording does not carry them."""

    __tablename__ = "ecg_his_orders"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=new_id)
    mrn: Mapped[str] = mapped_column(String(64), index=True)
    placer_number: Mapped[str] = mapped_column(String(80), default="")
    doctor: Mapped[str] = mapped_column(String(200), default="")
    location: Mapped[str] = mapped_column(String(120), default="")
    reason: Mapped[str] = mapped_column(String(300), default="")
    sender: Mapped[str] = mapped_column(String(120), default="")
    received_at: Mapped[datetime] = mapped_column(UTCDateTime(), default=utcnow, index=True)
    recording_id: Mapped[str | None] = mapped_column(ForeignKey("ecg_recordings.id", ondelete="SET NULL"))


LIVE_UNITS = ("OT", "ICU", "ER", "WARD")


class EcgLiveBed(HospitalScoped, Base):
    """A bed whose monitor gateway streams ECG to Live Assist, with its device key (only the hash is kept)."""

    __tablename__ = "ecg_live_beds"
    __table_args__ = (UniqueConstraint("hospital_id", "bed", name="uq_ecg_live_bed"),)

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=new_id)
    bed: Mapped[str] = mapped_column(String(20))
    unit: Mapped[str] = mapped_column(String(10), default="ICU")
    label: Mapped[str] = mapped_column(String(60), default="")
    patient_id: Mapped[str | None] = mapped_column(ForeignKey("patients.id", ondelete="SET NULL"))
    silent: Mapped[bool | None] = mapped_column(Boolean)  # None: follow the hospital's setting
    token_sha256: Mapped[str] = mapped_column(String(64), unique=True)
    created_by: Mapped[str | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(UTCDateTime(), default=utcnow)


class EcgLiveFlag(HospitalScoped, Base):
    """An advisory flag from a bed's stream. Never replaces, delays or silences the monitor's own alarms."""

    __tablename__ = "ecg_live_flags"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=new_id)
    bed_id: Mapped[str] = mapped_column(ForeignKey("ecg_live_beds.id", ondelete="CASCADE"), index=True)
    patient_id: Mapped[str | None] = mapped_column(ForeignKey("patients.id", ondelete="SET NULL"))
    kind: Mapped[str] = mapped_column(String(10))  # af | vrun | pause | slow | fast
    text: Mapped[str] = mapped_column(String(120))
    silent: Mapped[bool] = mapped_column(Boolean, default=False)
    stream_s: Mapped[float] = mapped_column(Float, default=0.0)
    last_seen_stream_s: Mapped[float] = mapped_column(Float, default=0.0)
    raised_at: Mapped[datetime] = mapped_column(UTCDateTime(), default=utcnow, index=True)
    last_seen_at: Mapped[datetime] = mapped_column(UTCDateTime(), default=utcnow)
    acknowledged_by: Mapped[str | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    acknowledged_at: Mapped[datetime | None] = mapped_column(UTCDateTime())


class EcgSiteConfig(HospitalScoped, Base):
    """The hospital's own yes/no thresholds for the statement model, chosen on its cardiologists' labelled ECGs and
    signed off by the cardiology lead. Changes thresholds only, never the model. At most one is active."""

    __tablename__ = "ecg_site_configs"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=new_id)
    sha256: Mapped[str] = mapped_column(String(64))
    raw: Mapped[str] = mapped_column(Text)
    site_id: Mapped[str] = mapped_column(String(120))
    config_version: Mapped[str] = mapped_column(String(40))
    approved_by: Mapped[str] = mapped_column(String(200))
    approved_at: Mapped[str] = mapped_column(String(40))
    statements: Mapped[int] = mapped_column(Integer, default=0)
    is_active: Mapped[bool] = mapped_column(Boolean, default=False, index=True)
    uploaded_by: Mapped[str | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    activated_at: Mapped[datetime | None] = mapped_column(UTCDateTime())
    activated_by: Mapped[str | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(UTCDateTime(), default=utcnow)
