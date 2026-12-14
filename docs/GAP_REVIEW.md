# MED-AI — coverage and gap review (2026-12-14)

Checked against `MED-AI-PRODUCT-SPEC.md` (the objective) and `MED-AI-PLAN.md` (M0–M10, D1–D5), with the code and a
full test run: backend 409 tests on SQLite (pass after two expectation fixes), the same suite on PostgreSQL 16 (all pass; backup tests skipped there by design),
19 browser tests on a fresh demo (pass), database migrations up and down on SQLite and PostgreSQL (in step with the
code), frontend type check, lint, unit tests and build (pass).

## 1. The patient journey (spec §2) — end to end

| # | Step | State |
|---|---|---|
| 1 | Register, duplicate warning | ✅ |
| 2 | Old reports: desk upload, read, dated, filed, wrong-patient quarantine | ✅ desk · ✅ phone via QR at the desk · ⚠ patient uploading **from home before the visit** (link by SMS) not built |
| 3 | Consent (records, AI) | ✅ signature / paper / verbal · ⚠ **OTP consent by SMS** not built (now possible: SMS exists) |
| 4 | Token, call next, display screen | ✅ · ✅ SMS / WhatsApp "token called" |
| 5 | Whole history incl. scans and ECGs | ✅ timeline |
| 6 | Pre-visit brief | ✅ (AI quality: M10.1) |
| 7 | AI second look | ✅ (AI quality: M10.1) |
| 8 | Medicines, repeat last, safety checks | ✅ |
| 9 | AI suggests medicines, guarded, switchable | ✅ (AI quality: M10.1) |
| 10–11 | Order → department worklist | ✅ |
| 12 | Scan arrives: upload, DICOM | ✅ upload · ✅ DICOM for ECG · ⚠ **DICOM receive for imaging (C-STORE from X-ray/CT machines) and PACS link** not built (spec: "PACS later") |
| 13 | Imaging AI draft, per-department prompts | ✅ (AI quality: M10.1) |
| 14 | Radiologist signs, result back to the doctor | ✅ |
| 15 | ECG: cart → analysis → cardiologist → doctor | ✅ |
| 16 | Print, next visit uses everything | ✅ |

## 2. What the spec said must be built (§7)

| # | Item | State |
|---|---|---|
| 1 | Multi-hospital, hosted on PostgreSQL | ✅ isolation tests, PostgreSQL tested, several processes |
| 2 | Superadmin console | ✅ hospitals, packages, audit, team, AI gateway, web addresses |
| 3 | Layered switches | ✅ plan → hospital → department → doctor |
| 4 | Departments, scopes | ✅ |
| 5 | Tokens, display, SMS/WhatsApp alert | ✅ |
| 6 | Order routing, worklists | ✅ radiology, lab, cardiology |
| 7 | Imaging module | ✅ · ⚠ imaging DICOM receive / PACS (above) |
| 8 | ECG module | ✅ |
| 9 | Timeline | ✅ |
| 10 | Consent, self-upload | ✅ · ⚠ OTP consent, home upload (above) |
| 11 | AI medicine suggestions | ✅ |
| 12 | Administration, logs, subscription screen | ✅ |
| 13 | Customer billing | — decided: outside MED-AI |
| 14 | Roles screen | ✅ |
| 15 | Installer/updater, hosted deployment, monitoring | ✅ Linux installer, update and rollback, hosted kit, metrics and alerts · ⚠ Windows (below) |

## 3. Deployment patterns (spec §9)

| Pattern | State |
|---|---|
| 1 Hosted | ✅ built (S3, PostgreSQL, web + worker, addresses, on-demand HTTPS, metrics) · **never run on a real cloud** |
| 2 Hybrid (site + our AI) | ✅ by configuration: gateway key + de-identification · gateway does not yet check the site's **licence modules** (keys are per customer instead) |
| 3 On site with GPU | ✅ offline model pack · **never run on a GPU server** |
| 4 Simple Windows PC | ⚠ **gap**: the spec asks for a native Windows installer **without Docker**, running as a service, with signed auto-updates. What exists is `install.ps1` using Docker Desktop, never run on Windows. |
| Graceful AI-off | ✅ AI features report "cannot reach the model"; records, prescriptions, printing and ECG keep working |
| `DEPLOYMENT_MODE` / `CONNECTED` settings | ⚠ not one setting: the mode follows the configuration (one or many hospitals, database URL, storage). **Optional "phone home"** (licence/usage/update check) not built. |

## 4. Gaps found and fixed in this review

- Report text sent to an **outside embedding or reranking service** was not de-identified → fixed (switch per
  connection, and `AI_DEIDENTIFY=true`).
- De-identified answers put names back in the **wrong order** ("Verma Rohit") → fixed, test added.
- Features built on 2026-12-14 had **no tests** → 10 tests added (`tests/test_hosted_features.py`).

## 5. What remains

**Needs your models and key (the biggest open item):** M10.1 — every AI feature is tested only against the test
model. Quality of scan drafts, briefs, suggestions and document answers is unknown until it runs.

**Product gaps (code, if you want them):**
1. Native Windows installer without Docker, as a service, signed auto-update (pattern 4) — L.
2. DICOM receive for imaging machines and a PACS link — M–L.
3. OTP consent by SMS — S.
4. Patient upload from home before the visit (SMS link) — S–M.
5. Gateway checking the site's licence modules; optional "phone home" — S–M.
6. ABDM / ABHA (needs registration and test credentials), Hindi/Marathi/Tamil (needs a translator), certificate-signed PDFs (needs a Class-3 DSC).

**Never run for real (works in tests only):** hosted setup on a cloud, S3 against a real bucket, AI gateway against
a real model server, SMS through a real provider, DICOM/HL7 over TLS with a real machine, Windows installer, model
pack on a GPU server. Each needs one real trial before a customer uses it.

**Not code:** clinical lead and pharmacist sign-off, CDSCO regulatory opinion, pen-test, licence checks (CinC 2017,
MedGemma, demo images), DPDP paperwork, a pilot hospital.

**Known limits (by design, stated in the guides):** images are not de-identified; MED-AI never diagnoses — every AI
output is a draft a clinician signs.
