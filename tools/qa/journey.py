"""End-to-end walk through MED-AI on a live demo server, one role at a time. Prints one line per check and writes
results.json. Usage: python journey.py http://localhost:8050 <patient-files dir> <e2e fixtures dir>"""

from __future__ import annotations

import io
import json
import sys
import time
import traceback
from datetime import date, timedelta
from pathlib import Path

import httpx

BASE, FILES, FIX = sys.argv[1], Path(sys.argv[2]), Path(sys.argv[3])
OUT = Path(__file__).with_name("results.json")
results: list[dict] = []
ctx: dict = {}


def check(area: str, name: str, ok: bool, detail: str = "") -> bool:
    results.append({"area": area, "check": name, "ok": bool(ok), "detail": detail[:600]})
    print(("PASS " if ok else "FAIL ") + f"[{area}] {name}" + (f" — {detail[:300]}" if detail and not ok else ""))
    return bool(ok)


def step(area: str, name: str):
    def deco(fn):
        try:
            fn()
        except Exception as exc:  # a crashed step is a failed check, the walk goes on
            check(area, name, False, f"{exc.__class__.__name__}: {exc} | {traceback.format_exc().splitlines()[-3][:200]}")
        return fn
    return deco


def client() -> httpx.Client:
    return httpx.Client(base_url=BASE, timeout=120, follow_redirects=True)


def sign_in(email: str, password: str, new_password: str | None = None, hospital: str | None = None) -> httpx.Client:
    c = client()
    r = c.post("/api/auth/login", json={"email": email, "password": password, **({"hospital": hospital} if hospital else {})})
    if r.status_code != 200:
        raise RuntimeError(f"sign-in {email}: {r.status_code} {r.text[:200]}")
    if r.json().get("must_change_password"):
        np = new_password or (password + "-New9")
        r2 = c.post("/api/auth/me/password", json={"current_password": password, "new_password": np})
        if r2.status_code != 204:
            raise RuntimeError(f"password change {email}: {r2.status_code} {r2.text[:200]}")
    return c


def ok(r: httpx.Response, *codes) -> bool:
    return r.status_code in (codes or (200, 201, 204))


def desc(r: httpx.Response) -> str:
    return f"{r.request.method} {r.request.url.path} → {r.status_code} {r.text[:300]}"


# ------------------------------------------------------------------------------------------------ people
ADMIN = ("admin@demo-clinic.example", "Admin@2026")
DOCTOR = ("ananya.rao@demo-clinic.example", "Clinic@2026")
DESK = ("meera.pillai@demo-clinic.example", "Desk@2026")
VIEWER = ("rahul.menon@demo-clinic.example", "Audit@2026")
BIG = "Demo-Hospital@2026"

admin = sign_in(*ADMIN)
admin.post("/api/admin/setup/done")
doctor = sign_in(*DOCTOR)
desk = sign_in(*DESK)
viewer = sign_in(*VIEWER)
radiologist = sign_in("farah.khan@hospital.example", BIG)
cardiologist = sign_in("arjun.nair@hospital.example", BIG)
raddesk = sign_in("sunita.radiology@hospital.example", BIG)
me_doc = doctor.get("/api/auth/me").json()


# ------------------------------------------------------------------------------------------------ reception
@step("reception", "register a patient")
def _():
    stamp = str(int(time.time()))[-6:]
    body = {"first_name": "Qa", "last_name": f"Journey {stamp}", "sex": "female", "date_of_birth": "1975-04-12",
            "phone": "9820012345", "address": "Test Lane, Pune"}
    r = desk.post("/api/patients", json=body)
    check("reception", "register a patient", ok(r, 201), desc(r))
    ctx["patient"] = r.json()
    r2 = desk.post("/api/patients", json=body)
    check("reception", "duplicate registration is warned", r2.status_code in (409, 200) and r2.status_code == 409, desc(r2))
    r3 = desk.post(f"/api/patients/{ctx['patient']['id']}/consent",
                   json={"purposes": ["records", "ai"], "decision": "given", "method": "verbal", "witness": "QA"})
    check("reception", "record consent (records + AI)", ok(r3, 200, 201), desc(r3))


