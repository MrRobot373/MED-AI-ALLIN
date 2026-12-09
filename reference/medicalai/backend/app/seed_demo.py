"""
Database initial population script creating sample patients and historical studies
for demonstrating longitudinal trend velocities, silent progressions, and contradiction alerts.
"""

import asyncio
from datetime import date
import uuid

from app.database import engine, async_session, Base
import app.models  # noqa: F401
from app.models.patient import Patient
from app.modules.radiology.models import (
    RadiologyReport,
    RadiologyMetric,
    RadiologyAlert,
)


async def seed_data():
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)

    async with async_session() as db:
        # Check if seed patient exists
        existing = await db.get(Patient, "demo-patient-001")
        if existing:
            print("Seed patient already exists.")
            return

        # 1. Create Patient
        patient = Patient(
            patient_id="demo-patient-001",
            mrn="MRN-78421",
            full_name="Eleanor Vance",
            dob=date(1968, 5, 14),
            gender="Female",
        )
        db.add(patient)

        # 2. Report 1 (Year 2024 - Baseline USG)
        rep1_id = "rep-2024-usg"
        rep1 = RadiologyReport(
            report_id=rep1_id,
            patient_id=patient.patient_id,
            study_date=date(2024, 3, 10),
            modality="USG",
            body_region="Abdomen & Pelvis",
            report_file_path="./uploads/demo_rep1_2024.pdf",
            scan_image_paths=[],
            raw_ocr_text="Liver: Normal size, 13.4 cm. Kidneys: Normal bipolar length. Right kidney: 10.8 cm, cortical thickness: 9.5 mm.",
            ocr_confidence=0.98,
        )
        db.add(rep1)

        # 3. Report 2 (Year 2025 - Intermediate USG)
        rep2_id = "rep-2025-usg"
        rep2 = RadiologyReport(
            report_id=rep2_id,
            patient_id=patient.patient_id,
            study_date=date(2025, 6, 18),
            modality="USG",
            body_region="Abdomen & Pelvis",
            report_file_path="./uploads/demo_rep2_2025.pdf",
            scan_image_paths=[],
            raw_ocr_text="Liver: 14.1 cm. Right kidney: 9.8 cm, cortical thickness: 8.0 mm.",
            ocr_confidence=0.97,
        )
        db.add(rep2)

        # 4. Report 3 (Year 2026 - Recent USG with Silent Shift)
        rep3_id = "rep-2026-usg"
        rep3 = RadiologyReport(
            report_id=rep3_id,
            patient_id=patient.patient_id,
            study_date=date(2026, 10, 12),
            modality="USG",
            body_region="Abdomen & Pelvis",
            report_file_path="./uploads/demo_rep3_2026.pdf",
            scan_image_paths=[],
            raw_ocr_text="Liver span: 14.9 cm. Right kidney cortical thickness: 7.2 mm. Incidental 11 mm simple cyst in right hepatic lobe, follow-up recommended in 90 days.",
            ocr_confidence=0.99,
        )
        db.add(rep3)

        # Metrics for Renal Cortical Thickness (Demonstrating Silent Shift from 9.5mm -> 8.0mm -> 7.2mm)
        m1 = RadiologyMetric(
            metric_id=str(uuid.uuid4()),
            report_id=rep1_id,
            patient_id=patient.patient_id,
            study_date=date(2024, 3, 10),
            canonical_metric="renal_cortical_thickness_mm",
            anatomical_site="Right Kidney",
            laterality="Right",
            numeric_value=9.5,
            unit="mm",
            ref_min=7.0,
            ref_max=11.0,
            delta_prev_pct=0.0,
            delta_baseline_pct=0.0,
            alert_level="NORMAL",
            raw_text_quote="cortical thickness: 9.5 mm",
        )
        m2 = RadiologyMetric(
            metric_id=str(uuid.uuid4()),
            report_id=rep2_id,
            patient_id=patient.patient_id,
            study_date=date(2025, 6, 18),
            canonical_metric="renal_cortical_thickness_mm",
            anatomical_site="Right Kidney",
            laterality="Right",
            numeric_value=8.0,
            unit="mm",
            ref_min=7.0,
            ref_max=11.0,
            delta_prev_pct=-15.79,
            delta_baseline_pct=-15.79,
            alert_level="SILENT_SHIFT",
            raw_text_quote="cortical thickness: 8.0 mm",
        )
        m3 = RadiologyMetric(
            metric_id=str(uuid.uuid4()),
            report_id=rep3_id,
            patient_id=patient.patient_id,
            study_date=date(2026, 10, 12),
            canonical_metric="renal_cortical_thickness_mm",
            anatomical_site="Right Kidney",
            laterality="Right",
            numeric_value=7.2,
            unit="mm",
            ref_min=7.0,
            ref_max=11.0,
            delta_prev_pct=-10.0,
            delta_baseline_pct=-24.21,
            alert_level="SILENT_SHIFT",
            raw_text_quote="Right kidney cortical thickness: 7.2 mm",
        )
        db.add_all([m1, m2, m3])

        # Active Alerts
        alert1 = RadiologyAlert(
            alert_id=str(uuid.uuid4()),
            report_id=rep3_id,
            patient_id=patient.patient_id,
            alert_type="SILENT_PROGRESSION",
            severity="WARNING",
            title="Silent Trajectory Shift: Right Renal Cortical Thinning (-24.2%)",
            explanation="Cortical thickness degraded from 9.5 mm (2024) to 7.2 mm (2026), approaching the lower threshold (7.0 mm).",
            source_quote="Right kidney cortical thickness: 7.2 mm",
        )
        alert2 = RadiologyAlert(
            alert_id=str(uuid.uuid4()),
            report_id=rep3_id,
            patient_id=patient.patient_id,
            alert_type="FOLLOWUP_REQUIRED",
            severity="INFO",
            title="Unclosed Incidentaloma Loop: 11 mm Hepatic Lesion",
            explanation="Follow-up ultrasound recommended within 90 days to verify lesion stability.",
            source_quote="Incidental 11 mm simple cyst in right hepatic lobe, follow-up recommended in 90 days",
            due_date=date(2027, 1, 10),
        )
        db.add_all([alert1, alert2])

        await db.commit()
        print("Seed data successfully initialized for demo-patient-001!")


if __name__ == "__main__":
    asyncio.run(seed_data())
