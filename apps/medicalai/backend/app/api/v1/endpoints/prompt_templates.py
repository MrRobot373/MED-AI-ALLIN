"""
Prompt Template Management API Endpoints for MedVision AI.
Allows SuperAdmin to manage, customize, preview, and assign modality prompt templates per hospital.
"""

from typing import List, Optional, Dict, Any
from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, update, delete

from app.database import get_db
from app.models.prompt_template import PromptTemplate
from app.models.hospital import Hospital
from app.models.doctor import Doctor
from app.api.v1.endpoints.auth import get_current_doctor
from app.utils.rbac import Role, require_role
from app.schemas.prompt_template import (
    PromptTemplateCreate,
    PromptTemplateUpdate,
    PromptTemplateResponse,
    PromptTemplatePreviewRequest,
    PromptTemplatePreviewResponse,
    VALID_MODALITIES,
)
from app.services.prompt_service import render_template_prompt, resolve_prompt_template


router = APIRouter(
    prefix="/prompt-templates",
    tags=["Prompt Templates & Modality Governance"],
)


@router.get("", response_model=List[PromptTemplateResponse])
async def list_prompt_templates(
    modality: Optional[str] = None,
    hospital_id: Optional[str] = None,
    is_active: Optional[bool] = None,
    db: AsyncSession = Depends(get_db),
    current_user: Doctor = Depends(get_current_doctor),
):
    """
    List prompt templates with optional filtering.
    Accessible to authenticated medical staff and SuperAdmins.
    """
    stmt = select(PromptTemplate).order_by(
        PromptTemplate.modality,
        PromptTemplate.is_default.desc(),
        PromptTemplate.name
    )

    if modality and isinstance(modality, str):
        stmt = stmt.where(PromptTemplate.modality.ilike(f"%{modality}%"))

    if hospital_id and isinstance(hospital_id, str):
        if hospital_id.lower() == "global":
            stmt = stmt.where(PromptTemplate.hospital_id == None)  # noqa: E711
        elif hospital_id.lower() != "all":
            stmt = stmt.where(PromptTemplate.hospital_id == hospital_id)

    if is_active is not None and isinstance(is_active, bool):
        stmt = stmt.where(PromptTemplate.is_active == is_active)

    res = await db.execute(stmt)
    templates = res.scalars().all()

    # Load hospital names for response convenience
    responses = []
    for tpl in templates:
        resp = PromptTemplateResponse.model_validate(tpl)
        if tpl.hospital_id:
            h_res = await db.execute(select(Hospital.name).where(Hospital.id == tpl.hospital_id))
            resp.hospital_name = h_res.scalar_one_or_none()
        else:
            resp.hospital_name = "Global Platform Default"
        responses.append(resp)

    return responses


@router.get("/resolve/active", response_model=PromptTemplateResponse)
async def get_active_resolved_template(
    modality: str,
    hospital_id: Optional[str] = None,
    db: AsyncSession = Depends(get_db),
    current_user: Doctor = Depends(get_current_doctor),
):
    """
    Resolves the active prompt template following the hierarchy:
    Hospital Override -> Platform Global Default -> In-memory baseline.
    """
    tpl = await resolve_prompt_template(db, modality=modality, hospital_id=hospital_id)
    resp = PromptTemplateResponse.model_validate(tpl)
    if tpl.hospital_id:
        h_res = await db.execute(select(Hospital.name).where(Hospital.id == tpl.hospital_id))
        resp.hospital_name = h_res.scalar_one_or_none()
    else:
        resp.hospital_name = "Global Platform Default"
    return resp


