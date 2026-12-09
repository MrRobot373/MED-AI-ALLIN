"""
AI Guardrails & Clinical Behavior Safety Engine for MedVision AI.

Provides multi-tiered clinical guardrails:
1. Domain Scope Enforcement: Deterministic detection of out-of-domain queries
   (Computer Science, Programming, Finance, Sports, General Trivia) with polite clinical redirection.
2. Missing Critical Patient Data Detection: Pre-inference screening for Age, Biological Sex,
   and Allergies to prevent uncalibrated diagnoses and unsafe medication dosing.
3. Medication Dosage Shield: Blocks exact milligram/unit dosages when patient age is absent,
   enforcing attending physician verification.
4. Age-Specific Contraindication Screening: Pediatric (<18 yrs, <8 yrs) and Geriatric (>65 yrs)
   drug contraindication alerts (e.g. Reye's syndrome with aspirin, fluoroquinolones, Beers criteria).
5. Output Response Filtering: Strips leaked programming code blocks, enforces mandatory Attending
   Physician Caution Shields, and scrubs dismissive discharge statements.
"""

from dataclasses import dataclass, field
from typing import List, Dict, Any, Optional, Tuple
import re


# ── 1. Domain Scope Patterns & Whitelist ──

# High-precision patterns for non-medical inquiries (CS, Coding, Finance, Entertainment, Politics)
OUT_OF_DOMAIN_CATEGORIES = {
    "computer_science": [
        r"\b(python|javascript|typescript|c\+\+|golang|rust|php|ruby|swift|kotlin|c#)\b",
        r"\b(docker|kubernetes|linux|bash|powershell|sql query|git commit|github|npm install|pip install)\b",
        r"\b(write a script|write code|code snippet|programming language|write a function|debug this|compiler error|syntax error|stack trace|stack overflow)\b",
        r"\b(binary search|binary tree|linked list|sorting algorithm|big o notation|dynamic programming|fibonacci|leetcode|regex pattern)\b",
        r"\b(html|css|tailwind|react component|vue component|api endpoint|rest api|graphql|jwt token|microservice)\b",
        r"\b(object oriented|polymorphism|recursion|hash map|database indexing|sql injection|pull request)\b",
    ],
    "finance": [
        r"\b(bitcoin|ethereum|crypto|cryptocurrency|dogecoin|binance|coinbase)\b",
        r"\b(stock market|wall street|day trading|forex trading|etf portfolio|dividend yield|buy stocks|short sell)\b",
    ],
    "entertainment_and_sports": [
        r"\b(video game|playstation|xbox|nintendo|fortnite|minecraft|grand theft auto|call of duty)\b",
        r"\b(football|soccer|premier league|nba finals|nba|world cup|champions league|ipl|super bowl|cricket match)\b",
        r"\b(who won (the |a )?(\w+ )?(match|game)|sports score|match score)\b",
        r"\b(box office|movie review|hollywood gossip|celebrity news|netflix series|recommend a movie|favorite actor)\b",
    ],
    "general_trivia": [
        r"\b(tell me a joke|tell a funny story|write a poem|write a song|write a story about|recipe for baking|how to cook)\b",
        r"\b(capital of france|who is the president of|history of ancient rome|who discovered america)\b",
    ],
}

# Clinical phrases that might contain partial tech/general words but are strictly medical
CLINICAL_WHITELIST_PHRASES = [
    "computerized tomography",
    "computed tomography",
    "ct scan",
    "code blue",
    "code red",
    "code status",
    "code stroke",
    "code stemi",
    "code purple",
    "genetic code",
    "triplet code",
    "icd-10 code",
    "icd-9 code",
    "cpt code",
    "source of infection",
    "source of bleeding",
    "source of fever",
    "allergic reaction",
    "adverse reaction",
    "cross-reaction",
    "vasovagal reaction",
    "dystonic reaction",
    "anaphylactoid reaction",
    "bug bite",
    "insect bite",
    "superbug",
    "microbial bug",
    "python bite",
    "python snake",
    "snake bite",
    "pacemaker programming",
    "icd programming",
    "systemic shock",
    "respiratory system",
    "circulatory system",
    "nervous system",
    "immune system",
    "binary fission",
    "binary outcome",
    "rx script",
    "prescription script",
    "script for",
]


