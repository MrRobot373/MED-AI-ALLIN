"""
Prompt Template Resolution and Token Rendering Service.
Implements the multi-tenant resolution hierarchy and dynamic variable placeholder engine.
"""

import re
from typing import Dict, Any, Tuple, List, Optional
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, and_

from app.models.prompt_template import PromptTemplate
from app.services.ai_guardrails import ai_guardrails, MANDATORY_MEDICATION_CAUTION_BANNER, CRITICAL_MISSING_AGE_WARNING


def render_template_prompt(
    template: PromptTemplate,
    context: Dict[str, Any]
) -> Tuple[str, str, List[str], List[str]]:
    """
    Renders system instruction and user template by substituting Mustache-style {{variables}}.
    Returns:
        (rendered_system_instruction, rendered_user_prompt, missing_variables, guardrail_warnings)
    """
    system_instruction = template.system_instruction or ""
    clinical_rubric = template.clinical_rubric or ""
    raw_user_template = template.user_prompt_template or ""

    # Synthesize system instruction with rubric if rubric is separate
    if clinical_rubric and clinical_rubric not in system_instruction and "{{clinical_rubric}}" not in raw_user_template:
        full_system_instruction = f"{system_instruction}\n\n{clinical_rubric}"
    else:
        full_system_instruction = system_instruction

    # Format values with intelligent defaults
    patient_name = context.get("patient_name") or context.get("patientName") or "Patient"
    patient_id = context.get("patient_id") or context.get("patientId") or "PT-UNKNOWN"
    age = context.get("age")
    age_str = f"{age} yrs" if age is not None and str(age).strip() not in ("", "None", "0") else "Unrecorded / Missing"
    gender = context.get("gender") or "Not specified"
    blood_group = context.get("blood_group") or context.get("bloodGroup") or "Unknown"
    allergies = context.get("allergies")
    if isinstance(allergies, list):
        allergies_str = ", ".join(allergies) if allergies else "None documented"
    else:
        allergies_str = str(allergies) if allergies else "None documented"

    modality = context.get("modality") or template.modality or "Clinical"
    anatomical_region = context.get("anatomical_region") or context.get("anatomicalRegion") or "Evaluation Site"
    clinical_indication = context.get("clinical_indication") or context.get("clinicalIndication") or "Diagnostic clinical evaluation"
    clinical_symptoms = context.get("clinical_symptoms") or context.get("clinicalSymptoms") or context.get("patient_history") or "Under medical evaluation"
    findings = context.get("findings") or context.get("findings_text") or "No acute focal abnormalities documented."
    impression = context.get("impression") or context.get("impression_text") or "Clinical correlation recommended."
    prescriptions_summary = context.get("prescriptions_summary") or context.get("medications") or "No active prescriptions on record."
    if isinstance(prescriptions_summary, list):
        prescriptions_summary = "\n".join([f"• {m}" if isinstance(m, str) else f"• {m.get('name', 'Med')}" for m in prescriptions_summary])

    user_query = context.get("user_query") or context.get("query") or context.get("message") or "Review clinical findings and synthesize assessment."

    # Guardrail warnings
    guardrail_warnings = []
    missing_data_warnings = []
    if age is None or str(age).strip() in ("", "None", "0"):
        missing_data_warnings.append("⚠️ Missing Patient Age: Dosing must be verified by attending physician before prescribing.")
        guardrail_warnings.append("PATIENT_AGE_MISSING")

    if allergies_str == "None documented":
        missing_data_warnings.append("⚠️ Unrecorded Allergies: Confirm patient drug allergies prior to pharmacotherapy.")
        guardrail_warnings.append("ALLERGIES_UNRECORDED")

    missing_warnings_text = "\n".join(missing_data_warnings) if missing_data_warnings else "Patient core profile parameters documented."

    substitutions = {
        "patient_name": patient_name,
        "patient_id": patient_id,
        "age": age_str,
        "gender": gender,
        "blood_group": blood_group,
        "allergies": allergies_str,
        "modality": modality,
        "anatomical_region": anatomical_region,
        "clinical_indication": clinical_indication,
        "clinical_symptoms": clinical_symptoms,
        "findings": findings,
        "impression": impression,
        "prescriptions_summary": prescriptions_summary,
        "missing_data_warnings": missing_warnings_text,
        "clinical_rubric": clinical_rubric,
        "user_query": user_query,
    }

    # Identify all tokens inside {{ ... }}
    all_tokens = set(re.findall(r"\{\{\s*(\w+)\s*\}\}", raw_user_template))
    missing_variables = [token for token in all_tokens if token not in substitutions]

    rendered_user_prompt = raw_user_template
    for token, val in substitutions.items():
        pattern = re.compile(r"\{\{\s*" + re.escape(token) + r"\s*\}\}")
        rendered_user_prompt = pattern.sub(str(val), rendered_user_prompt)

    # In case there are leftover required variables in required_variables
    for req_var in (template.required_variables or []):
        if req_var not in substitutions or substitutions[req_var] in (None, "", "Unrecorded / Missing"):
            if req_var not in missing_variables:
                missing_variables.append(req_var)

    return full_system_instruction, rendered_user_prompt, missing_variables, guardrail_warnings


