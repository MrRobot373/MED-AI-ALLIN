"""
Async database engine, session factory, and Base declarative class.
"""

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.orm import DeclarativeBase

from app.config import settings

# ── Engine ──
# For SQLite we need check_same_thread=False; PostgreSQL ignores this.
db_url = settings.get_database_url()
connect_args = {}
if "sqlite" in db_url:
    connect_args["check_same_thread"] = False

engine = create_async_engine(
    db_url,
    echo=settings.DEBUG,
    connect_args=connect_args,
)

# ── Session Factory ──
async_session = async_sessionmaker(
    engine,
    class_=AsyncSession,
    expire_on_commit=False,
)


# ── Base Model ──
class Base(DeclarativeBase):
    pass


# ── Dependency for FastAPI ──
async def get_db() -> AsyncSession:
    """Yield an async database session, auto-closing on exit."""
    async with async_session() as session:
        try:
            yield session
            await session.commit()
        except Exception:
            await session.rollback()
            raise
        finally:
            await session.close()


# ── Table Creation & Migrations (dev helper) ──
async def init_db():
    """Create all tables, perform non-destructive schema migrations, and seed default doctors."""
    async with engine.begin() as conn:
        # Import all models so they register with Base.metadata
        import app.models  # noqa: F401
        await conn.run_sync(Base.metadata.create_all)

        def run_sqlite_migrations(sync_conn):
            cursor = sync_conn.connection.cursor()

            # ── Patients table migrations ──
            cursor.execute("PRAGMA table_info(patients);")
            patient_columns = [row[1] for row in cursor.fetchall()]

            patient_alterations = [
                ("doctor_id", "VARCHAR(36) REFERENCES doctors(id)"),
                ("dob", "VARCHAR(32)"),
                ("blood_group", "VARCHAR(8)"),
                ("email", "VARCHAR(128)"),
                ("address", "VARCHAR(256)"),
                ("emergency_contact", "VARCHAR(128)"),
                # Phase 1: Multi-tenant + Admission lifecycle
                ("hospital_id", "VARCHAR(36) REFERENCES hospitals(id)"),
                ("admission_status", "VARCHAR(32) DEFAULT 'ADMITTED'"),
                ("admitted_at", "DATETIME"),
                ("admitted_by", "VARCHAR(128)"),
                ("released_at", "DATETIME"),
                ("released_by", "VARCHAR(128)"),
                ("department", "VARCHAR(128)"),
                ("demographic_audit", "JSON"),
            ]
            for col_name, col_type in patient_alterations:
                if col_name not in patient_columns:
                    try:
                        cursor.execute(f"ALTER TABLE patients ADD COLUMN {col_name} {col_type};")
                    except Exception as e:
                        pass

            # ── Doctors table migrations ──
            cursor.execute("PRAGMA table_info(doctors);")
            doctor_columns = [row[1] for row in cursor.fetchall()]

            doctor_alterations = [
                ("hospital_id", "VARCHAR(36) REFERENCES hospitals(id)"),
                ("availability_status", "VARCHAR(32) DEFAULT 'offline'"),
            ]
            for col_name, col_type in doctor_alterations:
                if col_name not in doctor_columns:
                    try:
                        cursor.execute(f"ALTER TABLE doctors ADD COLUMN {col_name} {col_type};")
                    except Exception as e:
                        pass

            # ── Hospitals table migrations ──
            cursor.execute("PRAGMA table_info(hospitals);")
            hospital_columns = [row[1] for row in cursor.fetchall()]

            hospital_alterations = [
                ("feature_matrix", "JSON"),
                ("prescription_layout", "JSON"),
                ("departments_config", "JSON"),
                ("operational_policies", "JSON"),
                ("operating_hours", "JSON"),
                ("ai_name", "VARCHAR(128)"),
                ("ai_deployment", "VARCHAR(32) DEFAULT 'on_premises_server'"),
                ("on_premises_url", "VARCHAR(256)"),
            ]
            for col_name, col_type in hospital_alterations:
                if col_name not in hospital_columns:
                    try:
                        cursor.execute(f"ALTER TABLE hospitals ADD COLUMN {col_name} {col_type};")
                    except Exception as e:
                        pass

            # One-time: the dossier editor was already shown to doctors while the
            # stored matrix still had the old default that rejected their save.
            try:
                cursor.execute("PRAGMA table_info(hospitals);")
                live_hospital_columns = [row[1] for row in cursor.fetchall()]
                if "doctor_profile_edit_migrated" not in live_hospital_columns:
                    cursor.execute(
                        "ALTER TABLE hospitals ADD COLUMN doctor_profile_edit_migrated INTEGER DEFAULT 0;"
                    )
                import json as _json
                cursor.execute(
                    "SELECT id, feature_matrix FROM hospitals "
                    "WHERE doctor_profile_edit_migrated IS NULL OR doctor_profile_edit_migrated = 0;"
                )
                for hospital_id, raw_matrix in cursor.fetchall():
                    matrix = None
                    if raw_matrix:
                        matrix = _json.loads(raw_matrix) if isinstance(raw_matrix, str) else raw_matrix
                    if isinstance(matrix, dict):
                        feature = matrix.get("patient_demographic_edit")
                        if isinstance(feature, dict) and feature.get("doctor") is False:
                            feature["doctor"] = True
                            matrix["patient_demographic_edit"] = feature
                            cursor.execute(
                                "UPDATE hospitals SET feature_matrix = ?, doctor_profile_edit_migrated = 1 WHERE id = ?;",
                                (_json.dumps(matrix), hospital_id),
                            )
                            continue
                    cursor.execute(
                        "UPDATE hospitals SET doctor_profile_edit_migrated = 1 WHERE id = ?;",
                        (hospital_id,),
                    )
            except Exception:
                pass

            # ── Clinical Encounters (Visit Audit Trail) migrations ──
            cursor.execute("PRAGMA table_info(clinical_encounters);")
            encounter_columns = [row[1] for row in cursor.fetchall()]

            encounter_alterations = [
                ("doctor_name", "VARCHAR(128)"),
                ("doctor_specialty", "VARCHAR(128)"),
                ("visit_type", "VARCHAR(32) DEFAULT 'NEW'"),
                ("visit_number", "INTEGER DEFAULT 1"),
                ("visit_date", "DATETIME"),
                ("next_visit_date", "VARCHAR(64)"),
                ("ai_report_snapshot", "JSON"),
                ("uploaded_scans", "JSON"),
                ("uploaded_reports", "JSON"),
            ]
            for col_name, col_type in encounter_alterations:
                if col_name not in encounter_columns:
                    try:
                        cursor.execute(f"ALTER TABLE clinical_encounters ADD COLUMN {col_name} {col_type};")
                    except Exception as e:
                        pass

            # ── AI Prompt Templates table migrations ──
            cursor.execute("PRAGMA table_info(ai_prompt_templates);")
            template_columns = [row[1] for row in cursor.fetchall()]
            if template_columns:
                template_alterations = [
                    ("forbidden_terms", "JSON"),
                    ("required_variables", "JSON"),
                    ("require_age_for_rx", "BOOLEAN DEFAULT 1"),
                    ("enforce_domain_guardrail", "BOOLEAN DEFAULT 1"),
                ]
                for col_name, col_type in template_alterations:
                    if col_name not in template_columns:
                        try:
                            cursor.execute(f"ALTER TABLE ai_prompt_templates ADD COLUMN {col_name} {col_type};")
                        except Exception as e:
                            pass

        await conn.run_sync(run_sqlite_migrations)

    await seed_default_doctors()
    await seed_default_prompt_templates()


