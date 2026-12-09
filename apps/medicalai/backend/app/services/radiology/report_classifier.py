"""
General Medical Report Classification Engine.
Classifies medical studies into one of four primary clinical disciplines:
  1. Radiology
  2. Dermatology
  3. Histopathology
  4. Ophthalmology
and identifies their specific diagnostic subtypes, anatomical regions, and acquisition views.
"""

import json
import re
from pathlib import Path
from typing import Dict, Any, Optional, Tuple, List
import httpx
from pydantic import BaseModel, Field

from app.config import settings


# ── Canonical Taxonomic Definitions ──

SUPPORTED_REPORT_TYPES: List[str] = [
    "Radiology",
    "Dermatology",
    "Histopathology",
    "Ophthalmology",
    "General",
]

TYPE_SUBTYPES_MAP: Dict[str, Dict[str, Any]] = {
    "Radiology": {
        "label": "Radiology & Medical Imaging",
        "subtypes": ["X-Ray", "CT", "MRI", "Ultrasound", "Sonography"],
        "default_subtype": "X-Ray",
        "default_region": "Thorax (Chest)",
        "dicom_modalities": ["CR", "DX", "RG", "XA", "RF", "XRAY", "X-RAY", "CT", "MR", "MRI", "US", "USG", "IVUS", "PT", "NM"],
        "keywords": [
            "x-ray", "radiograph", "radiography", "roentgen", "chest x-ray", "cxr",
            "computed tomography", "ct scan", "ct thorax", "ct abdomen", "cta",
            "mri", "magnetic resonance", "t1", "t2", "flair", "dwi",
            "ultrasound", "sonography", "sonogram", "echogenicity", "transducer", "doppler",
            "hounsfield", "attenuation", "costophrenic", "cardiomediastinal", "pneumothorax",
            "pleural effusion", "consolidation", "atelectasis", "trabecular", "fracture",
            "osseous", "vertebral", "interstitial", "hemidiaphragm"
        ],
    },
    "Dermatology": {
        "label": "Dermatology & Cutaneous Oncology",
        "subtypes": ["Dermoscopy", "Clinical Photograph", "Epiluminescence", "Trichoscopy"],
        "default_subtype": "Dermoscopy",
        "default_region": "Cutaneous Lesion",
        "dicom_modalities": ["XC"],  # External Camera Photography
        "keywords": [
            "dermoscopy", "dermatology", "cutaneous", "melanocytic", "nevus", "nevi",
            "melanoma", "basal cell", "bcc", "squamous cell", "scc", "seborrheic keratosis",
            "pigment network", "atypical network", "blue-white veil", "pseudopods",
            "streaks", "globules", "peppering", "erythema", "papule", "plaque",
            "macule", "hairpin vessels", "arborizing telangiectasia", "abcd rule",
            "breslow", "skin lesion", "scapular", "epidermal", "dermal", "keratinocyte"
        ],
    },
    "Histopathology": {
        "label": "Histopathology & Surgical Pathology",
        "subtypes": ["H&E Biopsy", "Punch Biopsy", "Core Needle Biopsy", "Excisional Biopsy", "Cytology"],
        "default_subtype": "H&E Biopsy",
        "default_region": "Tissue Biopsy Section",
        "dicom_modalities": ["SM"],  # Slide Microscopy
        "keywords": [
            "histopathology", "pathology", "biopsy", "h&e", "hematoxylin", "eosin",
            "paraffin", "formalin", "formalin-fixed", "microscopic", "architecture",
            "nuclear atypia", "pleomorphism", "hyperchromasia", "mitotic", "mitoses",
            "desmoplasia", "stroma", "dysplasia", "carcinoma", "adenocarcinoma",
            "margin clearance", "surgical margins", "lymphovascular invasion", "lvi",
            "perineural invasion", "pni", "cytology", "fna", "fine needle aspiration",
            "wsi", "whole slide", "high-power field", "hpf", "neoplasm", "infiltrating"
        ],
    },
    "Ophthalmology": {
        "label": "Ophthalmology & Retinal Diagnostics",
        "subtypes": ["Fundus Photography", "Retinal OCT", "Slit-Lamp", "Fluorescein Angiography"],
        "default_subtype": "Fundus Photography",
        "default_region": "Retinal Posterior Pole",
        "dicom_modalities": ["OP", "OPT", "OPV", "OPR"],  # Ophthalmic Photography, OCT
        "keywords": [
            "ophthalmology", "fundus", "retina", "retinal", "macula", "fovea",
            "optic disc", "optic nerve", "cup-to-disc", "cdr", "neuroretinal rim",
            "drusen", "hard exudates", "cotton-wool spots", "microaneurysms",
            "diabetic retinopathy", "npdr", "pdr", "retinal oct", "central macular thickness",
            "cmt", "slit-lamp", "cornea", "anterior chamber", "cataract", "glaucoma",
            "intraocular pressure", "iop", "vitreous", "subretinal fluid", "choroid",
            "av nicking", "arteriovenous ratio", "fundus photography", "od", "os", "ou"
        ],
    },
    "General": {
        "label": "General Medicine & Diagnostic Laboratory",
        "subtypes": ["General Reports", "Laboratory Panel", "Discharge Summary", "Clinical Document"],
        "default_subtype": "General Reports",
        "default_region": "General / Laboratory Panel",
        "dicom_modalities": ["DOC", "SR"],
        "keywords": [
            "laboratory", "lab report", "diagnostic laboratory", "complete blood count", "cbc", "hemogram",
            "hemoglobin", "platelet", "platelets", "wbc", "rbc", "neutrophils", "lymphocytes", "eosinophils",
            "liver function", "lft", "bilirubin", "sgot", "sgpt", "alt", "ast", "alkaline phosphatase", "alp",
            "kidney function", "renal function", "rft", "kft", "creatinine", "blood urea", "bun", "egfr", "uric acid",
            "lipid profile", "cholesterol", "triglycerides", "hdl", "ldl", "vldl",
            "blood glucose", "glucose", "hba1c", "fasting blood sugar", "fbs", "postprandial", "ppbs",
            "electrolytes", "sodium", "potassium", "chloride", "serum",
            "arterial blood gas", "abg", "urinalysis", "urine routine", "urine analysis",
            "thyroid", "thyroid profile", "tsh", "t3", "t4", "esr", "c-reactive protein", "crp",
            "specimen", "reference range", "biological reference", "panic value", "critical alert"
        ],
    },
}

