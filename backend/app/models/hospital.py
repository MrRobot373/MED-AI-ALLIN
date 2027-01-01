"""Hospitals (tenants): each clinic, hospital, laboratory or imaging centre on this installation.

A hospital's people, patients, settings, files and search indexes are kept apart from every other
hospital's (see app.tenancy). An on-site installation usually has exactly one."""

from __future__ import annotations

from datetime import date, datetime

from sqlalchemy import JSON, Boolean, Date, ForeignKey, String, Text, true
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base, TimestampMixin, UTCDateTime, utcnow
from app.models._ids import new_id
from app.tenancy import HospitalScoped

HOSPITAL_KINDS = ("clinic", "hospital", "laboratory", "imaging_centre", "other")
HOSPITAL_STATUSES = ("active", "suspended", "archived")


class Hospital(TimestampMixin, Base):
    __tablename__ = "hospitals"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=new_id)
    # Short code people type when the same email works at two hospitals; also used in links (?h=CODE).
    code: Mapped[str] = mapped_column(String(20), unique=True)
    name: Mapped[str] = mapped_column(String(200))
    kind: Mapped[str] = mapped_column(String(20), default="clinic")
    status: Mapped[str] = mapped_column(String(12), default="active", index=True)
    status_reason: Mapped[str | None] = mapped_column(String(300))
    # Folder / vector-collection namespace. Empty for the hospital an older single-clinic install was
    # upgraded into, so its files and indexes stay where they were.
    storage_key: Mapped[str] = mapped_column(String(24), default="")
    # Hosted installs: the hospital's own web address (e.g. records.cityhospital.in). Its staff sign in there
    # without typing a hospital code; <code>.HOSTED_BASE_DOMAIN works without setting anything.
    domain: Mapped[str | None] = mapped_column(String(200), unique=True)
    # Whether the hospital's own administrator may change the AI settings (models, keys, search). The MED-AI
    # console decides; when off, only the console (or a support session) changes them.
    ai_settings_by_admin: Mapped[bool] = mapped_column(Boolean, default=True, server_default=true())
    contact_name: Mapped[str | None] = mapped_column(String(200))
    contact_email: Mapped[str | None] = mapped_column(String(200))
    contact_phone: Mapped[str | None] = mapped_column(String(60))
    city: Mapped[str | None] = mapped_column(String(120))
    country: Mapped[str | None] = mapped_column(String(80))
    notes: Mapped[str | None] = mapped_column(Text)
    # What the hospital may use. None: everything (an on-site installation governed by its licence).
    package_id: Mapped[str | None] = mapped_column(ForeignKey("packages.id", ondelete="SET NULL"), index=True)
    # Last full export of the hospital's data (required shortly before the hospital may be deleted).
    exported_at: Mapped[datetime | None] = mapped_column(UTCDateTime())
    # Subscription period, for information only (M2.9): nothing is limited or blocked when it ends.
    subscription_start: Mapped[date | None] = mapped_column(Date)
    subscription_end: Mapped[date | None] = mapped_column(Date)


class HospitalSetting(HospitalScoped, Base):
    """A hospital's own settings documents (runtime configuration, last self-test…)."""

    __tablename__ = "hospital_settings"

    hospital_id: Mapped[str] = mapped_column(
        String(32), ForeignKey("hospitals.id", ondelete="CASCADE"), primary_key=True
    )
    key: Mapped[str] = mapped_column(String(64), primary_key=True)
    value: Mapped[dict] = mapped_column(JSON, default=dict)
    updated_at: Mapped[datetime] = mapped_column(UTCDateTime(), default=utcnow, onupdate=utcnow)
    updated_by: Mapped[str | None] = mapped_column(String(32))
