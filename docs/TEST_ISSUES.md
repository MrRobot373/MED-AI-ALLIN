# MED-AI — whole-platform test and issues (2026-12-16)

Everything that could be run in a test environment was run against the current code: the automated suites, a scripted
walk through the whole patient journey on a live server with each role, a browser tour of every screen, security and
isolation probes, the production container, and the hosted-mode parts against real servers (PostgreSQL, the Qdrant
search server, an S3 API, an OpenAI-compatible model server). AI quality was **not** tested: that needs real models
(M10.1); every AI step here ran against the bundled test model.

## 1. What was tested and the result

| Layer | What | Result |
|---|---|---|
| Automated, server | 413 tests on SQLite, the same on PostgreSQL 16 | SQLite 413 / 413 pass · PostgreSQL 403 pass, 10 skipped (built-in backup is SQLite-only by design) |
| Automated, browser | 19 end-to-end tests on a fresh demo, after all fixes | 19 / 19 pass; one earlier run had 1 failure (OPEN-07) |
| Automated, web app | type check, lint, unit tests, production build | pass |
| Database migrations | upgrade and downgrade, SQLite and PostgreSQL; schema matches code | pass |
| **Patient journey, live server** | 108 checks across reception → doctor → radiology → lab → cardiology → back to the doctor, assistant, viewer, admin, console, isolation, security | **108 / 108 after fixes** (first run: 91 checks, 12 failed — see §2) |
| **Every screen, every role** | 466 screen visits: admin, doctor, front desk, viewer, radiologist, cardiologist, radiology desk, console, anonymous; desktop and phone width | no page crash, no server error, no error screen, nothing wider than a phone, no slow page; refusals shown as empty lists — fixed (QA-04): after the fix 0 refused requests (only an anonymous visitor's expected 401/404) |
| Security probes | every GET without sign-in, charts and PDFs by id, cross-site sign-in, security headers | pass |
| Hospital isolation | every patient page of one hospital opened from another | no data leaks; 4 lists answered "empty" instead of "not found" — fixed (QA-05) |
| Production container | build (with PostgreSQL driver), refuses to start without a secret key, refuses a weak first password, runs as non-root `medai` (uid 10001), health check healthy, API description hidden, built-in `doctor` and 27/27 clinical self-tests | pass |
| Several processes on PostgreSQL | 3 workers: exactly one runs background jobs; kill it → another takes over within 15 s | pass |
| Built-in search store with 3 workers | expected to fail; does so with the clear message — but nothing warned at start-up | warning added (QA-07) |
| Qdrant search server with 3 workers | 6 of 6 uploads indexed, no errors | pass |
| S3 object storage (S3 API server) | file stored only in the bucket, encrypted, downloaded identical, deleted | pass; a storage failure gave a bare 500 — fixed (QA-06) |
| AI gateway against an OpenAI-compatible server | models, chat, streaming, embeddings, phone numbers masked, 5/min limit enforced | pass; 0 tokens counted when the server reports none — fixed (QA-08) |
| Deployment images | qdrant, caddy, prometheus, postgres, ollama, clamav pull | pass; **minio could not be pulled** (OPEN-01) |

## 2. Issues found and fixed in this round

| # | Severity | Issue | Fix | Test |
|---|---|---|---|---|
| QA-01 | **High** | On the built-in database (SQLite, the default), **a report upload failed with "database is locked"** when another report was still being read. Reading a report saved its lab values and text, then waited for the AI (embeddings) while still holding the database's write lock; the next request blocked the whole server for 15 s and failed. Any busy desk would hit it. | Nothing waits on a model or the search store while holding the write lock (saved before, search store first). | `test_qa_fixes.py` — reproduces "database is locked" on the old code, passes now |
| QA-02 | Medium | The **timeline said "Stopped Azithral 500"** for a 5-day course prescribed today — a future end date shown as a past event at the top of the timeline. | A course still running shows "until <date>" on its start; "Stopped" only once the date has passed. | `test_qa_fixes.py` |
| QA-03 | Medium (clinical) | The **Cardiologist role could not see the patient's scans** (and the Radiologist role could not see ECGs): the cardiologist opened Scans and read "No scans yet" for a patient with a signed chest X-ray. | Both role templates updated. **Roles already created in a hospital keep their saved permissions:** an administrator adds "View scans" / "View ECGs" in Settings → Roles. | `test_qa_fixes.py` |
| QA-04 | Medium | Screens showed **"you may not see this" as an empty list**: front desk Imaging and ECG ("Nothing to read"), a patient's Scans tab ("No scans yet"), Live Assist by link ("No beds yet"). A reader could conclude there is nothing. | Each says what the role can and cannot do (e.g. "You upload studies here; reading is for radiologists and doctors") and no longer asks the server. | browser tour: refusals 21 → 0 |
| QA-05 | Low | Another hospital's **patient documents, prescriptions, orders and letters** answered an empty list (200) instead of "not found". No data was exposed. | "Not found", like every other patient page. | `test_qa_fixes.py` |
| QA-06 | Medium | When **object storage failed**, an upload answered a bare server error (500). | "File storage is not available right now" (503); the provider's answer is in the log. | live S3 test |
| QA-07 | Medium | **PostgreSQL with several processes but no search server**: uploads fail at random (by design the built-in store allows one process), and nothing said so at start-up. | A clear warning at start-up (OPERATIONS.md already explains). | live 3-worker test |
| QA-08 | Medium | The **AI gateway counted 0 tokens** when the model server reports no usage, so monthly limits and billing would count nothing. | Estimated from the text (≈ 4 characters a token) when the server reports none. | live gateway test |

## 3. Open issues (not fixed)

| # | Severity | Issue | What to do |
|---|---|---|---|
| OPEN-01 | Medium | The hosted kit's trial profile uses the image `minio/minio:RELEASE.2024-11-07T00-52-20Z`; here it **could not be pulled** ("pull access denied"), while every other image pulled. It may be this environment, or the image may no longer be published there. | Try `docker pull` on your own machine; if it fails, pin another S3-compatible store for trials (the production setup uses a managed bucket and is not affected). |
| OPEN-02 | Low | Existing hospitals keep old role permissions after QA-03 (no automatic change to saved roles, on purpose). | Note in the release notes; administrators add the permission. |
| OPEN-03 | Low | Gateway limits count chat and embeddings together per key (one per-minute budget). | Fine for now; split if customers need it. |
| OPEN-04 | Low | Development tools only: npm warns that `@testing-library/jest-dom` 6.10.0 is a faulty release (suggests 6.9.1 or 7.0.0) and that ESLint 9.39 is out of support. Not shipped to customers. | Update in a maintenance pass. |
| OPEN-05 | Low | Production first start accepts the default first-administrator e-mail (`admin@demo-clinic.example`) if `BOOTSTRAP_ADMIN_EMAIL` is not set. The installer sets it; a manual start might not. | Refuse the demo address in production. |
| OPEN-07 | Low | The browser test "a Holter strip is paged through and a beat is relabelled" **failed once** in a full run on a fresh demo, then passed in the next three runs (alone and in the full suite). The error text was lost (later runs overwrote it); the cause is not known. | Watch it in CI; if it fails again, keep the trace (`--trace on`) and fix the cause. |
| OPEN-06 | Info | A fresh demo's doctor has 100+ inbox items (demo results to review). Correct, but busy for a first impression in a sales demo. | Consider fewer unreviewed items in the demo seed. |

## 4. Not tested here (needs the real thing)

- **AI quality** with the intended models (M10.1, `docs/compliance/VALIDATION_PLAN.md`).
- A real cloud (hosted kit end to end, managed PostgreSQL and bucket, HTTPS certificates for hospital addresses).
- SMS / WhatsApp through a real provider; DICOM and HL7 over TLS with real machines; Live Assist with a real monitor gateway.
- Update and rollback scripts with a real release bundle; the Windows installer; the offline model pack on a GPU server.
- Real phones and tablets (the browser tour used a phone-sized window).
- Load beyond what was measured in M10 (`docs/PERFORMANCE.md`).

## 5. How to repeat

The journey and screen-tour scripts used for this round are in `tools/qa/` (`journey.py`, `crawl.mjs`, `fresh.sh`):
start a fresh demo (`fresh.sh`), then `python tools/qa/journey.py http://localhost:8050 patient-files frontend/e2e/fixtures`
and `node tools/qa/crawl.mjs http://localhost:8050 <out-dir>`.
