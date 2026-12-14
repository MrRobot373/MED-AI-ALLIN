# MED-AI — Development plan

The plan we follow to turn the three source projects into one product. Read with:
[MED-AI-PRODUCT-SPEC.md](MED-AI-PRODUCT-SPEC.md) (what the product is), [MED-AI-DESIGN.md](MED-AI-DESIGN.md)
(design decisions), [ANALYSIS.md](ANALYSIS.md) (what each source project contains).

Status marks: ☐ not started · ◐ in progress · ☑ done. Sizes: **S** (a day or two), **M** (about a week),
**L** (two to three weeks) of focused work for one developer with AI assistance; they are rough and will be revised after M1.

---

## 0. Working rules (apply to every milestone)

1. **One codebase, one product.** The med-ai core is the base. Imaging and ECG are ported *into* it as modules.
   No per-customer forks: customer differences are configuration, switches or add-on modules.
2. **Hospital ID on every record** from M1 onwards, even when only one hospital exists.
3. **AI endpoints are settings, never hard-coded** (per hospital). Every AI feature has an "AI unavailable" path.
4. **Code runs on SQLite and PostgreSQL.** Schema changes only through Alembic migrations.
5. **Access through permissions,** never role names (`user.can("imaging.verify")`), enforced on the server; the UI only hides.
6. **Every milestone ends green:** all backend tests, frontend type check, lint and unit tests pass; new code has tests;
   a short "what changed / how to try it" note is added to `docs/CHANGELOG.md`.
7. **Git:** work on a branch, small commits, push at the end of each task; a pull request per milestone when the owner asks for review.
8. **No secrets in code.** Defaults are blank or `change-me`; real values only in `.env` or the settings screen.
9. **AI output is always a draft** that a named person verifies; accept/reject is logged.
10. **One UI: the med-ai design, everywhere.** Every screen — superadmin console, admin, reception, tokens,
    imaging, ECG — uses the med-ai design system ([docs/DESIGN.md](DESIGN.md)):
    its app shell and navigation (`components/layout`), component kit (`components/ui`, `components/clinical`),
    colour tokens, light/dark/high-contrast themes, accent, density, typography, motion and print styles.
    Screens from MedicalAi and Cardiotic are **rebuilt** in this design (their logic and behaviour are ported, their
    look is not): no second component library, no framer-motion/Tailwind 4 styles from MedicalAi, no separate
    Cardiotic styling. New components needed by imaging/ECG (image viewer, waveform view, worklist table) are added
    to the med-ai kit following DESIGN.md, and DESIGN.md is updated with them.

---

## 1. Milestone overview

| # | Milestone | Size | Depends on | Outcome |
|---|---|---|---|---|
| M0 | Repository setup and housekeeping | S | — | One product folder, MED-AI branding, CI, clean starting point |
| M1 | Foundation: hospitals, superadmin, module switches | L | M0 | Many hospitals in one system, fully isolated; you control modules per hospital |
| M2 | Organisation and administration | M–L | M1 | Departments, scoped permissions, roles screen, log management, onboarding |
| M3 | OPD flow: tokens, consent, medicine AI | M | M1 (M2 for scopes) | Reception → token → doctor flow complete; medicine suggestions with switches |
| M4 | Orders and department worklists | M | M2 | Doctor's order reaches the right department's queue and comes back |
| M5 | Imaging module — backend | L | M4 | Scan → AI draft report → radiologist sign → result to doctor + assistant |
| M6 | Imaging module — screens | L | M5 | Radiology worklist, viewer, report editor, scan chat in the app |
| M7 | ECG module — backend | L | M4 | ECG file → analysis → review → sign → PDF/HL7/FHIR, linked to patient and order |
| M8 | ECG module — screens | M–L | M7 | ECG worklist, 12-lead review, Holter, Live Assist board |
| M9 | Unified patient timeline and dashboards | M | M5, M7 | One view of visits, labs, scans, ECGs; cross-module inbox |
| M10 | Release candidate | M–L | M1–M9 | Real-model evaluation, security pass, demo data, documentation |
| D1–D5 | Deployment patterns (later) | — | M10 | Hosted, hybrid, on-site, Windows install (spec §9) |

Order of work: M0 → M1 → M2 → M3 → M4 → M5 → M6 → M7 → M8 → M9 → M10. M3 can run alongside M2;
M7/M8 can start before M6 is finished if two people work on the project.

---

## M0 — Repository setup and housekeeping (S) — ☑ done 2026-12-09 

**Goal:** a clean single product folder to build in; the other two apps kept only as a reference until ported.

| ☐ | Task | Detail |
|---|---|---|
| ☑ | M0.1 Product folder | Move `apps/med-ai` to the repository root (`backend/`, `frontend/`, `deploy/`, `scripts/`, `knowledge-packs/`, `patient-files/`, `tools/`). Move `apps/medicalai` and `apps/cardiotic-ai` to `reference/` (read-only, deleted after M6 and M8). |
| ☑ | M0.2 Branding | Rename GMS Clinical AI → **MED-AI** in UI defaults, docs, package names, PDF footers; keep white-label settings working. |
| ☑ | M0.3 Dev setup | One `scripts/setup.sh` and `scripts/dev.sh` for the merged product; `.env.example` complete; mock AI server works. |
| ☑ | M0.4 CI | GitHub Actions: backend tests, frontend type check + lint + unit tests, Docker build. Runs on every push. |
| ☑ | M0.5 Seat loophole | Custom roles with base role *admin* currently use no licence seat even if they treat patients; count `clinical.treating` roles as clinician seats. |
| ☑ | M0.6 Changelog | `docs/CHANGELOG.md` started. |
| ☑ | M0.7 MedicalAi tests — not available; new tests written in M5 | Its backend tests are not in its GitHub repo. Ask the owner for them; if unavailable, the imaging port writes new tests (planned in M5). |

**Done when:** `scripts/dev.sh` runs the product; CI is green on the branch; README describes the new layout.

---

## M1 — Foundation: hospitals, superadmin, module switches (L)

**Goal:** one MED-AI system serves many hospitals with no data crossing between them; the superadmin (you)
controls which modules each hospital has. On a single-hospital install it simply has one hospital.

