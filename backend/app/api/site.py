"""What every signed-in person's screens need from the hospital's customization (M2.10)."""

from __future__ import annotations

from fastapi import APIRouter

from app.api.deps import DB, CurrentUser
from app.services import site

router = APIRouter(prefix="/api/site", tags=["site"])


@router.get("")
def site_view(db: DB, _: CurrentUser):
    return site.public(db)
