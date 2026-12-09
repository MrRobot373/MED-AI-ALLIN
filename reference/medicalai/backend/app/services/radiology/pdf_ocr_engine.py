"""
Phase 1 & Phase 2: PDF Extraction Engine & High-Fidelity Text Pipeline.
Extracts digital text and layout using pdfplumber with pypdfium2 high-speed rendering & extraction.
Includes Phase 2: Comprehensive Clinical Section Parser, Measurement & Biometry Extractor,
and Critical Red-Flag Detector.
"""

from pathlib import Path
from typing import Dict, Any, List, Optional
import re


class PdfOcrEngine:
    """
    High-fidelity PDF document parser and text extractor.
    Features:
    - Page-by-page layout & digital text extraction
    - Tabular structure extraction into Markdown tables
    - Top/bottom boilerplate noise reduction (header/footer margin filtering)
    - Fallback page rendering & OCR-ready hook
    - Extraction metadata (page count, char count, method)
    - Phase 2 Deep Clinical Section Parser:
        * patient_study_metadata
        * clinical_indication
        * technique_protocol
        * comparison_priors
        * findings_body
        * impression_conclusion
        * recommendations_followup
        * critical_alert_flags
        * measurements (2D/3D dimensions, HU densities, standard scores)
    """

    # Critical acute conditions that must trigger urgent clinical flags
    CRITICAL_PATTERNS = [
        (r"\b(?:tension\s+)?pneumothorax\b", "PNEUMOTHORAX", "Acute pneumothorax detected. Urgent decompression evaluation required."),
        (r"\b(?:pulmonary\s+embolism|pe|pulmonary\s+thromboembolism)\b", "PULMONARY_EMBOLISM", "Pulmonary embolism or vascular defect noted."),
        (r"\b(?:intracranial\s+hemorrhage|subdural\s+hematoma|epidural\s+hematoma|subarachnoid\s+hemorrhage|sdh|edh|sah)\b", "INTRACRANIAL_HEMORRHAGE", "Acute intracranial hemorrhage or hematoma identified."),
        (r"\b(?:aortic\s+dissection|intramural\s+hematoma|ruptured\s+aneurysm)\b", "AORTIC_DISSECTION", "Acute aortic syndrome / vascular emergency detected."),
        (r"\b(?:pneumoperitoneum|free\s+air\s+under\s+diaphragm|perforated\s+viscus)\b", "PNEUMOPERITONEUM", "Extraluminal free subdiaphragmatic air indicates viscus perforation."),
        (r"\b(?:mass\s+effect|midline\s+shift|uncal\s+herniation)\b", "MASS_EFFECT_HERNIATION", "Significant mass effect or cerebral herniation risk."),
        (r"\b(?:acute\s+fracture|depressed\s+skull\s+fracture|unstable\s+spinal\s+fracture)\b", "ACUTE_FRACTURE", "Acute osseous disruption or traumatic fracture detected."),
    ]

    @staticmethod
    def extract_full_document(pdf_path: Path) -> Dict[str, Any]:
        """
        Extracts comprehensive document information from a PDF:
        Returns:
            {
                "success": bool,
                "full_text": str,
                "pages": List[Dict[str, Any]],
                "tables": List[str], # Markdown formatted tables
                "metadata": {
                    "total_pages": int,
                    "character_count": int,
                    "word_count": int,
                    "extraction_method": str,
                    "has_tables": bool
                }
            }
        """
        pdf_path = Path(pdf_path)
        if not pdf_path.exists():
            return {
                "success": False,
                "full_text": "",
                "pages": [],
                "tables": [],
                "metadata": {
                    "total_pages": 0,
                    "character_count": 0,
                    "word_count": 0,
                    "extraction_method": "error_not_found",
                    "has_tables": False,
                },
            }

        extracted_pages: List[Dict[str, Any]] = []
        all_tables_md: List[str] = []
        full_text_parts: List[str] = []
        used_method = "digital_native"

        # 1. Primary extractor: pdfplumber (retains page coordinates, text blocks, and table grids)
        try:
            import pdfplumber

            with pdfplumber.open(str(pdf_path)) as pdf:
                for idx, page in enumerate(pdf.pages):
                    page_num = idx + 1
                    h = page.height or 792.0
                    w = page.width or 612.0

                    # Standard margin crop to reduce repetitive headers/footers
                    try:
                        cropped = page.crop((0, h * 0.02, w, h * 0.96))
                        page_text = cropped.extract_text() or ""
                    except Exception:
                        page_text = page.extract_text() or ""

                    # Table extraction for this page
                    page_tables = []
                    try:
                        raw_tables = page.extract_tables() or []
                        for tbl in raw_tables:
                            md_tbl = PdfOcrEngine._convert_table_to_markdown(tbl)
                            if md_tbl:
                                page_tables.append(md_tbl)
                                all_tables_md.append(md_tbl)
                    except Exception as tbl_err:
                        print(f"[PdfOcrEngine] table parse warning page {page_num}: {tbl_err}")

                    # Fallback check if page has virtually 0 characters (likely scanned or complex path)
                    if len(page_text.strip()) < 15:
                        pypdf_text = PdfOcrEngine._extract_page_pypdfium(pdf_path, idx)
                        if len(pypdf_text.strip()) > len(page_text.strip()):
                            page_text = pypdf_text
                            used_method = "hybrid"

                    # Normalize whitespace within text
                    clean_text = PdfOcrEngine._clean_extracted_text(page_text)
                    if clean_text:
                        full_text_parts.append(f"--- [Page {page_num}] ---\n{clean_text}")

                    extracted_pages.append({
                        "page_number": page_num,
                        "text": clean_text,
                        "character_count": len(clean_text),
                        "tables": page_tables,
                    })

        except Exception as plumber_err:
            print(f"[PdfOcrEngine] pdfplumber failed, falling back to pypdfium2: {plumber_err}")
            # 2. Secondary fallback: pypdfium2 textpage extraction
            try:
                import pypdfium2 as pdfium

                pdf = pdfium.PdfDocument(str(pdf_path))
                used_method = "pypdfium2_vector"
                for idx in range(len(pdf)):
                    page_num = idx + 1
                    page = pdf[idx]
                    tp = page.get_textpage()
                    raw_txt = tp.get_text_range() or ""
                    clean_txt = PdfOcrEngine._clean_extracted_text(raw_txt)
                    if clean_txt:
                        full_text_parts.append(f"--- [Page {page_num}] ---\n{clean_txt}")
                    extracted_pages.append({
                        "page_number": page_num,
                        "text": clean_txt,
                        "character_count": len(clean_txt),
                        "tables": [],
                    })
            except Exception as pdfium_err:
                print(f"[PdfOcrEngine] pypdfium2 extraction failed: {pdfium_err}")
                used_method = "failed"

        combined_full_text = "\n\n".join(full_text_parts).strip()

        # ── Two-Step Hybrid Recognition Pipeline for Scanned / Non-Digital PDFs ──
        # When a PDF has low digital text density (< 30 chars), run BOTH:
        # Step 1: Local OCR Engine (RapidOCR / PaddleOCR with retry) for bounding text blocks & structural anchors
        # Step 2: Vision LLM Scan for multimodal visual validation and high-fidelity text transcription
        if len(combined_full_text) < 30 and used_method != "failed":
            ocr_text, ocr_method = PdfOcrEngine._attempt_ocr(pdf_path)
            vision_text = PdfOcrEngine._attempt_vision_llm_scan(pdf_path, raw_ocr_hint=ocr_text)

            if vision_text and len(vision_text.strip()) > 30:
                # If Vision LLM transcription succeeded, it is our gold standard
                combined_full_text = vision_text
                used_method = f"two_step_hybrid_recognition ({ocr_method} + vision_llm)" if ocr_text else "vision_llm_only"
            elif ocr_text and len(ocr_text.strip()) > 30:
                combined_full_text = ocr_text
                used_method = ocr_method

        total_words = len(re.findall(r"\b\w+\b", combined_full_text))

        return {
            "success": bool(combined_full_text),
            "full_text": combined_full_text,
            "pages": extracted_pages,
            "tables": all_tables_md,
            "metadata": {
                "total_pages": len(extracted_pages),
                "character_count": len(combined_full_text),
                "word_count": total_words,
                "extraction_method": used_method,
                "has_tables": len(all_tables_md) > 0,
            },
        }

    @staticmethod
    def extract_text_from_pdf(pdf_path: Path) -> str:
        """
        Backward-compatible helper returning plain text.
        """
        doc_info = PdfOcrEngine.extract_full_document(pdf_path)
        return doc_info.get("full_text", "")

    @staticmethod
    def _extract_page_pypdfium(pdf_path: Path, page_index: int) -> str:
        try:
            import pypdfium2 as pdfium
            pdf = pdfium.PdfDocument(str(pdf_path))
            if page_index < len(pdf):
                page = pdf[page_index]
                tp = page.get_textpage()
                return tp.get_text_range() or ""
        except Exception:
            pass
        return ""

    @staticmethod
    def _attempt_ocr(pdf_path: Path) -> tuple[str, str]:
        """
        Runs OCR on rasterized PDF pages using RapidOCR (PaddleOCR neural models under Apache 2.0)
        with a single retry at higher render scale if the first pass fails or yields insufficient text.
        If both attempts fail, returns ("", "ocr_none") so the caller continues with Vision LLM results.
        """
        for attempt, render_scale in enumerate((2.0, 2.5), start=1):
            try:
                from rapidocr_onnxruntime import RapidOCR
                import pypdfium2 as pdfium
                import numpy as np

                engine = RapidOCR()
                pdf = pdfium.PdfDocument(str(pdf_path))
                ocr_blocks = []
                for i in range(len(pdf)):
                    page = pdf[i]
                    bitmap = page.render(scale=render_scale)
                    pil_img = bitmap.to_pil()
                    res, _ = engine(np.array(pil_img))
                    if res:
                        page_lines = [item[1] for item in res if item and len(item) > 1]
                        if page_lines:
                            ocr_blocks.append(f"--- [Page {i + 1} (PaddleOCR)] ---\n" + "\n".join(page_lines))
                joined = "\n\n".join(ocr_blocks)
                if len(joined.strip()) > 30:
                    return joined, "paddle_ocr_neural"
            except Exception as paddle_err:
                print(f"[PdfOcrEngine] RapidOCR attempt {attempt} (scale={render_scale}) failed: {paddle_err}")

        return "", "ocr_none"

    @staticmethod
    def _attempt_vision_llm_scan(pdf_path: Path, raw_ocr_hint: Optional[str] = None) -> str:
        """
        Two-Step Step 2: Multimodal Vision LLM Recognition & Cross-Validation:
        Renders PDF pages as high-resolution images and passes them to the Gemini Multimodal Vision API.
        If initial local OCR captured draft text, it is passed as a structural reference hint
        so the Vision model cross-verifies difficult characters, numbers, and tabular boundaries.
        """
        try:
            from app.config import settings

            # Zero external cloud PHI egress policy: never send patient PDFs to external cloud vision APIs
            if getattr(settings, "STRICT_LOCAL_AI_ONLY", True):
                return ""

            import pypdfium2 as pdfium
            import httpx
            import io
            import base64

            if not settings.USE_CLOUD_VISION or not settings.GEMINI_API_KEY:
                print("[PdfOcrEngine] Vision LLM recognition skipped: external cloud vision disabled.")
                return ""

            pdf = pdfium.PdfDocument(str(pdf_path))
            transcribed_pages = []

            url = f"https://generativelanguage.googleapis.com/v1beta/models/{settings.GEMINI_MODEL}:generateContent?key={settings.GEMINI_API_KEY}"

            hint_text = ""
            if raw_ocr_hint and len(raw_ocr_hint.strip()) > 10:
                hint_text = (
                    f"\n\nReference Draft OCR Stream (Use to resolve ambiguous tokens, but correct all mistakes):\n"
                    f"\"\"\"\n{raw_ocr_hint[:1500]}\n\"\"\""
                )

            # Transcribe up to first 5 pages to respect token limits
            max_pages = min(len(pdf), 5)
            for i in range(max_pages):
                page = pdf[i]
                bitmap = page.render(scale=1.5)
                pil_img = bitmap.to_pil()

                buf = io.BytesIO()
                pil_img.save(buf, format="JPEG", quality=85)
                b64_data = base64.b64encode(buf.getvalue()).decode("utf-8")

                prompt = (
                    "You are a clinical document transcription and recognition engine (Step 2 of a two-step hybrid OCR pipeline). "
                    "Extract all medical text and tabular data from this scanned report image with maximum precision. "
                    "Pay extreme attention to:\n"
                    "1. Clinical measurements and dimensions (e.g. 1.8 cm, 42 HU, 8 mm)\n"
                    "2. Anatomical terms and laterality (Right vs Left)\n"
                    "3. Patient demographics (Name, ID, Age, Gender)\n"
                    "4. Numbered findings, impressions, and diagnostic score categories\n"
                    "5. Output any tabular grids as clean Markdown tables.\n"
                    "Do not provide conversational commentary, greetings, or conclusions. "
                    "Output ONLY the complete, extracted clinical document text verbatim."
                    f"{hint_text}"
                )

                payload = {
                    "contents": [{
                        "parts": [
                            {"text": prompt},
                            {"inline_data": {"mime_type": "image/jpeg", "data": b64_data}}
                        ]
                    }],
                    "generationConfig": {
                        "temperature": 0.1,
                        "maxOutputTokens": 2048,
                    }
                }

                resp = httpx.post(url, json=payload, timeout=25.0)
                if resp.status_code == 200:
                    cand = resp.json().get("candidates", [])
                    if cand and "content" in cand[0]:
                        parts = cand[0]["content"].get("parts", [])
                        if parts and "text" in parts[0]:
                            transcribed_text = parts[0]["text"].strip()
                            if transcribed_text:
                                transcribed_pages.append(f"--- [Page {i + 1} (Vision LLM Scan)] ---\n{transcribed_text}")
                                from app.services.radiology.ai_analyzer import log_raw_ai_response
                                log_raw_ai_response(
                                    stage=f"PDF OCR Page {i + 1}",
                                    provider="Google Gemini Vision",
                                    model=settings.GEMINI_MODEL or "default",
                                    raw_output=transcribed_text,
                                    image_path=pdf_path,
                                    status_code=resp.status_code,
                                )
                else:
                    from app.services.radiology.ai_analyzer import log_raw_ai_response
                    log_raw_ai_response(
                        stage=f"PDF OCR Page {i + 1}",
                        provider="Google Gemini Vision",
                        model=settings.GEMINI_MODEL or "default",
                        raw_output=resp.text,
                        image_path=pdf_path,
                        status_code=resp.status_code,
                        is_error=True,
                    )
                    print(f"[PdfOcrEngine] Vision LLM page {i + 1} status {resp.status_code}: {resp.text[:120]}")

            return "\n\n".join(transcribed_pages)

        except Exception as vision_err:
            print(f"[PdfOcrEngine] Vision LLM fallback error: {vision_err}")
            return ""

    @staticmethod
    def _clean_extracted_text(raw_text: str) -> str:
        """
        Normalizes excessive blank lines, carriage returns, and unusual characters.
        """
        if not raw_text:
            return ""
        text = raw_text.replace("\r\n", "\n").replace("\r", "\n")
        text = re.sub(r"\n{3,}", "\n\n", text)
        lines = [line.strip() for line in text.split("\n")]
        return "\n".join(lines).strip()

    @staticmethod
    def _convert_table_to_markdown(table_rows: List[List[Any]]) -> Optional[str]:
        """
        Converts a 2D matrix of table cells into a clean Markdown table string.
        """
        if not table_rows or len(table_rows) < 2:
            return None

        cleaned_rows = []
        for row in table_rows:
            if not row:
                continue
            cells = [
                str(cell).replace("\n", " ").replace("|", "\\|").strip()
                if cell is not None else ""
                for cell in row
            ]
            if any(c != "" for c in cells):
                cleaned_rows.append(cells)

        if len(cleaned_rows) < 2:
            return None

        col_count = max(len(r) for r in cleaned_rows)
        normalized_rows = [
            r + [""] * (col_count - len(r))
            for r in cleaned_rows
        ]

        header = normalized_rows[0]
        separator = ["---"] * col_count
        body = normalized_rows[1:]

        md_lines = [
            "| " + " | ".join(header) + " |",
            "| " + " | ".join(separator) + " |",
        ]
        for row in body:
            md_lines.append("| " + " | ".join(row) + " |")

        return "\n".join(md_lines)

    # ─────────────────────────────────────────────────────────────
    # PHASE 2: DEEP CLINICAL SECTION & MEASUREMENT PARSER
    # ─────────────────────────────────────────────────────────────

    @staticmethod
    def extract_measurements(text: str) -> List[Dict[str, Any]]:
        """
        Identifies spatial dimensions (2D/3D in mm, cm), Hounsfield unit densities (HU),
        and clinical scores (BI-RADS, TI-RADS, Fleischner).
        """
        found_measurements: List[Dict[str, Any]] = []
        if not text:
            return found_measurements

        # 1. 2D / 3D dimensions e.g. "12 x 8 mm", "2.4 x 1.8 x 1.2 cm", "14mm", "3.5 cm"
        dim_regex = re.compile(
            r"(?P<structure>[A-Za-z0-9\-\s]{3,30}?)?\s*(?:measuring|measures|measured|size\s*of|diameter\s*of)?\s*"
            r"(?P<dim>\b\d+(?:\.\d+)?\s*(?:x\s*\d+(?:\.\d+)?(?:\s*x\s*\d+(?:\.\d+)?)?)?\s*(?:mm|cm)\b)",
            re.IGNORECASE,
        )
        for m in dim_regex.finditer(text):
            dim_str = m.group("dim").strip()
            raw_structure = (m.group("structure") or "").strip()
            # Clean structure name
            clean_struct = re.sub(r"^(?:is|are|a|an|the|with|and|of|seen|in|at)\s+", "", raw_structure, flags=re.IGNORECASE)
            clean_struct = clean_struct.strip(" ,:;\n")
            if not clean_struct or len(clean_struct) < 2:
                clean_struct = "Target Lesion / Anatomical Structure"

            found_measurements.append({
                "type": "dimension",
                "value": dim_str,
                "structure": clean_struct,
                "unit": "cm" if "cm" in dim_str.lower() else "mm",
            })

        # 2. Hounsfield Unit (HU) density e.g. "45 HU", "-80 to -100 HU", "30 Hounsfield Units"
        hu_regex = re.compile(
            r"(?P<structure>[A-Za-z0-9\-\s]{3,25}?)?\s*(?:attenuation|density)?\s*(?:of)?\s*"
            r"(?P<hu>[+-]?\d+(?:\.\d+)?(?:\s*(?:to|-)\s*[+-]?\d+(?:\.\d+)?)?)\s*(?:hu|hounsfield\s+units?)\b",
            re.IGNORECASE,
        )
        for m in hu_regex.finditer(text):
            hu_val = m.group("hu").strip()
            raw_structure = (m.group("structure") or "").strip().strip(" ,:;\n")
            found_measurements.append({
                "type": "density",
                "value": f"{hu_val} HU",
                "structure": raw_structure if raw_structure else "Attenuating Region",
                "unit": "HU",
            })

        # 3. Categorical clinical score extraction (BI-RADS, TI-RADS, LI-RADS, etc.)
        score_regex = re.compile(
            r"\b(?P<system>BI-?RADS|TI-?RADS|LI-?RADS|PI-?RADS|RECIST|LUNG-?RADS)\s*(?:CATEGORY|CLASS|SCORE)?\s*[:\-]?\s*(?P<val>[0-6][a-c]?)\b",
            re.IGNORECASE,
        )
        for m in score_regex.finditer(text):
            found_measurements.append({
                "type": "clinical_score",
                "value": f"{m.group('system').upper()} {m.group('val').upper()}",
                "structure": f"{m.group('system').upper()} Diagnostic Classification",
                "unit": "Score",
            })

        # Remove duplicate value+structure entries
        unique_measurements = []
        seen = set()
        for item in found_measurements:
            key = (item["type"], item["value"].lower(), item["structure"].lower())
            if key not in seen:
                seen.add(key)
                unique_measurements.append(item)

        return unique_measurements

    @staticmethod
    def detect_critical_flags(text: str) -> List[Dict[str, str]]:
        """
        Scans clinical text for critical/emergent acute findings requiring immediate physician alert.
        """
        flags: List[Dict[str, str]] = []
        if not text:
            return flags

        # Lookbehind / preceding negation detection
        negation_pattern = re.compile(
            r"(?:\bno\b|\bwithout\b|\bnegative\s+for\b|\bdenies\b|\babsence\s+of\b|\bno\s+e/o\b|\bno\s+evidence\s+of\b|\bruled?\s+out\b|\bunlikely\b|\bfree\s+of\b)[\w\s,]{0,35}$",
            re.IGNORECASE,
        )

        for pattern, flag_code, description in PdfOcrEngine.CRITICAL_PATTERNS:
            for match in re.finditer(pattern, text, re.IGNORECASE):
                start_idx = max(0, match.start() - 60)
                preceding_text = text[start_idx:match.start()].strip()
                # Check if preceding words in sentence negate this finding
                # Also ensure there is no period/semicolon between negation and finding
                last_clause = re.split(r"[\.\;\n]", preceding_text)[-1].strip()
                if negation_pattern.search(last_clause):
                    continue

                flags.append({
                    "flag_code": flag_code,
                    "matched_text": match.group(0),
                    "description": description,
                    "severity": "CRITICAL",
                })

        return flags

    @staticmethod
    def extract_study_metadata(raw_text: str) -> Dict[str, str]:
        """
        Extracts patient demographics, accession, exam date, and modality markers from headers.
        """
        meta: Dict[str, str] = {
            "patient_name": "",
            "patient_id": "",
            "age": "",
            "gender": "",
            "exam_date": "",
            "accession_id": "",
            "referring_physician": "",
            "modality_detected": "",
            "body_region_detected": "",
        }

        # Patient Name
        pname_m = re.search(r"(?:patient\s+name|name)[\s:]+([A-Za-z\.\s]{3,40})(?=\s+(?:pid|id|age|sex|gender|\n|\Z))", raw_text, re.IGNORECASE)
        if pname_m:
            meta["patient_name"] = pname_m.group(1).strip()
        else:
            pname_alt = re.search(r"^([A-Z][a-zA-Z\.\s]{2,35}?)\s+PID\s*:", raw_text, re.MULTILINE)
            if pname_alt:
                meta["patient_name"] = pname_alt.group(1).strip()

        # Patient ID / PID
        pid_m = re.search(r"\b(?:patient\s+id|pid|mrn)\s*:\s*([A-Za-z0-9\-_]{2,20})", raw_text, re.IGNORECASE)
        if pid_m:
            meta["patient_id"] = pid_m.group(1).strip()

        # Age
        age_m = re.search(r"\b(?:age)\s*:\s*(\d{1,3})\s*(?:years?|y|yrs?)?", raw_text, re.IGNORECASE)
        if age_m:
            meta["age"] = age_m.group(1).strip()

        # Gender / Sex
        gender_m = re.search(r"(?:gender|sex)[\s:]+(male|female|other|m|f)\b", raw_text, re.IGNORECASE)
        if gender_m:
            g = gender_m.group(1).strip().capitalize()
            meta["gender"] = "Male" if g in ["M", "Male"] else ("Female" if g in ["F", "Female"] else g)

        # Exam / Study Date
        date_m = re.search(r"(?:study\s+date|date\s+of\s+exam|date|registered\s+on|reported\s+on)[\s:]+([0-9]{1,2}[-/\.][0-9]{1,2}[-/\.][0-9]{2,4}|[0-9]{1,2}\s+[A-Za-z]{3,9},?\s+[0-9]{2,4})", raw_text, re.IGNORECASE)
        if date_m:
            meta["exam_date"] = date_m.group(1).strip()

        # Accession / Appointment ID
        apt_m = re.search(r"(?:apt\s+id|accession(?:\s+no)?|exam\s+id)[\s:]+([A-Za-z0-9\-_]+)", raw_text, re.IGNORECASE)
        if apt_m:
            meta["accession_id"] = apt_m.group(1).strip()

        # Referring Doctor
        doc_m = re.search(r"(?:ref(?:erred)?\.?\s+by|ordering\s+physician|referring\s+doctor)[\s:]+([A-Za-z\.\s]{3,35})", raw_text, re.IGNORECASE)
        if doc_m:
            meta["referring_physician"] = doc_m.group(1).strip()

        # Modality detection
        for mod in ["MRI", "CT SCAN", "CT", "X-RAY", "X RAY", "ULTRASOUND", "SONOGRAPHY", "USG", "MAMMOGRAPHY"]:
            if re.search(rf"\b{mod}\b", raw_text, re.IGNORECASE):
                meta["modality_detected"] = mod.replace("X RAY", "X-Ray").replace("USG", "Sonography").upper()
                break

        # Anatomical region detection
        for reg in ["CHEST", "BRAIN", "ELBOW JOINT", "KNEE", "ABDOMEN", "PELVIS", "LUMBAR SPINE", "CERVICAL SPINE", "THORACIC"]:
            if re.search(rf"\b{reg}\b", raw_text, re.IGNORECASE):
                meta["body_region_detected"] = reg.title()
                break

        return meta

    @staticmethod
    def segment_report(raw_text: str) -> Dict[str, Any]:
        """
        Phase 2 Comprehensive Clinical Section Parser:
        Segments unstructured radiologist report text into standard clinical sections:
        - patient_metadata
        - clinical_indication
        - technique_protocol
        - comparison_priors
        - findings_body
        - impression_conclusion
        - recommendations_followup
        - critical_alert_flags
        - measurements
        - full_text
        """
        if not raw_text:
            return {
                "patient_metadata": {},
                "clinical_indication": "",
                "technique_protocol": "",
                "comparison_priors": "",
                "findings_body": "",
                "impression_conclusion": "",
                "recommendations_followup": "",
                "critical_alert_flags": [],
                "measurements": [],
                "full_text": "",
            }

        sections: Dict[str, Any] = {
            "patient_metadata": PdfOcrEngine.extract_study_metadata(raw_text),
            "clinical_indication": "",
            "technique_protocol": "",
            "comparison_priors": "",
            "findings_body": "",
            "impression_conclusion": "",
            "recommendations_followup": "",
            "critical_alert_flags": PdfOcrEngine.detect_critical_flags(raw_text),
            "measurements": PdfOcrEngine.extract_measurements(raw_text),
            "full_text": raw_text.strip(),
        }

        # Multi-pattern regex for clinical sections
        # Headers that mark section boundaries
        ALL_HEADERS = r"(?:clinical\s+indication|history|indication|reason\s+for\s+exam|technique|protocol|view|comparison|prior\s+exams?|findings|observations|examination|scan\s+details|impression|conclusion|summary|opinion|interpretation|recommendations?|follow-?up|reported\s+by|radiologist|\Z)"

        flags = re.IGNORECASE | re.DOTALL

        # 1. Clinical Indication / Reason for Exam
        ind_pattern = rf"(?:clinical\s+indication|clinical\s+history|indication|reason\s+for\s+(?:exam|study))[\s:]+(.*?)(?={ALL_HEADERS})"
        ind_m = re.search(ind_pattern, raw_text, flags)
        if ind_m:
            sections["clinical_indication"] = ind_m.group(1).strip()

        # 2. Technique / Protocol / View
        tech_pattern = rf"(?:technique|protocol|scan\s+technique|view)[\s:]+(.*?)(?={ALL_HEADERS})"
        tech_m = re.search(tech_pattern, raw_text, flags)
        if tech_m:
            sections["technique_protocol"] = tech_m.group(1).strip()

        # 3. Comparison / Prior Studies
        comp_pattern = rf"(?:comparison|prior\s+examinations?|prior\s+studies|compared\s+to)[\s:]+(.*?)(?={ALL_HEADERS})"
        comp_m = re.search(comp_pattern, raw_text, flags)
        if comp_m:
            sections["comparison_priors"] = comp_m.group(1).strip()

        # 4. Findings / Observations
        find_pattern = rf"(?:findings|observations|examination\s+findings|scan\s+details)[\s:]+(.*?)(?=(?:impression|conclusion|summary|opinion|recommendations?|reported\s+by|\Z))"
        find_m = re.search(find_pattern, raw_text, flags)
        if find_m:
            sections["findings_body"] = find_m.group(1).strip()
        else:
            # Fallback if no explicit FINDINGS keyword: extract text preceding IMPRESSION
            imp_pos = re.search(r"(?:impression|conclusion|summary)[\s:]", raw_text, flags)
            if imp_pos:
                sections["findings_body"] = raw_text[:imp_pos.start()].strip()
            else:
                sections["findings_body"] = raw_text.strip()

        # 5. Impression / Conclusion / Opinion
        imp_pattern = rf"(?:impression|conclusion|summary\s+impression|opinion|interpretation)[\s:]+(.*?)(?=(?:recommendations?|follow-?up|reported\s+by|dr\.|doctor|radiologist|thanks\s+for|\Z))"
        imp_m = re.search(imp_pattern, raw_text, flags)
        if imp_m:
            sections["impression_conclusion"] = imp_m.group(1).strip()

        # 6. Recommendations / Follow-up
        rec_pattern = rf"(?:recommendations?|suggested\s+follow-?up|clinical\s+recommendations?|plan)[\s:]+(.*?)(?=(?:reported\s+by|dr\.|doctor|radiologist|\Z))"
        rec_m = re.search(rec_pattern, raw_text, flags)
        if rec_m:
            sections["recommendations_followup"] = rec_m.group(1).strip()

        return sections


pdf_ocr_engine = PdfOcrEngine()