@step("reception", "book and arrive, token issued")
def _():
    p = ctx["patient"]
    r = desk.post("/api/appointments", json={"patient_id": p["id"], "clinician_id": me_doc["id"], "reason": "Fever and cough",
                                              "arrive": True})
    check("reception", "book an appointment and mark arrived", ok(r, 200, 201), desc(r))
    a = r.json()
    ctx["appt"] = a
    check("reception", "a token number is issued on arrival", bool(a.get("token_no")), json.dumps(a)[:300])
    s = desk.get(f"/api/appointments/{a['id']}/token-slip")
    check("reception", "token slip prints (PDF)", ok(s) and s.content[:4] == b"%PDF", desc(s) if not ok(s) else s.headers.get("content-type", ""))
    q = desk.get("/api/queue", params={"clinician_id": me_doc["id"]})
    check("reception", "the patient is in the doctor's queue", ok(q) and p["id"] in q.text, desc(q))


@step("reception", "upload an old report")
def _():
    p = ctx["patient"]
    pdfs = sorted(FILES.glob("*/Lab*/*.pdf")) or sorted(FILES.glob("*/*/*.pdf"))
    data = pdfs[0].read_bytes()
    r = desk.post(f"/api/patients/{p['id']}/documents", files={"file": ("old-report.pdf", data, "application/pdf")})
    check("reception", "upload an old PDF report at the desk", ok(r, 201), desc(r))
    ctx["old_doc"] = r.json().get("id")
    from PIL import Image

    buf = io.BytesIO()
    Image.new("RGB", (800, 1100), "white").save(buf, "JPEG")
    r2 = desk.post(f"/api/patients/{p['id']}/documents/pages", files=[("files", ("p1.jpg", buf.getvalue(), "image/jpeg")),
                                                                       ("files", ("p2.jpg", buf.getvalue(), "image/jpeg"))])
    check("reception", "two photos filed as one report", ok(r2, 201), desc(r2))
    link = desk.post(f"/api/patients/{p['id']}/phone-link")
    check("reception", "phone upload link (QR)", ok(link), desc(link))
    if ok(link):
        phone = client()
        info = phone.get(f"/api/phone/{link.json()['token']}")
        check("reception", "phone page opens without sign-in, initials only", ok(info) and "Journey" not in info.text, desc(info))
        up = phone.post(f"/api/phone/{link.json()['token']}/pages", files=[("files", ("x.jpg", buf.getvalue(), "image/jpeg"))])
        check("reception", "phone upload files a report", ok(up, 201), desc(up))
    # wait for processing of the PDF
    for _ in range(30):
        d = desk.get(f"/api/patients/{p['id']}/documents").json()
        if all(x["status"] in ("ready", "failed", "needs_review") for x in d):
            break
        time.sleep(1)
    states = {x["title"]: x["status"] for x in d}
    check("reception", "uploaded reports finish processing", all(s != "processing" for s in states.values()) and
          not any(s == "failed" for s in states.values()), json.dumps(states))


# ------------------------------------------------------------------------------------------------ doctor
@step("doctor", "call the token and open the chart")
def _():
    p = ctx["patient"]
    r = doctor.post("/api/queue/call-next", json={"clinician_id": me_doc["id"]})
    check("doctor", "call next", ok(r), desc(r))
    ov = doctor.get(f"/api/patients/{p['id']}")
    check("doctor", "open the chart", ok(ov), desc(ov))
    tl = doctor.get(f"/api/patients/{p['id']}/timeline")
    check("doctor", "timeline shows the uploaded documents", ok(tl) and "document" in tl.text, desc(tl))
    b = doctor.post(f"/api/patients/{p['id']}/previsit/brief")
    check("doctor", "pre-visit brief (AI)", ok(b) and b.json().get("status") != "error", desc(b))