# DICOM Modality Mapping Table (DICOM PS 3.3 CID 29)
DICOM_MODALITY_MAP: Dict[str, Tuple[str, str]] = {
    "CR": ("Radiology", "X-Ray"),
    "DX": ("Radiology", "X-Ray"),
    "RG": ("Radiology", "X-Ray"),
    "XA": ("Radiology", "X-Ray"),
    "RF": ("Radiology", "X-Ray"),
    "XRAY": ("Radiology", "X-Ray"),
    "X-RAY": ("Radiology", "X-Ray"),
    "CT": ("Radiology", "CT"),
    "MR": ("Radiology", "MRI"),
    "MRI": ("Radiology", "MRI"),
    "US": ("Radiology", "Ultrasound"),
    "USG": ("Radiology", "Ultrasound"),
    "IVUS": ("Radiology", "Ultrasound"),
    "PT": ("Radiology", "PET"),
    "NM": ("Radiology", "Nuclear Medicine"),
    "SM": ("Histopathology", "H&E Biopsy"),
    "XC": ("Dermatology", "Clinical Photograph"),
    "OP": ("Ophthalmology", "Fundus Photography"),
    "OPT": ("Ophthalmology", "Fundus Photography"),
    "OPV": ("Ophthalmology", "Retinal OCT"),
    "OPR": ("Ophthalmology", "Retinal OCT"),
}