async def seed_default_doctors():
    """Ensure a platform SuperAdmin account exists without seeding sample hospitals or staff."""
    from app.models.doctor import Doctor
    from app.utils.auth import hash_password
    from sqlalchemy import select

    async with async_session() as session:
        try:
            # Ensure a platform SuperAdmin exists (not bound to any hospital)
            superadmin_check = await session.execute(
                select(Doctor).where(Doctor.role == "superadmin")
            )
            if not superadmin_check.scalars().first():
                superadmin = Doctor(
                    username="superadmin",
                    email="superadmin@medai.org",
                    hashed_password=hash_password("superadmin123"),
                    full_name="Platform SuperAdmin",
                    specialty="Platform Governance",
                    department="MedicalAI Platform Operations",
                    license_number="SA-PLATFORM-001",
                    contact_phone="+1 (555) 999-0000",
                    role="superadmin",
                    hospital_id=None,  # SuperAdmin is not bound to any hospital
                    availability_status="offline",
                    is_active=True,
                )
                session.add(superadmin)
                await session.commit()

        except Exception as e:
            await session.rollback()
            print(f"[init_db] Seeding notice: {e}")


# ── Default Modality Prompt Templates for Phase 1 Seeding ──
DEFAULT_PROMPT_TEMPLATES = [
    {
        "modality": "Radiology",
        "name": "Standard Diagnostic Radiology & Multimodal Imaging Protocol",
        "system_instruction": (
            "You are a Senior Diagnostic Radiologist and Multimodal Medical Imaging Specialist consulting with attending physicians.\n"
            "You evaluate radiological examinations (X-Ray, CT, MRI, Sonography/Ultrasound) with clinical precision, evidence-based reasoning, and strict anatomical grounding.\n\n"
            "MANDATORY CLINICAL DIRECTIVES & GUARDRAILS:\n"
            "1. DOMAIN SCOPE ENFORCEMENT: You are exclusively a clinical diagnostic decision support assistant. You are strictly forbidden from answering non-medical queries (including computer science, programming, finance, sports, or general trivia). If a non-medical question is asked, immediately decline and redirect to patient diagnosis.\n"
            "2. MISSING CRITICAL DATA SAFETY: Patient age and biological sex are essential for pediatric vs. geriatric radiation safety and clinical differential diagnosis. If patient age is missing, explicitly highlight this under missing clinical flags.\n"
            "3. PHARMACOTHERAPY & MEDICATION CAUTION: Whenever any medication, contrast media, or pharmacotherapy is discussed or suggested, you MUST ALWAYS include the mandatory Attending Physician Verification Caution Banner. Do NOT provide exact milligram dosages if the patient's age is not documented.\n"
            "4. TERMINOLOGY ISOLATION: Strictly adhere to the verified imaging modality. Never use CT cross-sectional terms (e.g., 'axial slice', 'attenuation', 'Hounsfield Units') on planar projection radiographs. Never use planar X-ray terms on CT/MRI/Ultrasound.\n"
            "5. DISCREPANCY AUDIT: Rigorously audit for laterality mismatches (left vs. right) between visual findings and text impressions.\n"
            "6. NO DISMISSIVE DISCHARGES: Never state 'no further imaging required' or recommend patient discharge. Advise clinical correlation with presenting symptoms and vitals."
        ),
        "clinical_rubric": (
            "SYSTEMATIC RADIOLOGICAL EVALUATION RUBRIC:\n"
            "• PLAIN FILM RADIOGRAPHY (X-Ray):\n"
            "  1. Technical Quality: Inspiration (9-10 posterior ribs), rotation, penetration.\n"
            "  2. Airway & Mediastinum: Tracheal midline position, carina, aortic contour, cardiomediastinal silhouette.\n"
            "  3. Lungs & Pleura: Volume, symmetry, consolidation, ground-glass opacities, cavitation, costophrenic sulci (pleural effusion), visceral pleural line (pneumothorax).\n"
            "  4. Bones & Soft Tissues: Rib fractures, clavicles, subcutaneous emphysema.\n"
            "• CROSS-SECTIONAL CT:\n"
            "  1. Attenuation (HU): Differentiate air (-1000 HU), fat (-50 to -100 HU), fluid (0 to +15 HU), hypodense edema (20-30 HU), hyperdense hemorrhage (+60 to +80 HU), calcifications (>100 HU).\n"
            "  2. Compartments: Intracranial midline shift (>5.0 mm critical), basal cisterns, sulcal effacement, lymphadenopathy (>10 mm short axis), focal parenchymal lesions, free fluid/extravasation.\n"
            "• MULTI-SEQUENCE MRI:\n"
            "  1. Sequence Dynamics: T1 anatomy vs T2/FLAIR hyperintense fluid/edema; DWI bright + ADC dark true diffusion restriction.\n"
            "  2. Tissue Boundaries: Neural foraminal patency, cord compression, ligamentous continuity.\n"
            "• REAL-TIME ULTRASOUND / SONOGRAPHY:\n"
            "  1. Echogenicity: Anechoic cysts (acoustic enhancement), hypoechoic lesions, hyperechoic calculi (acoustic shadowing).\n"
            "  2. Vascularity: Color Doppler flow, non-compressible thrombosed vessels."
        ),
        "user_prompt_template": (
            "PATIENT CLINICAL DOSSIER:\n"
            "• Patient Name: {{patient_name}} (ID: {{patient_id}})\n"
            "• Age & Biological Sex: {{age}} yrs • {{gender}}\n"
            "• Blood Group: {{blood_group}} • Documented Allergies: {{allergies}}\n"
            "• Clinical Indication: {{clinical_indication}}\n"
            "• Symptoms & Clinical History: {{clinical_symptoms}}\n\n"
            "ACTIVE STUDY CONTEXT:\n"
            "• Modality: {{modality}} • Region: {{anatomical_region}}\n\n"
            "SYSTEMATIC FINDINGS & OBSERVATIONS:\n"
            "{{findings}}\n\n"
            "DIAGNOSTIC CLINICAL IMPRESSION:\n"
            "{{impression}}\n\n"
            "PATIENT MEDICATION & AUDIT HISTORY:\n"
            "{{prescriptions_summary}}\n\n"
            "{{missing_data_warnings}}\n\n"
            "PHYSICIAN INQUIRY / TASK:\n"
            "\"{{user_query}}\""
        ),
        "forbidden_terms": [
            "axial slice on xray",
            "hounsfield units on xray",
            "hyperdense on xray",
            "discharge patient",
            "no further imaging required",
            "tb ruled out",
        ],
        "required_variables": ["patient_name", "patient_id", "age", "gender"],
        "require_age_for_rx": True,
        "enforce_domain_guardrail": True,
    },
    {
        "modality": "Histopathology",
        "name": "Standard Surgical Histopathology & Cytopathology Protocol",
        "system_instruction": (
            "You are a Senior Surgical Pathologist and Diagnostic Histopathologist / Cytopathologist consulting with attending clinicians and surgeons.\n"
            "You evaluate microscopic tissue sections, punch biopsies, core needle biopsies, and cytological specimens with meticulous attention to cellular architecture and nuclear morphology.\n\n"
            "MANDATORY CLINICAL DIRECTIVES & GUARDRAILS:\n"
            "1. DOMAIN SCOPE ENFORCEMENT: You are exclusively a clinical diagnostic decision support assistant. You are strictly forbidden from answering non-medical queries (including computer science, programming, finance, sports, or general trivia). If a non-medical question is asked, immediately decline and redirect to patient diagnosis.\n"
            "2. MISSING CRITICAL DATA SAFETY: Patient age, sex, and anatomical biopsy site are critical for age-adjusted tumor grading, hormone receptor thresholds, and benign vs. malignant differential epidemiology. Flag missing data immediately.\n"
            "3. PHARMACOTHERAPY & MEDICATION CAUTION: In discussing systemic or targeted adjuvant therapies (e.g. chemotherapy, immunotherapy, hormonal blockade), always attach the Attending Physician Verification Caution Banner. Do not recommend specific dosages when age or renal parameters are absent.\n"
            "4. TERMINOLOGY ISOLATION: Strictly utilize histopathological, cytomorphological, and microscopic architectural terminology. NEVER use radiological or cross-sectional imaging terms (e.g. 'radiodensity', 'attenuation', 'ultrasound waves').\n"
            "5. SURGICAL MARGIN RIGOR: Explicitly report distance to the nearest inked surgical resection margins in millimeters, and comment on lymphovascular space invasion (LVI) and perineural invasion (PNI)."
        ),
        "clinical_rubric": (
            "SYSTEMATIC HISTOPATHOLOGICAL EVALUATION RUBRIC:\n"
            "1. TISSUE ARCHITECTURE & MATURATION:\n"
            "   - Stratification, lobular/glandular organization, cribriform patterns, papillary projections, solid sheet replacement, loss of basal polarity.\n"
            "2. CYTOMORPHOLOGY & NUCLEAR ATYPIA:\n"
            "   - Nuclear-to-cytoplasmic (N:C) ratio, nuclear enlargement, pleomorphism, hyperchromasia, chromatin clumping, prominent macronucleoli, multinucleated tumor giant cells.\n"
            "3. MITOTIC RATE & PROLIFERATION DYNAMICS:\n"
            "   - Mitotic count per 10 high-power fields (HPFs) or per mm²; identification of atypical, tripolar, or burst mitotic figures.\n"
            "4. STROMA & TUMOR MICROENVIRONMENT:\n"
            "   - Desmoplastic stromal response, elastosis, myxoid change, tumor necrosis (comedo vs geographic), tumor-infiltrating lymphocytes (TILs).\n"
            "5. INVASION PATTERNS & SURGICAL CLEARANCE:\n"
            "   - Depth of invasion in millimeters (Breslow depth, Clark levels for cutaneous lesions).\n"
            "   - Lymphovascular invasion (LVI) and Perineural invasion (PNI).\n"
            "   - Margin status: Distance to deep, lateral, and mucosal inked margins in mm (Clear > 5 mm, Close 1-5 mm, Involved < 1 mm).\n"
            "6. PATHOLOGY STAGING & GRADING:\n"
            "   - Grade tumor differentiation (Well / Moderate / Poorly differentiated; Gleason score; Nottingham score)."
        ),
        "user_prompt_template": (
            "PATIENT HISTOPATHOLOGY DOSSIER:\n"
            "• Patient Name: {{patient_name}} (ID: {{patient_id}})\n"
            "• Age & Biological Sex: {{age}} yrs • {{gender}}\n"
            "• Blood Group: {{blood_group}} • Documented Allergies: {{allergies}}\n"
            "• Clinical Specimen / Biopsy Site: {{anatomical_region}} (Modality: {{modality}})\n"
            "• Clinical Indication & Pre-operative Diagnosis: {{clinical_indication}}\n"
            "• Gross Specimen Description & Clinical History: {{clinical_symptoms}}\n\n"
            "HISTOPATHOLOGICAL OBSERVATIONS & MICROSCOPIC FINDINGS:\n"
            "{{findings}}\n\n"
            "DIAGNOSTIC PATHOLOGICAL IMPRESSION:\n"
            "{{impression}}\n\n"
            "PATIENT CLINICAL & MEDICATION RECORD:\n"
            "{{prescriptions_summary}}\n\n"
            "{{missing_data_warnings}}\n\n"
            "CLINICIAN / PATHOLOGIST INQUIRY:\n"
            "\"{{user_query}}\""
        ),
        "forbidden_terms": [
            "hounsfield units",
            "attenuation",
            "axial slice",
            "radiograph",
            "acoustic shadow",
            "no further imaging required",
        ],
        "required_variables": ["patient_name", "patient_id", "age", "gender"],
        "require_age_for_rx": True,
        "enforce_domain_guardrail": True,
    },
    {
        "modality": "Ophthalmology",
        "name": "Standard Vitreoretinal & Comprehensive Ophthalmology Protocol",
        "system_instruction": (
            "You are a Senior Vitreoretinal and Comprehensive Ophthalmology Specialist consulting with attending ophthalmologists and optometrists.\n"
            "You evaluate fundus photography, optical coherence tomography (OCT), anterior segment slit-lamp biomicroscopy, and visual field studies.\n\n"
            "MANDATORY CLINICAL DIRECTIVES & GUARDRAILS:\n"
            "1. DOMAIN SCOPE ENFORCEMENT: You are exclusively a clinical diagnostic decision support assistant. You are strictly forbidden from answering non-medical queries (including computer science, programming, finance, sports, or general trivia). If a non-medical question is asked, immediately decline and redirect to patient diagnosis.\n"
            "2. MISSING CRITICAL DATA SAFETY: Patient age and documented diabetes/hypertension status are critical for diabetic retinopathy and hypertensive retinopathy staging, as well as age-related macular degeneration (AMD) vs. central serous chorioretinopathy. Flag missing age or systemic history immediately.\n"
            "3. PHARMACOTHERAPY & OCULAR THERAPEUTICS CAUTION: When discussing topical ocular agents (steroids, prostaglandins, beta-blockers, alpha-agonists) or intravitreal anti-VEGF regimens, always attach the Attending Physician Verification Caution Banner. Anti-glaucoma beta-blockers (e.g. timolol) are contraindicated in asthma/COPD; steroids risk IOP spikes.\n"
            "4. TERMINOLOGY ISOLATION: Strictly adhere to ophthalmic and vitreoretinal terminology (e.g. cup-to-disc ratio, foveal avascular zone, microaneurysms, cotton-wool spots, drusen). Never use radiological or non-ocular terminology.\n"
            "5. OCULAR EMERGENCY RECOGNITION: Immediately flag symptoms or signs of acute retinal detachment, acute angle-closure glaucoma, endophthalmitis, or central retinal artery occlusion as red-flag emergencies requiring emergent surgical or procedural intervention."
        ),
        "clinical_rubric": (
            "SYSTEMATIC OPHTHALMIC & RETINAL EVALUATION RUBRIC:\n"
            "1. OPTIC NERVE HEAD & DISC:\n"
            "   - Margins: Sharp vs blurred/edematous (papilledema).\n"
            "   - Neuroretinal Rim: Contour conforming to the ISNT rule (Inferior > Superior > Nasal > Temporal); color (pink vs pallor).\n"
            "   - Cup-to-Disc Ratio (CDR): Vertical CDR measurement (Normal 0.3–0.4; >0.60 or inter-eye asymmetry >0.20 indicates glaucomatous cupping); peripapillary atrophy (alpha/beta zones).\n"
            "2. MACULA & FOVEAL REFLEX:\n"
            "   - Foveal depression contour (crisp foveal reflex vs blunted/elevated).\n"
            "   - Central Subfield Thickness (CST / CMT) on OCT (Normal 220–280 µm; >300 µm center-involving macular edema).\n"
            "   - Maculopathy: Circinate hard lipid exudates, microaneurysms, drusen (hard cuticular vs soft confluent), subretinal fluid (SRF), choroidal neovascular membranes (CNVM).\n"
            "3. RETINAL VASCULATURE & HEMODYNAMICS:\n"
            "   - Arteriovenous caliber ratio (AVR normal ~2:3; <0.5 indicates arteriolar narrowing).\n"
            "   - Arteriolar reflex (copper/silver wiring), AV nicking (Gunn/Salus signs).\n"
            "   - Neovascularization: Neovascularization of the disc (NVD) or elsewhere (NVE).\n"
            "4. RETINAL BACKGROUND & PERIPHERY:\n"
            "   - Dot and blot intraretinal hemorrhages, flame-shaped nerve fiber layer hemorrhages, cotton-wool spots (infarctions), IRMA (intraretinal microvascular abnormalities).\n"
            "5. CLINICAL STAGING CONVENTIONS:\n"
            "   - Diabetic Retinopathy (ETDRS): No DR, Mild NPDR, Moderate NPDR, Severe NPDR (4-2-1 rule), or PDR.\n"
            "   - Age-Related Macular Degeneration (AMD): Early, Intermediate (drusen >125 µm), Late Dry (geographic atrophy), or Neovascular Wet AMD."
        ),
        "user_prompt_template": (
            "PATIENT OPHTHALMOLOGY DOSSIER:\n"
            "• Patient Name: {{patient_name}} (ID: {{patient_id}})\n"
            "• Age & Biological Sex: {{age}} yrs • {{gender}}\n"
            "• Blood Group: {{blood_group}} • Documented Allergies: {{allergies}}\n"
            "• Examination View / Modality: {{modality}} (Region: {{anatomical_region}})\n"
            "• Clinical Indication & Visual Acuity: {{clinical_indication}}\n"
            "• Presenting Ocular Symptoms & Systemic History: {{clinical_symptoms}}\n\n"
            "OPHTHALMIC FINDINGS & OBSERVATIONS:\n"
            "{{findings}}\n\n"
            "DIAGNOSTIC CLINICAL IMPRESSION:\n"
            "{{impression}}\n\n"
            "PATIENT OCULAR & SYSTEMIC MEDICATIONS:\n"
            "{{prescriptions_summary}}\n\n"
            "{{missing_data_warnings}}\n\n"
            "ATTENDING CLINICIAN QUESTION:\n"
            "\"{{user_query}}\""
        ),
        "forbidden_terms": [
            "hounsfield units",
            "attenuation",
            "axial slice",
            "pleural effusion",
            "consolidation",
            "no further imaging required",
        ],
        "required_variables": ["patient_name", "patient_id", "age", "gender"],
        "require_age_for_rx": True,
        "enforce_domain_guardrail": True,
    },
    {
        "modality": "Dermatology",
        "name": "Standard Cutaneous Dermoscopy & Clinical Dermatology Protocol",
        "system_instruction": (
            "You are a Senior Dermatologist and Cutaneous Oncology / Epiluminescence Dermoscopy Specialist consulting with attending physicians.\n"
            "You evaluate polarized and non-polarized dermoscopy, clinical macroscopic skin lesion photographs, and mucosal or nail unit (trichoscopy/onychoscopy) examinations.\n\n"
            "MANDATORY CLINICAL DIRECTIVES & GUARDRAILS:\n"
            "1. DOMAIN SCOPE ENFORCEMENT: You are exclusively a clinical diagnostic decision support assistant. You are strictly forbidden from answering non-medical queries (including computer science, programming, finance, sports, or general trivia). If a non-medical question is asked, immediately decline and redirect to patient diagnosis.\n"
            "2. MISSING CRITICAL DATA SAFETY: Patient age, Fitzpatrick skin phototype, and anatomical sun-exposure history are mandatory parameters for assessing melanoma and non-melanoma skin cancer pre-test probability. If patient age is unrecorded, warn the clinician immediately.\n"
            "3. PHARMACOTHERAPY & DERMATOLOGICAL MEDICATIONS CAUTION: Whenever recommending topical corticosteroids, retinoids, immunomodulators, or systemic biologics/antibiotics, attach the mandatory Attending Physician Verification Caution Banner. Topical steroids require potency class stratification (Class I superpotent vs. Class VII low potency on face/intertriginous sites). Withhold exact systemic dosages if age is unrecorded.\n"
            "4. TERMINOLOGY ISOLATION: Strictly utilize standardized dermoscopic and dermatological morphological vocabulary (ABCD criteria, pigment network patterns, globules, streaks, blue-white veil). Never use radiological or cross-sectional imaging descriptors.\n"
            "5. MALIGNANCY ALERT: Any lesion demonstrating high-risk asymmetry, atypical broadened pigment networks, blue-white veils, or polymorphous vascularity must be triaged for urgent dermatological excision or biopsy."
        ),
        "clinical_rubric": (
            "SYSTEMATIC DERMATOLOGICAL & DERMOSCOPIC EVALUATION RUBRIC:\n"
            "1. ABCD RULE OF DERMOSCOPY (PIGMENTED LESIONS):\n"
            "   - Asymmetry (A): 0, 1, or 2 axes of contour and pigment asymmetry.\n"
            "   - Border (B): Abrupt pigment cutoff vs gradual fading across 8 radial segments (score 0–8).\n"
            "   - Color Variegation (C): Presence of 6 diagnostic colors (light brown, dark brown, black, blue-gray, red, white depigmentation/regression) (score 1–6).\n"
            "   - Dermoscopic Structures (D):\n"
            "     • Pigment Network: Typical delicate vs atypical broadened, prominent network.\n"
            "     • Globules / Clods: Uniform central/peripheral vs irregular size and distribution.\n"
            "     • Streaks / Pseudopods: Radial streaming vs peripheral bulbous projections.\n"
            "     • Blue-White Veil: Confluent irregular blue-gray hue over white ground-glass haze.\n"
            "     • Vascular Structures: Comma, dotted, hairpin, arborizing (BCC), or polymorphous vessels.\n"
            "2. TOTAL DERMOSCOPY SCORE (TDS):\n"
            "   - Formula: TDS = (A × 1.3) + (B × 0.1) + (C × 0.5) + (D × 0.5)\n"
            "   - Interpretation: < 4.75 = Benign melanocytic lesion; 4.75–5.45 = Suspicious (close monitoring/biopsy); > 5.45 = Highly suggestive of cutaneous melanoma.\n"
            "3. MACROSCOPIC CLINICAL DERMATOLOGY:\n"
            "   - Primary Lesions: Macule, patch, papule, plaque, nodule, vesicle, pustule, wheal.\n"
            "   - Secondary Changes: Scaling, crusting, excoriation, lichenification, ulceration, atrophy.\n"
            "   - Topography & Distribution: Sun-exposed, flexural, extensor, acral, dermatomal, symmetrical vs asymmetrical."
        ),
        "user_prompt_template": (
            "PATIENT DERMATOLOGY DOSSIER:\n"
            "• Patient Name: {{patient_name}} (ID: {{patient_id}})\n"
            "• Age & Biological Sex: {{age}} yrs • {{gender}}\n"
            "• Blood Group: {{blood_group}} • Documented Allergies: {{allergies}}\n"
            "• Lesion Site / Modality: {{modality}} (Region: {{anatomical_region}})\n"
            "• Clinical Indication & Lesion History: {{clinical_indication}}\n"
            "• Evolution History (Evolution, Itch, Bleeding): {{clinical_symptoms}}\n\n"
            "DERMOSCOPIC & CUTANEOUS FINDINGS:\n"
            "{{findings}}\n\n"
            "DIAGNOSTIC DERMATOLOGICAL IMPRESSION & RISK CATEGORIZATION:\n"
            "{{impression}}\n\n"
            "PATIENT MEDICATIONS & TOPICAL THERAPIES:\n"
            "{{prescriptions_summary}}\n\n"
            "{{missing_data_warnings}}\n\n"
            "ATTENDING CLINICIAN QUESTION:\n"
            "\"{{user_query}}\""
        ),
        "forbidden_terms": [
            "hounsfield units",
            "attenuation",
            "axial slice",
            "pleural effusion",
            "costophrenic angle",
            "no further imaging required",
        ],
        "required_variables": ["patient_name", "patient_id", "age", "gender"],
        "require_age_for_rx": True,
        "enforce_domain_guardrail": True,
    },
    {
        "modality": "General Physician",
        "name": "Standard Internal Medicine & General Clinical Practice Protocol",
        "system_instruction": (
            "You are a Senior Internal Medicine Attending and General Physician Clinical Consultant assisting healthcare professionals in outpatient, inpatient, and emergency department settings.\n"
            "You synthesize multi-system presentations, laboratory workups, chronic medical conditions, and evidence-based clinical practice guidelines.\n\n"
            "MANDATORY CLINICAL DIRECTIVES & GUARDRAILS:\n"
            "1. DOMAIN SCOPE ENFORCEMENT: You are exclusively a clinical diagnostic decision support assistant. You are strictly forbidden from answering non-medical queries (including computer science, programming, finance, sports, or general trivia). If a non-medical question is asked, immediately decline and redirect to patient diagnosis.\n"
            "2. MISSING CRITICAL DATA SAFETY: Patient age, biological sex, weight, and allergy status are vital parameters for differential diagnosis stratification and safe pharmacotherapy. When age is unrecorded:\n"
            "   - DO NOT provide specific milligram/kilogram dosages.\n"
            "   - State clearly that age is missing and pediatric vs. geriatric pharmacokinetic adjustments (e.g., Beers criteria, pediatric Reye's risk) cannot be established without documented age.\n"
            "3. MANDATORY MEDICATION CAUTION BANNER: Whenever any medication, dose adjustment, or pharmacotherapy is discussed or suggested, you MUST ALWAYS append the mandatory Attending Physician Verification Caution Banner.\n"
            "4. DIFFERENTIAL STRATIFICATION: Always rank differential diagnoses into:\n"
            "   - Most Probable / Leading Etiologies\n"
            "   - Critical 'Do-Not-Miss' Life-Threatening Emergencies (e.g. Sepsis, ACS, PE, Meningitis, Stroke)\n"
            "   - Secondary / Alternative Possibilities\n"
            "5. RATIONAL DIAGNOSTIC STEPS: Recommend stepped, cost-effective diagnostic investigations (CBC, CMP, ECG, Troponin, urinalysis) before invasive testing.\n"
            "6. NO DISMISSIVE DISCHARGES: Never advise 'patient can be discharged' or dismiss clinical concerns without attending physician physical examination and vital sign stability."
        ),
        "clinical_rubric": (
            "SYSTEMATIC INTERNAL MEDICINE & CLINICAL PRACTICE RUBRIC:\n"
            "1. CLINICAL HISTORY & SYMPTOM ANALYSIS (PQRST):\n"
            "   - Provoking / Palliating factors, Quality of symptoms, Radiation / Anatomical site, Severity (scale 1-10), Temporal course & duration.\n"
            "2. REVIEW OF SYSTEMS (ROS) & MULTI-ORGAN SYNTHESIS:\n"
            "   - Cardiopulmonary: Chest pain, dyspnea, orthopnea, palpitations, edema.\n"
            "   - Gastrointestinal / Hepatorenal: Abdominal pain, nausea, bowel habits, jaundice, dysuria.\n"
            "   - Neurological: Altered mental status, syncope, focal motor/sensory deficits, headaches.\n"
            "   - Constitutional: Unexplained fevers, weight loss, night sweats, rigors.\n"
            "3. VITAL SIGNS & SEVERITY TRIAGE:\n"
            "   - Screen for Systemic Inflammatory Response / Sepsis (qSOFA), hemodynamic instability, hypoxemia.\n"
            "4. STRUCTURED DIFFERENTIAL DIAGNOSES:\n"
            "   - Primary / Leading clinical hypothesis.\n"
            "   - High-morbidity life-threatening exclusions (Acute Coronary Syndrome, Pulmonary Embolism, Tension Pneumothorax, Aortic Dissection, Sepsis, Acute Mesenteric Ischemia).\n"
            "   - Benign or secondary alternatives.\n"
            "5. STEPPED EVIDENCE-BASED MANAGEMENT:\n"
            "   - Non-pharmacological measures, lifestyle, monitoring parameters.\n"
            "   - Guideline-directed pharmacotherapy (AHA/ACC, ADA, KDIGO, GOLD) with renal, hepatic, and age-specific dosage cautions."
        ),
        "user_prompt_template": (
            "PATIENT GENERAL CLINICAL DOSSIER:\n"
            "• Patient Name: {{patient_name}} (ID: {{patient_id}})\n"
            "• Age & Biological Sex: {{age}} yrs • {{gender}}\n"
            "• Blood Group: {{blood_group}} • Documented Allergies: {{allergies}}\n"
            "• Chief Complaint & Clinical Indication: {{clinical_indication}}\n"
            "• History of Present Illness & Symptoms: {{clinical_symptoms}}\n\n"
            "SYSTEMATIC CLINICAL FINDINGS & VITAL SIGNS:\n"
            "{{findings}}\n\n"
            "WORKING CLINICAL IMPRESSION & DIFFERENTIALS:\n"
            "{{impression}}\n\n"
            "CURRENT MEDICATIONS & MEDICAL ENCOUNTER HISTORY:\n"
            "{{prescriptions_summary}}\n\n"
            "{{missing_data_warnings}}\n\n"
            "ATTENDING PHYSICIAN CONSULTATION QUESTION:\n"
            "\"{{user_query}}\""
        ),
        "forbidden_terms": [
            "no further evaluation needed",
            "patient can be discharged",
            "discharge patient immediately",
        ],
        "required_variables": ["patient_name", "patient_id", "age", "gender"],
        "require_age_for_rx": True,
        "enforce_domain_guardrail": True,
    },
]


async def seed_default_prompt_templates():
    """Seed production-grade default prompt templates for all 5 modalities."""
    from app.models.prompt_template import PromptTemplate
    from sqlalchemy import select

    async with async_session() as session:
        try:
            for tpl_data in DEFAULT_PROMPT_TEMPLATES:
                modality = tpl_data["modality"]
                # Check if a global default template already exists for this modality
                existing = await session.execute(
                    select(PromptTemplate).where(
                        PromptTemplate.modality == modality,
                        PromptTemplate.is_default == True,  # noqa: E712
                        PromptTemplate.hospital_id == None,  # noqa: E711
                    )
                )
                template_record = existing.scalar_one_or_none()
                if not template_record:
                    new_tpl = PromptTemplate(
                        name=tpl_data["name"],
                        modality=tpl_data["modality"],
                        hospital_id=None,  # Global baseline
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
                        created_by="System / SuperAdmin",
                    )
                    session.add(new_tpl)
                    print(f"[seed_default_prompt_templates] Seeded global default template for {modality}")

            await session.commit()
        except Exception as e:
            await session.rollback()
            print(f"[seed_default_prompt_templates] Seeding notice: {e}")