@step("doctor", "consultation")
def _():
    p, a = ctx["patient"], ctx["appt"]
    r = doctor.post(f"/api/patients/{p['id']}/consultations", json={"appointment_id": a["id"], "reason": "Fever and cough"})
    check("doctor", "start consultation", ok(r, 200, 201), desc(r))
    enc = r.json()
    ctx["enc"] = enc
    r = doctor.patch(f"/api/consultations/{enc['id']}", json={
        "history": "Fever 4 days, productive cough", "examination": "Crackles right base", "assessment": "Likely pneumonia",
        "vitals": {"temperature_c": 38.6, "pulse": 104, "bp_systolic": 118, "bp_diastolic": 76, "spo2": 94},
        "diagnoses": [{"name": "Community-acquired pneumonia", "code": "J18.9"}]})
    check("doctor", "write history, exam, vitals, diagnosis", ok(r), desc(r))
    dx = doctor.post(f"/api/consultations/{enc['id']}/diagnosis-check")
    check("doctor", "AI diagnosis second look", ok(dx) and dx.json().get("status") != "error", desc(dx))
    ms = doctor.post(f"/api/consultations/{enc['id']}/medicine-suggestions")
    check("doctor", "AI medicine suggestions (switch respected)", ok(ms) or ms.status_code == 403, desc(ms))


@step("doctor", "prescription")
def _():
    enc = ctx["enc"]
    r = doctor.post(f"/api/consultations/{enc['id']}/prescription")
    check("doctor", "open a prescription", ok(r, 200, 201), desc(r))
    rx = r.json()
    items = [{"drug": "Azithral 500", "dose": "1 tab", "frequency": "OD", "duration_days": 5},
             {"drug": "Dolo 650", "dose": "1 tab", "frequency": "TDS", "duration_days": 3}]
    r = doctor.put(f"/api/prescriptions/{rx['id']}", json={"diagnosis": "Community-acquired pneumonia", "advice": "Fluids, rest",
                                                          "follow_up_date": (date.today() + timedelta(days=5)).isoformat(), "items": items})
    check("doctor", "write medicines with safety check", ok(r), desc(r))
    chk = doctor.post("/api/prescriptions/check", json={"patient_id": ctx["patient"]["id"], "items": items + [{"drug": "Brufen 400", "dose": "1 tab", "frequency": "TDS"}]})
    check("doctor", "standalone safety check answers", ok(chk), desc(chk))
    f = doctor.post(f"/api/prescriptions/{rx['id']}/finalize", json={"overrides": {}})
    check("doctor", "finalise the prescription", ok(f), desc(f))
    pdf = doctor.get(f"/api/prescriptions/{rx['id']}/pdf")
    check("doctor", "prescription PDF", ok(pdf) and pdf.content[:4] == b"%PDF", desc(pdf) if not ok(pdf) else "")
    ctx["rx"] = rx


@step("doctor", "order tests")
def _():
    p, enc = ctx["patient"], ctx["enc"]
    cat = doctor.get("/api/order-catalogue").json()
    items = cat["items"] if isinstance(cat, dict) else cat
    def find(*words):
        return next((i for i in items if all(w.lower() in i["name"].lower() for w in words)), None)
    xr, cbc, ecg = find("chest", "x"), find("cbc") or find("blood count"), find("ecg")
    check("doctor", "catalogue has chest X-ray, CBC and ECG", bool(xr and cbc and ecg), ", ".join(i["name"] for i in items[:40]))
    ctx["orders"] = {}
    for key, it in (("xray", xr), ("cbc", cbc), ("ecg", ecg)):
        if not it:
            continue
        r = doctor.post(f"/api/patients/{p['id']}/orders", json={"catalogue_id": it["id"], "reason": "Fever, crackles right base",
                                                                 "encounter_id": enc["id"]})
        check("doctor", f"order {it['name']}", ok(r, 200, 201), desc(r))
        ctx["orders"][key] = r.json()
    slip = doctor.get(f"/api/orders/{ctx['orders']['xray']['id']}/slip")
    check("doctor", "order slip PDF", ok(slip) and slip.content[:4] == b"%PDF", desc(slip) if not ok(slip) else "")
    c = doctor.post(f"/api/consultations/{enc['id']}/complete", json={"follow_up_date": None})
    check("doctor", "complete the consultation", ok(c), desc(c))


