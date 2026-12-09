from __future__ import annotations

from sqlalchemy import JSON, Boolean, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base, TimestampMixin
from app.models._ids import new_id


class Role(TimestampMixin, Base):
    """A hospital-defined role: a named set of permissions (see app.core.permissions)."""

    __tablename__ = "roles"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=new_id)
    name: Mapped[str] = mapped_column(String(80), unique=True)
    description: Mapped[str | None] = mapped_column(Text)
    base_role: Mapped[str] = mapped_column(
        String(20)
    )  # seat class / MFA class: admin | clinician | viewer | front_desk
    permissions: Mapped[list] = mapped_column(JSON, default=list)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
