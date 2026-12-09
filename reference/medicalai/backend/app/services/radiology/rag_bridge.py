"""
Phase 5: Automated RAG Bridge.
Converts doctor-approved diagnostic findings, biometric measurements, and alerts
into structured, metadata-dense Markdown ready for Module 2 (Patient History Vector DB).
"""

from typing import Dict, Any
from datetime import datetime


class RagBridge:
    @staticmethod
    def format_for_vector_db(
        patient_id: str,
        patient_name: str,
        scan_id: str,
        study_date: datetime,
        modality: str,
        anatomical_region: str,
        clinical_indication: str,
        findings_data: Dict[str, Any],
        verified_by: str,
        doctor_notes: str = "",
    ) -> str:
        """
        Creates a high-density, semantic clinical markdown document.
        Module 2's embedding pipeline directly consumes this format.
        """
        date_str = study_date.strftime("%Y-%m-%d %H:%M")
        
        exec_summary = findings_data.get("executive_summary", [])
        if isinstance(exec_summary, list):
            summary_md = "\n".join([f"- {s}" for s in exec_summary])
        else:
            summary_md = f"- {exec_summary}"

        red_flags = findings_data.get("critical_red_flags", [])
        red_flag_md = "None reported."
        if red_flags:
            red_flag_md = "\n".join([
                f"- **[{rf.get('severity', 'CRITICAL')}]** {rf.get('flag')}: {rf.get('recommended_action')}"
                for rf in red_flags
            ])

        measurements = findings_data.get("key_measurements", [])
        meas_md = "No critical measurements recorded."
        if measurements:
            meas_md = "| Measurement | Value | Reference Range | Status |\n|---|---|---|---|\n"
            for m in measurements:
                status = "ABNORMAL" if m.get("is_abnormal") else "Normal"
                meas_md += f"| {m.get('name')} | {m.get('value_raw')} | {m.get('normal_reference_range')} | {status} |\n"

        systematic = findings_data.get("systematic_findings", [])
        sys_md = ""
        if systematic:
            sys_md = "| Organ / Region | Protocol Category | Status | Finding |\n|---|---|---|---|\n"
            for f in systematic:
                sys_md += f"| {f.get('organ_or_region')} | {f.get('category')} | {f.get('status')} | {f.get('observation')} |\n"

        diffs = findings_data.get("differential_considerations", [])
        diff_md = ", ".join(diffs) if diffs else "None"

        next_steps = findings_data.get("recommended_next_steps", [])
        steps_md = "\n".join([f"- {step}" for step in next_steps]) if next_steps else "Routine follow-up."

        markdown_doc = f"""# CLINICAL STUDY: {modality.upper()} — {anatomical_region.upper()}
**Patient ID:** `{patient_id}` | **Patient Name:** {patient_name}  
**Study Date:** {date_str} | **Scan ID:** `{scan_id}`  
**Indication:** {clinical_indication or 'Diagnostic evaluation'}  
**Status:** Clinically Verified by {verified_by}  

---

## 1. Executive Summary
{summary_md}

## 2. Critical Red Flags
{red_flag_md}

## 3. Quantitative Measurements & Biomarkers
{meas_md}

## 4. Systematic Protocol Findings
{sys_md}

## 5. Differential Considerations
{diff_md}

## 6. Recommended Next Steps
{steps_md}

## 7. Attending Physician Verification & Notes
- **Verified By:** {verified_by}
- **Clinical Addendum:** {doctor_notes or 'No addendum added.'}
- **RAG Status:** Synchronized with Vector Store for Longitudinal Q&A
"""
        return markdown_doc.strip()


rag_bridge = RagBridge()