### M1.1 Hospitals (tenants) and data isolation — ☑ done 2026-12-09 (see `docs/HOSPITAL-ISOLATION.md`)
| ☑ | Task | Detail |
|---|---|---|
| ☑ | Hospital table | `hospitals`: code, name, kind, status (active/suspended/archived), contact, storage key. Package link comes with M1.3. |
| ☑ | `hospital_id` everywhere | All 28 hospital tables + `counters` and `hospital_settings`; migration 0010 puts existing data into hospital **MAIN** (named after Settings → Branding). |
| ☑ | Scoped data access | `app/tenancy.py`: session bound to a hospital; automatic filter on every ORM query (incl. `get`, relationship loads, bulk update/delete); inserts stamped; unbound sessions fail closed; cross-hospital writes refused. Explicit bypass `unscoped()` / `system_session()` — used only for sign-in lookup, workers and licence counts (platform audit of bypasses arrives with M1.2). |
| ☑ | Files and search | Uploads under `uploads/<storage_key>/`; Qdrant collections `gms_<storage_key>_patient/knowledge`; FTS query filtered by hospital. The upgraded MAIN hospital keeps the old paths. Backups stay installation-wide and become provider-only once a second hospital exists; per-hospital export is in M1.2. |
| ☑ | Unique keys per hospital | MRN, user email, branch code, role name, letter number, MRN and letter counters. |
| ☑ | Settings per hospital | Runtime config stored per hospital (`hospital_settings`), cached per hospital; defaults from the server environment. |
| ☑ | Isolation tests | `tests/test_isolation.py` (14 tests): patients, documents, files, vectors, FTS, settings, branding, counters, audit chain, users, roles, partner keys, suspension, same-email sign-in, and a sweep of every id-bearing API route (no reads leak, no changes). Plus a guard that raw SQL appears only where reviewed. |

### M1.2 Superadmin (platform) — done 2026-12-09
| ☑ | Task | Detail |
|---|---|---|
| ☑ | Platform users | `platform_users` / `platform_sessions`, own cookie `medai_platform` (strict, 30 min idle, 12 h max), lockout, two-step sign-in mandatory in production, password change forced on first sign-in. First account from `PLATFORM_ADMIN_*` or `cli create-platform-admin`. Never visible inside a hospital. |
| ☑ | Hospital management | Create (with first administrator and a one-time temporary password), edit, suspend / reactivate (signs everyone out), reset or add an administrator, export everything (zip of records + files), delete — only when suspended, exported in the last 7 days, the code typed, and never the last hospital. |
| ☑ | Packages | Six defaults (Clinic Basic, Clinic AI, Imaging Centre, Lab, Hospital, Hospital + Cardiac) = modules + limits (doctors, staff, branches, patients, AI uses / month, storage). Editable; can be retired. Module catalogue in `app/core/modules.py`. Limits are shown, enforcement arrives with M1.3. |
| ☑ | Platform dashboard | Totals, hospitals near / over limits, per-hospital usage, recent console actions. |
| ☑ | Support access | `POST /api/platform/hospitals/{id}/support` with a reason (≥ 10 characters) and 5–240 minutes: a hidden support account, hard end time (`user_sessions.not_after`), `support.start` in the hospital's own audit log, banner in the hospital app. Support accounts never count as seats and are never listed. |
| ☑ | Platform audit | `platform_audit`, hash-chained like the hospital logs; verify from the console. |
| ☑ | Console UI | `/platform`: Overview, Hospitals, hospital detail, Packages, Activity, Team — same design as the hospital app. Licence and backup screens hide from hospital administrators once there are several hospitals. Docs: `docs/PLATFORM-CONSOLE.md`. |