@router.post("", response_model=PromptTemplateResponse, status_code=status.HTTP_201_CREATED)
async def create_prompt_template(
    payload: PromptTemplateCreate,
    db: AsyncSession = Depends(get_db),
    current_user: Doctor = Depends(require_role(Role.SUPERADMIN)),
):
    """
    Create a new prompt template. Strictly restricted to SuperAdmin.
    Can be assigned globally or to a specific hospital facility.
    """
    # Normalize modality
    canonical_modality = None
    for m in VALID_MODALITIES:
        if m.lower() == payload.modality.strip().lower():
            canonical_modality = m
            break
    if not canonical_modality:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Invalid modality '{payload.modality}'. Supported modalities: {', '.join(VALID_MODALITIES)}",
        )

    # Validate hospital if specified
    hospital_name = "Global Platform Default"
    if payload.hospital_id:
        h_res = await db.execute(select(Hospital).where(Hospital.id == payload.hospital_id))
        hospital = h_res.scalar_one_or_none()
        if not hospital:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Target hospital ID '{payload.hospital_id}' not found.",
            )
        hospital_name = hospital.name
        # Hospital-specific templates cannot be global defaults
        is_default = False
    else:
        is_default = payload.is_default

    # If this template is being designated as the global default for its modality:
    if is_default:
        await db.execute(
            update(PromptTemplate)
            .where(
                PromptTemplate.modality == canonical_modality,
                PromptTemplate.hospital_id == None,  # noqa: E711
            )
            .values(is_default=False)
        )

    new_tpl = PromptTemplate(
        name=payload.name.strip(),
        modality=canonical_modality,
        hospital_id=payload.hospital_id,
        system_instruction=payload.system_instruction.strip(),
        clinical_rubric=payload.clinical_rubric.strip(),
        user_prompt_template=payload.user_prompt_template.strip(),
        forbidden_terms=payload.forbidden_terms,
        required_variables=payload.required_variables,
        require_age_for_rx=payload.require_age_for_rx,
        enforce_domain_guardrail=payload.enforce_domain_guardrail,
        version=1,
        is_active=payload.is_active,
        is_default=is_default,
        created_by=f"SuperAdmin ({current_user.username})",
    )
    db.add(new_tpl)
    await db.commit()
    await db.refresh(new_tpl)

    resp = PromptTemplateResponse.model_validate(new_tpl)
    resp.hospital_name = hospital_name
    return resp


@router.get("/{template_id}", response_model=PromptTemplateResponse)
async def get_prompt_template_by_id(
    template_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: Doctor = Depends(get_current_doctor),
):
    """Retrieve full details of a specific prompt template."""
    res = await db.execute(select(PromptTemplate).where(PromptTemplate.id == template_id))
    tpl = res.scalar_one_or_none()
    if not tpl:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Prompt template '{template_id}' not found.",
        )

    resp = PromptTemplateResponse.model_validate(tpl)
    if tpl.hospital_id:
        h_res = await db.execute(select(Hospital.name).where(Hospital.id == tpl.hospital_id))
        resp.hospital_name = h_res.scalar_one_or_none()
    else:
        resp.hospital_name = "Global Platform Default"
    return resp


@router.put("/{template_id}", response_model=PromptTemplateResponse)
async def update_prompt_template(
    template_id: str,
    payload: PromptTemplateUpdate,
    db: AsyncSession = Depends(get_db),
    current_user: Doctor = Depends(require_role(Role.SUPERADMIN)),
):
    """Update an existing prompt template. Strictly restricted to SuperAdmin."""
    res = await db.execute(select(PromptTemplate).where(PromptTemplate.id == template_id))
    tpl = res.scalar_one_or_none()
    if not tpl:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Prompt template '{template_id}' not found.",
        )

    update_dict = payload.model_dump(exclude_unset=True)

    # Validate modality if updated
    if "modality" in update_dict and update_dict["modality"]:
        canonical = None
        for m in VALID_MODALITIES:
            if m.lower() == update_dict["modality"].strip().lower():
                canonical = m
                break
        if not canonical:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Invalid modality '{update_dict['modality']}'.",
            )
        update_dict["modality"] = canonical

    # If promoted to global default:
    if update_dict.get("is_default") is True:
        update_dict["hospital_id"] = None
        target_modality = update_dict.get("modality", tpl.modality)
        await db.execute(
            update(PromptTemplate)
            .where(
                PromptTemplate.modality == target_modality,
                PromptTemplate.hospital_id == None,  # noqa: E711
                PromptTemplate.id != template_id,
            )
            .values(is_default=False)
        )

    for key, value in update_dict.items():
        setattr(tpl, key, value)

    tpl.version += 1
    await db.commit()
    await db.refresh(tpl)

    resp = PromptTemplateResponse.model_validate(tpl)
    if tpl.hospital_id:
        h_res = await db.execute(select(Hospital.name).where(Hospital.id == tpl.hospital_id))
        resp.hospital_name = h_res.scalar_one_or_none()
    else:
        resp.hospital_name = "Global Platform Default"
    return resp


