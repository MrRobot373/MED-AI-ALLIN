"""
MedicalAI Suite — Main FastAPI Application Entry Point.
Modular architecture for Phase 1-5 Radiology Clinical Platform.
"""

from contextlib import asynccontextmanager
from fastapi import FastAPI, Request, HTTPException, Query, Depends
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from typing import Optional
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select

from app.config import settings
from app.database import init_db, get_db
from app.models.doctor import Doctor
from app.models.hospital import Hospital
from app.schemas.prescription_layout import (
    PrescriptionLayoutResponse,
    get_default_prescription_layout,
)
from app.api.v1.endpoints.auth import get_current_doctor, router as auth_router
from app.api.v1.endpoints.patients import router as patients_router
from app.api.v1.endpoints.radiology import router as radiology_router
from app.api.v1.endpoints.admin import router as admin_router
from app.api.v1.endpoints.superadmin import router as superadmin_router
from app.api.v1.endpoints.reception import router as reception_router
from app.api.v1.endpoints.medicines import router as medicines_router
from app.api.v1.endpoints.events import router as events_router
from app.api.v1.endpoints.prompt_templates import router as prompt_templates_router


@asynccontextmanager
async def lifespan(app: FastAPI):
    # Startup: Ensure database tables are created and seeded
    await init_db()
    yield
    # Shutdown


app = FastAPI(
    title=settings.APP_NAME,
    version="1.0.0",
    description="MedicalAI Platform: Doctor Authentication, Local Patient Registry & Multi-Modal Radiology Workspace.",
    lifespan=lifespan,
)

# Security Headers & PHI No-Cache Middleware (registered before CORSMiddleware so CORS wraps all responses, including 500s)
@app.middleware("http")
async def security_headers_middleware(request: Request, call_next):
    try:
        response = await call_next(request)
    except Exception as exc:
        import traceback
        traceback.print_exc()
        response = JSONResponse(
            status_code=500,
            content={"detail": f"Internal server error: {type(exc).__name__}"},
        )

    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("X-Frame-Options", "DENY")
    response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
    response.headers.setdefault("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
    response.headers.setdefault("X-XSS-Protection", "0")
    if request.url.path.startswith("/api/") or request.url.path.startswith("/storage/"):
        response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate, private"
        response.headers["Pragma"] = "no-cache"
    return response


# CORS setup for Vite frontend development (added last so it is the outermost middleware)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.CORS_ALLOWED_ORIGINS,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "X-Requested-With"],
)


# Ensure vault directory exists and serve through authenticated + tenant-scoped handler
settings.STORAGE_VAULT_DIR.mkdir(parents=True, exist_ok=True)


@app.get("/storage/radiology_vault/{file_path:path}")
async def serve_protected_radiology_vault(
    file_path: str,
    request: Request,
    db: AsyncSession = Depends(get_db),
):
    """
    Authenticated, tenant-scoped media endpoint replacing unauthenticated StaticFiles.
    Supports Bearer token headers as well as the HttpOnly medai_session cookie for <img>/<object> tags.
    """
    from app.models.radiology import Patient
    from app.utils.auth import decode_access_token
    from app.utils.security import assert_same_hospital_or_superadmin

    token = None
    auth_header = request.headers.get("Authorization") or ""
    if auth_header.lower().startswith("bearer "):
        token = auth_header.split(" ", 1)[1].strip()
    if not token:
        token = request.query_params.get("token")
    if not token:
        token = request.cookies.get("medai_session")

    if not token:
        raise HTTPException(status_code=401, detail="Authentication required to access vault media.")

    payload = decode_access_token(token)
    if not payload or not payload.get("sub"):
        raise HTTPException(status_code=401, detail="Invalid or expired session token.")

    caller_res = await db.execute(select(Doctor).where(Doctor.id == payload.get("sub")))
    caller = caller_res.scalar_one_or_none()
    if not caller or not caller.is_active:
        raise HTTPException(status_code=401, detail="Unauthorized or deactivated account.")

    vault_root = settings.STORAGE_VAULT_DIR.resolve()
    target_path = (vault_root / file_path).resolve()
    if vault_root not in target_path.parents or not target_path.is_file():
        raise HTTPException(status_code=404, detail="Requested media file not found.")

    rel_parts = target_path.relative_to(vault_root).parts
    if rel_parts:
        pat_res = await db.execute(select(Patient).where(Patient.patient_id == rel_parts[0]))
        patient = pat_res.scalar_one_or_none()
        if patient:
            assert_same_hospital_or_superadmin(
                caller, patient.hospital_id, resource_label="radiology vault media"
            )

    content_type = "application/pdf" if target_path.suffix.lower() == ".pdf" else None
    return FileResponse(
        path=target_path,
        media_type=content_type,
        headers={
            "Cache-Control": "no-store, private",
            "Content-Disposition": "inline",
            "X-Content-Type-Options": "nosniff",
        },
    )