class ReportClassificationResult(BaseModel):
    report_type: str = Field(..., description="Primary clinical discipline: Radiology, Dermatology, Histopathology, or Ophthalmology")
    report_subtype: str = Field(..., description="Specific diagnostic modality/subtype e.g. X-Ray, CT, Dermoscopy, H&E Biopsy, Fundus Photography")
    canonical_modality: str = Field(..., description="Canonical modality string used across storage and database")
    anatomical_region: str = Field("Thorax", description="Detected anatomical region or tissue site")
    view_or_plane: str = Field("Standard View", description="Planar projection, cross-sectional plane, or magnification view")
    confidence_score: float = Field(1.0, description="Confidence score between 0.0 and 1.0")
    classification_rationale: str = Field("", description="Clinical and visual physics justification for the classification")
    is_mismatch: bool = Field(False, description="True if declared type/subtype contradicts visual image features or DICOM headers")
    mismatch_warning: Optional[str] = Field(None, description="Clinical mismatch advisory message")
    declared_type: Optional[str] = None
    declared_subtype: Optional[str] = None


class ReportClassifier:
    """
    Two-Tiered Clinical Multi-Discipline Report Classifier:
    Tier 1: Deterministic heuristic analysis of DICOM headers, document text, and metadata.
    Tier 2: Deep multi-modal visual inference directly on image pixels.
    """

    @staticmethod
    def normalize_report_type(raw_type: Optional[str]) -> str:
        if not raw_type:
            return "Radiology"
        clean = raw_type.strip().lower()
        if "derm" in clean:
            return "Dermatology"
        if "opht" in clean or "eye" in clean or "retin" in clean:
            return "Ophthalmology"
        if "path" in clean or "histo" in clean or "biop" in clean:
            return "Histopathology"
        if "general" in clean or "lab" in clean or "outpatient" in clean or "primary care" in clean:
            return "General"
        if "rad" in clean or "x-ray" in clean or "xray" in clean or "ct" in clean or "mri" in clean:
            return "Radiology"
        return "Radiology"

    @staticmethod
    def normalize_subtype(report_type: str, raw_subtype: Optional[str]) -> str:
        if report_type == "General" or (raw_subtype and "general report" in raw_subtype.strip().lower()):
            return "General Reports"
        type_cfg = TYPE_SUBTYPES_MAP.get(report_type, TYPE_SUBTYPES_MAP["Radiology"])
        subtypes = type_cfg["subtypes"]
        default_sub = type_cfg["default_subtype"]
        if not raw_subtype:
            return default_sub

        clean = raw_subtype.strip().lower()

        # Check exact or substring match in valid subtypes
        for st in subtypes:
            if clean == st.lower() or st.lower() in clean:
                return st

        # Domain-specific synonym mappings
        if report_type == "Radiology":
            if any(k in clean for k in ["ct", "computed tomography", "cat"]):
                return "CT"
            if any(k in clean for k in ["mr", "magnetic resonance"]):
                return "MRI"
            if any(k in clean for k in ["us", "ultrasound", "sono", "echo"]):
                return "Ultrasound"
            if any(k in clean for k in ["xray", "x-ray", "radiograph", "plain film", "chest"]):
                return "X-Ray"

        elif report_type == "Dermatology":
            if any(k in clean for k in ["dermos", "polar", "epilumin"]):
                return "Dermoscopy"
            if any(k in clean for k in ["photo", "clinical", "macro", "camera"]):
                return "Clinical Photograph"
            if "tricho" in clean or "hair" in clean or "scalp" in clean:
                return "Trichoscopy"

        elif report_type == "Histopathology":
            if any(k in clean for k in ["h&e", "he ", "stain", "tissue section", "microscop"]):
                return "H&E Biopsy"
            if "punch" in clean:
                return "Punch Biopsy"
            if "needle" in clean or "core" in clean:
                return "Core Needle Biopsy"
            if "excision" in clean or "resection" in clean:
                return "Excisional Biopsy"
            if "cyto" in clean or "fna" in clean or "smear" in clean:
                return "Cytology"

        elif report_type == "Ophthalmology":
            if any(k in clean for k in ["fundus", "retina", "posterior pole", "disc"]):
                return "Fundus Photography"
            if "oct" in clean or "coherence" in clean or "tomography" in clean:
                return "Retinal OCT"
            if "slit" in clean or "lamp" in clean or "cornea" in clean or "anterior":
                return "Slit-Lamp"
            if "angiograph" in clean or "ffa" in clean:
                return "Fluorescein Angiography"

        return default_sub

    def heuristic_classify(
        self,
        declared_type: Optional[str] = None,
        declared_subtype: Optional[str] = None,
        declared_region: Optional[str] = None,
        dicom_metadata: Optional[Dict[str, Any]] = None,
        text_sections: Optional[Dict[str, str]] = None,
        filename: Optional[str] = None,
    ) -> Tuple[str, str, str, float, str]:
        """
        Fast deterministic heuristic classifier based on DICOM headers, text keywords, and metadata.
        Returns: (report_type, report_subtype, anatomical_region, confidence, rationale)
        """
        # A0. Explicit General / Narrative Document Report Check
        if declared_subtype and any(k in declared_subtype.strip().lower() for k in ("general report", "lab report", "clinical document")):
            return (
                "General",
                "General Reports",
                declared_region or "General / Laboratory Panel",
                0.95,
                "Classified as General Clinical / Laboratory Report.",
            )

        # A. Gold-Standard DICOM Metadata Check
        dicom_raw = str((dicom_metadata or {}).get("Modality", "")).strip().upper()
        if dicom_raw and dicom_raw in DICOM_MODALITY_MAP:
            rep_type, rep_sub = DICOM_MODALITY_MAP[dicom_raw]
            region = str((dicom_metadata or {}).get("BodyPartExamined") or declared_region or TYPE_SUBTYPES_MAP[rep_type]["default_region"]).title()
            return rep_type, rep_sub, region, 1.0, f"Classified via trusted DICOM acquisition header tag (0008,0060)='{dicom_raw}'."

        # B. Text & Filename Keyword Frequency Scoring
        extracted_full = str(text_sections.get("full_text", "") or "") if text_sections else ""
        combined_text = " ".join([
            str(text_sections.get("clinical_indication", "") or "") if text_sections else "",
            str(text_sections.get("findings_body", "") or "") if text_sections else "",
            str(text_sections.get("impression_conclusion", "") or "") if text_sections else "",
            extracted_full[:8000],  # analyze up to first 8,000 characters of extracted text
            str(filename or "").lower(),
            str(declared_region or "").lower(),
        ]).lower()

        scores: Dict[str, int] = {k: 0 for k in SUPPORTED_REPORT_TYPES}
        for r_type, meta in TYPE_SUBTYPES_MAP.items():
            for kw in meta["keywords"]:
                if re.search(rf"\b{re.escape(kw)}\b", combined_text):
                    scores[r_type] += 1

        # Additional filename boost
        fn_clean = str(filename or "").lower()
        if any(k in fn_clean for k in ["lab", "laboratory", "blood", "cbc", "lft", "kft", "rft", "panel", "hemogram", "lab_"]):
            scores["General"] += 5
        elif any(k in fn_clean for k in ["biopsy", "histo", "pathol", "slide", "h&e", "histo_"]):
            scores["Histopathology"] += 5
        elif any(k in fn_clean for k in ["fundus", "retina", "eye", "oct", "ophthal", "oph_", "oph"]):
            scores["Ophthalmology"] += 5
        elif any(k in fn_clean for k in ["derm", "skin", "mole", "lesion", "derm_"]):
            scores["Dermatology"] += 5
        elif any(k in fn_clean for k in ["xray", "x-ray", "cxr", "chest", "ct", "mri", "ultrasound", "rad_"]):
            scores["Radiology"] += 5

        top_type = max(scores, key=scores.get)
        top_score = scores[top_type]

        # If strong evidence exists (>= 2 keyword matches or filename boost)
        if top_score >= 2:
            detected_sub = declared_subtype
            if not detected_sub or detected_sub.lower() in ("x-ray", "auto") or top_type == "General":
                detected_sub = None
                for st in TYPE_SUBTYPES_MAP[top_type]["subtypes"]:
                    if re.search(rf"\b{re.escape(st.lower())}\b", combined_text):
                        detected_sub = st
                        break
            subtype = self.normalize_subtype(top_type, detected_sub)
            
            # Region selection: if declared_region contradicts the detected discipline, use the canonical region
            default_region = TYPE_SUBTYPES_MAP[top_type]["default_region"]
            if top_type == "General":
                region = "General / Laboratory Panel"
            elif top_type == "Histopathology" and (not declared_region or "chest" in str(declared_region).lower()):
                region = default_region
            elif top_type == "Ophthalmology" and (not declared_region or "chest" in str(declared_region).lower()):
                region = default_region
            elif top_type == "Dermatology" and (not declared_region or "chest" in str(declared_region).lower()):
                region = default_region
            else:
                region = declared_region or default_region
            return top_type, subtype, region, 0.90, f"Identified as {top_type} via {top_score} clinical terminology matches in documentation/filename."

        # C. Declared metadata fallback
        clean_type = self.normalize_report_type(declared_type or "Radiology")
        clean_subtype = self.normalize_subtype(clean_type, declared_subtype)
        clean_region = declared_region or TYPE_SUBTYPES_MAP[clean_type]["default_region"]
        return clean_type, clean_subtype, clean_region, 0.60, "Classified via intake form metadata."

    async def visual_classify(self, image_path: Path) -> Optional[Dict[str, Any]]:
        """
        Multi-modal Deep Visual Classification using Vision LLM.
        Directly evaluates pixels to identify clinical discipline and acquisition geometry.
        """
        if not image_path.exists():
            return None

        from app.services.radiology.ai_analyzer import prepare_multimodal_image, log_raw_ai_response

        try:
            b64_img, mime_type = prepare_multimodal_image(image_path, max_dim=1024)

            prompt = (
                "You are an expert Chief Medical Image Classifier.\n"
                "Examine this clinical image and classify it into one of the primary medical domains:\n\n"
                "1. Report Type: Select strictly one from: ['Radiology', 'Dermatology', 'Histopathology', 'Ophthalmology', 'General']\n"
                "   - Ophthalmology: Color retinal fundus photograph (orange/red retina, optic disc, retinal blood vessels, macula/fovea), Retinal OCT, Slit-lamp.\n"
                "   - Dermatology: Cutaneous skin lesion, dermoscopy, rash, plaque, erythema, papules, warts, keratoses.\n"
                "   - Radiology: Greyscale X-Ray (bones, chest, extremities), CT scan, MRI scan (brain, spine, abdomen), Ultrasound.\n"
                "   - Histopathology: Microscopic H&E stained biopsy slide (purple/pink cellular tissue, nuclei, stroma).\n"
                "   - General: Laboratory panels, diagnostic documents, PDF charts.\n\n"
                "2. Report Subtype:\n"
                "   - If General: Select strictly 'General Reports' (for laboratory panels, CBC/biochemistry reports, clinical summaries, diagnostic charts)\n"
                "   - If Radiology: Select strictly one from ['X-Ray', 'CT', 'MRI', 'Ultrasound']\n"
                "   - If Dermatology: Select strictly one from ['Dermoscopy', 'Clinical Photograph', 'Epiluminescence', 'Trichoscopy']\n"
                "   - If Histopathology: Select strictly one from ['H&E Biopsy', 'Punch Biopsy', 'Core Needle Biopsy', 'Cytology']\n"
                "   - If Ophthalmology: Select strictly one from ['Fundus Photography', 'Retinal OCT', 'Slit-Lamp', 'Fluorescein Angiography']\n"
                "3. Anatomical Region or Tissue Site: (e.g. 'Thorax', 'Brain', 'Retinal Posterior Pole (OD/OS)', 'Cutaneous Lesion', 'Left Wrist / Forearm', 'Tissue Biopsy Core', 'General / Laboratory Panel')\n"
                "4. View or Plane: (e.g. 'Frontal PA', 'Axial', '40x High-Power Field', 'Posterior Pole 45-degree', 'Contact Polarized', 'Document View')\n"
                "5. Confidence: A decimal from 0.0 to 1.0\n"
                "6. Visual Rationale: One clear sentence explaining the specific visual image features.\n\n"
                "Output ONLY a valid JSON object with keys: report_type, report_subtype, anatomical_region, view_or_plane, confidence, rationale."
            )

            from app.utils.security import validate_outbound_url

            safe_base = validate_outbound_url(
                settings.LOCAL_AI_BASE_URL or settings.ON_PREMISES_SERVER_URL,
                allow_private_network=True,
            )
            url = f"{safe_base}/v1/chat/completions"
            headers = {
                "Authorization": f"Bearer {settings.LOCAL_AI_API_KEY}",
                "Content-Type": "application/json",
            }
            payload = {
                "model": settings.LOCAL_AI_MODEL,
                "messages": [
                    {
                        "role": "user",
                        "content": [
                            {"type": "text", "text": prompt},
                            {"type": "image_url", "image_url": {"url": f"data:{mime_type};base64,{b64_img}"}}
                        ]
                    }
                ],
                "temperature": 0.0,
                "max_tokens": 400,
            }

            async with httpx.AsyncClient(timeout=35.0) as client:
                resp = await client.post(url, json=payload, headers=headers)
                if resp.status_code == 200:
                    data = resp.json()
                    content = data["choices"][0]["message"]["content"]
                    log_raw_ai_response(
                        stage="Visual Classification",
                        provider="Local Model",
                        model=settings.LOCAL_AI_MODEL or "default",
                        raw_output=content,
                        image_path=image_path,
                        status_code=resp.status_code,
                    )
                    # Strip model thinking-tag blocks and markdown formatting
                    clean = re.sub(r"<unused94>thought.*?(?:<unused95>|\n(?=\{))", "", content, flags=re.DOTALL | re.IGNORECASE).strip()
                    clean = re.sub(r"<thought>.*?</thought>", "", clean, flags=re.DOTALL | re.IGNORECASE).strip()
                    clean = re.sub(r"^```(?:json)?\s*", "", clean, flags=re.IGNORECASE).strip()
                    clean = re.sub(r"\s*```$", "", clean).strip()
                    match = re.search(r"\{.*\}", clean, flags=re.DOTALL)
                    if match:
                        clean = match.group(0)
                    parsed = json.loads(clean)
                    return {
                        "report_type": self.normalize_report_type(parsed.get("report_type")),
                        "report_subtype": parsed.get("report_subtype"),
                        "anatomical_region": parsed.get("anatomical_region"),
                        "view_or_plane": parsed.get("view_or_plane", "Standard View"),
                        "confidence": float(parsed.get("confidence", 0.95)),
                        "rationale": parsed.get("rationale", ""),
                    }
                else:
                    log_raw_ai_response(
                        stage="Visual Classification",
                        provider="Tailscale Local Model",
                        model=settings.LOCAL_AI_MODEL or "default",
                        raw_output="",
                        image_path=image_path,
                        status_code=resp.status_code,
                        is_error=True,
                    )
        except Exception as e:
            print(f"[ReportClassifier] Visual classification error ({type(e).__name__}). Falling back to heuristics.")

        return None

    async def classify_report(
        self,
        image_path: Optional[Path] = None,
        declared_type: Optional[str] = None,
        declared_subtype: Optional[str] = None,
        declared_region: Optional[str] = None,
        dicom_metadata: Optional[Dict[str, Any]] = None,
        text_sections: Optional[Dict[str, str]] = None,
        filename: Optional[str] = None,
    ) -> ReportClassificationResult:
        """
        Executes complete classification pipeline:
        1. Checks DICOM acquisition headers if available (Tier 1 Gold Standard).
        2. Evaluates visual image pixels via deep multi-modal classification (Tier 2).
        3. Cross-verifies against declared intake fields, catching discipline / modality mismatches.
        4. Synthesizes canonical result.
        """
        # Step 1: Heuristic Baseline
        h_type, h_subtype, h_region, h_conf, h_rationale = self.heuristic_classify(
            declared_type=declared_type,
            declared_subtype=declared_subtype,
            declared_region=declared_region,
            dicom_metadata=dicom_metadata,
            text_sections=text_sections,
            filename=filename,
        )

        final_type = h_type
        final_subtype = h_subtype
        final_region = h_region
        confidence = h_conf
        rationale = h_rationale
        view_plane = "Standard View"
        is_mismatch = False
        warning = None

        # Step 2: Visual Classification (Skip or protect if heuristic proves it's a General Document/Lab report)
        if image_path and image_path.exists():
            if h_type == "General" and h_conf >= 0.80:
                # Text/document evidence is authoritative for laboratory/clinical reports.
                # Avoid misclassifying rendered PDF document pages as radiology scans.
                final_type = "General"
                final_subtype = "General Reports"
                final_region = h_region or "General / Laboratory Panel"
                confidence = max(confidence, 0.95)
                view_plane = "Document View"
            else:
                vis = await self.visual_classify(image_path)
                if vis:
                    v_type = vis["report_type"]
                    v_subtype = self.normalize_subtype(v_type, vis.get("report_subtype"))
                    v_region = vis.get("anatomical_region") or final_region
                    v_conf = vis.get("confidence", 0.95)
                    v_rationale = vis.get("rationale", "")
                    view_plane = vis.get("view_or_plane", "Standard View")

                    # If visual classifier sees General Document
                    if v_type == "General":
                        final_type = "General"
                        final_subtype = "General Reports"
                        final_region = "General / Laboratory Panel"
                        confidence = max(confidence, v_conf)
                    else:
                        # Check for discipline mismatch (e.g. declared as Radiology X-Ray but image is Dermoscopy)
                        declared_norm_type = self.normalize_report_type(declared_type) if declared_type else None
                        if declared_norm_type and declared_norm_type != v_type:
                            is_mismatch = True
                            warning = (
                                f"CLINICAL DISCIPLINE MISMATCH: Study was registered under '{declared_type}', "
                                f"but visual image features unequivocally prove '{v_type}' ({v_subtype}). "
                                f"Diagnostic report protocol auto-routed to {v_type} to prevent clinical error."
                            )
                        elif declared_subtype and self.normalize_subtype(v_type, declared_subtype) != v_subtype:
                            is_mismatch = True
                            warning = (
                                f"MODALITY SUBTYPE MISMATCH: Study was declared as '{declared_subtype}', "
                                f"but visual image features demonstrate '{v_subtype}'. "
                                f"Protocol auto-corrected to {v_subtype}."
                            )

                        final_type = v_type
                        final_subtype = v_subtype
                        final_region = v_region
                        confidence = max(confidence, v_conf)
                rationale = f"Visual Deep Learning: {v_rationale}"

        return ReportClassificationResult(
            report_type=final_type,
            report_subtype=final_subtype,
            canonical_modality=final_subtype,
            anatomical_region=final_region,
            view_or_plane=view_plane,
            confidence_score=confidence,
            classification_rationale=rationale,
            is_mismatch=is_mismatch,
            mismatch_warning=warning,
            declared_type=declared_type,
            declared_subtype=declared_subtype,
        )


report_classifier = ReportClassifier()
