# MED-AI-ALLIN — Deep analysis of the three source projects

Purpose: understand what each project really is, where they overlap and conflict, and decide how to merge
them into **one product for hospitals, clinics and doctors**. Written from reading the code, tests and docs
of each repo (nothing was executed). Date: 2026-12-09.

| Short name | Repo / source | What it is |
|---|---|---|
| **MED AI** (core) | `MrRobot373/med-ai` (main `710ece1`) | Clinic management + patient records + RAG clinical assistant ("GMS Clinical AI" v3.0) |
| **MED VISION AI** | `MedicalAi` (from your zip; GitHub `TeamAI-work/MedicalAi`, not reachable from here) | Multi-hospital workstation with MedGemma vision for X-ray, CT/MRI, ultrasound, dermatology, histopathology, fundus |
| **ECG AI** | `MrRobot373/Cardiotic-AI` (main `63b6b2f`) | ECG analysis and cardiac monitoring: own ONNX models, ECG file readers, HIS links |

---

## 1. At a glance

| | MED AI | MED VISION AI | ECG AI (Cardiotic) |
|---|---|---|---|
| Maturity | **Highest.** v3.0, installer, update/rollback, licensing, 200+ backend tests, compliance pack | Working prototype / early product; 22 test files; no migrations tool | Working system with measured ML results; 14 test-heavy modules; CI written but never run |
| Backend | FastAPI, **sync** SQLAlchemy 2, **Alembic** migrations, SQLite (PostgreSQL optional) | FastAPI, **async** SQLAlchemy + aiosqlite, `create_all` + hand-written `ALTER TABLE` | **Python stdlib `ThreadingHTTPServer`**, raw `sqlite3`, hand-rolled migrations |
| Frontend | React 18 + **TypeScript** + Vite + Tailwind 3 + Radix + TanStack Query | React 19 + **plain JS/JSX** + Vite + Tailwind 4 + framer-motion | React 18 + **TypeScript** + Vite + Tailwind + Radix + react-query + recharts |
| Size (code) | ~23.7k Py lines (incl. tests), ~9.4k TS | ~19.6k Py, ~8k JSX in radiology alone (frontend bigger overall) | ~3k engine + ~5.9k server + ~6k ML Py, ~16.9k TS |
| AI approach | **Bring-your-own LLM**: Ollama/vLLM/OpenAI-compatible, switchable in UI; vision, embeddings, reranker configured separately | **One MedGemma** on a local OpenAI-compatible server, prompt templates per modality | **Own trained small models** (ONNX CPU), no LLM |
| Auth | Argon2id, server sessions, MFA/TOTP, lockout, CSRF | bcrypt + JWT in HttpOnly cookie | scrypt, sessions, TOTP, LDAP/AD, OIDC |
| Tenancy | One clinic or group per install, **branches** | **Multi-hospital** with superadmin, tiers, per-role feature matrix | Single site |
| Deploy | Docker bundle, `install.sh`, signed offline licences | Manual (two terminals); cloud VM LLM guide | Docker (read-only root, non-root), nginx |
| Regulatory posture | Clinical-governance sign-off flow, compliance docs | None documented | Draft regulatory pack, threat model, model cards |

---

## 2. MED AI (core platform) — `med-ai`

### 2.1 What it does
An on-premise co-pilot for outpatient clinics: patient records, document ingestion, prescriptions with a live
safety engine, an evidence-citing assistant, printed letters, branches, backups, licensing, partner API.