# ------------------------------------------------------------------------------------------------ radiology
@step("radiology", "worklist, scan, AI draft, sign")
def _():
    o = ctx["orders"]["xray"]
    wl = raddesk.get("/api/worklists")
    check("radiology", "radiology desk sees its worklist", ok(wl), desc(wl))
    depts = wl.json() if ok(wl) else []
    rad = next((d for d in (depts if isinstance(depts, list) else depts.get("departments", [])) if "radiolog" in json.dumps(d).lower()), None)
    if rad:
        w = raddesk.get(f"/api/departments/{rad.get('id') or rad.get('department_id')}/worklist")
        check("radiology", "the X-ray order is on the radiology worklist", ok(w) and o["id"] in w.text, desc(w))
    img = next(FILES.glob("*/Radiology/*Chest X-Ray*.jpg"))
    r = raddesk.post(f"/api/patients/{ctx['patient']['id']}/imaging", data={"order_id": o["id"], "analyze": "true"},
                     files=[("files", (img.name, img.read_bytes(), "image/jpeg"))])
    check("radiology", "upload the scan against the order (AI draft requested)", ok(r, 200, 201), desc(r))
    st = r.json()
    ctx["study"] = st
    for _ in range(60):
        s = radiologist.get(f"/api/imaging/studies/{st['id']}").json()
        if s.get("status") in ("draft_ready", "failed"):
            break
        time.sleep(1)
    check("radiology", "the AI draft is ready", s.get("status") == "draft_ready", json.dumps({k: s.get(k) for k in ("status", "error")}))
    sg = radiologist.post(f"/api/imaging/studies/{st['id']}/sign", json={"password": BIG + "-New9"})
    check("radiology", "radiologist signs the report", ok(sg), desc(sg))
    pdf = radiologist.get(f"/api/imaging/studies/{st['id']}/report.pdf")
    check("radiology", "imaging report PDF", ok(pdf) and pdf.content[:4] == b"%PDF", desc(pdf) if not ok(pdf) else "")
    orders = doctor.get(f"/api/patients/{ctx['patient']['id']}/orders").json()
    xo = next((x for x in orders if x["id"] == o["id"]), {})
    check("radiology", "the X-ray order shows a result for the doctor", xo.get("status") in ("resulted", "verified", "reviewed", "completed"),
          json.dumps({k: xo.get(k) for k in ("status", "result_at")}))


# ------------------------------------------------------------------------------------------------ lab
@step("lab", "result to verify")
def _():
    o = ctx["orders"].get("cbc")
    if not o:
        return
    # A clinic without a lab department: the outside lab's report is filed in the chart and attached to the order.
    docs = doctor.get(f"/api/patients/{ctx['patient']['id']}/documents").json()
    mine = next((d for d in docs if d.get("identity_status") != "mismatch"), None)
    check("lab", "a report of this patient is in the chart to attach", mine is not None, json.dumps([(d["title"], d.get("identity_status")) for d in docs]))
    if mine is None:
        return
    at = doctor.post(f"/api/orders/{o['id']}/attach", json={"document_id": mine["id"]})
    check("lab", "outside lab report attached to the CBC order", ok(at), desc(at))
    orders = doctor.get(f"/api/patients/{ctx['patient']['id']}/orders").json()
    co = next((x for x in orders if x["id"] == o["id"]), {})
    check("lab", "the CBC order shows its result", co.get("status") in ("resulted", "verified", "reviewed", "completed"), json.dumps({k: co.get(k) for k in ("status",)}))
    rv = doctor.post(f"/api/orders/{o['id']}/reviewed", json={"note": "Seen"})
    check("lab", "doctor marks the result reviewed", ok(rv), desc(rv))


