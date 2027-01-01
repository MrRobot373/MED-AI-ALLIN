"""M9: the unified patient timeline, the pre-visit brief's new imaging and ECG results, the cross-module inbox and
the hospital dashboard."""

from __future__ import annotations

from tests.conftest import login, make_user
from tests.test_ecg_module import PW, _order, _upload, _world, ecg12_csv


def _kinds(events):
    return {e["kind"] for e in events}


def test_timeline_brings_departments_together_with_filters_and_gating(client):
    w = _world(client)
    pid = w["pid"]
    login(client, "doc@test.local", PW)
    order = _order(client, pid)
    client.post(f"/api/patients/{pid}/encounters", json={"type": "outpatient", "reason": "Chest pain"})
    login(client, "tech@test.local", PW)
    rec = _upload(client, pid, ecg12_csv()).json()

    login(client, "doc@test.local", PW)
    events = client.get(f"/api/patients/{pid}/timeline").json()
    assert {"order", "ecg", "encounter"} <= _kinds(events)
    ecg = next(e for e in events if e["kind"] == "ecg")
    assert ecg["ref"] == {"recording_id": rec["id"]} and "12-lead" in ecg["title"]
    o = next(e for e in events if e["kind"] == "order")
    assert o["ref"]["order_id"] == order["id"] and "ECG" in o["title"]
    assert all(events[i]["at"] >= events[i + 1]["at"] for i in range(len(events) - 1))
    assert len({e["id"] for e in events}) == len(events)

    only = client.get(f"/api/patients/{pid}/timeline", params={"kinds": "ecg,order"}).json()
    assert _kinds(only) == {"ecg", "order"}
    assert client.get(f"/api/patients/{pid}/timeline", params={"q": "chest pain"}).json()
    assert not client.get(f"/api/patients/{pid}/timeline", params={"q": "zzz-nothing"}).json()
    assert not client.get(f"/api/patients/{pid}/timeline", params={"from": "2999-01-01"}).json()
    assert client.get(f"/api/patients/{pid}/timeline", params={"to": "2999-01-01"}).json()
    meta = client.get(f"/api/patients/{pid}/timeline/kinds").json()
    assert "ecg" in meta["kinds"] and meta["counts"]["ecg"] == 1

    # a reader without ECG access does not see ECGs; with the module off nobody does
    make_user("view@test.local", "viewer", permissions=["clinical.read"])
    login(client, "view@test.local", PW)
    events = client.get(f"/api/patients/{pid}/timeline").json()
    assert "ecg" not in _kinds(events) and "order" in _kinds(events)
    login(client)
    assert client.put("/api/plan/modules", json={"off": ["ecg"]}).status_code == 200
    login(client, "doc@test.local", PW)
    assert "ecg" not in _kinds(client.get(f"/api/patients/{pid}/timeline").json())
    assert "ecg" not in client.get(f"/api/patients/{pid}/timeline/kinds").json()["kinds"]


def test_previsit_facts_and_inbox_bring_in_scans_and_ecgs(client):
    w = _world(client)
    pid = w["pid"]
    login(client, "doc@test.local", PW)
    _order(client, pid)
    login(client, "tech@test.local", PW)
    rec = _upload(client, pid, ecg12_csv()).json()

    login(client, "doc@test.local", PW)
    facts = client.get(f"/api/patients/{pid}/previsit").json()["facts"]
    assert [e["id"] for e in facts["new_ecgs"]] == [rec["id"]]
    e = facts["new_ecgs"][0]
    assert not e["signed"] and e["findings"] and e["number"] == rec["number"]
    assert facts["new_imaging"] == []
    from app.services import consult

    text = consult._facts_text(facts)
    assert "not yet signed" in text and "engine pre-read" in text
    # the treating doctor is not in Cardiology: no reading work in their inbox
    assert not [i for i in client.get("/api/inbox").json() if i["type"] == "to_sign"]

    login(client, "cardio@test.local", PW)
    work = [i for i in client.get("/api/inbox").json() if i["type"] == "to_sign"]
    assert [(i["ref_id"], i["module"]) for i in work] == [(rec["id"], "ecg")]
    assert rec["number"] in work[0]["title"]

    make_user("view@test.local", "viewer", permissions=["clinical.read"])
    login(client, "view@test.local", PW)
    facts = client.get(f"/api/patients/{pid}/previsit").json()["facts"]
    assert facts["new_ecgs"] == []


def test_hospital_dashboard_counts_work_turnaround_and_ai(client):
    w = _world(client)
    pid = w["pid"]
    login(client, "doc@test.local", PW)
    _order(client, pid)
    client.post(f"/api/patients/{pid}/encounters", json={"type": "outpatient", "reason": "Review"})
    login(client, "tech@test.local", PW)
    assert _upload(client, pid, ecg12_csv()).status_code == 201

    login(client, "doc@test.local", PW)
    assert client.get("/api/admin/dashboard").status_code == 403
    login(client)
    assert client.get("/api/admin/dashboard", params={"days": 3}).status_code == 422
    d = client.get("/api/admin/dashboard", params={"days": 30}).json()
    assert d["period_days"] == 30 and len(d["patients"]["seen_by_day"]) == 30
    assert d["patients"]["seen_today"] == 1 and d["patients"]["registered_today"] == 1
    cardio = next(x for x in d["departments"] if x["name"] == "Cardiology")
    assert cardio["waiting"] + cardio["in_progress"] == 1
    assert d["reading"]["ecg"]["received"] == 1 and d["reading"]["ecg"]["awaiting"] == 1
    assert d["ai"]["ecg_pre_reads"] == 1 and d["tokens"] is not None
    assert client.put("/api/plan/modules", json={"off": ["ecg", "tokens"]}).status_code == 200
    d = client.get("/api/admin/dashboard").json()
    assert "ecg" not in d["reading"] and d["tokens"] is None