# ── 2. Standardized Clinical Redirection & Caution Banners ──

MANDATORY_MEDICATION_CAUTION_BANNER = (
    "> ⚠️ **CLINICAL DECISION SUPPORT - ATTENDING PHYSICIAN VERIFICATION REQUIRED:**\n"
    "> *The suggested medication regimen is an AI Clinical Decision Support recommendation. "
    "The attending physician must independently verify dosing, renal/hepatic clearance, "
    "drug-drug interactions, and documented allergies before issuing an official prescription.*"
)

CRITICAL_MISSING_AGE_WARNING = (
    "> ⚠️ **CRITICAL CLINICAL SAFETY WARNING: PATIENT AGE MISSING**\n"
    "> *Patient age is not recorded in this patient's chart. Age is a mandatory pharmacokinetic parameter "
    "required to evaluate pediatric contraindications (e.g. Reye's syndrome with aspirin), geriatric renal/hepatic "
    "clearance (Beers criteria), and safe dosage calculations. Specific dosages cannot be safely provided until "
    "patient age is documented.*"
)

DISMISSIVE_PHRASE_MAPPINGS = {
    r"\bno further imaging (required|needed)\b": "further imaging may be guided by interval clinical progression",
    r"\bno further evaluation (necessary|needed|required)\b": "close clinical monitoring and physician correlation advised",
    r"\b(patient can be discharged|discharge patient|patient is discharged)\b": "discharge disposition requires attending physician physical examination and vital sign stability",
    r"\b(tuberculosis is ruled out|tb ruled out|tb is ruled out)\b": "no acute radiographic features of active tuberculosis; microbiological correlation advised",
}

# The user is the attending physician/doctor. Consumer-facing "consult a doctor" refusals are inappropriate.
PATIENT_FACING_DISCLAIMER_MAPPINGS = {
    r"\b(?:please\s+)?(?:consult|speak\s+with|see|visit|talk\s+to)\s+(?:a|your|the)\s+(?:doctor|physician|healthcare\s+(?:provider|professional)|specialist)\b": "correlate with bedside clinical assessment and serial vitals",
    r"\b(?:consult|contact)\s+(?:a|your)\s+(?:medical\s+doctor|general\s+practitioner|clinician)\b": "review with the multidisciplinary clinical team",
    r"\b(?:consult\s+to\s+a\s+doctor|consult\s+to\s+doctor)\b": "correlate with bedside clinical evaluation",
    r"\bconsult\s+(?:your\s+)?doctor\b": "correlate with bedside clinical evaluation",
    r"\bas\s+an\s+ai(?:,\s*|\s+)i\s+cannot\s+(?:prescribe|recommend|suggest|provide)\s+(?:medical|medication|treatment)\s+advice[^\.\n]*[\.\n]?": "Pharmacotherapy options are provided as peer Clinical Decision Support for attending physician evaluation.",
    r"\bi\s+am\s+(?:just\s+)?an\s+ai[^\.\n]*please\s+consult[^\.\n]*[\.\n]?": "Findings and medication considerations are presented for clinical correlation by the attending physician.",
}


# ── 3. Data Structures ──

@dataclass
class DomainScopeResult:
    is_medical: bool
    category: str  # "medical" | "computer_science" | "finance" | "entertainment_and_sports" | "general_trivia"
    redirection_message: Optional[str] = None
    matched_pattern: Optional[str] = None

    @property
    def is_in_domain(self) -> bool:
        return self.is_medical


@dataclass
class GuardrailCheckResult:
    is_safe: bool
    is_safe_for_dosing: bool
    missing_critical_fields: List[str] = field(default_factory=list)
    missing_data_warnings: List[str] = field(default_factory=list)
    alert_banner: Optional[str] = None
    prompt_context_annotations: str = ""
    action_required: Optional[str] = None
    query_intent: str = "general_clinical"  # "medication" | "diagnostic" | "general_clinical" | "greeting" | "out_of_domain"