### 2.2 Architecture (backend/app)
`core/` (config, Argon2id, Fernet secret encryption) · `models/` (users, patients, encounters, conditions,
allergies, medications, observations, documents/chunks, conversations, AI runs, prescriptions, orders, letters,
branches, API tokens, webhooks, audit) · `ai/` (provider layer: Ollama + OpenAI-compatible, streaming, multimodal,
embeddings, reranker) · `ingestion/` (PDF/DOCX/XLSX/CSV/DICOM/images, structure-aware chunking, **lab extraction
with document-stated ranges only**, patient-identity check) · `rag/` (Qdrant vectors + SQLite FTS5 BM25 -> reciprocal
rank fusion -> rerank -> de-dup -> token budget, per-patient isolation) · `clinical/` (context builder, citation
validation, scores: KDIGO CKD, CHA2DS2-VASc, etc.) · `formulary/` (India medicine catalogue, CKD-EPI 2021, renal/
hepatic/Beers/pregnancy/paediatric rules, interactions) · `services/` (consult, letters, PDF generation, backup,
licensing, dedupe/merge, integrations, runtime_config) · `api/` (~160 routes).
Frontend: feature folders for home, inbox, patients, workspace tabs, assistant, tools, library, audit, settings,
consult, front desk, today, print.

### 2.2.1 RAG "patient history" support (your point 1)
This is the strongest asset. Chat turn: retrieve patient-scoped + knowledge-library evidence, abstain when there
is none, stream with `[P#]` patient-doc / `[K#]` library / `[R]` structured-record citations, **strip invalid
citations**, show a "Why this answer" trace. Documents that look like another patient's are **quarantined**.
Eval harness measured 99.2% recall / 96.3% precision on lab extraction (21 real reports, 130 values).

### 2.3 Strengths
- Clean layering, migrations (Alembic), encrypted uploads/backups, hash-chained audit log, ClamAV fail-closed.
- Real product plumbing: installer, safe update with automatic rollback, offline Ed25519 licences, usage report.
- Clinical safety by design: deterministic rules, "must stay quiet" test bank, fingerprint-bound clinical sign-off.
- Integrate-don't-build for billing/pharmacy (scoped API keys, signed webhooks, FHIR e-prescription view).
- Model-agnostic: swapping the LLM/vision model is a settings change.

### 2.4 Weaknesses / gaps (from its own `PENDING_*.md` + my reading)
- **Never measured on a real GPU model** — everything LLM-related was tested against a mock (T-01, "do first").
- Formulary is small (114 generics, 32 interactions); reference library is 10 short notes.
- Vision is generic (`services/vision.py`: transcribe/analyze) — **no modality-specific radiology workflow,
  structured imaging report, or guardrails**. DICOM is parsed for metadata/windowing only.
- No ECG signal handling at all (an ECG PDF would only be OCR/vision-read).
- No pen-test, no pilot clinic; Windows installer untested; UI is English only.
- Single-clinic model: no superadmin / multi-hospital SaaS (explicitly "not built").

---

## 3. MED VISION AI — `MedicalAi`

### 3.1 What it does
Multi-hospital clinical workstation (superadmin / hospital admin / doctor / receptionist). Doctors upload JPG/PNG/
PDF/DICOM, get an AI report from a **local MedGemma** (OpenAI-compatible, Tailscale-hosted), chat with the scan,
prescribe with allergy checks, and print on a custom slip layout.

### 3.2 Architecture
- `api/v1/endpoints`: `radiology.py` (3.5k lines!), `patients.py`, `admin.py`, `superadmin.py`, `reception.py`,
  `auth.py`, `prompt_templates.py`, `medicines.py` (PubChem), `events.py` (SSE).
- `services/radiology/`: `ai_analyzer.py` (2.5k lines: multimodal prompt build, JSON report parsing, retries),
  `context_builder.py` (patient context for the model), `report_classifier.py`, `pdf_ocr_engine.py`
  (pdfplumber + RapidOCR), `dicom_processor.py` (windowing, keyframes), `image_enhancer.py` (CLAHE),
  `modality_detector.py`, `prescription_safety.py`, `rag_bridge.py` (turns verified findings into Markdown for a
  patient-history vector DB — **designed as the hook into MED AI**).
- `services/ai_guardrails.py` (477 lines) + tests `test_hallucination_prevention`, `test_modality_guardrails`,
  `test_discrepancy_engine`, `test_patient_context_isolation`.
- `services/features_catalog.py`: subscription tiers and per-role feature toggles.
- Prompt templates per modality (Radiology, Histopathology, Ophthalmology, Dermatology, General Physician) with
  hospital overrides and dry-run preview.
