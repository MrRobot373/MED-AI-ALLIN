"""Live Assist (M7b): device keys, gateway ingest, analysis of the last minute, advisory flags, silent mode,
acknowledgement, the board and isolation between hospitals."""

from __future__ import annotations

import numpy as np
import pytest

from app.services.ecg import live
from tests.conftest import create_patient, login, make_user
from tests.test_ecg_module import FIX

STRIP = FIX["strip"]  # MIT-BIH 233, 360 Hz, 60 s
NURSE = ["clinical.read", "ecg.live.view"]


@pytest.fixture(autouse=True)
def _clean():
    live.reset()
    yield
    live.reset()


def _push(client, token, x, fs=360, chunk=360, vitals=None):
    for i in range(0, len(x) - chunk + 1, chunk):
        body = {
            "fs": fs,
            "samples": [round(float(v), 4) for v in x[i : i + chunk]],
            **({"vitals": vitals} if vitals else {}),
        }
        r = client.post("/api/ecg/live/ingest", json=body, headers={"X-Device-Token": token})
        assert r.status_code == 200, r.text


def _bed(admin, bed="ICU-4", silent=False, patient_id=None):
    r = admin.post(
        "/api/ecg/live/beds",
        json={"bed": bed, "unit": "ICU", "label": "Bed 4", "silent": silent, "patient_id": patient_id},
    )
    assert r.status_code == 201, r.text
    return r.json()["id"], r.json()["device_key"]


def _nurse(admin) -> None:
    make_user("nurse@test.local", "viewer")
    role = admin.post("/api/roles", json={"name": "ICU nurse", "base_role": "viewer", "permissions": NURSE}).json()
    from sqlalchemy import select

    from app.models import User
    from tests.conftest import hdb

    db = hdb()
    try:
        uid = db.scalars(select(User.id).where(User.email == "nurse@test.local")).one()
    finally:
        db.close()
    assert admin.patch(f"/api/users/{uid}", json={"role_id": role["id"]}).status_code == 200


def _analyse(bed_id):
    stream = live._streams[bed_id]
    found = live.analyse(stream, force=True)
    from app.models import EcgLiveBed
    from tests.conftest import hdb

    db = hdb()
    try:
        live.record_flags(db, db.get(EcgLiveBed, bed_id), found)
    finally:
        db.close()


def test_stream_is_analysed_and_shown_on_the_board(admin):
    pid = create_patient(admin, mrn="L-1", first="Kavita", last="Joshi")["id"]
    bed_id, token = _bed(admin, patient_id=pid)
    assert token.startswith("lv_") and "device_key" not in admin.get("/api/ecg/live/beds").json()[0]
    wrong = admin.post(
        "/api/ecg/live/ingest", json={"fs": 360, "samples": [0.0] * 360}, headers={"X-Device-Token": "lv_wrong"}
    )
    assert wrong.status_code == 401
    assert (
        admin.post(
            "/api/ecg/live/ingest", json={"fs": 20, "samples": [0.0]}, headers={"X-Device-Token": token}
        ).status_code
        == 422
    )
    _push(admin, token, STRIP, vitals={"spo2": 97, "abp_sys": 118, "abp_dia": 72})
    _analyse(bed_id)
    board = admin.get("/api/ecg/live/board").json()
    bed = board["beds"][0]
    assert bed["status"] == "analysing" and 50 < bed["hr"] < 130 and bed["vitals"]["spo2"] == 97
    assert bed["patient"]["mrn"] == "L-1" and board["silent_site"] is True and bed["silent"] is False
    assert {f["kind"] for f in bed["flags"]} <= set(live.FLAG_KINDS)
    tr = admin.get(f"/api/ecg/live/beds/{bed_id}/trace?seconds=10").json()
    assert tr["fs"] == 120 and len(tr["samples"]) == 1200