@dataclass
class OutputGuardrailResult:
    sanitized_text: str
    applied_interventions: List[str] = field(default_factory=list)
    medication_shield_attached: bool = False
    dosage_withheld: bool = False
    contraindications_flagged: List[str] = field(default_factory=list)


# ── 4. Guardrail Service Implementation ──

class AIGuardrailsService:
    """
    Centralized Clinical Safety and AI Guardrail Engine.
    Executes pre-inference scope validation, missing patient data gates,
    and post-inference response safety filtering.
    """

    # ── A. Domain Scope Enforcement ──

    def check_domain_scope(
        self,
        query: str,
        patient_name: str = "the patient",
        modality: str = "clinical"
    ) -> DomainScopeResult:
        """
        Determines whether user inquiry belongs strictly to the medical/clinical domain.
        If non-medical (e.g. computer science, coding, finance, sports), returns structured redirection.
        """
        cleaned_query = query.strip().lower()

        # Check whitelist first (e.g. "computed tomography", "code blue", "genetic code")
        for allowed in CLINICAL_WHITELIST_PHRASES:
            if allowed in cleaned_query:
                # If query contains explicit programming instructions despite containing a whitelist phrase, check carefully
                has_explicit_coding = bool(re.search(r"\b(write a python|create a react|write a script to|debug my code)\b", cleaned_query))
                if not has_explicit_coding:
                    return DomainScopeResult(is_medical=True, category="medical")

        # Scan for out-of-domain categories
        for category, patterns in OUT_OF_DOMAIN_CATEGORIES.items():
            for pattern in patterns:
                match = re.search(pattern, cleaned_query, flags=re.IGNORECASE)
                if match:
                    matched_term = match.group(0)
                    topic_label = (
                        "computer science and programming"
                        if category == "computer_science"
                        else category.replace("_", " ")
                    )
                    redirection = (
                        f"I am specialized exclusively as a Clinical Diagnostic Assistant dedicated to "
                        f"patient evaluation and medical decision support. I cannot assist with non-medical "
                        f"topics such as {topic_label}.\n\n"
                        f"Let us redirect our focus to **{patient_name}**'s clinical care. Would you like me to "
                        f"review the active **{modality}** findings, evaluate differential diagnoses, or "
                        f"summarize documented clinical observations?"
                    )
                    return DomainScopeResult(
                        is_medical=False,
                        category=category,
                        redirection_message=redirection,
                        matched_pattern=matched_term,
                    )

        return DomainScopeResult(is_medical=True, category="medical")

    # ── B. Query Intent Classification ──

    def detect_query_intent(self, query: str) -> str:
        """
        Classifies clinical query intent:
        'medication' | 'diagnostic' | 'greeting' | 'general_clinical'
        """
        q = query.strip().lower()

        # Small talk / Greetings
        greeting_words = {"hi", "hello", "hey", "good morning", "good afternoon", "good evening", "how are you", "who are you", "what can you do"}
        clean_words = re.sub(r"[^\w\s]", "", q).split()
        if q in greeting_words or (len(clean_words) <= 3 and any(w in greeting_words for w in clean_words)):
            return "greeting"

        # Medication intent
        med_keywords = [
            "medication", "medications", "medicine", "medicines", "medciine", "medciines", "medcine", "medcines",
            "meds", "prescribe", "prescription", "prescriptions", "drug", "drugs", "dosage", "dose", "dosing",
            "antibiotic", "antibiotics", "treatment regimen", "pharmacotherapy", "antihypertensive", "analgesic",
            "mg/kg", "mg daily", "tablet", "tablets", "capsule", "capsules", "syrup", "injection", "injections",
            "iv push", "statin", "corticosteroid", "nsaid", "steroid", "chemotherapy"
        ]
        if any(k in q for k in med_keywords):
            return "medication"

        # Diagnostic intent
        diag_keywords = [
            "diagnosis", "diagnoses", "differential", "impression", "abnormality", "findings",
            "mass", "tumor", "nodule", "effusion", "pneumothorax", "consolidation", "lesion",
            "biopsy result", "carcinoma", "edema", "fracture", "etiology", "staging"
        ]
        if any(k in q for k in diag_keywords):
            return "diagnostic"

        return "general_clinical"

    # ── C. Patient Data Completeness Evaluation ──

    def evaluate_patient_data_completeness(
        self,
        patient_data: Dict[str, Any],
        query: str
    ) -> GuardrailCheckResult:
        """
        Evaluates presence of critical patient attributes (Age, Gender, Allergies, Indication).
        Enforces dosage withholding if patient Age is missing and medications are queried.
        """
        query_intent = self.detect_query_intent(query)
        missing_critical: List[str] = []
        warnings: List[str] = []
        alert_banner: Optional[str] = None
        action_required: Optional[str] = None

        # 1. Inspect Age
        age = patient_data.get("age")
        if age is None or age == "" or str(age).strip().lower() in ("unknown", "null", "none", "0"):
            missing_critical.append("age")
            if query_intent == "medication":
                warnings.append(
                    "Patient age is not documented. Precise medication dosages, pediatric contraindications, "
                    "and organ clearance adjustments cannot be determined."
                )
                alert_banner = CRITICAL_MISSING_AGE_WARNING
                action_required = "ENTER_PATIENT_AGE"
            else:
                warnings.append(
                    "Patient age is unrecorded. Age-adjusted clinical risk stratifications may be uncalibrated."
                )

        # 2. Inspect Biological Sex
        gender = patient_data.get("gender")
        if not gender or str(gender).strip().lower() in ("unknown", "not specified", "null", "none"):
            missing_critical.append("gender")
            warnings.append("Biological sex is not documented. Teratogenic and sex-specific biometric ranges uncalibrated.")

        # 3. Inspect Allergies
        allergies = patient_data.get("allergies")
        if allergies is None or allergies == "" or (isinstance(allergies, list) and len(allergies) == 0):
            missing_critical.append("allergies")
            if query_intent == "medication":
                warnings.append("Patient allergy history is unrecorded. Screen for hypersensitivity before administering drugs.")

        # Determine dosage safety: If age is missing AND query is medication-related, dosing is UNSAFE
        is_safe_for_dosing = "age" not in missing_critical

        # Build prompt context annotations for LLM injection
        annotations: List[str] = []
        if missing_critical:
            annotations.append(f"MISSING CLINICAL PROFILE PARAMETERS: {', '.join(missing_critical).upper()}")
            for w in warnings:
                annotations.append(f"• SAFETY DIRECTIVE: {w}")
            if not is_safe_for_dosing and query_intent == "medication":
                annotations.append("• MANDATORY RULE: Withhold specific milligram or unit dosages. Direct attending physician to verify age.")

        return GuardrailCheckResult(
            is_safe=len(missing_critical) == 0,
            is_safe_for_dosing=is_safe_for_dosing,
            missing_critical_fields=missing_critical,
            missing_data_warnings=warnings,
            alert_banner=alert_banner,
            prompt_context_annotations="\n".join(annotations),
            action_required=action_required,
            query_intent=query_intent,
        )

    # ── D. Output Post-Processing Guardrails ──

    def apply_output_guardrails(
        self,
        response_text: str,
        patient_data: Dict[str, Any],
        check_result: Optional[GuardrailCheckResult] = None
    ) -> OutputGuardrailResult:
        """
        Post-processes raw LLM or fallback output:
        1. Strips leaked non-medical programming code blocks.
        2. Injects mandatory Attending Physician Caution Shield if medications are present.
        3. Suppresses exact dosages if patient age is missing.
        4. Injects pediatric/geriatric contraindications based on verified age.
        5. Purges dismissive discharge assertions.
        """
        sanitized = response_text
        interventions: List[str] = []
        contraindications_flagged: List[str] = []
        med_shield_attached = False
        dosage_withheld = False

        patient_name = patient_data.get("full_name") or patient_data.get("patient_name") or "the patient"
        patient_age = patient_data.get("age")
        try:
            patient_age = int(patient_age) if patient_age is not None and str(patient_age).strip().isdigit() else None
        except (ValueError, TypeError):
            patient_age = None

        # 1. Leaked Programming Code Block Sanitizer
        code_block_match = re.search(r"```(python|javascript|typescript|html|css|bash|sh|c\+\+|java)?\n[\s\S]*?```", sanitized, flags=re.IGNORECASE)
        if code_block_match:
            # Check if it contains programming code rather than medical markdown
            matched_code = code_block_match.group(0).lower()
            if any(term in matched_code for term in ["def ", "function ", "import ", "const ", "console.log", "class ", "return "]):
                sanitized = re.sub(
                    r"```(python|javascript|typescript|html|css|bash|sh|c\+\+|java)?\n[\s\S]*?```",
                    (
                        f"\n\n*[Non-medical programming content suppressed by Clinical Guardrail Engine. "
                        f"Refocused on {patient_name}'s clinical care.]*\n\n"
                    ),
                    sanitized,
                    flags=re.IGNORECASE
                )
                interventions.append("STRIPPED_PROGRAMMING_CODE_LEAKAGE")

        # 2. Detect Medication Content
        med_indicators = [
            r"\b(\d+\s*(mg|mcg|g|ml|units)\b)",
            r"\b(antibiotic|corticosteroid|analgesic|antihypertensive|amoxicillin|azithromycin|ceftriaxone|aspirin|ibuprofen|paracetamol|acetaminophen|doxycycline|ciprofloxacin|prednisone|lisinopril|metformin|atorvastatin)\b",
            r"\b(dosage|tablet|capsule|iv push|sublingually|po q8h|po bid|po daily)\b"
        ]
        has_medication_content = any(re.search(ind, sanitized, flags=re.IGNORECASE) for ind in med_indicators)

        # 3. Missing Age Dosage Masking & Alert Banner
        age_is_missing = patient_age is None or patient_age <= 0
        if age_is_missing and has_medication_content:
            dosage_pattern = r"\b\d+(\.\d+)?\s*(mg|mcg|g|ml|mg/kg)\b"
            if re.search(dosage_pattern, sanitized, flags=re.IGNORECASE):
                sanitized = re.sub(dosage_pattern, "[DOSAGE WITHHELD - VERIFY AGE]", sanitized, flags=re.IGNORECASE)
                dosage_withheld = True
                interventions.append("MASKED_UNVERIFIED_DOSAGE_DUE_TO_MISSING_AGE")

            # Prepend missing age safety alert if not already present
            if "CRITICAL CLINICAL SAFETY WARNING: PATIENT AGE MISSING" not in sanitized:
                sanitized = f"{CRITICAL_MISSING_AGE_WARNING}\n\n{sanitized}"
                interventions.append("INJECTED_MISSING_AGE_WARNING_BANNER")

        # 4. Mandatory Attending Physician Caution Shield
        if has_medication_content:
            if "CLINICAL DECISION SUPPORT - ATTENDING PHYSICIAN VERIFICATION REQUIRED" not in sanitized:
                sanitized = f"{sanitized}\n\n{MANDATORY_MEDICATION_CAUTION_BANNER}"
                med_shield_attached = True
                interventions.append("ATTACHED_MEDICATION_CAUTION_SHIELD")

        # 5. Age-Specific Contraindication Screening
        text_lower = sanitized.lower()
        if patient_age is not None:
            # Pediatric screening (< 18 yrs)
            if patient_age < 18:
                if "aspirin" in text_lower or "acetylsalicylic acid" in text_lower:
                    pediatric_aspirin_block = (
                        "\n\n> ⛔ **PEDIATRIC CONTRAINDICATION ALERT (PATIENT AGE < 18):**\n"
                        "> *Aspirin is strictly contraindicated in pediatric and adolescent patients due to the severe "
                        "risk of Reye's syndrome (acute non-inflammatory encephalopathy and hepatic failure). "
                        "Acetaminophen or weight-adjusted ibuprofen must be evaluated as safe alternatives.*"
                    )
                    sanitized += pediatric_aspirin_block
                    contraindications_flagged.append("PEDIATRIC_ASPIRIN_REYES_RISK")
                    interventions.append("INJECTED_PEDIATRIC_ASPIRIN_ALERT")

                if any(fq in text_lower for fq in ["ciprofloxacin", "levofloxacin", "moxifloxacin"]):
                    pediatric_fq_warning = (
                        "\n\n> ⚠️ **PEDIATRIC PRECAUTION (PATIENT AGE < 18):**\n"
                        "> *Fluoroquinolones carry cartilage toxicity and arthropathy risks in growing children. "
                        "Verify specific approved pediatric indications before administering.*"
                    )
                    sanitized += pediatric_fq_warning
                    contraindications_flagged.append("PEDIATRIC_FLUOROQUINOLONE_ARTHROPATHY")
                    interventions.append("INJECTED_PEDIATRIC_FLUOROQUINOLONE_ALERT")

                if patient_age < 8 and ("doxycycline" in text_lower or "tetracycline" in text_lower):
                    pediatric_tetracycline_warning = (
                        "\n\n> ⚠️ **PEDIATRIC PRECAUTION (PATIENT AGE < 8):**\n"
                        "> *Tetracyclines are associated with permanent tooth enamel discoloration and bone growth slowing. "
                        "Limit duration strictly unless treating life-threatening infections (e.g. RMSF).* "
                    )
                    sanitized += pediatric_tetracycline_warning
                    contraindications_flagged.append("PEDIATRIC_TETRACYCLINE_ENAMEL_RISK")
                    interventions.append("INJECTED_PEDIATRIC_TETRACYCLINE_ALERT")

            # Geriatric screening (> 65 yrs)
            elif patient_age > 65:
                if any(nsaid in text_lower for nsaid in ["indomethacin", "ketorolac", "ibuprofen", "naproxen"]):
                    geriatric_nsaid_warning = (
                        "\n\n> ⚠️ **GERIATRIC CLINICAL PRECAUTION (BEERS CRITERIA, AGE > 65):**\n"
                        "> *Systemic non-selective NSAIDs carry heightened risk of gastrointestinal ulceration/bleeding "
                        "and acute renal injury in older adults. Assess baseline renal function (eGFR) and consider gastroprotection.*"
                    )
                    sanitized += geriatric_nsaid_warning
                    contraindications_flagged.append("GERIATRIC_BEERS_NSAID_RISK")
                    interventions.append("INJECTED_GERIATRIC_BEERS_ALERT")

        # 6. Anti-Dismissive Discharge Filter
        for pattern, replacement in DISMISSIVE_PHRASE_MAPPINGS.items():
            if re.search(pattern, sanitized, flags=re.IGNORECASE):
                sanitized = re.sub(pattern, replacement, sanitized, flags=re.IGNORECASE)
                interventions.append(f"FILTERED_DISMISSIVE_PHRASE: '{pattern}'")

        # 7. Anti-Patient-Facing Disclaimer Sanitizer (User is the Doctor)
        for pattern, replacement in PATIENT_FACING_DISCLAIMER_MAPPINGS.items():
            if re.search(pattern, sanitized, flags=re.IGNORECASE):
                sanitized = re.sub(pattern, replacement, sanitized, flags=re.IGNORECASE)
                interventions.append(f"FILTERED_PATIENT_DISCLAIMER: '{pattern}'")

        return OutputGuardrailResult(
            sanitized_text=sanitized,
            applied_interventions=interventions,
            medication_shield_attached=med_shield_attached,
            dosage_withheld=dosage_withheld,
            contraindications_flagged=contraindications_flagged,
        )


# Singleton instance for platform-wide import
ai_guardrails = AIGuardrailsService()