- Frontend: radiology workspace (zoom/pan/brightness/contrast/invert/rotate/CLAHE), study upload, report chat,
  insights panel, audit trail graph, prescription studio (drag layout), superadmin console.

### 3.3 Strengths
- The **only** modality-aware imaging workflow: structured findings, red flags, measurements, differentials,
  next steps; doctor verification step; radiology alerts/metrics tables.
- Useful UI pieces that med-ai lacks: diagnostic image viewer controls, SSE live events, prompt-template manager.
- Multi-hospital + tier/feature matrix (needed if you sell as SaaS or to hospital groups).
- Demo scans for each modality already included.

### 3.4 Weaknesses / risks (must fix before merging or shipping)
- **Secrets in code:** `backend/app/config.py` ships a default JWT secret, a default `LOCAL_AI_API_KEY` and a
  Tailscale server IP. These are in git history — **rotate the key and treat the IP as exposed**. `.env` is no longer
  tracked (good) but defaults must not carry real values. Default `superadmin/superadmin123` and `DEBUG=True`.
- `radiology.py` (3.5k) and `ai_analyzer.py` (2.5k) are monoliths; no Alembic (column adds via ad-hoc `ALTER`).
- 90 uncommitted modified files in the zip copy — the real "current" state is whatever is on your GitHub `main`.
- Frontend is plain JS (no types); includes `.bak` files; `.agents/` holds unrelated third-party skill folders
  (e.g. image/video/TTS generation) that should not ship.
- Patients table is thin (uuid, mrn, name, dob, gender): no problems/meds/labs/encounters — overlaps and is far
  weaker than med-ai's record model. Two parallel patient stores is the main merge hazard.
- No encryption at rest, MFA, lockout, CSRF, backups tooling, licensing, installer.
- AI safety claims (guardrails) are tested but **not clinically validated**; MedGemma licence terms (Health AI
  Developer Foundations) must be reviewed for commercial use.

---

## 4. ECG AI — `Cardiotic-AI`

### 4.1 What it does
On-premise ECG product: reads ECG files from carts (DICOM, HL7 aECG, GE MUSE, Philips, SCP-ECG, EDF, CSV, paper
ECG as PDF/image), runs 5 ONNX models, shows 12-lead review/Holter/Live Assist, supports reading + password-confirmed
sign-off, delivers signed reports (PDF, HL7 ORU, FHIR) to a HIS, receives ADT/orders.

### 4.2 Architecture
`ml/` (research: data loaders, training, evaluation — not shipped) -> `engine/` (inference library + standalone
`/v1` API; models verified by SHA-256; site thresholds) -> `server/` (accounts, LDAP/OIDC/TOTP, review/sign,
keyed hash-chained audit, outbox with retry, DICOM C-STORE and MLLP listeners, Live Assist hub, Holter, retention/
erasure) -> `frontend/` (React SPA; also runs offline on sample data).
Models: signal quality, beat classifier (N/S/V/F), rhythm (30 s windows), 12-lead (71 SCP statements + 5
superclasses), and a variant for digitised printouts.

### 4.3 Measured performance (from `ml/reports/RESULTS.md`; public data, unseen patients)
- QRS detection (MIT-BIH, 48 records): best Se 99.5% / +P 99.3%.
- Beat classifier: N 95.6% Se, V 84.9% Se / 96.5% +P, **S 32% and F 0.5% are weak** (not shippable as findings).
- 12-lead quality model flags clean limb leads (needs clinician-labelled leads).
- Weak: atrial flutter, long QT, anterior MI; women's MI AUC 0.92 vs men's 0.95; QRS/QT not reported from 3x4 printouts.
- AF over-call mitigated by operating points; "fewer false alarms" mode failed its own rule and is not offered.

### 4.4 Strengths
- Most rigorous of the three on ML honesty: pre-declared acceptance rules, failures reported, model cards.
- Deployment/security depth: read-only container, hashed lock file, SBOM, keyed audit chain with anchors,
  re-authentication at sign, retention/erasure tooling, runbook, load test, restore drill.