@router.delete("/{template_id}")
async def delete_prompt_template(
    template_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: Doctor = Depends(require_role(Role.SUPERADMIN)),
):
    """Delete a prompt template. Defaults cannot be deleted without reassigning another default."""
    res = await db.execute(select(PromptTemplate).where(PromptTemplate.id == template_id))
    tpl = res.scalar_one_or_none()
    if not tpl:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Prompt template '{template_id}' not found.",
        )

    if tpl.is_default:
        # Check if there are other templates for this modality
        other_res = await db.execute(
            select(PromptTemplate).where(
                PromptTemplate.modality == tpl.modality,
                PromptTemplate.id != template_id,
                PromptTemplate.hospital_id == None,  # noqa: E711
            )
        )
        if not other_res.scalars().first():
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Cannot delete the only platform default template for {tpl.modality}. Please create or designate another default first.",
            )

    await db.delete(tpl)
    await db.commit()
    return {"status": "success", "message": f"Prompt template '{tpl.name}' ({tpl.id}) deleted successfully."}


@router.post("/{template_id}/set-default", response_model=PromptTemplateResponse)
async def set_template_as_default(
    template_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: Doctor = Depends(require_role(Role.SUPERADMIN)),
):
    """Promote a template to become the Global Platform Default for its modality."""
    res = await db.execute(select(PromptTemplate).where(PromptTemplate.id == template_id))
    tpl = res.scalar_one_or_none()
    if not tpl:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Prompt template '{template_id}' not found.",
        )

    # Unset existing defaults for this modality
    await db.execute(
        update(PromptTemplate)
        .where(
            PromptTemplate.modality == tpl.modality,
            PromptTemplate.hospital_id == None,  # noqa: E711
        )
        .values(is_default=False)
    )

    tpl.is_default = True
    tpl.hospital_id = None  # Defaults are platform-wide
    tpl.is_active = True
    tpl.version += 1
    await db.commit()
    await db.refresh(tpl)

    resp = PromptTemplateResponse.model_validate(tpl)
    resp.hospital_name = "Global Platform Default"
    return resp


@router.post("/{template_id}/preview", response_model=PromptTemplatePreviewResponse)
async def preview_prompt_template(
    template_id: str,
    payload: PromptTemplatePreviewRequest,
    db: AsyncSession = Depends(get_db),
    current_user: Doctor = Depends(get_current_doctor),
):
    """
    Renders a dry-run preview of the prompt template with sample patient and study context.
    Tests token replacement and reports any unfulfilled variables or safety warnings.
    """
    res = await db.execute(select(PromptTemplate).where(PromptTemplate.id == template_id))
    tpl = res.scalar_one_or_none()
    if not tpl:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Prompt template '{template_id}' not found.",
        )

    # Prepare context
    patient = payload.sample_patient or {
        "patient_name": "Eleanor Vance",
        "patient_id": "PT-10492",
        "age": 52,
        "gender": "Female",
        "blood_group": "A+",
        "allergies": ["Penicillin", "Sulfa"],
        "clinical_indication": "Persistent productive cough, night sweats, evaluate for focal consolidation",
        "clinical_symptoms": "Cough for 3 weeks, mild fever (38.1 C), left-sided pleuritic chest discomfort",
    }
    study = payload.sample_study or {
        "modality": tpl.modality,
        "anatomical_region": "Thorax / Chest (PA View)",
        "findings": "Focal airspace opacification identified in the left lower lobe. Costophrenic angles sharp. Cardiomediastinal contour within normal limits.",
        "impression": "Left lower lobe consolidation, findings consistent with community-acquired pneumonia.",
        "prescriptions_summary": "• Acetaminophen 650 mg PO Q6H PRN fever\n• Albuterol inhaler 2 puffs Q4H PRN wheezing",
    }

    full_context = {
        **patient,
        **study,
        "user_query": payload.sample_query or "What is the recommended antibiotic therapy and diagnostic follow-up?",
    }

    sys_inst, user_prompt, missing_vars, guard_warns = render_template_prompt(tpl, full_context)

    # Token estimate (~4 characters per token)
    est_tokens = round((len(sys_inst) + len(user_prompt)) / 4)

    return PromptTemplatePreviewResponse(
        template_id=tpl.id,
        modality=tpl.modality,
        rendered_system_instruction=sys_inst,
        rendered_user_prompt=user_prompt,
        missing_variables=missing_vars,
        guardrail_warnings=guard_warns,
        estimated_tokens=est_tokens,
    )