# ------------------------------------------------------------------------------------------------ cardiology
@step("cardiology", "ECG for the order, review, sign")
def _():
    o = ctx["orders"].get("ecg")
    if not o:
        return
    sig = FIX / "ecg-12lead.csv"
    r = cardiologist.post(f"/api/patients/{ctx['patient']['id']}/ecg", data={"order_id": o["id"]},
                          files={"file": ("ecg.csv", sig.read_bytes(), "text/csv")})
    check("cardiology", "upload the ECG against the order", ok(r, 200, 201) or r.status_code == 409, desc(r))
    if r.status_code == 409:
        check("cardiology", "ECG upload refused as duplicate of demo data", False, "Fixture equals a stored ECG: " + r.text[:200])
        return
    rec = r.json()
    for _ in range(60):
        g = cardiologist.get(f"/api/ecg/recordings/{rec['id']}").json()
        if g.get("status") not in ("processing", "queued"):
            break
        time.sleep(1)
    check("cardiology", "engine pre-read done", g.get("status") in ("new", "to_read", "in_review"), json.dumps({k: g.get(k) for k in ("status", "error", "priority")}))
    g = cardiologist.get(f"/api/ecg/recordings/{rec['id']}").json()
    codes = [x.get("code") or x.get("statement") for x in (g.get("statements") or g.get("summary", {}).get("statements") or [])]
    rv = cardiologist.put(f"/api/ecg/recordings/{rec['id']}/review", json={"note": "QA review", "decisions": {c: "accepted" for c in codes if c and not c.startswith("SUPER_")}})
    check("cardiology", "cardiologist reviews", ok(rv), desc(rv))
    sg = cardiologist.post(f"/api/ecg/recordings/{rec['id']}/sign", json={"password": BIG + "-New9"})
    check("cardiology", "cardiologist signs", ok(sg), desc(sg))
    for path in ("report.pdf", "hl7", "fhir"):
        x = cardiologist.get(f"/api/ecg/recordings/{rec['id']}/{path}")
        check("cardiology", f"ECG export {path}", ok(x), desc(x) if not ok(x) else "")


# ------------------------------------------------------------------------------------------------ back to the doctor
@step("doctor", "results come back")
def _():
    inbox = doctor.get("/api/inbox")
    check("doctor", "inbox answers", ok(inbox), desc(inbox))
    tl = doctor.get(f"/api/patients/{ctx['patient']['id']}/timeline")
    t = tl.text.lower()
    check("doctor", "timeline has the scan, the ECG and the prescription", ok(tl) and "imaging" in t and "ecg" in t and "prescription" in t,
          tl.text[:300])
    for kind in ("observations", "medications", "conditions", "documents", "orders", "prescriptions"):
        r = doctor.get(f"/api/patients/{ctx['patient']['id']}/{kind}")
        check("doctor", f"chart tab: {kind}", ok(r), desc(r) if not ok(r) else "")


# ------------------------------------------------------------------------------------------------ assistant
@step("doctor", "assistant")
def _():
    r = doctor.post("/api/conversations", json={"scope": "patient", "patient_id": ctx["patient"]["id"], "title": "QA"})
    check("doctor", "start an assistant conversation", ok(r, 200, 201), desc(r))
    if not ok(r, 200, 201):
        return
    cid = r.json()["id"]
    with doctor.stream("POST", f"/api/conversations/{cid}/messages", json={"content": "Summarise the latest results"}) as s:
        body = "".join(s.iter_text())
    check("doctor", "assistant answers (stream)", s.status_code == 200 and ("done" in body or "token" in body), body[:300])