- Genuinely valuable integration surface: DICOM/HL7/FHIR in and out; Live Assist for ICU/OT.
- Engine is a clean library with a stable `/v1` API — easy to call from another product.

### 4.5 Weaknesses / gaps
- Stdlib HTTP server + raw SQLite: fine for one site, **a different stack from the other two** — porting its server
  features means rewriting, not copying.
- Models trained on public datasets only; **no clinical validation, no Indian/US hospital data**, licences for
  CinC 2017 etc. unresolved (owner TODO). No regulatory clearance; README says not for patient care.
- Live Assist needs a per-monitor gateway; digitiser untested on real phone photos; accessibility and Hindi pending.
- README states `main` holds only an early demo — **stale**: `main` now contains the full product (470 files).
- `LICENSE` is a placeholder for the legal entity.

---

## 5. Overlap and conflict map

| Concern | MED AI | MED VISION | ECG AI | Merge consequence |
|---|---|---|---|---|
| Users / roles | admin, clinician, viewer, front desk | superadmin, hospital admin, doctor, receptionist | admin, cardiologist/reader, etc. + LDAP/OIDC | One identity model; keep med-ai's, add SSO from ECG, add superadmin/tenant from Vision |
| Patient record | rich (problems, meds, labs, allergies, encounters, MRN, dedupe/merge) | thin (uuid, MRN, name, dob, gender) | thin + external IDs from ADT | **med-ai patient = master**; others link by patient_id/MRN |
| Documents/imaging | generic ingestion + generic vision + DICOM metadata | modality-aware imaging workflow, viewer | ECG waveforms, own viewer | Imaging report = new *study* type attached to med-ai patient/document |
| AI | pluggable LLM/vision/embeddings | one MedGemma endpoint | ONNX models | Single "AI gateway" in med-ai; ECG engine stays a separate inference service |
| RAG / history | full hybrid RAG with citations | `rag_bridge.py` emits Markdown for a vector DB | none | Feed verified imaging + ECG results into med-ai RAG as structured documents |
| Audit | hash-chained | scan audit logs | keyed hash-chain + view log | One audit store; adopt keyed/anchored chain |
| Prescription / print | safety engine, letterhead, PDFs, letters | prescription studio layout designer, allergy check | report PDF | Keep med-ai engine; port Vision's layout designer only if wanted |
| Front desk / queue | exists (day list, registration) | reception queue with operating hours | worklist | Keep med-ai; add queue hours rule |
| Multi-tenant | branches only | hospitals + tiers + feature matrix | none | Decide product model (see §8) |
| Deploy | Docker + installer + licences | manual | Docker + nginx | One compose with 3 services: app, ecg-engine, model server |

---

## 6. Recommended target architecture

```
 Browser (one React+TS app, med-ai frontend as base)
        │  HTTPS
        ▼
 nginx/Caddy ──► MED-AI core API (FastAPI)  ── SQLite/PostgreSQL (+ Alembic)
                 │  patients, records, RAG, prescriptions, audit, auth, licensing
                 ├── Imaging module  (ported from MedicalAi: analyzer, guardrails, prompts, viewer)
                 │        └─► AI gateway ─► MedGemma / any OpenAI-compatible model (GPU box)
                 ├── ECG module (UI ported from Cardiotic frontend)
                 │        └─► Cardiotic ENGINE service (/v1, ONNX, CPU) + DICOM/HL7 listeners
                 └── Qdrant (vectors)  +  ClamAV
```

Principles:
1. **med-ai is the platform.** Most mature, typed frontend, migrations, security, packaging, licensing.
2. **Imaging becomes a module inside med-ai**, not a second app: port MedicalAi's modality logic, prompt templates,
   guardrails, structured report schema and viewer; replace its patient/auth/DB layers with med-ai's.
3. **ECG stays a separate engine service** (clean `/v1` boundary, CPU-only ONNX, own release/validation cadence,
   own regulatory file). Port its React screens (same stack as med-ai, so mostly copy + adapt) and talk to the engine over
   HTTP. Re-implement the thin server features worth keeping (DICOM/HL7 listeners, sign-off, Holter, notifications) on
   the core API, or keep the Cardiotic server as a sidecar initially.