### M1.3 Modules and switches — done 2026-12-09
| ☑ | Task | Detail |
|---|---|---|
| ☑ | Module catalogue | `app/core/modules.py`: `core`, `front_desk`, `tokens`, `consult`, `medicine_ai`, `ai_assistant`, `ai_consult`, `report_reading`, `orders`, `imaging`, `ecg`, `ecg_live`, `letters`, `knowledge`, `integrations`. |
| ☑ | Layered switches | `app/services/entitlements.py`: **package** (or the licence's `modules` for a hospital without one; none listed = all) ∧ **hospital switch** (Settings → Plan & modules) ∧ **person** for the AI helpers (`medicine_ai`, `ai_consult`, `ai_assistant`): the administrator per person, and each person in their profile. The **department** layer (M2.1): a module is off for someone when every department they work in has it off. |
| ☑ | Enforcement | `needs("module")` on every route of a module (403 `module_disabled` with a plain message); AI tools carry their module; the partner API needs `integrations`; with `report_reading` off, documents are still read and searchable but no structured results are extracted. Menus, workspace tabs, AI buttons, tools, command palette and settings hide what is off; a page of a switched-off module says so. |
| ☑ | Licence | Optional `modules` list in the signed licence (`tools/licence.py issue --modules …`) for isolated installs. |
| ☑ | Limits | **Warn only** (decision 2026-12-09): nothing is blocked; administrators see a banner and Plan & modules shows usage; the console shows hospitals near or over. |

**Done when:** two hospitals with different packages can run side by side; the isolation suite passes;
switching a module off at any level removes it from both API and UI; all existing tests still pass.

---

## M2 — Organisation and administration (M–L) — ☑ done 2026-12-09

**Goal:** a big hospital can model departments and per-person access; small clinics stay simple.

| ☐ | Task | Detail |
|---|---|---|
| ☑ | M2.1 Departments | `departments` (name, kind: OPD / radiology / lab / cardiology / ward / emergency / pharmacy / other, rooms, hours, phone, optional branch, members, own module switches). Settings → Departments. Orders route to a department of the right kind (same branch first, `departments.route_order`); appointments carry the doctor and/or department. Migration 0012. |
| ☑ | M2.2 Permission scopes | `users.scope` = `hospital` (default) or `assigned` + the doctors they work for (`user_doctors`) and departments they work in (`user_departments`). Decided: **scoped + exact lookup** — an assigned person browses and name-searches only patients linked to their doctors/departments (session filter in `app/services/scope.py`, like the hospital filter); anyone can be found by **exact MRN or phone** to book, and booking links them. Day list and queue show only their doctors'/departments' bookings. Registration, MRN and duplicate checks always look at the whole hospital. Administrators always see everything. Users → “Where they work…”; front desk books “With” a doctor or department. Branch scoping stays with branch access. |
| ☑ | M2.3 Finer permissions | `notes.write` (consultations, problems, allergies, medicines, letters, documents), `vitals.write` (record vitals/results by hand), `prescriptions.write` (+ prescription templates), `orders.create`, `results.review` (acknowledge results, mark reports and AI output reviewed). `clinical.write` implies all five (`permissions.IMPLIES`), so built-in roles and existing custom roles behave as before; chart merging and visit exports still need `clinical.write`. The Nurse template gains `vitals.write`. The web app gates by `me.permissions` (`lib/roles.can`). |
| ☑ | M2.4 Roles screen | Settings → Roles: built-in roles (copyable) and the hospital's own; start from a template; permission checkboxes grouped, Imaging/ECG groups only when the hospital has the module; permissions included by “All clinical writing” shown as included; who is in each role. The scope is per person (Users → Where they work), not per role. |
| ☑ | M2.5 Users screen update | Role picker lists built-in and the hospital's own roles; “Where they work…” (scope, doctors, departments); branch access as before. **Import staff** from CSV/Excel (`POST /api/users/import`, checked first with `dry_run`, then created with one-time passwords shown once; roles by name, departments, “works for” doctors' emails). |
| ☑ | M2.6 Log management | Audit page: filters by text, action, user, **department**, outcome and **date range**; **saved views** (per administrator, `preferences.audit_views`); CSV export per filter (the export is itself logged); **alerts** (repeated failed sign-ins over a threshold, exports, chart access after hours — hospital-set hours); **Integrity & settings** tab (verify, **anchor**, retention ≥ 365 days applied daily, after-hours window, threshold). “Who opened this chart” in the patient menu (administrators; `GET /api/audit/patients/{id}/access`, itself logged). Chain is **keyed** (HMAC-SHA-256 with `AUDIT_KEY` / `data/audit.key`, as in Cardiotic); older entries keep SHA-256 (`audit_logs.alg`, migration 0013). Chart opening was already logged (`patient.view`). |
| ☑ | M2.7 Hospital admin home | `/admin` (“Administration”, rail, `G M`): tiles for people, roles, departments, branches, modules; needs attention (not signed in yet, locked, missing two-step, audit alerts); recent administrative changes; plan and limits; people by role; setup checklist. `GET /api/admin/overview`. Any administrator, including a doctor who runs a small clinic. |
| ☑ | M2.8 Onboarding wizard | Opens by itself for an administrator while setup is neither finished nor complete (never for MED-AI support): name + logo → address and registration for paper → common departments → doctors and staff (temporary passwords shown once, through the staff import) → done. Every step can be skipped; “Setup guide” on Administration reopens it. `GET /api/admin/setup`, `POST /api/admin/setup/done`. |
| ☑ | M2.10 Site customization (per hospital) | Customization is per hospital (it lives in the hospital's own settings). Added: appearance defaults and locks, tab icon and sign-in picture, menu names and hidden items, own fields on registration and visits, numbering, and package gates (`packages.customization`, migration 0015). Items that need screens from later milestones moved there — see "Customization" below. |
| ☑ | M2.9 Subscription view | Console sets the subscription period per hospital (`hospitals.subscription_start/end`, migration 0014); the hospital sees package, period, limits and usage (Plan & modules, Administration). **Decided: nothing happens when it ends** — no warnings, no blocking. |

### Customization: what exists and what M2.10 adds

Already built in med-ai (today one set per installation; M1 makes it one set **per hospital**):

| Area | Admin can set today |
|---|---|
| Branding | Product name, tagline, organisation name, logo, default accent colour, default theme (light/dark/system), AI disclaimer, login-page message |
| Print / letterhead | Paper size (A4/A5/Letter), text size, accent colour, logo on/off, title, subtitle, address, phone, email, website, registration and tax numbers, footer, disclaimer, which sections print (generic names, vitals, complaint, QR, doctor registration), signature label, follow-up note; live preview; per-branch contact details |
| Personal appearance (each user) | Theme, accent colour, density, corner style, text size, typeface, high contrast, reduced motion |

M2.10 adds:

| ☐ | Addition |
|---|---|
| ☑ | Hospital-wide **defaults and locks** for personal appearance: Settings → Branding sets default theme, accent, density, corners, text size, typeface, and which of theme / accent / density / corners / typeface everyone shares. **Text size, high contrast and reduced motion are never locked** (accessibility). The server ignores a locked preference. |
| ☑ | Browser-tab / home-screen icon (blank → logo) and a sign-in picture (Settings → Branding). |
| — | Email/SMS/WhatsApp sender name and message templates — **later**: there is still no messaging gateway (M3 did tokens without messages). Goes with OTP consent and reminders once a gateway is chosen. |
| ☑ | Menu names and hidden menu items (Settings → Customization). Home, Administration, Audit log and Settings can be renamed, never hidden. Hiding removes the menu item only; roles and modules still decide access. |
| ☑ | Own fields on registration (e.g. ABHA ID, insurance no.) and on the visit: text, number, date, choice, yes/no; required (registration: on the form; visit: to complete it); printed on the prescription if chosen; switched off fields keep their answers. Imports and partner APIs that send no answers are not checked. |
| ☑ | Numbering: MRN prefix (blank → organisation initials), separator, digits, with a preview of the next number; a prefix before every letter number. Token numbers came with M3; order numbers (with their own prefix) with M4. |
| ☐ | Letterheads per department; print layouts for imaging and ECG reports, token slips, order slips, patient ID card — **moved to** M3 (token slip, ID card — ☑ done), M4 (order slip — ☑ done, printed on the department's branch letterhead), M6 (imaging report), M8 (ECG report). Per-branch letterhead details already exist. |
| ☑ | Waiting-room display branding — done in M3.2 (logo, accent colour, message line). |
| ☐ | Hosted mode: hospital subdomain and optional custom domain — **moved to D** (deployment). |
| ☑ | The package decides what a hospital may customize (`white_label`, `menus`, `custom_fields`; console → Packages). Without white-label the product name stays MED-AI and the sign-in page and printed footer say "Powered by MED-AI". Logo, colours, letterhead and numbering are always the hospital's own. A hospital without a package may customize everything. |

### What hospital admins must NOT be able to customize

**Never (locked for everyone except, where noted, the superadmin):**

| Area | Locked item | Why |
|---|---|---|
| Patient safety | Turning off or weakening the prescription safety engine's critical checks (allergy, interaction, kidney/liver, max dose); hiding "Stop & check" findings; finalising past a critical finding without a recorded reason | Patient harm; liability |
| Patient safety | Letting AI output finalise, sign or print without a named person verifying it; removing the "AI draft – clinician decides" labels and disclaimer; removing citations or the abstain-when-no-evidence rule; turning off imaging guardrails and wrong-patient quarantine | Regulatory position (decision support) and safety |
| Records | Editing or deleting a signed prescription, imaging or ECG report (only amend with reason); deleting or editing audit log entries; switching the audit log off | Legal medical record; tamper evidence |
| Legal (India) | Removing the doctor's registration number from prescriptions in production; skipping patient consent where it is required | Medical Council / DPDP Act |
| Security | Switching off two-step verification for administrators; password length below the platform minimum; disabling lockout, encryption at rest, virus scanning, HTTPS; session limits beyond the platform maximum | Breach risk |
| Design system | Custom CSS, HTML or JavaScript; changing component designs, layouts or behaviour; colours that fail contrast (auto-corrected) | Security (script injection), consistency, accessibility |
| Commercial | Modules outside their package, seat/branch/AI-usage limits, licence, plan, renewal; removing "Powered by MED-AI" on packages without white-label | Your business model |
| Platform | Other hospitals' data; database, storage location, backups location (hosted); application version and updates (hosted); superadmin support-access log (visible to them, not deletable) | Isolation; operations |

**Only within limits set by the platform:**

| Item | Limit |
|---|---|
| Audit / data retention | Can lengthen; cannot go below the legal minimum |
| Session timeouts, password rules | Can tighten; can loosen only down to the platform minimum |
| Roles and permissions | Any role, but `admin.manage` and sign permissions stay tied to the rules in `app/core/permissions.py`; an admin cannot remove the last administrator |
| AI endpoint | Hosted: only endpoints the superadmin allows (our gateway or an approved one); on-site: their own server |
| Branding colours | Any colour, passed through the contrast-safe colour maths |

**Only with approval (change request, not a switch):**

| Item | Who approves |
|---|---|
| AI prompt templates (imaging/consult) | Hospital may add instructions in an "additions" field; the core prompt, output format and guardrails stay locked. Full edits only by superadmin, versioned, tested on the evaluation set |
| Formulary and clinical rules (dose limits, interactions) | Hospital clinical lead + pharmacist sign-off (existing med-ai clinical sign-off flow); blocked while a clinical test fails |
| Medicine-AI switch on | Allowed by package; hospital admin then decides (default off) |

All customization works inside the med-ai design (rule 10): hospitals change brand colours, logos, words and layouts,
never the component designs; every accent colour is passed through the existing contrast-safe colour maths.

**Done when:** a "big hospital" demo setup with OPD, radiology and cardiology departments, a receptionist per doctor
and a radiology receptionist works as described in spec §5; scope tests prove nobody sees outside their scope.

☑ Checked: `python -m app.seed big-hospital` creates OPD, Cardiology and Radiology with a doctor each, a receptionist for
the OPD doctor and for the cardiologist, and a radiology desk (all fictional, password changed at first sign-in);
`tests/test_scope.py::test_big_hospital_demo_works_as_the_spec_says` and the other scope tests prove each desk sees
only its own patients.

---

## M3 — OPD flow: tokens, consent, medicine AI (M) — ☑ done 2026-12-10

| ☐ | Task | Detail |
|---|---|---|
| ☑ | M3.1 Tokens | Token number per doctor (or department) per day, issued at arrival; statuses waiting → called → in consultation → done / no-show / skipped; "call next"; re-order with reason. Builds on med-ai appointments and MedicalAi queue states and opening hours. **Done 2026-12-10:** `tokens` module; desk "Arrived" / "Here now — give a token" issues the number; queue board at the desk; every action audited (`queue.*`); moving a token needs a reason. Also: printed token slip (80 mm) and patient ID card (with MRN QR code). |
| ☑ | M3.2 Waiting-room display | A full-screen page per department/doctor showing now-calling and next tokens (no patient names by default). **Done 2026-12-10:** Settings → Waiting-room screens creates a secret screen link (shown once, can be revoked); hospital logo, accent and a message line; optional chime and spoken call; names ("First L.") only when switched on. |
| ☑ | M3.3 Doctor's queue | Doctor's dashboard shows their token list; opening a patient starts the consultation. **Done 2026-12-10:** "My queue" on the doctor's home with Call next; starting the consultation marks the token "with doctor", finishing it marks it done; doctor's room number in the profile. |
| ☑ | M3.4 Consent | Record patient consent for record use and AI (who, when, how: signature/OTP/paper scan); AI features refuse patients without consent where the hospital requires it. **Done 2026-12-10:** sign on screen, signed paper form (scan/photo kept with the patient's files, never read by AI) or spoken with a witness; a parent or guardian can answer; every answer kept with its wording (withdrawal is a new answer) and audited; printable blank form and signed copy. Settings → Consent: ask at registration, the ways allowed, the wording, and "AI needs the patient's agreement" — then every AI path (brief, checks, tools, patient chat, image questions, retrieval test, reading of scanned reports) refuses that patient. **OTP** waits for messaging. |
| ☑ | M3.5 Old reports at the desk | Existing upload flow, tuned for the desk: multi-file drop, phone-camera capture, progress, wrong-patient quarantine. **Done 2026-12-10:** several files at once, each with its own progress and retry; "Take a photo"; "Photos of one report" files the pages (in order, turned upright, shrunk) as one PDF; a report whose name or number belongs to someone else is shown to the desk as set aside, and the desk or doctor can move it to the right patient (reason required, audited on both charts; everything read from it leaves the first chart and it is read again for the second). |
| ☑ | M3.6 Medicine AI suggestions | "Suggest for this visit": uses last prescriptions, diagnosis, labs and the formulary; every suggested line passes the deterministic safety engine before display; shown as a suggestion with reasons; doctor clicks to add; accept/reject logged. Switches: package → hospital → doctor (default **off**). **Done 2026-12-10:** panel under the prescription; each line is resolved in the formulary and checked by the safety engine together with what is already prescribed — lines not in the formulary, already prescribed or stopped by a critical check are held back (listed, with why) and never offered; warnings are shown with the line. Add / Not now kept on the AI run and audited (`ai.rx_suggest.*`). Switches were already in place (M1.3: new hospitals start with medicine AI off; each doctor can switch it off). |
| — | M3.7 Patient self-upload — **later** (owner: desk now, phone link later) | Time-limited link/QR sent to the patient to upload reports before the visit. |

**Done when:** a full OPD day can be run in the demo: register → token → call → consult with AI brief and
medicine suggestions (when on) → print → done; switching medicine AI off removes it everywhere.

**M3 done 2026-12-10.** Checked in the browser on the larger-hospital demo (with a stand-in local model): the desk
registers a patient and the consent form opens, the patient signs on screen, the desk gives a token, the doctor
calls next and opens the patient, prepares the AI brief, writes the prescription with two suggested medicines (one
added, one turned down), finalises and prints it and completes the visit; with medicine AI switched off the panel is
gone and the API refuses. Carried to later: OTP consent and message templates / sender name (need a messaging
gateway), patient self-upload link (M3.7).

---

## M4 — Orders and department worklists (M) — ☑ done 2026-12-10

| ☐ | Task | Detail |
|---|---|---|
| ☑ | M4.1 Order routing | Orders have a number (`ORD-2026-00042`, optional hospital prefix), `department_id`, modality, body part, preparation, priority (routine / urgent / STAT), assignee, and the status flow ordered → scheduled → in_progress → result_ready → verified → reviewed (or cancelled with a reason). Old `result_received` rows became `verified` (migration 0018). A report attached from outside goes straight to verified. |
| ☑ | M4.2 Order catalogue | `order_catalogue` per hospital: name, category, department (else routed by category), modality, body part, preparation, other names. Starter list of 27 common tests; Settings → Orders & tests to edit it. Doctors pick from it (or type free text: modality and body part are guessed). |
| ☑ | M4.3 Department worklist | `/worklist/:department` — one generic screen: to do / today / done / all, priority, assigned, search; schedule, start, assign, add result (file or page photos), send back, cancel, verify. Members of the department only (administrators: all). Permissions `worklist.work` and `results.verify`. Reused by imaging (M6) and ECG (M8). |
| ☑ | M4.4 Order slip | PDF with the hospital letterhead (the department's branch), order number + QR, test, where to go (rooms, hours, phone), appointment, the doctor's question and the patient's preparation. Printed from the order or the worklist. |
| ☑ | M4.5 Result back | A result the department adds waits as `result_ready` until someone allowed to verify in that department verifies it (hospital setting, on by default); then it reaches the ordering doctor's inbox ("Asked: …", "Verified by Radiology") and the existing "Read report against the question" AI step. Imaging/ECG reports will verify the same way in M5/M7. |

**Done when:** a doctor's "X-ray chest" order appears in the radiology worklist, can be progressed, and a
result appears in the doctor's inbox (with a document upload for now; imaging AI arrives in M5).

**M4 done:** checked in the browser with the big-hospital demo — Dr. Kavita Shah orders "X-ray chest PA view"
from the list → the slip prints → Sunita (radiology desk) schedules, starts and adds the report → the doctor's
inbox stays empty → Dr. Farah Khan (radiology) verifies → "Result back: X-ray chest PA view — Asked: …" in the
doctor's inbox and on the patient's orders. Department letterheads (M2.10) are covered by the branch letterhead of
the department; a separate letterhead per department is not needed so far.

---

## M5 — Imaging module: backend (L) — ☑ done 2026-12-10

**Source:** `reference/medicalai/backend/app/services/radiology/*`, `services/ai_guardrails.py`,
`services/prompt_service.py`, `api/v1/endpoints/radiology.py`, `prompt_templates.py`, models `radiology*`.

| ☐ | Task | Detail |
|---|---|---|
| ☑ | M5.1 Data model | `imaging_studies` (accession number `IMG-2026-00042`, patient, order, department, discipline, modality, body part, clinical question, status uploaded → processing → draft_ready → signed / failed, how the modality was decided, DICOM header), `imaging_images` (file, kind image / DICOM / report, frames, key frames, stored previews), `imaging_reports` (versions: AI or person, draft / signed / superseded, findings, impression, red flags, measurements, checks, amend reason), `imaging_alerts`, `imaging_prompts`; migration 0019. Files encrypted like every upload, under the hospital's folder. |
| ☑ | M5.2 Intake | Same checks as any upload (type, magic bytes, size, PDF/image/DICOM limits, virus scan). DICOM header and windowed frames, key frames spread through a series, previews stored once; contrast enhancement (CLAHE, numpy) as a second view; report PDFs read as text, scanned ones by the vision model. Modality, discipline and body part from the person's choice → DICOM header → the order → file names/text, with alerts when the header contradicts the order or choice, and when the DICOM patient name does not match. Linked to the patient's single open imaging order by itself (or the one chosen); the order moves to in progress. |
| ☑ | M5.3 AI analysis | `app/services/imaging/`: `detect`, `pixels`, `intake`, `prompts`, `analysis`, `guardrails`, `reports`, `scan_chat`. Key frames + record + earlier signed reports + the order's question → vision model (text model when there are no images), one JSON repair retry, normalised. Guardrails: side and size disagreements between findings and impression, serious findings dropped from the impression or not flagged (negation-aware), other-modality words, measurements without a source when there are no images, reassurance removed. Respects AI consent; stored as an AI run. |
| ☑ | M5.4 Prompt templates | Built-in reading instructions for X-ray, CT, MRI, ultrasound, mammography, fluoroscopy, nuclear, fundus, OCT, slit-lamp, dermoscopy, skin photo, histopathology slide, cytology; hospital rows extend or replace them, for the hospital or one department, one modality or the whole discipline; preview of the full text. The output shape cannot be replaced. |
| ☑ | M5.5 Verify and sign | Reporting staff save edits as a new version (the AI draft is kept); signing needs `imaging.verify` in the study's department, the password and the authenticator code when 2-step is on, findings + impression, and every critical alert looked at. Amend after signing with a reason: new signed version, the earlier one superseded. |
| ☑ | M5.6 Result and assistant | On signing: report PDF on the letterhead (signer, registration number, QR checked at `/api/verify/imaging/…`), written as a patient document and indexed, so the assistant cites it; the order becomes verified (into the doctor's inbox); an amendment replaces the document and sends the order back to the inbox. Without an order the report waits in the record for review. |
| ☑ | M5.7 Scan chat | One conversation per doctor and study, streamed; the model sees the key frames [I], the current report [S] and the record [R]; other citations are removed. Kept out of the main assistant's list. |
| ☑ | M5.8 Tests | `tests/test_imaging_module.py` (7): the done-when flow, DICOM detection and mismatch/identity alerts, guardrails blocking signing, amendment and public check, reading instructions, scan chat, AI consent, patient scope, delete. Hospital isolation comes from the shared hospital filter (all imaging tables are hospital-scoped). |

**Done when:** with the mock model, an uploaded chest X-ray for an ordered patient yields a structured draft,
is signed by a radiologist, appears in the doctor's inbox and is cited by the assistant; tests pass.

**M5 done:** the done-when flow is a test (fake model): Dr. ordered "X-ray chest PA view" → the radiology desk
uploads a PNG → it is linked to the order and drafted → the radiologist edits and signs with the password → the
order is verified and in the doctor's inbox → the assistant cites the signed report. The demo's mock model answers
imaging requests too. In the big-hospital demo Dr. Farah Khan has a Radiologist role. Screens followed in M6.

---

## M6 — Imaging module: screens (L) — ☑ done 2026-12-10

| ☑ | Task | Detail |
|---|---|---|
| ☑ | M6.1 Radiology worklist | Built on the M4 worklist: a scan order shows **Upload scan** until images arrive, then **Read scan** with the study's state; verification of a scan order happens by signing the report. The doctor's order list links to the images. `/imaging` is the reading list (to read · signed · AI failed · all) for people who read, sign or upload scans. |
| ☑ | M6.2 Viewer | Rebuilt in the med-ai design: zoom, pan, wheel through a series (Ctrl+wheel zooms), brightness, contrast, invert, rotate, mirror, server-side CLAHE ("enhanced"), frame slider with key frames, thumbnails, full screen, keyboard shortcuts. |
| ☑ | M6.3 Upload | Dialog with drag and drop, several files or a whole DICOM folder (index files left out), the patient's open scan order (linked by itself when there is only one), kind of study and body part (or Detect), question, "draft with AI now". From the worklist row, the reading list, the chart and the front desk. |
| ☑ | M6.4 Report editor | Structured findings (normal/abnormal/uncertain), measurements, urgent findings, impression, answer to the question, recommendation, comparison, differentials. Versions with the AI draft shown beside the edit; checks listed; save, redo AI draft, sign with password (and code), amend with reason, report PDF. |
| ☑ | M6.5 Scan chat panel | "Ask" tab beside the viewer; answers cite images [I], study [S], report [R] and the record. |
| ☑ | M6.6 Prompt template manager | Settings → Imaging: AI draft switches and limits; reading instructions per speciality, kind of scan and department (add to / replace), with "See what the AI is told". |
| ☑ | M6.7 Patient chart tab | "Scans" tab (the documents tab is now "Reports"); front desk can upload scans for a patient. |
| ☑ | M6.8 Browser tests | `frontend/e2e/imaging.spec.ts` (upload from the chart → AI draft → sign → PDF). The full hospital flow (doctor orders → radiology desk uploads from the worklist → radiologist signs → doctor sees the images and asks about them → admin adds reading instructions) was run in the big-hospital demo. |
| ☑ | M6.9 Retire MedicalAi | `reference/medicalai` deleted: analyzer, context builder, DICOM, enhancer, modality detection, OCR, guardrails and prompts all live in `backend/app/services/imaging/`. Its sample scans were not kept (unknown licence). |

---

## M7 — ECG module: backend (L)

**Source:** `reference/cardiotic-ai/engine/cardiotic_engine` (library, readers, ONNX models),
`server/cardiotic_server` (`store.py`, `export.py`, `holter_report.py`, `notify.py`, `triage.py`, `live.py`, `feeds.py`, `hl7in.py`, `siteconfigs.py`).

| ☑ | Task | Detail |
|---|---|---|
| ☑ | M7.1 Engine as a package | `backend/ecg_engine/` (+ `core/`) with its models and manifest; SHA-256 model check at start; in-process on the CPU, loaded once and shared by every hospital (`app/services/ecg/engine.py`), with light per-hospital variants for site thresholds and the AF setting. Its 47 tests run with the suite (`tests/ecg_engine/`). |
| ☑ | M7.2 Data model | `ecg_recordings` (patient, order, source, file hash, summary, detail and signal blobs), `ecg_reviews` + versions, `ecg_beat_labels`, `ecg_notifications`, site thresholds. With `hospital_id`. |
| ☑ | M7.3 Intake | Upload any supported ECG format (DICOM, HL7 aECG, MUSE, Philips, SCP, EDF, CSV, PDF/image printout); duplicate detection; link to patient (MRN) and order. |
| ☑ | M7.4 Review and sign | Triage, findings edit with versions, sign with password/2FA re-confirmation, amend rules (port from `store.py`). |
| ☑ | M7.5 Outputs | Report PDF; HL7 ORU and FHIR export; result to ordering doctor; report written as a patient document for the assistant. |
| ☑ | M7.6 Holter | 24 h analysis in chunks (the engine's own), signal kept as int16 for paging (`/signal?start=&seconds=`), beat relabelling with counts and burden, Holter report PDF/HL7/FHIR. |
| ☑ | M7.7 Notifications | In-app: `ecg_alerts` raised on analysis (levels set in Settings → `ecg.alert_levels`), shown in the inbox until acknowledged or signed. **M7b:** e-mail to ward / on-call addresses through the hospital's own mail server (Settings → E-mail, `app/services/mail.py`); the alert row is the outbox, retried 1, 2, 4… min, six tries; no patient name or MRN in the e-mail. |
| ☑ | M7.8 Feeds (big hospitals) | **M7b** (`app/services/ecg/feeds.py`, `hl7in.py`): folder feeds under `ECG_FEEDS_DIR/<hospital code>/<feed>` (processed / failed + reason), DICOM C-STORE receiver per hospital (AE title, port, allowed AE titles and networks), HL7 MLLP listener (ADT A01/A04/A05/A08/A28/A31 register / update, A40 merge, ORM O01 / OMG O19 → `ecg_his_orders` used by the next ECG within 24 h, ORC-1 CA cancels). Partner API `POST /api/integration/v1/ecg/recordings` (`ecg:upload`) and `/hl7` (`hl7:send`). Status per feed in Settings → ECG. `ECG_FEED_LISTENERS=false` keeps ports closed. |
| ☑ | M7.9 Live Assist | **M7b** (`app/services/ecg/live.py`, `app/api/ecg_live.py`): module `ecg_live`; beds with device keys (hash only), `POST /api/ecg/live/ingest`, 5-minute memory buffer, last minute analysed every 5 s, flags AF / ventricular run / pause / slow / fast stored in `ecg_live_flags` and audit-logged, the same ongoing finding kept as one flag; paused on noise; silent mode per hospital (on by default) or bed; permissions `ecg.live.view` / `ecg.live.manage`; `python -m app.cli live-simulator`. |
| ☑ | M7.10 Tests | `tests/test_ecg_module.py`: order → upload → pre-read → review → sign → inbox/document/PDF/HL7/FHIR/QR check → amend; Holter relabel; unreadable files, wrong leads, upload by MRN; alerts; site thresholds; isolation. The route-wide isolation test covers every ECG route. |

**Done when:** an uploaded 12-lead ECG for an ordered patient is analysed, reviewed and signed by a cardiologist,
exported as PDF/HL7/FHIR, and appears in the doctor's inbox and the assistant's sources.

**Status (2026-12-12):** done, including M7b (cart feeds, DICOM receiver, HL7 ADT / orders in, Live Assist, alert
e-mails). Not done: DICOM and HL7 over TLS on the listeners (put them on the hospital network or behind a VPN; the
partner API is HTTPS), and SMS / WhatsApp alerts (the rest of the messaging gateway).
The ECG analysis runs on the hospital's server like an ECG cart's built-in reading, so it does not wait for the
patient's AI consent; a cardiologist confirms every report.

---

## M8 — ECG module: screens (M–L)

| ☑ | Task | Detail |
|---|---|---|
| ☑ | M8.1 ECG worklist | `/ecg` reading list (critical first, to read / repeat / signed / unreadable, 12-lead or Holter, search); the M4 worklist row shows "Upload ECG" for an ECG order and then "Read ECG"; the order links to the ECG; patient "ECG" tab; front-desk "ECG" upload; ECG alerts in the inbox. |
| ☑ | M8.2 12-lead review | `/ecg/:id`: the tracing on ECG paper (3×4 with rhythm strip, 12×1, median beats; 5/10/20 mm/mV); accept/reject every finding, add findings, correct measurements (QTc worked out again), comment, send for reading, ask for a repeat, sign and amend with the password; history and details; PDF, HL7, FHIR and the original file. |
| ☑ | M8.3 Holter screens | Ten-second pages with a slider, jump to the next/previous abnormal beat, list of abnormal beats, relabel a beat from its letter on the strip; counts and findings; report as for 12-lead. |
| ☑ | M8.4 Live Assist board | **M7b:** `/ecg/live` — beds by unit with the last 8 s strip, heart rate, rhythm, SpO2 / BP from the monitor, flags with "Reviewed"; beds, keys and silent mode in Settings → ECG. |
| ☑ | M8.5 Site thresholds and integration settings | Settings → ECG: which priorities raise an alert, "decide on every finding", the AF setting, and the hospital's thresholds (upload, use, back to the model's own). Integration settings come with the M7b feeds. |
| ☑ | M8.6 Browser tests | `frontend/e2e/ecg.spec.ts`: order → upload from the chart → pre-read → reject/accept, edit QT, comment → sign → PDF/HL7 → order verified and linked; Holter page, next abnormal beat, relabel. Fixtures in `frontend/e2e/fixtures` (PTB-XL, MIT-BIH excerpts). |
| ☑ | M8.7 Retire Cardiotic copy | Deleted except `ml/` (research); `server/` removed after M7b. Regulatory drafts moved to `docs/compliance/ecg/`; engine licences and training-data terms in `THIRD_PARTY_NOTICES.md`. |

Also in this step (answer to the open question on scan sign-off): **Settings → Imaging → "Doctors may sign their
own scan reports"**, off by default. When on, the doctor who ordered a scan (or uploaded it, with no order) can edit
and sign its report; the report says "Reported by the treating doctor, not by a radiologist".

---

## M9 — Unified patient timeline and dashboards (M)

| ☐ | Task | Detail |
|---|---|---|
| ☑ | M9.1 Timeline | One chronological view per patient: visits, prescriptions, labs, documents, scans, ECGs, letters; filters. **Done:** `services/timeline.py`; kind chips with counts, search, date range; module- and permission-aware; scan/ECG result documents shown once. |
| ☑ | M9.2 Pre-visit brief v2 | Includes new imaging and ECG results since the last visit. **Done:** `new_imaging`, `new_ecgs`, `critical_alerts` in the facts and the AI prompt (signed vs draft/pre-read said plainly). |
| ☑ | M9.3 Cross-module inbox | Results from all departments, critical notifications, drafts awaiting review. **Done:** results to verify, scans to sign, ECGs to read (department members), critical scan findings, unfinished prescriptions and letters; "Department work" filter. |
| ☑ | M9.4 Hospital dashboard | Patients seen, tokens waiting, department workloads, turnaround times, AI usage. **Done:** `/admin/dashboard`, `services/hospital_stats.py`; 7/30/90 days, per branch; medians with p90. |

---

## M10 — Release candidate (M–L) — M10.2–10.6 ☑ done 2026-12-12; M10.1 waits for the models and API key

| ☐ | Task | Detail |
|---|---|---|
| ☐ | M10.1 Real-model evaluation | On a GPU: med-ai evaluation suite (extraction, retrieval, abstention, grounding) + an imaging test set + ECG engine results; written report with pass thresholds per feature. |
| ☑ | M10.2 Security pass | Dependency audit, secrets scan, permission and isolation test review, threat model update; external pen-test booked. Done 2026-12-12: audits clean, CI audit + key scan, route guard test, docs hidden in production, compliance/THREAT_MODEL.md. **Pen-test booking: owner.** |
| ☑ | M10.3 Performance | Load test with several hospitals and realistic data; PostgreSQL run. Done 2026-12-12: 3 × 5,000 patients, SQLite and PostgreSQL, 0 errors up to 60 staff; start-up race fixed (PERFORMANCE.md). |
| ☑ | M10.4 Demo data | Demo hospital(s) with patients, scans and ECGs from openly licensed datasets. Done 2026-12-12: 13 studies, 2 ECGs (PTB-XL, MIT-BIH). Owner: confirm the Shenzhen X-ray and two mirror licences. |
| ☑ | M10.5 Documentation | Admin guide, doctor guide, reception guide, radiology guide, superadmin guide, API docs. Done 2026-12-12 (ADMIN_GUIDE, RADIOLOGY_GUIDE new; PARTNER_API completed). |
| ☑ | M10.6 Legal/compliance pack | Third-party notices for the merged product, model and dataset licence check, intended-use statement draft, DPDP notes. Done 2026-12-12 (compliance/LICENCE_INVENTORY, INTENDED_USE, DPDP additions). Owner: CinC 2017 and MedGemma terms with counsel. |

---

## D — Deployment patterns (after M10; spec §9)

| # | Item |
|---|---|
| D1 | Hosted (pattern 1): PostgreSQL, object storage, India region, backups, monitoring — **☑ built 2026-12-14**: `deploy/hosted/` (web + worker + search server + on-demand HTTPS), S3 storage, hospital addresses (`<code>.domain` or own domain), `/api/hosting/metrics` + alert rules. Not run on real cloud yet. |
| D2 | AI Gateway, de-identification, usage metering (patterns 1, 2, 4) — **☑ built 2026-12-14**: `/gateway/v1` (OpenAI-compatible), keys with per-minute and monthly limits, use per key per day (console → AI gateway); patient identifiers replaced before any prompt leaves (`app/ai/deid.py`). Images are not de-identified. |
| D3 | Site install pointed at the Gateway (pattern 2) — **☑ by configuration**: Settings → AI models → OpenAI-compatible, the gateway address and key, "De-identify what is sent" on (deploy/hosted/README.md). |
| D4 | On-site with GPU: offline model pack (pattern 3) — **☑ built 2026-12-14**: `scripts/make-model-pack.sh` (models + model server image, checksums) and `deploy/load-model-pack.sh` (offline). Not run on a GPU server yet. |
| D5 | Windows installer, LAN access, auto-backup, auto-update (pattern 4) — installer `deploy/install.ps1` written but **never run on Windows**; LAN access and daily backup exist; auto-update needs a release server (owner decision). |

## Later product modules (not in this plan)

Inpatient/beds, nursing (vitals charting, medication administration), lab (LIS), pharmacy, billing, OT,
patient portal and online appointments, teleconsultation, emergency triage, analytics, staff rostering,
Hindi/Marathi/Tamil interface, ABHA/ABDM. (SMS/WhatsApp reminders and token calls: built 2026-12-14.)

---

## Decisions log

| Date | Decision |
|---|---|
| 2026-12-09 | Product name **MED-AI**; grow from the med-ai core; imaging and ECG ported in as modules |
| 2026-12-09 | Superadmin (platform owner) + hospital admin/manager + custom roles with permission checkboxes |
| 2026-12-09 | Deployment: connected (central) and isolated (on-site); four patterns, built after the product (D1–D5) |
| 2026-12-09 | AI endpoints configurable per hospital |
| 2026-12-09 | Medicine AI suggestions: optional, default off, switchable |
| 2026-12-09 | The med-ai UI/design system is the only UI; all imported screens are rebuilt in it (exact elements, styles, colours) |
| 2026-12-09 | Each hospital admin gets full customization of their site (branding, print, labels, fields, numbering, domains), within the design system |

## Answered questions (2026-12-09)

| Question | Answer | Effect on the plan |
|---|---|---|
| Patient shared across MED-AI hospitals? | **Separate per hospital.** Consent-based sharing may come later | M1: every patient belongs to one hospital; no cross-hospital lookup |
| Who can switch off medicine suggestions? | **Hospital and each doctor** (package must include it) | M1.3: user-level switch for `medicine_ai`; M3.6 |
| Patient self-upload of old reports? | **Desk now, phone link later** | M3.7 moved to "later" |
| Pathology lab package | **Read reports and microscope images only**; no LIS | M4/M5: lab report reading + histopathology images; LIS stays a later module |
| MedicalAi backend tests | **Not available: write new tests** | M5.8 writes tests from scratch |
| Customer billing | **Invoice outside MED-AI for now**; MED-AI enforces package, limits, expiry and shows usage | M2.9 read-only subscription view; no payment gateway |
| Logo | **Simple placeholder mark for now** | Done: `frontend/public/brand-mark.svg` |

## Open questions

| Question | Needed by |
|---|---|
| Hosting cloud and region for hosted customers | D1 |
