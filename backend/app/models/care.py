"""Point-of-care records: the day's expected patients, prescriptions (with their
safety-check results) and investigation orders that are matched to reports later."""

from __future__ import annotations

from datetime import date, datetime

from sqlalchemy import JSON, Boolean, Date, Float, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db import Base, TimestampMixin, UTCDateTime, utcnow
from app.models._ids import new_id
from app.tenancy import HospitalScoped


class Appointment(HospitalScoped, TimestampMixin, Base):
    """Deliberately minimal: who is expected on which day. No slots, no billing."""

    __tablename__ = "appointments"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=new_id)
    patient_id: Mapped[str] = mapped_column(ForeignKey("patients.id", ondelete="CASCADE"), index=True)
    clinician_id: Mapped[str | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    day: Mapped[date] = mapped_column(Date, index=True)
    time: Mapped[str | None] = mapped_column(String(5))  # "HH:MM", optional
    reason: Mapped[str | None] = mapped_column(String(300))
    status: Mapped[str] = mapped_column(String(16), default="expected")  # expected | arrived | seen | cancelled
    encounter_id: Mapped[str | None] = mapped_column(ForeignKey("encounters.id", ondelete="SET NULL"))
    created_by: Mapped[str | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    branch_id: Mapped[str | None] = mapped_column(ForeignKey("branches.id", ondelete="SET NULL"), index=True)
    department_id: Mapped[str | None] = mapped_column(ForeignKey("departments.id", ondelete="SET NULL"), index=True)
    # Queue (M3.1): a token is issued when the patient arrives, numbered per doctor (or department) per day.
    token_no: Mapped[int | None] = mapped_column(Integer)
    # waiting | called | in_consultation | done | no_show | skipped (None until the patient arrives)
    queue_status: Mapped[str | None] = mapped_column(String(20), index=True)
    queue_position: Mapped[float | None] = mapped_column(Float)  # order in the queue; moving someone changes it
    queue_note: Mapped[str | None] = mapped_column(String(300))  # why the order was changed
    arrived_at: Mapped[datetime | None] = mapped_column(UTCDateTime())
    called_at: Mapped[datetime | None] = mapped_column(UTCDateTime())
    finished_at: Mapped[datetime | None] = mapped_column(UTCDateTime())


class DisplayScreen(HospitalScoped, TimestampMixin, Base):
    """A waiting-room screen (M3.2), opened by a secret link without signing in. Shows token numbers, never
    clinical details; patient names only if the hospital chooses (short form)."""

    __tablename__ = "display_screens"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=new_id)
    name: Mapped[str] = mapped_column(String(120))
    key_hash: Mapped[str] = mapped_column(String(64), unique=True)
    prefix: Mapped[str] = mapped_column(String(12))
    doctor_ids: Mapped[list] = mapped_column(JSON, default=list)  # queues shown; both empty → every queue
    department_ids: Mapped[list] = mapped_column(JSON, default=list)
    branch_id: Mapped[str | None] = mapped_column(ForeignKey("branches.id", ondelete="SET NULL"))
    show_names: Mapped[bool] = mapped_column(Boolean, default=False)
    message: Mapped[str | None] = mapped_column(String(300))  # a line along the bottom of the screen
    created_by: Mapped[str | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    last_seen_at: Mapped[datetime | None] = mapped_column(UTCDateTime())
    revoked_at: Mapped[datetime | None] = mapped_column(UTCDateTime())


class Prescription(HospitalScoped, TimestampMixin, Base):
    __tablename__ = "prescriptions"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=new_id)
    patient_id: Mapped[str] = mapped_column(ForeignKey("patients.id", ondelete="CASCADE"), index=True)
    encounter_id: Mapped[str | None] = mapped_column(ForeignKey("encounters.id", ondelete="SET NULL"), index=True)
    clinician_id: Mapped[str | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    status: Mapped[str] = mapped_column(String(16), default="draft")  # draft | final | cancelled
    branch_id: Mapped[str | None] = mapped_column(ForeignKey("branches.id", ondelete="SET NULL"))
    diagnosis: Mapped[str | None] = mapped_column(String(500))
    advice: Mapped[str | None] = mapped_column(Text)
    follow_up_date: Mapped[date | None] = mapped_column(Date)
    finalized_at: Mapped[datetime | None] = mapped_column(UTCDateTime())
    # Set by a pharmacy (through the integration API) when the medicines were handed over.
    dispensed_at: Mapped[datetime | None] = mapped_column(UTCDateTime())
    dispensed_by: Mapped[str | None] = mapped_column(String(200))
    dispense_note: Mapped[str | None] = mapped_column(String(300))
    # Patient facts the checks were run against (age, weight, eGFR…) — kept for the record.
    context: Mapped[dict] = mapped_column(JSON, default=dict)

    items: Mapped[list[PrescriptionItem]] = relationship(
        back_populates="prescription", cascade="all, delete-orphan", order_by="PrescriptionItem.position"
    )


class PrescriptionItem(HospitalScoped, Base):
    __tablename__ = "prescription_items"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=new_id)
    prescription_id: Mapped[str] = mapped_column(ForeignKey("prescriptions.id", ondelete="CASCADE"), index=True)
    position: Mapped[int] = mapped_column(Integer, default=0)
    drug: Mapped[str] = mapped_column(String(200))  # as written, e.g. "Dolo 650"
    generic: Mapped[str | None] = mapped_column(String(200))  # resolved, e.g. "paracetamol"
    strength_mg: Mapped[float | None] = mapped_column(Float)
    dose: Mapped[str] = mapped_column(String(60), default="1 tab")
    route: Mapped[str | None] = mapped_column(String(40))
    frequency: Mapped[str] = mapped_column(String(20), default="BD")
    duration_days: Mapped[int | None] = mapped_column(Integer)
    instructions: Mapped[str | None] = mapped_column(String(300))
    checks: Mapped[list] = mapped_column(JSON, default=list)
    override_reason: Mapped[str | None] = mapped_column(String(500))

    prescription: Mapped[Prescription] = relationship(back_populates="items")


class Order(HospitalScoped, TimestampMixin, Base):
    """An investigation the doctor asked for. When the report comes back and is
    uploaded, it is matched to the open order and surfaced for review."""

    __tablename__ = "orders"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=new_id)
    patient_id: Mapped[str] = mapped_column(ForeignKey("patients.id", ondelete="CASCADE"), index=True)
    encounter_id: Mapped[str | None] = mapped_column(ForeignKey("encounters.id", ondelete="SET NULL"))
    clinician_id: Mapped[str | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    category: Mapped[str] = mapped_column(String(20), default="lab")  # lab | radiology | cardiology | other
    test_name: Mapped[str] = mapped_column(String(200))
    reason: Mapped[str | None] = mapped_column(String(500))
    urgency: Mapped[str] = mapped_column(String(10), default="routine")
    # ordered → scheduled → in_progress → result_ready → verified → reviewed (or cancelled). A report the doctor or
    # the desk attaches from outside goes straight to verified: it reaches the doctor without a department step.
    status: Mapped[str] = mapped_column(String(20), default="ordered", index=True)
    ordered_at: Mapped[datetime] = mapped_column(UTCDateTime(), default=utcnow)
    result_document_id: Mapped[str | None] = mapped_column(ForeignKey("documents.id", ondelete="SET NULL"))
    result_at: Mapped[datetime | None] = mapped_column(UTCDateTime())
    reviewed_at: Mapped[datetime | None] = mapped_column(UTCDateTime())
    review_note: Mapped[str | None] = mapped_column(Text)
    # The department that carries the order out (radiology, lab, cardiology), routed from the category.
    department_id: Mapped[str | None] = mapped_column(ForeignKey("departments.id", ondelete="SET NULL"), index=True)
    # M4: what exactly is done, by whom and when.
    number: Mapped[str | None] = mapped_column(String(40), index=True)  # printed on the order slip
    catalogue_id: Mapped[str | None] = mapped_column(ForeignKey("order_catalogue.id", ondelete="SET NULL"))
    modality: Mapped[str | None] = mapped_column(String(20))  # xray | ct | mri | ultrasound | ecg | echo …
    body_part: Mapped[str | None] = mapped_column(String(80))
    preparation: Mapped[str | None] = mapped_column(Text)  # copied from the catalogue when ordered
    assigned_to: Mapped[str | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    scheduled_for: Mapped[datetime | None] = mapped_column(UTCDateTime())
    started_at: Mapped[datetime | None] = mapped_column(UTCDateTime())
    verified_at: Mapped[datetime | None] = mapped_column(UTCDateTime())
    verified_by: Mapped[str | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    status_note: Mapped[str | None] = mapped_column(String(500))  # why it was cancelled or sent back


class OrderCatalogue(HospitalScoped, TimestampMixin, Base):
    """A test the hospital offers (M4.2): what the doctor picks when ordering, and where it is carried out."""

    __tablename__ = "order_catalogue"
    __table_args__ = (UniqueConstraint("hospital_id", "name", name="uq_order_catalogue_hospital_name"),)

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=new_id)
    name: Mapped[str] = mapped_column(String(200))
    category: Mapped[str] = mapped_column(String(20), default="lab")  # lab | radiology | cardiology | other
    department_id: Mapped[str | None] = mapped_column(ForeignKey("departments.id", ondelete="SET NULL"))
    modality: Mapped[str | None] = mapped_column(String(20))
    body_part: Mapped[str | None] = mapped_column(String(80))
    preparation: Mapped[str | None] = mapped_column(Text)  # printed on the slip: "Fasting 10–12 hours" …
    aliases: Mapped[str | None] = mapped_column(String(300))  # other names, comma separated, for search
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)


class OutgoingMessage(HospitalScoped, TimestampMixin, Base):
    """One SMS / WhatsApp message to a patient (the outbox). Kept for the record: who was told what, and when."""

    __tablename__ = "outgoing_messages"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=new_id)
    patient_id: Mapped[str | None] = mapped_column(ForeignKey("patients.id", ondelete="SET NULL"), index=True)
    event: Mapped[str] = mapped_column(String(40), index=True)  # appointment_reminder | token_called | test
    ref_id: Mapped[str | None] = mapped_column(String(64), index=True)  # e.g. the appointment: sent once per event
    to: Mapped[str] = mapped_column(String(40))
    text: Mapped[str] = mapped_column(String(600))
    status: Mapped[str] = mapped_column(String(12), default="pending", index=True)  # pending|sent|failed|logged
    attempts: Mapped[int] = mapped_column(Integer, default=0)
    next_attempt_at: Mapped[datetime] = mapped_column(UTCDateTime(), default=utcnow, index=True)
    sent_at: Mapped[datetime | None] = mapped_column(UTCDateTime())
    error: Mapped[str | None] = mapped_column(String(300))
    provider_ref: Mapped[str | None] = mapped_column(String(120))