4. **Close the loop through RAG:** every verified imaging report and ECG report is written back as a structured,
   patient-scoped document so the assistant can answer "what changed since the last X-ray / ECG?".
5. One audit chain, one identity, one patient master, one installer, one licence.

---

## 7. Phased plan (proposal)

| Phase | Goal | Main work |
|---|---|---|
| 0 — Foundation (1–2 wk) | Monorepo + hygiene | Import the 3 codebases as `apps/` with history policy decided; rotate leaked MedicalAi key; remove `.agents`, `.bak`, `dist`, db, `.env`; one CI; decide license/entity |
| 1 — Core + Imaging (4–6 wk) | MedicalAi capability inside MED AI | New `imaging` module: study model linked to med-ai Patient/Document; port ai_analyzer (split into smaller services), guardrails, modality prompts, report schema, DICOM viewer UI; write-back to RAG; port tests; run on real MedGemma and measure |
| 2 — ECG integration (3–5 wk) | ECG inside MED AI | Run engine as compose service; ECG upload/worklist/review UI in med-ai frontend; link recordings to patients by MRN; results + signed report into patient timeline and RAG; unify sign-off + audit |
| 3 — Unification (2–4 wk) | One product | Single roles/permissions, tenancy decision implemented, unified settings (models, branding), cross-module patient dashboard (labs + imaging + ECG timeline), one installer/updater |
| 4 — Validation & release | Sellable | GPU eval of all AI, clinical sign-off, pen-test, pilot clinic, regulatory consultant (CDSCO/FDA SaMD classification — imaging and ECG interpretation are likely Class B/C or FDA 510(k)/De Novo) |

---

## 8. Decisions needed from you

1. **Delivery model:** on-premise per clinic (med-ai/Cardiotic model) vs multi-hospital cloud SaaS (MedicalAi model)?
   This decides whether superadmin/tiers/tenant isolation are ported or skipped.
2. **Repo layout:** monorepo with `apps/core`, `apps/ecg-engine`, `apps/imaging`(temporary) vs fully merged code.
   History: keep each repo's commit history (subtree merge) or start clean?
3. **MedicalAi source of truth:** it lives in `TeamAI-work/MedicalAi` (no access from this session) and the zip had
   90 uncommitted changes — which version is current? Move/fork it into `MrRobot373` so I can read it.
4. **Models:** commit to MedGemma (1.5/27B?) for imaging, keep med-ai's generic LLM for chat/RAG? Is a GPU server available?
5. **Intended use and markets:** "decision support, clinician always signs" is the safest claim; ECG/imaging "interpretation"
   claims raise the regulatory class. India first, then US/EU?
6. **Frontend language:** standardise on TypeScript + Radix (med-ai, Cardiotic) — confirm dropping MedicalAi's JS UI
   (only its radiology viewer/workspace would be ported).
7. **Branding/entity:** name of the combined product (docs currently say GMS Clinical AI / Cardiotic AI / MedicalAI).

## 9. Top risks

- **Security:** leaked AI key/Tailscale address and default passwords in MedicalAi; ECG audit key kept beside the DB by default.
- **Clinical validity:** none of the three AI parts is validated on real hospital data; ECG weak classes must stay off or be flagged.
- **Licences:** MedGemma terms; ECG training datasets (CinC 2017 etc.); third-party notices for the combined product.
- **Merge complexity:** three data models, three auth systems, three UI kits; the patient-master and audit unification are the hard parts.
- **Compute:** MedGemma 27B + embeddings + reranker needs a GPU; ECG engine is CPU only — size hardware per clinic tier.

## 10. Suggested next step
Answer §8 (at least 1–3), then I will (a) import the three codebases into this repo with the chosen layout, (b) clean
the MedicalAi secrets/artifacts, and (c) start Phase 1 with a written module design for Imaging inside MED AI.
