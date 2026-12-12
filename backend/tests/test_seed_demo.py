"""M10.4: the demo's openly licensed scans become imaging studies and its ECG signals are pre-read by the engine."""

from __future__ import annotations

from sqlalchemy import func, select

from app.models import Document, EcgRecording, ImagingStudy
from app.seed import seed_patients, seed_studies, seed_users
from tests.conftest import hdb


def test_demo_scans_and_ecgs(client):
    db = hdb()
    try:
        doctor = seed_users(db)
        seed_patients(db, doctor)
        assert not db.scalars(select(Document).where(Document.filename.like("%.dcm"))).all()  # not as documents
        assert seed_studies(db, doctor) == 15
        studies = db.scalars(select(ImagingStudy)).all()
        assert len(studies) == 13 and all(s.study_date and s.modality for s in studies)
        hrct = next(s for s in studies if s.title == "HRCT chest")
        assert hrct.modality == "ct" and len(hrct.images) == 2
        assert {s.modality for s in studies if s.title == "Fetal head"} == {"ultrasound"}
        recs = {r.kind: r for r in db.scalars(select(EcgRecording))}
        # PTB-XL 4335: the cardiologists labelled it atrial fibrillation; the engine flags it the same way
        assert recs["ecg12"].status == "new" and "Atrial fibrillation" in (recs["ecg12"].priority_reason or "")
        assert recs["holter"].status == "new" and recs["ecg12"].recorded_at.date().isoformat() == "2026-08-02"
        assert seed_studies(db, doctor) == 0  # again: nothing new
        assert db.scalar(select(func.count()).select_from(ImagingStudy)) == 13
    finally:
        db.close()