@app.get("/health")
async def health_check():
    db_exists = settings.DATABASE_PATH.exists()
    return {
        "status": "healthy",
        "app": settings.APP_NAME,
        "database": {
            "type": "SQLite 3 (aiosqlite)",
            "connected": db_exists,
        },
        "vision_engine": "Tailscale-Self-Deployed-LLM" if settings.LOCAL_AI_BASE_URL else "Clinical-Deterministic-Fallback",
    }


# Include Authentication Router
app.include_router(
    auth_router,
    prefix=settings.API_V1_PREFIX,
)

# Include Patient Registry Router
app.include_router(
    patients_router,
    prefix=settings.API_V1_PREFIX,
)

# Include Radiology Router
app.include_router(
    radiology_router,
    prefix=settings.API_V1_PREFIX + "/radiology",
    tags=["Module 1: Radiology"],
)

# Include Administration Router
app.include_router(
    admin_router,
    prefix=settings.API_V1_PREFIX,
    tags=["System Administration"],
)

# Include SuperAdmin Router
app.include_router(
    superadmin_router,
    prefix=settings.API_V1_PREFIX,
    tags=["SuperAdmin Multi-Tenant Management"],
)

# Include Reception Router
app.include_router(
    reception_router,
    prefix=settings.API_V1_PREFIX,
    tags=["Reception Admissions Desk"],
)

# Include Medicines & PubChem Database Router
app.include_router(
    medicines_router,
    prefix=settings.API_V1_PREFIX,
    tags=["Medicines & PubChem Database"],
)

# Include Real-Time Event Hub Router
app.include_router(
    events_router,
    prefix=settings.API_V1_PREFIX,
    tags=["Real-Time Synchronization"],
)

# Include Prompt Templates & Modality Governance Router
app.include_router(
    prompt_templates_router,
    prefix=settings.API_V1_PREFIX,
    tags=["Prompt Templates & Modality Governance"],
)


@app.get(
    settings.API_V1_PREFIX + "/hospital/prescription-layout",
    response_model=PrescriptionLayoutResponse,
    tags=["Hospital Stationery"],
)
async def get_hospital_prescription_layout_general(
    hospital_id: Optional[str] = Query(None),
    current_doctor: Doctor = Depends(get_current_doctor),
    db: AsyncSession = Depends(get_db),
):
    """
    Returns the active hospital's prescription layout configuration for authenticated clinical workstations.
    Enforces multi-tenant hospital scoping.
    """
    from app.utils.security import assert_same_hospital_or_superadmin

    target_hospital_id = hospital_id or current_doctor.hospital_id
    if target_hospital_id:
        assert_same_hospital_or_superadmin(
            current_doctor, target_hospital_id, resource_label="hospital prescription layout"
        )
        result = await db.execute(select(Hospital).where(Hospital.id == target_hospital_id))
        hospital = result.scalar_one_or_none()
        if hospital:
            return PrescriptionLayoutResponse(
                status="success",
                hospital_id=hospital.id,
                hospital_name=hospital.name,
                layout=hospital.prescription_layout or get_default_prescription_layout(),
            )

    if current_doctor.role == "superadmin":
        result = await db.execute(select(Hospital))
        hospital = result.scalars().first()
        if hospital:
            return PrescriptionLayoutResponse(
                status="success",
                hospital_id=hospital.id,
                hospital_name=hospital.name,
                layout=hospital.prescription_layout or get_default_prescription_layout(),
            )

    return PrescriptionLayoutResponse(
        status="success",
        hospital_id=current_doctor.hospital_id or "default",
        hospital_name="Hospital",
        layout=get_default_prescription_layout(),
    )




