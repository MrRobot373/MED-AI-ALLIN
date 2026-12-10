from __future__ import annotations

from datetime import datetime

from sqlalchemy import JSON, Boolean, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db import Base, TimestampMixin, UTCDateTime, utcnow
from app.models._ids import new_id
from app.models.rbac import Role  # noqa: F401
from app.tenancy import HospitalScoped

ROLES = ("admin", "clinician", "viewer", "front_desk")


class User(HospitalScoped, TimestampMixin, Base):
    __tablename__ = "users"
    __table_args__ = (UniqueConstraint("hospital_id", "email", name="uq_users_hospital_email"),)

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=new_id)
    email: Mapped[str] = mapped_column(String(255), index=True)
    full_name: Mapped[str] = mapped_column(String(200))
    title: Mapped[str | None] = mapped_column(String(80))
    specialty: Mapped[str | None] = mapped_column(String(120))
    room: Mapped[str | None] = mapped_column(String(40))  # where a doctor sees patients; shown when a token is called
    role: Mapped[str] = mapped_column(
        String(20), default="clinician"
    )  # built-in role, or the base role of a custom one
    role_id: Mapped[str | None] = mapped_column(ForeignKey("roles.id", ondelete="SET NULL"), index=True)
    # Where the role applies: "hospital" (everywhere) or "assigned" (only the patients, lists and worklists of the
    # doctors they work for and the departments they work in — see app/services/scope.py).
    scope: Mapped[str] = mapped_column(String(16), default="hospital", server_default="hospital")
    password_hash: Mapped[str] = mapped_column(String(255))
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    preferences: Mapped[dict] = mapped_column(JSON, default=dict)
    last_login_at: Mapped[datetime | None] = mapped_column(UTCDateTime())
    must_change_password: Mapped[bool] = mapped_column(Boolean, default=False)
    password_changed_at: Mapped[datetime | None] = mapped_column(UTCDateTime())
    failed_attempts: Mapped[int] = mapped_column(Integer, default=0)
    locked_until: Mapped[datetime | None] = mapped_column(UTCDateTime())
    mfa_enabled: Mapped[bool] = mapped_column(Boolean, default=False)
    mfa_secret: Mapped[str | None] = mapped_column(String(255))  # encrypted; set while enrolling and once enabled
    mfa_recovery: Mapped[list] = mapped_column(JSON, default=list)  # SHA-256 of unused recovery codes
    mfa_last_step: Mapped[int | None] = mapped_column(Integer)
    # Legal identity of a practising doctor, printed on prescriptions and letters.
    phone: Mapped[str | None] = mapped_column(String(60))
    qualifications: Mapped[str | None] = mapped_column(String(200))  # "MD (Medicine), DNB"
    registration_no: Mapped[str | None] = mapped_column(String(80))
    registration_council: Mapped[str | None] = mapped_column(String(120))
    signature_data_url: Mapped[str | None] = mapped_column(Text)  # small PNG, optional
    # The MED-AI provider's support account for this hospital: hidden from staff lists, never signs in with a
    # password, only through a time-limited support session the provider opens (recorded in the audit log).
    is_support: Mapped[bool] = mapped_column(Boolean, default=False)

    sessions: Mapped[list[UserSession]] = relationship(back_populates="user", cascade="all, delete-orphan")
    role_ref: Mapped[Role | None] = relationship("Role", lazy="joined")

    def can(self, permission: str) -> bool:
        from app.core.permissions import permissions_for

        return permission in permissions_for(self)


class UserSession(HospitalScoped, Base):
    __tablename__ = "user_sessions"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=new_id)
    # A hard end that activity does not extend (support sessions).
    not_after: Mapped[datetime | None] = mapped_column(UTCDateTime())
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    token_hash: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime(), default=utcnow)
    expires_at: Mapped[datetime] = mapped_column(UTCDateTime())
    last_seen_at: Mapped[datetime] = mapped_column(UTCDateTime(), default=utcnow)
    user_agent: Mapped[str | None] = mapped_column(String(300))
    ip: Mapped[str | None] = mapped_column(String(64))

    user: Mapped[User] = relationship(back_populates="sessions")
