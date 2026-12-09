"""
Prescription & Medication Safety Guardrails Service.
Clinical Decision Support (CDS) validation engine ensuring:
1. Strict decoupling from automated imaging outputs.
2. Mandatory attending clinician authorization & licensing credentials.
3. Patient drug-allergy and contraindication cross-reactivity screening.
4. Independent dosing verification disclaimer for pharmacy/administration.
"""

from typing import List, Dict, Any, Optional
import re

# Known drug allergy classes and cross-reactive medications
DRUG_ALLERGY_MAP: Dict[str, List[str]] = {
    "penicillin": [
        "amoxicillin", "amoxicillin-clavulanate", "augmentin", "ampicillin", 
        "piperacillin", "penicillin", "penicillin v", "penicillin g", 
        "oxacillin", "nafcillin"
    ],
    "cephalosporin": [
        "cefuroxime", "cephalexin", "ceftriaxone", "cefazolin", "cefdinir", "cefepime"
    ],
    "sulfa": [
        "sulfamethoxazole", "trimethoprim-sulfamethoxazole", "bactrim", "septra", 
        "sulfasalazine", "silver sulfadiazine"
    ],
    "nsaid": [
        "ibuprofen", "naproxen", "aspirin", "ketorolac", "celecoxib", "meloxicam", 
        "diclofenac", "indomethacin"
    ],
    "fluoroquinolone": [
        "ciprofloxacin", "moxifloxacin", "levofloxacin", "ofloxacin"
    ],
    "macrolide": [
        "azithromycin", "clarithromycin", "erythromycin"
    ],
    "tetracycline": [
        "doxycycline", "tetracycline", "minocycline"
    ],
}

# Cross-reactivity groups: allergy key -> list of secondary allergy classes
CROSS_REACTIVITY: Dict[str, List[str]] = {
    "penicillin": ["cephalosporin"],  # ~1-3% cross-reactivity with first-generation cephalosporins
    "aspirin": ["nsaid"],
    "nsaid": ["aspirin"],
}


def check_medication_safety(
    medications: List[Dict[str, Any]],
    patient_allergies: Optional[List[str]] = None,
    patient_age: Optional[int] = None,
    is_signed_by_physician: bool = False,
    license_number: Optional[str] = None
) -> Dict[str, Any]:
    """
    Evaluates medication order safety against patient allergies, age contraindications,
    and clinician authorization requirements.
    """
    warnings: List[str] = []
    contraindications: List[str] = []
    blocked_medications: List[str] = []
    allergy_matches: List[Dict[str, str]] = []

    normalized_allergies = [a.lower().strip() for a in (patient_allergies or []) if a.strip()]

    # Check 1: Mandatory Clinician Authorization
    if not is_signed_by_physician:
        warnings.append(
            "MANDATORY_SIGNATURE_REQUIRED: Automated imaging outputs cannot authorize prescriptions. "
            "A licensed attending physician must review and digitally sign this order."
        )
    if not license_number or license_number.strip() in ("", "UNVERIFIED"):
        warnings.append(
            "LICENSE_VERIFICATION_REQUIRED: Attending physician license/registration number must be verified."
        )

    # Check 2: Drug-Allergy Screening
    for med in medications:
        med_name = (med.get("name") or med.get("medication_name") or "").lower().strip()
        if not med_name:
            continue

        for allergy in normalized_allergies:
            # Direct name match
            if allergy in med_name or med_name in allergy:
                contraindications.append(
                    f"ALLERGY CONTRAINDICATION: Patient has documented allergy to '{allergy.upper()}'. "
                    f"Prescribed medication '{med_name.title()}' directly conflicts."
                )
                blocked_medications.append(med_name)
                allergy_matches.append({"medication": med_name, "allergy": allergy, "severity": "HIGH"})
                continue

            # Class lookup
            for allergy_class, drug_list in DRUG_ALLERGY_MAP.items():
                if allergy_class in allergy or allergy in allergy_class:
                    if any(drug in med_name for drug in drug_list):
                        contraindications.append(
                            f"ALLERGY CLASS CONFLICT: Documented allergy to '{allergy.upper()}' group. "
                            f"Prescribed medication '{med_name.title()}' is a member of this class."
                        )
                        blocked_medications.append(med_name)
                        allergy_matches.append({"medication": med_name, "allergy": allergy_class, "severity": "HIGH"})
                        break

            # Cross-reactivity check (e.g., penicillin -> cephalosporin caution)
            for primary_class, related_classes in CROSS_REACTIVITY.items():
                if primary_class in allergy:
                    for rel_class in related_classes:
                        rel_drugs = DRUG_ALLERGY_MAP.get(rel_class, [])
                        if any(drug in med_name for drug in rel_drugs):
                            warnings.append(
                                f"POTENTIAL CROSS-REACTIVITY: Patient allergic to {primary_class.title()}. "
                                f"Prescribed '{med_name.title()}' ({rel_class.title()}) has known cross-reactivity risk. "
                                f"Clinician must evaluate benefit-risk."
                            )

    # Check 3: Age-specific contraindications
    if patient_age is not None and patient_age < 18:
        for med in medications:
            med_name = (med.get("name") or "").lower()
            if any(f in med_name for f in ["ciprofloxacin", "moxifloxacin", "levofloxacin"]):
                warnings.append(
                    f"PEDIATRIC PRECAUTION: Fluoroquinolone '{med_name.title()}' prescribed for patient under 18. "
                    "Verify pediatric indications and musculoskeletal risk."
                )
            if "aspirin" in med_name:
                contraindications.append(
                    f"PEDIATRIC CONTRAINDICATION: Aspirin is contraindicated in pediatric/adolescent patients "
                    "due to risk of Reye's syndrome."
                )
                blocked_medications.append(med_name)
            if patient_age < 8 and "doxycycline" in med_name:
                warnings.append(
                    "PEDIATRIC PRECAUTION: Tetracycline/Doxycycline in child <8 years requires strict duration limit "
                    "to prevent dental discoloration."
                )

    is_safe = len(contraindications) == 0 and is_signed_by_physician

    return {
        "is_safe": is_safe,
        "requires_clinician_override": len(contraindications) > 0 or not is_signed_by_physician,
        "warnings": warnings,
        "contraindications": contraindications,
        "blocked_medications": list(set(blocked_medications)),
        "allergy_matches": allergy_matches,
        "mandatory_legal_notice": (
            "CLINICAL DECISION SUPPORT NOTICE: This medication recommendation is an assistive Clinical "
            "Decision Support (CDS) artifact. It does NOT constitute an independent prescription or medical order. "
            "Attending clinician must independently verify active patient allergies, organ function, dosage, "
            "and drug-drug interactions before administration."
        )
    }