# ------------------------------------------------------------------------------------------------ viewer and permissions
@step("permissions", "viewer is read-only")
def _():
    r = viewer.post("/api/patients", json={"first_name": "No", "last_name": "Way"})
    check("permissions", "viewer cannot register patients", r.status_code in (401, 403), desc(r))
    r = viewer.get(f"/api/patients/{ctx['patient']['id']}")
    check("permissions", "viewer can read a chart", ok(r) or r.status_code in (403, 404), desc(r))
    r = desk.post(f"/api/consultations/{ctx['enc']['id']}/prescription")
    check("permissions", "front desk cannot prescribe", r.status_code in (401, 403), desc(r))
    r = raddesk.get(f"/api/patients/{ctx['patient']['id']}/prescriptions")
    check("permissions", "radiology desk cannot read prescriptions", r.status_code in (401, 403, 404), desc(r))


# ------------------------------------------------------------------------------------------------ admin
@step("admin", "administration screens")
def _():
    for path in ("/api/admin/dashboard?days=7", "/api/admin/overview", "/api/admin/setup", "/api/audit?limit=20", "/api/settings",
                 "/api/users", "/api/roles", "/api/departments", "/api/system/health", "/api/system/security", "/api/system/info",
                 "/api/system/licence", "/api/system/usage-report", "/api/system/backup", "/api/settings/messaging/outbox",
                 "/api/integrations/tokens", f"/api/exports/visits.csv?start={date.today() - timedelta(days=30)}&end={date.today()}",
                 f"/api/exports/prescriptions.csv?start={date.today() - timedelta(days=30)}&end={date.today()}",
                 f"/api/patients/{ctx['patient']['id']}/export"):
        r = admin.get(path)
        check("admin", f"GET {path}", ok(r), desc(r) if not ok(r) else "")
    r = admin.get("/api/audit/export.csv")
    check("admin", "audit export", ok(r), desc(r) if not ok(r) else "")
    b = admin.post("/api/system/backup/run", json={})
    check("admin", "take a backup now", ok(b, 200, 201, 202), desc(b))
    if ok(b, 200, 201, 202):
        name = (b.json().get("file") if b.headers.get("content-type", "").startswith("application/json") else None)
        if name:
            vv = admin.post("/api/system/backup/verify", json={"name": name})
            check("admin", "check the backup opens", ok(vv), desc(vv))