def test_pause_is_flagged_reviewed_and_audited(admin):
    _nurse(admin)
    bed_id, token = _bed(admin)
    flat = np.full(360 * 4, float(np.median(STRIP))) + np.random.default_rng(1).normal(0, 0.005, 360 * 4)
    _push(admin, token, np.concatenate([STRIP[: 360 * 40], flat, STRIP[360 * 40 :]]))
    _analyse(bed_id)
    _analyse(bed_id)  # the same ongoing pause stays one flag
    login(admin, "nurse@test.local", "Password@123")
    flags = admin.get("/api/ecg/live/board").json()["beds"][0]["flags"]
    pauses = [f for f in flags if f["kind"] == "pause"]
    assert len(pauses) == 1 and pauses[0]["text"].startswith("Pause ")
    assert admin.get("/api/ecg/live/beds").status_code == 403  # a nurse does not manage beds
    assert admin.post(f"/api/ecg/live/flags/{pauses[0]['id']}/ack").status_code == 200
    assert not any(f["kind"] == "pause" for f in admin.get("/api/ecg/live/board").json()["beds"][0]["flags"])
    hist = admin.get("/api/ecg/live/flags").json()
    assert hist[0]["acknowledged_by"] and hist[0]["bed"] == "ICU-4"
    login(admin)
    entries = admin.get("/api/audit?limit=50").json()
    entries = entries["items"] if isinstance(entries, dict) else entries
    summaries = " | ".join(e["summary"] for e in entries)
    assert "Advisory flag at ICU-4: Pause" in summaries and "Reviewed advisory flag at ICU-4" in summaries


def test_silent_mode_records_but_does_not_show_clinicians(admin):
    _nurse(admin)
    bed_id, token = _bed(admin, silent=None)  # follows the hospital: silent until the study is done
    _push(admin, token, np.concatenate([STRIP[: 360 * 40], np.zeros(360 * 4), STRIP[360 * 40 :]]))
    _analyse(bed_id)
    admin_flags = admin.get("/api/ecg/live/board").json()["beds"][0]["flags"]
    assert admin_flags and all(f["silent"] for f in admin_flags)
    login(admin, "nurse@test.local", "Password@123")
    assert admin.get("/api/ecg/live/board").json()["beds"][0]["flags"] == []
    assert admin.post(f"/api/ecg/live/flags/{admin_flags[0]['id']}/ack").status_code == 404
    login(admin)
    assert admin.put("/api/settings/ecg", json={"live_silent": False}).status_code == 200
    assert admin.get("/api/ecg/live/board").json()["beds"][0]["silent"] is False


def test_noise_pauses_analysis_and_a_lost_stream_shows_offline(admin, monkeypatch):
    bed_id, token = _bed(admin)
    _push(admin, token, np.random.default_rng(0).normal(0, 1.5, 360 * 60))  # diathermy-like interference
    _analyse(bed_id)
    bed = admin.get("/api/ecg/live/board").json()["beds"][0]
    assert bed["status"] == "paused" and bed["hr"] is None and bed["flags"] == [] and "paused" in bed["reason"]
    monkeypatch.setattr(live, "OFFLINE_S", -1)
    bed = admin.get("/api/ecg/live/board").json()["beds"][0]
    assert bed["status"] == "offline" and bed["vitals"] == {} and bed["offline_for_s"] is not None


def test_new_key_stops_the_old_one_and_beds_are_per_hospital(admin):
    from tests.test_isolation import PW_B, _as, _second_hospital

    bed_id, token = _bed(admin)
    new = admin.post(f"/api/ecg/live/beds/{bed_id}/key").json()["device_key"]
    body = {"fs": 360, "samples": [0.0] * 360}
    assert admin.post("/api/ecg/live/ingest", json=body, headers={"X-Device-Token": token}).status_code == 401
    assert admin.post("/api/ecg/live/ingest", json=body, headers={"X-Device-Token": new}).status_code == 200
    assert admin.post("/api/ecg/live/beds", json={"bed": "icu-4", "unit": "ICU"}).status_code == 409
    _second_hospital()
    _as(admin, "admin@city.local", PW_B, "CITY")
    assert admin.get("/api/ecg/live/board").json()["beds"] == []
    assert admin.get(f"/api/ecg/live/beds/{bed_id}/trace").status_code == 404
    other_id, _ = _bed(admin)  # the same bed name in another hospital is its own bed
    assert other_id != bed_id
    assert admin.delete(f"/api/ecg/live/beds/{bed_id}").status_code == 404


def test_live_assist_follows_the_module_switch(admin):
    bed_id, token = _bed(admin)
    r = admin.put("/api/plan/modules", json={"off": ["ecg_live"], "people": {}})
    assert r.status_code == 200, r.text
    assert admin.get("/api/ecg/live/board").status_code == 403
    body = {"fs": 360, "samples": [0.0] * 360}
    assert admin.post("/api/ecg/live/ingest", json=body, headers={"X-Device-Token": token}).status_code == 403
