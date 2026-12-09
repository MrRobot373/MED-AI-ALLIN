"""Hospital departments and the staff who work in them."""

import uuid
from datetime import datetime

from sqlalchemy import Boolean, Column, DateTime, ForeignKey, String

from app.database import Base


class Department(Base):
    __tablename__ = "departments"

    id = Column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    hospital_id = Column(String(36), ForeignKey("hospitals.id"), nullable=False, index=True)
    name = Column(String(128), nullable=False)
    rooms = Column(String(255), nullable=True)
    head = Column(String(128), nullable=True)
    active = Column(Boolean, default=True)
    created_at = Column(DateTime, default=datetime.utcnow)


class DepartmentStaff(Base):
    """A department holds many staff. One person can belong to more than one department."""

    __tablename__ = "department_staff"

    department_id = Column(
        String(36),
        ForeignKey("departments.id", ondelete="CASCADE"),
        primary_key=True,
    )
    staff_id = Column(
        String(36),
        ForeignKey("doctors.id", ondelete="CASCADE"),
        primary_key=True,
    )
