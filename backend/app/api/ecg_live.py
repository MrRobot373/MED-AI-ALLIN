"""Live Assist (M7b): the board of beds with advisory flags, bed set-up, and the monitor gateways' ingest.

The board needs ``ecg.live.view``; setting up beds and device keys, and seeing silent-mode flags, needs
``ecg.live.manage``. The ingest is called by a monitor gateway with the bed's device key, not by a person."""

from __future__ import annotations

from typing import Annotated, Literal

from fastapi import APIRouter, Body, Depends, Header, Query
from pydantic import BaseModel, Field

from app.api.deps import DB, needs, require_permission
from app.models import User
from app.services.ecg import live

router = APIRouter(prefix="/api/ecg/live", tags=["ecg live"], dependencies=[needs("ecg_live")])
ingest_router = APIRouter(prefix="/api/ecg/live", tags=["ecg live"])

ViewUser = Annotated[User, Depends(require_permission("ecg.live.view", "ecg.live.manage"))]
ManageUser = Annotated[User, Depends(require_permission("ecg.live.manage"))]


def bed_out(b) -> dict:
    return {"id": b.id, "bed": b.bed, "unit": b.unit, "label": b.label, "patient_id": b.patient_id,
            "silent": b.silent, "created_at": b.created_at}  # fmt: skip


@router.get("/board")
def board(db: DB, user: ViewUser):
    return live.board(db, user)


@router.get("/beds/{bed_id}/trace")
def trace(bed_id: str, db: DB, _: ViewUser, seconds: float = Query(10, ge=2, le=30)):
    return live.trace(db, bed_id, seconds)


@router.post("/flags/{flag_id}/ack")
def acknowledge(flag_id: str, db: DB, user: ViewUser):
    f = live.acknowledge(db, user, flag_id)
    return {"id": f.id, "acknowledged_at": f.acknowledged_at}


@router.get("/flags")
def flag_history(db: DB, user: ViewUser, limit: int = Query(100, ge=1, le=500)):
    return live.history(db, user, limit)


class BedIn(BaseModel):
    bed: str = Field(min_length=1, max_length=20)
    unit: Literal["OT", "ICU", "ER", "WARD"] = "ICU"
    label: str = Field("", max_length=60)
    patient_id: str | None = None
    silent: bool | None = None


class BedPatch(BaseModel):
    unit: Literal["OT", "ICU", "ER", "WARD"] | None = None
    label: str | None = Field(None, max_length=60)
    patient_id: str | None = None
    silent: bool | None = None


@router.get("/beds")
def list_beds(db: DB, _: ManageUser):
    from sqlalchemy import select

    from app.models import EcgLiveBed

    return [bed_out(b) for b in db.scalars(select(EcgLiveBed).order_by(EcgLiveBed.unit, EcgLiveBed.bed))]


@router.post("/beds", status_code=201)
def add_bed(body: BedIn, db: DB, user: ManageUser):
    row, token = live.add_bed(db, user, body.bed, body.unit, body.label, body.patient_id, body.silent)
    return {**bed_out(row), "device_key": token}


@router.patch("/beds/{bed_id}")
def update_bed(bed_id: str, body: BedPatch, db: DB, user: ManageUser):
    return bed_out(live.update_bed(db, user, bed_id, body.model_dump(exclude_unset=True)))


@router.post("/beds/{bed_id}/key")
def new_key(bed_id: str, db: DB, user: ManageUser):
    return {"device_key": live.new_key(db, user, bed_id)}


@router.delete("/beds/{bed_id}", status_code=204)
def remove_bed(bed_id: str, db: DB, user: ManageUser):
    live.remove_bed(db, user, bed_id)


@ingest_router.post("/ingest")
def ingest(db: DB, payload: dict = Body(...), x_device_token: str = Header("")):
    """A monitor gateway posts 1-60 s of one bed's ECG: ``{"fs": 250, "units": "mV", "samples": [...],
    "vitals": {"spo2": 97}}`` with the bed's device key in ``X-Device-Token``."""
    return live.ingest(db, x_device_token, payload)
