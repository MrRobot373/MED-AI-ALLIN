"""Organisation structure: branches (sites) of one clinic or hospital group.

One installation serves one organisation. Branches share a single patient index (so a patient seen at
two sites has one chart) but have their own day list, letterhead details and staff assignments."""

from __future__ import annotations

from sqlalchemy import JSON, Boolean, ForeignKey, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base, TimestampMixin
from app.models._ids import new_id
from app.tenancy import HospitalScoped


class Branch(HospitalScoped, TimestampMixin, Base):
    __tablename__ = "branches"
    __table_args__ = (UniqueConstraint("hospital_id", "code", name="uq_branches_hospital_code"),)

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=new_id)
    code: Mapped[str] = mapped_column(String(20))  # short, appears in numbering: "MAIN", "BANER"
    name: Mapped[str] = mapped_column(String(200))
    address: Mapped[str | None] = mapped_column(Text)
    phone: Mapped[str | None] = mapped_column(String(60))
    email: Mapped[str | None] = mapped_column(String(200))
    registration: Mapped[str | None] = mapped_column(String(120))  # the clinic's own registration number
    footer_text: Mapped[str | None] = mapped_column(String(300))
    is_default: Mapped[bool] = mapped_column(Boolean, default=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)


class UserBranch(HospitalScoped, Base):
    __tablename__ = "user_branches"

    user_id: Mapped[str] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    branch_id: Mapped[str] = mapped_column(ForeignKey("branches.id", ondelete="CASCADE"), primary_key=True)


DEPARTMENT_KINDS = ("opd", "radiology", "lab", "cardiology", "ward", "emergency", "pharmacy", "other")
# Orders of these categories are routed to a department of the same kind (radiology → radiology …).
ORDER_ROUTING = {"radiology": "radiology", "lab": "lab", "cardiology": "cardiology"}


class Department(HospitalScoped, TimestampMixin, Base):
    """A department of the hospital (OPD, radiology, lab, cardiology, ward…), optionally at one branch.
    People belong to departments; a department can switch modules off for its members; orders are routed to it."""

    __tablename__ = "departments"
    __table_args__ = (UniqueConstraint("hospital_id", "name", name="uq_departments_hospital_name"),)

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=new_id)
    name: Mapped[str] = mapped_column(String(120))
    kind: Mapped[str] = mapped_column(String(20), default="opd")
    branch_id: Mapped[str | None] = mapped_column(ForeignKey("branches.id", ondelete="SET NULL"), index=True)
    rooms: Mapped[str | None] = mapped_column(String(300))  # "Room 4, Room 5"
    hours: Mapped[str | None] = mapped_column(String(200))  # "Mon–Sat 9:00–17:00"
    phone: Mapped[str | None] = mapped_column(String(60))
    modules_off: Mapped[list] = mapped_column(JSON, default=list)  # module keys switched off for its members
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)


class UserDepartment(HospitalScoped, Base):
    """A person works in a department (one person may work in several)."""

    __tablename__ = "user_departments"

    user_id: Mapped[str] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    department_id: Mapped[str] = mapped_column(ForeignKey("departments.id", ondelete="CASCADE"), primary_key=True)


class UserDoctor(HospitalScoped, Base):
    """A person works for a doctor — e.g. a doctor's own receptionist or assistant."""

    __tablename__ = "user_doctors"

    user_id: Mapped[str] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    doctor_id: Mapped[str] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