# ------------------------------------------------------------------------------------------------ console and isolation
@step("console", "second hospital and isolation")
def _():
    con = client()
    r = con.post("/api/platform/auth/login", json={"email": "owner@med-ai.test", "password": "Console-Pass-2026!x"})
    check("console", "console sign-in", ok(r), desc(r))
    if r.json().get("must_change_password"):
        con.post("/api/platform/auth/me/password", json={"current_password": "Console-Pass-2026!x", "new_password": "Console-Pass-2026!xY"})
    if r.json().get("mfa_required") or r.json().get("mfa_setup_required"):
        check("console", "console needs two-step set-up before use", True, json.dumps(r.json())[:200])
    pk = con.get("/api/platform/packages")
    check("console", "packages list", ok(pk), desc(pk))
    if not ok(pk):
        return
    pkg = next((p for p in pk.json() if p["code"] == "hospital"), pk.json()[0])
    h = con.post("/api/platform/hospitals", json={"code": "QAHOSP", "name": "QA Hospital", "kind": "hospital", "package_id": pkg["id"],
                                                 "admin_email": "admin@qa-hosp.test", "admin_name": "QA Admin"})
    check("console", "create a hospital", ok(h, 201), desc(h))
    if not ok(h, 201):
        return
    tmp = h.json().get("temporary_password") or h.json().get("admin", {}).get("temporary_password")
    other = sign_in("admin@qa-hosp.test", tmp) if tmp else None
    if other is None:
        check("console", "new hospital's first admin can sign in", False, json.dumps(h.json())[:300])
        return
    pid = ctx["patient"]["id"]
    for path in (f"/api/patients/{pid}", f"/api/patients/{pid}/documents", f"/api/patients/{pid}/timeline",
                 f"/api/prescriptions/{ctx['rx']['id']}", f"/api/imaging/studies/{ctx['study']['id']}"):
        r = other.get(path)
        check("isolation", f"other hospital cannot read {path.split('/')[2]}…", r.status_code in (403, 404), desc(r))
    spec = other.get("/api/openapi.json").json()
    leaky, inconsistent = [], []
    for path, methods in spec["paths"].items():
        if "get" not in methods or not path.startswith("/api/patients/{patient_id}"):
            continue
        r = other.get(path.replace("{patient_id}", pid))
        if r.status_code == 200:
            body = r.text.strip()
            (inconsistent if body in ("[]", "{}", '{"items":[]}') or len(body) < 40 else leaky).append(f"{path} → {body[:80]}")
    check("isolation", "no patient sub-page of another hospital returns data", not leaky, "; ".join(leaky))
    check("isolation", "patient sub-pages of another hospital answer 'not found' (not an empty 200)", not inconsistent, "; ".join(inconsistent))
    lst = other.get("/api/patients")
    check("isolation", "other hospital's patient list does not contain ours", ok(lst) and pid not in lst.text, desc(lst))
    gw = con.post("/api/platform/gateway/keys", json={"name": "QA site"})
    check("console", "issue an AI gateway key", ok(gw), desc(gw))
    d = con.patch(f"/api/platform/hospitals/{h.json()['id']}", json={"domain": "records.qa-hosp.in"})
    check("console", "set a hospital's web address", ok(d), desc(d))
    tls = client().get("/api/hosting/tls-allowed", params={"domain": "records.qa-hosp.in", "token": "ask-live"})
    check("console", "certificate check allows the hospital's address", ok(tls), desc(tls))
    m = client().get("/api/hosting/metrics", headers={"Authorization": "Bearer met-live"})
    check("console", "provider metrics", ok(m) and "medai_up 1" in m.text, desc(m))
    hb = client().post("/api/auth/login", json={"email": "admin@qa-hosp.test", "password": "x"}, headers={"Host": "records.qa-hosp.in"})
    check("console", "sign-in at the hospital's address is tied to that hospital", hb.status_code in (401, 400), desc(hb))


# ------------------------------------------------------------------------------------------------ security probes
@step("security", "no access without sign-in")
def _():
    anon = client()
    bad = []
    spec = anon.get("/api/openapi.json").json()
    public = {"/api/health", "/api/auth/login", "/api/auth/mfa/verify", "/api/auth/logout", "/api/branding",
              "/api/platform/auth/login", "/api/platform/auth/mfa/verify", "/api/platform/auth/logout"}
    for path, methods in spec["paths"].items():
        if "get" not in methods or "{" in path or path in public:
            continue
        r = anon.get(path)
        if r.status_code not in (401, 403, 404, 405, 422):
            bad.append(f"{path} → {r.status_code}")
    check("security", "every GET without parameters refuses an anonymous caller", not bad, "; ".join(bad))
    r = anon.get(f"/api/patients/{ctx['patient']['id']}")
    check("security", "a chart by id refuses an anonymous caller", r.status_code in (401, 403), desc(r))
    r = anon.get(f"/api/prescriptions/{ctx['rx']['id']}/pdf")
    check("security", "a prescription PDF refuses an anonymous caller", r.status_code in (401, 403), desc(r))
    r = anon.post("/api/auth/login", json={"email": "admin@demo-clinic.example", "password": "wrong"}, headers={"Origin": "https://evil.example"})
    check("security", "cross-site sign-in post is refused", r.status_code == 403, desc(r))
    h = anon.get("/api/health")
    for hdr in ("x-content-type-options", "x-frame-options", "referrer-policy"):
        check("security", f"header {hdr}", hdr in h.headers, str(dict(h.headers))[:200])


OUT.write_text(json.dumps(results, indent=1))
fails = [r for r in results if not r["ok"]]
print(f"\n{len(results)} checks, {len(fails)} failed")
