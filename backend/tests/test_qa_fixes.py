"""Regressions for what the whole-platform test of 2026-12-16 found (docs/TEST_ISSUES.md)."""

from __future__ import annotations

import asyncio
from datetime import timedelta

import pytest

from app.core.clock import today as clinic_today
from app.core.permissions import TEMPLATES
from app.models import Medication
from tests.conftest import create_patient, hdb
from tests.test_isolation import PW_B, _as, _second_hospital


def test_a_course_that_ends_later_is_not_shown_as_stopped(admin):
    """QA-02: a 5-day course prescribed today appeared on the timeline as 'Stopped' five days ahead."""
    p = create_patient(admin, mrn="QA-TL")
    db = hdb()
    db.add(Medication(patient_id=p["id"], name="Azithral 500", status="active", start_date=clinic_today(),
                      end_date=clinic_today() + timedelta(days=5)))  # fmt: skip
    db.add(Medication(patient_id=p["id"], name="Old course", status="stopped", start_date=clinic_today() - timedelta(days=20),
                      end_date=clinic_today() - timedelta(days=10)))  # fmt: skip
    db.commit()
    items = admin.get(f"/api/patients/{p['id']}/timeline", params={"kinds": "medication"}).json()
    items = items if isinstance(items, list) else items["items"]
    titles = [i["title"] for i in items]
    assert "Stopped Azithral 500" not in titles and "Stopped Old course" in titles
    started = next(i for i in items if i["title"] == "Started Azithral 500")
    assert "until" in (started.get("detail") or started.get("subtitle") or str(started))


def test_another_hospitals_patient_lists_answer_not_found(admin, client):
    """QA-04: documents, prescriptions, orders and letters of another hospital's patient gave an empty 200."""
    p = create_patient(admin, mrn="QA-ISO")
    _second_hospital()
    _as(client, "admin@city.local", PW_B, hospital="CITY")
    for sub in ("documents", "prescriptions", "orders", "letters", "timeline"):
        r = client.get(f"/api/patients/{p['id']}/{sub}")
        assert r.status_code == 404, (sub, r.status_code, r.text)


def test_treating_specialists_see_each_others_reports():
    """QA-03: the cardiologist template could not see scans, the radiologist template could not see ECGs."""
    perms = {t["key"]: set(t["permissions"]) for t in TEMPLATES}
    assert "imaging.view" in perms["cardiologist"]
    assert "ecg.view" in perms["radiologist"]


async def test_reading_a_report_holds_no_write_lock_while_waiting_for_the_ai(admin, monkeypatch):
    """QA-01: a second upload failed with 'database is locked' while the first report waited on the embedder."""
    import app.rag.indexing as indexing
    from app import db as app_db
    from app.services import documents

    p = create_patient(admin, mrn="QA-LOCK")
    from tests.conftest import lab_pdf

    r = admin.post(
        f"/api/patients/{p['id']}/documents",
        files={
            "file": ("a.pdf", lab_pdf("A B", "QA-LOCK", [("Haemoglobin", "13.1", "g/dL", "12-16")]), "application/pdf")
        },
    )
    doc_id = r.json()["id"]
    seen: list[bool] = []
    real = indexing.index_chunks

    async def slow_index(db, document, chunks):
        # while the model "works", another session must be able to write straight away
        other = app_db.hospital_session(document.hospital_id)
        try:
            other.execute(app_db.text("PRAGMA busy_timeout=200")) if other.bind.dialect.name == "sqlite" else None
            from app.models import Patient

            other.get(Patient, document.patient_id).notes = "written while the report was being read"
            other.commit()
            seen.append(True)
        finally:
            other.close()
        await asyncio.sleep(0)
        await real(db, document, chunks)

    monkeypatch.setattr(indexing, "index_chunks", slow_index)
    await documents.process(doc_id, hdb().get(documents.Document, doc_id).hospital_id)
    assert seen == [True]


def test_seed_runs_as_the_app_user_before_touching_data(monkeypatch):
    """`docker compose exec app python -m app.seed …` runs as root. A file the seed wrote as root (the audit key)
    could not be read by the app afterwards, and every sign-in failed. The seed now drops to the app's user first."""
    import app.cli as cli
    from app import seed

    class Dropped(Exception):
        pass

    def fake_drop():
        raise Dropped

    monkeypatch.setattr(cli, "_drop_root", fake_drop)
    with pytest.raises(Dropped):
        seed.main(["seed", "demo"])