async def resolve_prompt_template(
    db: AsyncSession,
    modality: str,
    hospital_id: Optional[str] = None
) -> PromptTemplate:
    """
    Resolves the most specific active prompt template according to the hierarchy:
    1. Hospital-specific active override (matching hospital_id and modality)
    2. Platform global default template (hospital_id = None, is_default = True, modality = modality)
    3. Any active template matching modality
    4. Emergency in-memory fallback
    """
    # 1. Hospital-specific override
    if hospital_id:
        hosp_res = await db.execute(
            select(PromptTemplate).where(
                PromptTemplate.hospital_id == hospital_id,
                PromptTemplate.modality == modality,
                PromptTemplate.is_active == True,  # noqa: E712
            ).order_by(PromptTemplate.updated_at.desc())
        )
        hosp_template = hosp_res.scalars().first()
        if hosp_template:
            return hosp_template

    # 2. Platform global default
    default_res = await db.execute(
        select(PromptTemplate).where(
            PromptTemplate.hospital_id == None,  # noqa: E711
            PromptTemplate.modality == modality,
            PromptTemplate.is_default == True,  # noqa: E712
            PromptTemplate.is_active == True,  # noqa: E712
        )
    )
    default_template = default_res.scalars().first()
    if default_template:
        return default_template

    # 3. Any active template matching modality
    any_res = await db.execute(
        select(PromptTemplate).where(
            PromptTemplate.modality == modality,
            PromptTemplate.is_active == True,  # noqa: E712
        ).order_by(PromptTemplate.is_default.desc())
    )
    any_template = any_res.scalars().first()
    if any_template:
        return any_template

    # 4. Emergency in-memory fallback
    from app.database import DEFAULT_PROMPT_TEMPLATES
    for tpl_data in DEFAULT_PROMPT_TEMPLATES:
        if tpl_data["modality"].lower() == modality.lower():
            return PromptTemplate(
                id="emergency-fallback",
                name=tpl_data["name"],
                modality=tpl_data["modality"],
                hospital_id=None,
                system_instruction=tpl_data["system_instruction"],
                clinical_rubric=tpl_data["clinical_rubric"],
                user_prompt_template=tpl_data["user_prompt_template"],
                forbidden_terms=tpl_data["forbidden_terms"],
                required_variables=tpl_data["required_variables"],
                require_age_for_rx=tpl_data["require_age_for_rx"],
                enforce_domain_guardrail=tpl_data["enforce_domain_guardrail"],
                version=1,
                is_active=True,
                is_default=True,
                created_by="Emergency System Fallback",
            )

    # Absolute fallback to first default template
    fallback_data = DEFAULT_PROMPT_TEMPLATES[0]
    return PromptTemplate(
        id="emergency-fallback-radiology",
        name=fallback_data["name"],
        modality=fallback_data["modality"],
        hospital_id=None,
        system_instruction=fallback_data["system_instruction"],
        clinical_rubric=fallback_data["clinical_rubric"],
        user_prompt_template=fallback_data["user_prompt_template"],
        forbidden_terms=fallback_data["forbidden_terms"],
        required_variables=fallback_data["required_variables"],
        require_age_for_rx=fallback_data["require_age_for_rx"],
        enforce_domain_guardrail=fallback_data["enforce_domain_guardrail"],
        version=1,
        is_active=True,
        is_default=True,
        created_by="Emergency System Fallback",
    )
