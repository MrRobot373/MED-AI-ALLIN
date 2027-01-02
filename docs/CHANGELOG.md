# Changelog

## Round 1 fixes (2027-01-02)

Every bug and failed check of manual testing Round 1 is answered in **docs/ROUND1_FIXES.md**. In short:

- **Roles:** the Administrator manages the hospital only; new built-in role **Doctor + administrator**
  (`BOOTSTRAP_ADMIN_ROLE=doctor_admin` for the first account). The Radiologist template no longer prescribes or
  orders; a Lab technician template. Results are entered only with a result permission. The console decides per
  hospital whether its administrators may change AI settings. Menus follow permissions, not role names.
- **Clinical:** pre-visit brief follows AI consent; disagreeing kidney results use the lower eGFR, with date and
  source; ALT / AST above 2× the upper limit warn; units converted (µmol/L ↔ mg/dL); no future birth or report dates;
  vitals checked; the clinic's own calendar day everywhere; recorded "no known allergies".
- **Functional:** phone search; SMS test in the outbox; consent expiry; citation share; feedback state; queue and day
  list agree; recovery codes shown; cancel a visit; PC clock warning; Accept / Reject on every AI draft; backups after a
  restart; ECG CSV from Excel; CT window presets; the front desk prints a visit's finalised prescription.
- **Look and layout:** Settings search; password show / hide; no nested scrolls in the chart's Assistant; steady top
  menu and dialogs; imaging report **At a glance** with key words marked; print without buttons; toasts at the top;
  Branding without colours and a single theme switch; plainer Integrations page.
- **docs:** ROUND1_FIXES.md (also a tab in testing-guide.html); test plan permission matrix with the new roles; setup
  guide on the administrator accounts. Result rows whose wording changed in the permission matrix start blank in the
  testing guide.
- **CI:** the route guard test reads FastAPI 0.170's new router layout (364 routes either way). Pillow advisory
  GHSA-rr9w-vmjp-9cg9 (ImageMath, no fixed release yet) is ignored in the audit because MED-AI never uses ImageMath;
  the job fails if it ever does.
- **Security:** `npm audit fix` (ws, js-yaml, es-toolkit, minimatch, postcss-selector-parser) and jsdom 26 → 31 for the
  unit tests (parse5 advisory; jsdom is not shipped). `npm audit`: 0 vulnerabilities.

## Test readiness (2026-12-18)

- **Fix (2026-12-21):** `python -m app.seed …` run with `docker compose exec` (as root) wrote the audit key as root, so
  the app could not read it and every sign-in failed. The seed now runs as the app's user, like `app.cli` already did.
  CI runners pinned to Ubuntu 24.04 (Playwright cannot install its browser on the new 26.04 image).
- **Security (2026-12-21):** Vite 6.4.5 → 6.4.6 (critical advisory GHSA-p4f5-76q4-ffq7, development server only; the
  product does not ship it) and semver 6.3.1 → 6.3.2 (moderate ReDoS). `npm audit`: 0 vulnerabilities.

- **Accessibility:** heading order, contrast, table headers, landmarks and text size fixed; the axe sweep over 3 roles
  and 37 screens in both themes is clean.
- **Windows:** text files are read and written as UTF-8 on every system; `scripts\run.bat` starts without reloading
  the demo; `demo.bat` also loads the hospital departments; batch files keep Windows line endings.
- **NVIDIA API** presets for the language model and embeddings; NVIDIA embedders get `input_type` and `truncate`
  (they refuse requests without them).
- **docs/TEST_PLAN.md** (every scenario and feature, permissions, failures, AI quality, security, installation, sign-off)
  and **docs/SETUP_WINDOWS.md** (set up a Windows PC, enter the API key, start testing).
- **docs/testing-guide.html**: the step-by-step guide (docs/TESTING_GUIDE.md), setup and test plan as one offline page
  with tick boxes, Pass / Fail / Blocked / N/A per test and round, notes, bug reports, progress, CSV and backup export.

## UX follow-up (2026-12-17)

- **Doctor's home** leads with the day's work; document preview moves to the second column; the "needs attention"
  card shows once per session. **Patient chart** tabs grouped (Orders & results, Medicines, History, More).
  **Overview** shows summary first and hides empty score cards. **Forms** show inline messages under each field.
  **Consent** has no default answer. Worklist always has a heading.
- Browser suite runs on Firefox and WebKit too (`E2E_BROWSER=firefox|webkit`); print and screen-reader checks and a
  usability test kit: docs/UX_REVIEW.md §7, docs/USABILITY_TEST_KIT.md.

## After M10 — several processes, M10.1 suites, rename, hosted (D1–D3) (2026-12-14)

- **Several app processes or machines:** background jobs run in one process at a time (leader lock), with
  `BACKGROUND_JOBS` and `python -m app.worker`; sign-in limits shared through the database; `VECTOR_STORE_URL` for
  a search server; the built-in nightly backup stands down on PostgreSQL. CI now runs the suite on PostgreSQL too.
- **M10.1 ready to run:** new suites for scan drafts, the ECG engine on PTB-XL (`python -m app.cli eval-data ptbxl`),
  medicine suggestions and pre-visit briefs; plan and thresholds in docs/compliance/VALIDATION_PLAN.md.
- **GMS → MED-AI** in everything people and partners see (tokens `medai_`, `X-MEDAI-*` webhook headers, `medai_*`
  metrics, `medai-backup-*.medaibak` files, image `med-ai`), with the old names still accepted.
- **Hosted (D1):** S3-compatible object storage (`STORAGE_BACKEND=s3`), each hospital at `<code>.HOSTED_BASE_DOMAIN`
  or its own domain (console → hospital → Web address), certificates on demand only for hospital addresses,
  installation-wide metrics and alert rules, `deploy/hosted/`.
- **AI gateway and de-identification (D2):** `/gateway/v1` with keys, limits and use per customer (console → AI
  gateway); Settings → AI models → "De-identify what is sent" (or `AI_DEIDENTIFY=true`) replaces the patient's name,
  record number, phone, e-mail and address before a prompt leaves and restores them in the answer.
- **Encrypted ECG receivers:** DICOM TLS and MLLP over TLS, optionally only for machines with a certificate.
- **SMS and WhatsApp** through the hospital's own provider: reminders the day before, "your token is called",
  outbox with retries, opt-out on the patient form.
- **Upload from a phone:** a QR code at the desk opens a 20-minute page on any phone for one patient's report.
- **Drawn signature** on the profile page.
- **Offline model pack (D4)** for on-site GPU servers without internet.

## M10 — Release candidate: security, PostgreSQL, demo data, guides, compliance pack (2026-12-12)

- **Demo data:** the demo hospital now has 13 imaging studies (X-ray, CT, MRI, ultrasound; a two-image HRCT) built from
  the patient files' openly licensed scans, and two real ECGs pre-read by the engine: a 12-lead in atrial fibrillation
  (PTB-XL 4335, flagged urgent) and a Holter strip (MIT-BIH 233). Running the seed again adds nothing twice.
- **Security pass:** no known vulnerabilities in the server or web dependencies (vitest and react-router upgraded); the
  automatic checks on every push now run a dependency audit and scan the whole git history for leaked keys; a new test
  checks every one of the 352 server routes asks who is calling unless it is deliberately public (sign-in, verify pages,
  waiting-room display, signed device feeds); the API description (`/api/docs`) is no longer served in production.
  New product-wide threat model (docs/compliance/THREAT_MODEL.md).
- **PostgreSQL:** supported and tested (whole backend suite on PostgreSQL 16). Full-text search uses PostgreSQL's own
  index; an empty database is built and marked current on first start; optional `postgres` extra and Docker build
  argument `WITH_POSTGRES=1`. Backups on PostgreSQL use `pg_dump` (OPERATIONS.md).
- **Several app processes:** start-up now takes a lock (PostgreSQL advisory lock, or a lock file for SQLite), so
  processes or machines starting together no longer race to set up the database (found by the load test).
- **Load test:** `tools/loadgen.py` builds several hospitals of invented patients; `tools/loadtest.py` spreads staff
  over them and adds the timeline and inbox. Results for 15–60 staff on SQLite and PostgreSQL: docs/PERFORMANCE.md.
- **Documentation:** new hospital-admin and radiology guides; Partner API document completed (FHIR prescriptions,
  metrics, bedside monitor gateways); README links every guide.
- **Compliance pack:** intended-use statement (draft), licence inventory of every package, model and demo dataset
  (with the items the owner must confirm), third-party notices updated, DPDP notes for the merged product.

## M9 — One patient timeline, cross-module inbox and the hospital dashboard (2026-12-12)

- **Timeline** (patient → Timeline): visits, prescriptions, orders and results, lab values, documents, scans, ECGs,
  letters, diagnoses, medicines and accepted AI work in one list, newest first. Filter by any mix of kinds, search
  the titles, and pick a date range. A signed scan or ECG shows once, as the scan or ECG, not again as its report
  document. People only see what their modules and permissions allow (no ECGs without ECG access, nothing from a
  module that is switched off).
- **Pre-visit brief:** "Before you see the patient" now lists scans and ECGs since the last visit (signed impression
  or findings; "not reported yet" for drafts and pre-reads) and any critical scan or ECG finding nobody has
  acknowledged. The AI brief is told which results are signed and which are only a draft or the engine's pre-read.
- **Inbox from every department:** results to verify (for members of the department), scan reports to sign,
  ECGs to read, critical scan findings, and prescriptions or letters you started on an earlier day and never
  finished. New filter "Department work".
- **Hospital dashboard** (Administration → Hospital dashboard): patients seen today and per day, tokens waiting and
  the longest wait now, each department's open work and its usual order-to-result and result-to-verified times,
  scan and ECG reading turnaround (critical ECGs separately), and AI use per day and per tool. 7, 30 or 90 days, all
  branches or one. Medians, with the slowest tenth on hover, so one forgotten report does not hide the usual pace.
- API: `GET /api/patients/{id}/timeline?kinds=&from=&to=&q=`, `GET /api/patients/{id}/timeline/kinds`,
  `GET /api/admin/dashboard?days=7|30|90&branch_id=`.

## M7b — ECG machine feeds, Live Assist and alert e-mails (2026-12-12)

- **ECGs arrive by themselves.** Settings → ECG → **Folder feeds**: name a feed and MED-AI shows the folder an ECG
  cart or ECG management system (MUSE, TraceMaster, SEMA…) should export into. Finished files are read, analysed and
  moved to "processed", or to "failed" with the reason beside them. Each feed shows what it received and its last
  problem.
- **DICOM receiver** for carts that send ECGs over the network (12-lead, general and ambulatory ECG), with its own
  AE title and port, and optionally only listed machines and addresses.
- **HL7 from the hospital system** (MLLP): ADT registers and updates patients, A40 merges two charts, and an ECG
  order (ORM / OMG) gives the next ECG of that patient its ordering doctor, ward and question.
- **Partner API** for interface engines without a network port: send ECG files (`ecg:upload`) and HL7 messages
  (`hl7:send`) over HTTPS with an API key.
- **Settings → E-mail:** your own mail server, with a test button. **Settings → ECG → Alert e-mails:** each ECG alert
  is also e-mailed to a ward or on-call address. The e-mail carries no patient name or number, so it is safe on a
  pager gateway. Failed sends are retried six times over about half an hour.
- **Live Assist** (module "Live Assist (bedside ECG)"): add a bed in Settings → ECG and give its monitor gateway the
  device key (shown once). The **Live Assist** board shows each bed's last seconds of ECG, heart rate, rhythm and
  the monitor's SpO2 / blood pressure, with advisory flags (possible AF, ventricular run, pause, slow or fast rate)
  to mark as reviewed. While the signal is noisy the analysis pauses and says so. **Silent mode** (on by default)
  records flags but shows them only to whoever manages Live Assist, until the hospital's silent-mode study is done.
  Flags never replace, delay or silence the monitor's alarms.
- `python -m app.cli live-simulator` streams an ECG file as a monitor gateway would, for testing and training.
- Installations that must not open network ports set `ECG_FEED_LISTENERS=false`; `ECG_FEEDS_DIR` moves the feeds
  folder.

## M8 — ECG screens (2026-12-10)

- **ECG** in the menu for the cardiology team and whoever uploads ECGs: a reading list with critical ECGs on top
  (and a red banner while any wait), recordings to repeat, signed reports and files that could not be read.
- **Upload an ECG** from the list, the patient's new **ECG** tab, the cardiology worklist ("Upload ECG" on an ECG
  order, then "Read ECG") or the front desk. With no patient chosen, the patient is found by the MRN in the file.
- **The ECG page:** the tracing on ECG paper — 3×4 with a rhythm strip, one lead per row, or the median beats — at
  5, 10 or 20 mm/mV. Beside it the findings to accept or reject, findings to add, measurements to correct, a
  comment, and **Sign** with your password. After signing: the report PDF, HL7 and FHIR, and amendments with a
  reason. Technicians can send an ECG for reading or ask for it to be repeated.
- **Holter:** page through the recording ten seconds at a time, jump to the next abnormal beat, and change a beat's
  label by clicking its letter. The counts and the report follow.
- **Settings → ECG:** which ECGs raise an alert, whether every finding must be decided before signing, the AF
  setting, and your hospital's own thresholds.
- **Settings → Imaging → "Doctors may sign their own scan reports"** (off by default), for clinics without a
  radiologist. The report then says it was reported by the treating doctor.
- The old Cardiotic copy is removed, except its research code and the parts still needed for cart feeds and Live
  Assist (next step, M7b).

## M7 — ECG and Holter, behind the scenes (2026-12-10)

The screens arrive in M8; this is the engine they will use.

- **The ECG engine is part of MED-AI.** It runs on the hospital's own server (no internet, no GPU), checks its model
  files before it starts, and reads DICOM, HL7 aECG, GE MUSE, Philips XML, SCP-ECG, EDF, CSV and photos or PDFs of
  a printed ECG.
- **Upload an ECG or Holter recording** for a patient, or straight from the cart: the patient is found by the MRN in
  the file. It is linked to the patient's open ECG or Holter order. The same recording is never filed twice, and a
  warning appears when the file names a different patient.
- **Pre-read in seconds:** findings with their confidence, measurements (heart rate, PR, QRS, QT, QTc, axis), lead
  quality and a priority (critical, urgent, routine, normal), so the most urgent ECGs are read first. Holter
  recordings get beat-by-beat labels, counts, ectopic burden and rhythm findings.
- **Critical ECGs** go to the inbox at once and stay there until someone acknowledges them or the report is signed.
  The hospital chooses which priorities raise an alert.
- **Review and sign:** the cardiologist accepts or rejects each finding, adds findings, corrects measurements (QTc is
  worked out again), relabels Holter beats and writes a comment. Every change is kept as a version. Signing needs
  the password (and the authenticator code if used). Changes after signing are amendments with a reason, and the
  earlier report is kept, marked as replaced.
- **The signed report** is printed on the letterhead with the tracing (3×4 and a rhythm strip) and a QR check. It
  goes into the patient's record, where the assistant can find it, and to the ordering doctor's inbox as the order's
  result. It can be exported as HL7 v2.5.1 ORU^R01 and FHIR R4 for the hospital information system.
- **Hospital thresholds:** a hospital may load its own signed-off decision thresholds for the findings. They apply to
  that hospital only and never change the model.
- New roles from templates: **Cardiologist** (reviews and signs) and the **Imaging / ECG technician**, who uploads
  and now also sees the tracings to check them. The big-hospital demo's Dr. Arjun Nair is a Cardiologist.

## M6 — Imaging screens (2026-12-10)

- **Imaging** in the menu for people who read, sign or upload scans: a reading list of studies to read, signed and
  ones where the AI draft failed, with urgent findings marked.
- **Study page:** the images on the left — zoom, move, brightness and contrast, invert, rotate, an enhanced view for
  faint films, and scrolling through CT and MRI series — and on the right the report, questions about the scan, and
  the details (files, DICOM header, the report that came with it).
- **Report editor:** the AI's draft as structured findings, measurements, urgent findings and impression. Edit,
  save, redo the AI draft, then **sign with your password**. After signing: the report PDF, and amendments with a
  reason.
- **Upload a scan** from the radiology worklist (the row shows "Upload scan" for a scan order, then "Read scan"),
  from the reading list, from the patient's new **Scans** tab, or at the front desk. Photos, DICOM files or a whole
  DICOM folder.
- The doctor sees a link to the images on the order, and the signed report in the inbox as before.
- **Settings → Imaging:** whether the AI drafts as soon as a study is uploaded, and the hospital's own reading
  instructions per kind of scan, with a preview of exactly what the AI is told.
- The old MedicalAi copy is removed from the repository.

## M5 — Imaging, behind the scenes (2026-12-10)

The screens arrive in M6; this is the engine they will use.

- **Upload a study** (X-ray, CT, MRI, ultrasound, fundus photo, skin photo, slide …): photos, DICOM files and the
  report that came with them. The kind of study and body part are recognised from the DICOM file, the order or the
  file names, and the study is linked to the patient's open scan order. A warning appears when the file says CT but
  the order was for an X-ray, or when the name inside the DICOM file is a different patient.
- **AI draft report:** the important pictures, the patient's record, earlier signed reports and the doctor's question
  go to the vision model, which drafts technique, findings, impression, recommendation and urgent findings.
- **Safety checks** on every draft and every edit: left/right or sizes that disagree between findings and
  impression, a serious finding (pneumothorax, bleed, fracture …) missing from the impression or not flagged, words
  that belong to another kind of scan, numbers with no source, and reassurance such as "nothing to worry about".
- **Sign with your password** (and your authenticator code if you use one). Critical alerts must be looked at
  first. The signed report is printed on the letterhead with a QR check, goes into the patient's record where the
  assistant can find and cite it, and reaches the ordering doctor's inbox. Changes after signing are amendments with
  a reason; the earlier version is kept.
- **Ask about the scan:** a chat beside the study that looks at the pictures and the report and cites them.
- **Reading instructions:** the hospital (or one department) can add to or replace the built-in instructions per
  kind of study, with a preview.
- Hospital settings for imaging (their screen comes in M6): draft automatically on upload, frames sent to the AI,
  picture size, enhanced view for the AI.

## M4 — Orders and department worklists (2026-12-10)

- **Order from the hospital's list:** doctors search the tests the hospital offers (X-ray chest, USG abdomen,
  HbA1c …) or type their own. Each order gets a number, goes to the right department, and can be Routine, Urgent
  or STAT.
- **Order slip:** print a slip for the patient with the order number, where to go, the doctor's question and how
  to prepare (fasting, full bladder …).
- **Worklist** (for radiology, lab and cardiology staff): the department's orders, most urgent first. Schedule,
  start, assign to a colleague, add the result (a file or photos of the pages), send a result back, cancel with a
  reason. Filters for today, done, priority, who it is assigned to, and a search.
- **Verify before it goes to the doctor:** a radiologist, pathologist or cardiologist of the department verifies
  the result; only then does it reach the ordering doctor's inbox, read against the question they asked. A hospital
  can switch verification off. Reports brought from outside still go straight to the doctor.
- **Settings → Orders & tests:** load a starter list of common tests and change it — where each goes, what the
  patient is told to do before. **Customization → Numbering:** a prefix for order numbers.
- New permissions: *Work their department's worklist* (doctors and desks) and *Verify their department's results*
  (doctors), in Roles.

## M3.6 — Medicine suggestions (2026-12-10) · M3 complete

- **Suggest for this visit** (under the prescription, when medicine AI is on): what to consider prescribing today,
  from the last prescriptions, today's diagnosis, results and the hospital's medicine list. Each suggestion says why.
- Every suggested medicine is checked for this patient — together with what is already on the prescription —
  before it is shown. Medicines that are not in the medicine list, are already prescribed or fail a safety check are
  held back, with the reason.
- **Add** puts the medicine on the prescription (it is checked again with the rest); **Not now** turns it down.
  Both are recorded.
- Switching medicine AI off — for the hospital or for one doctor — removes the panel.

## M3.5 — Old reports at the desk (2026-12-10)

- **Upload a report:** drop several files at once and watch each one upload; retry one that failed. On a phone or
  tablet, **Take a photo** uses the camera.
- **Photos of one report:** photograph each page in order; they are filed together as one report.
- **Wrong patient:** when the name or number on a report belongs to someone else, the desk sees it set aside and
  can **move it to the right patient** (doctors can too, from the report). Both charts record the move.

## M3.4 — Patient consent (2026-12-10)

- **Consent** (patient menu, desk patient page, and straight after registration): the patient agrees — or not — to
  the hospital keeping their records and to AI helping with their care. They sign on the screen, sign a paper
  form (attach a scan or photo), or say yes in front of a witness. A parent or guardian can answer for them.
- Every answer is kept with the words the patient agreed to; withdrawing is a new answer. Each answer can be
  printed, and a blank form can be printed to sign on paper.
- **Settings → Consent:** your own wording, which ways are allowed, and whether AI needs the patient's agreement.
  When it does, AI does not brief, check, summarise or answer questions about a patient who has not agreed, and
  does not read their scanned reports. The chart shows “No AI consent”.

## M3.1–M3.3 — Tokens, waiting-room screens, doctor's queue (2026-12-10)

- **Tokens:** when a patient arrives, the desk gives a token number for the doctor (numbers start at 1 each day).
  The desk sees every doctor's queue; tokens can be called, skipped, marked no-show, put back or moved (with a reason).
- **Printing:** a token slip for the patient, and a patient ID card with a QR code of the patient number.
- **Waiting-room screens:** Settings → Waiting-room screens gives a link to open on a TV. It shows who is being
  called and who is next, with your logo and a message. Patient names are hidden unless you switch them on.
- **Doctor's queue:** doctors see their own tokens on the home page and press "Call next". Each doctor's room
  number can be set in their profile and appears on the screen.

## M2.10 — Site customization per hospital (2026-12-09)

- **Demo of a larger hospital:** `python -m app.seed big-hospital` sets up OPD, Cardiology and Radiology with
  their doctors and desks. M2 is complete.

- **Settings → Customization:** your own names for menu items (e.g. “Registrations”), hide items you don't use,
  your own fields on registration and the visit (ABHA ID, insurance number…), and how patient and letter numbers look.
- **Branding:** browser-tab icon, sign-in picture, appearance defaults for everyone, and which appearance settings
  everyone shares. Text size, high contrast and reduced motion always stay each person's choice.
- **Console → Packages:** what hospitals on a package may customize (white-label, menus, own fields). Without
  white-label, the sign-in page and printed prescriptions say “Powered by MED-AI”.

## M2.7–M2.9 — Administration home, setup guide, subscription (2026-12-09)

- **Administration** (left rail): people, roles, departments, branches and modules at a glance; what needs
  attention; recent changes; the plan; the setup checklist.
- **Setup guide:** a new hospital's administrator is walked through name and logo, address and registration for
  prescriptions, departments, and adding doctors and staff. Every step can be skipped and reopened later.
- **Subscription:** the MED-AI console records a hospital's subscription period; the hospital sees it with its
  plan. It is for information only: nothing changes when it ends.

## M2.6 — Log management (2026-12-09)

- **Audit log:** filter by department and dates, save filters as views, export exactly what is shown (exports are
  logged too).
- **Needs a look:** repeated failed sign-ins, data exports and chart access after working hours are listed at the
  top of the audit log.
- **Who opened this chart:** administrators see everyone who viewed or changed a patient's chart (patient menu).
- **Integrity & settings:** verify the log, take an anchor to keep outside MED-AI, set how long entries are kept
  (at least a year), the after-hours window and the failed sign-in threshold.
- The log's chain is now keyed: changing an entry cannot be hidden without the audit key (`AUDIT_KEY`; keep a copy
  off the server).

## M2.4–M2.5 — Roles screen and staff import (2026-12-09)

- **Settings → Roles:** see what each built-in role can do, copy it, or start a role from a template (nurse,
  radiologist, receptionist…), tick its permissions and see who is in it.
- **Settings → Users:** the role picker includes the hospital's own roles.
- **Import staff** from a spreadsheet: every row is checked first, then people are added with temporary passwords
  shown once (copy or download them). Roles, departments and the doctors someone works for can be in the file.

## M2.3 — Finer clinical permissions (2026-12-09)

- Roles can now be given part of clinical writing: **notes**, **vitals**, **prescriptions**, **orders** and
  **reviewing results**. A ward nurse can record vitals without being able to prescribe; a reviewer can acknowledge
  results without writing notes.
- Roles with “All clinical writing” (every built-in clinician and administrator role) work exactly as before.

## M2.1–M2.2 — Departments and who sees which patients (2026-12-09)

- **Settings → Departments:** OPD, radiology, lab, cardiology, wards and more, with rooms, hours, phone, branch,
  the people who work there, and modules switched off for them.
- **Orders go to the right department** (a radiology order to radiology, at the patient's branch first).
- **Users → “Where they work…”:** a person works for the whole hospital (as before) or only for chosen doctors and
  departments. A doctor's own receptionist then sees only that doctor's patients and day list; the radiology desk
  sees only radiology's patients. Administrators always see everything.
- **Exact lookup:** staff limited this way can still find any patient by exact MRN or phone number and book them in;
  booking adds the patient to their list. Registration and duplicate checks always look at the whole hospital.
- **Front desk:** “Add to today's list” books with a doctor or department; the day list shows who the patient is
  booked with.
- New hospitals start with **medicine suggestions switched off**; the hospital turns them on in Plan & modules.

## M1.3 — Modules and switches (2026-12-09)

- **Modules follow the package.** What a hospital's package does not include is gone from its menus, patient tabs,
  AI buttons and tools, and refused by the API. A hospital without a package keeps everything (or what its licence
  lists).
- **Settings → Plan & modules** (administrators): the hospital's plan and usage, switches to turn modules off for
  the whole hospital, and the AI helpers per person (for example medicine suggestions off for one doctor).
- **Profile → AI helpers:** each doctor can hide medicine suggestions, consultation support or the assistant for
  themselves.
- **Limits only warn.** Going over a plan's limits never blocks anyone; administrators see a notice.
- With *Report reading* off, uploaded reports are still read and searchable, but no results are extracted into
  trends.
- The licence file can list modules for an isolated installation (`tools/licence.py issue --modules …`).
- The console's hospital page shows which modules the hospital switched off.

## M1.2 — MED-AI provider console (2026-12-09)

- **Console at `/platform`** for the MED-AI provider, with its own accounts and sign-in (two-step sign-in required in
  production). Screens: Overview, Hospitals, Packages, Activity, Team. Setup: `docs/PLATFORM-CONSOLE.md`.
- **Hospitals:** create one with its first administrator (temporary password shown once), edit, suspend and
  reactivate, reset an administrator's access, export all of a hospital's data, delete a hospital (only after it is
  suspended and exported).
- **Packages:** six ready-made packages of modules and limits, editable. Each hospital shows its usage against its
  package. (Switching modules off in the app follows in M1.3.)
- **Support sessions:** the provider can open a hospital's app for a limited time with a written reason; the
  hospital's audit log records it and a banner is shown throughout.
- **Activity log** of everything done in the console, tamper-evident and verifiable.
- Hospital administrators no longer see the Licence and Backups screens once an installation serves several
  hospitals; the provider runs those.
- Fix: the theme script before first paint was blocked by the Content-Security-Policy; it is now a file.

## M1.1 — Hospitals and data isolation (2026-12-09)

- **Several hospitals on one installation.** New `hospitals` table; every hospital's people, patients, documents,
  files, search indexes, settings, numbering and audit log are kept apart automatically (`app/tenancy.py`,
  rules in `docs/HOSPITAL-ISOLATION.md`). A query that forgets which hospital it is for is refused.
- **Upgrade:** migration 0010 moves an existing installation's data into one hospital, code **MAIN**, named after the
  clinic in Settings → Branding. Files and search indexes stay where they are — nothing to re-index.
- **Per hospital:** settings (AI endpoints, branding, security, print…), MRN / letter numbering and their
  prefixes, role names, user emails, branch codes. Each hospital's audit log has its own tamper-evident chain.
- **Sign-in:** the same email can belong to accounts at different hospitals; the password decides which one, and when
  that is ambiguous the sign-in page asks for the **hospital code**. Links can name the hospital (`/login?h=CODE`),
  which also shows that hospital's branding. A suspended hospital cannot sign in and open sessions stop working.
- **Partner API keys** reach only their own hospital's records.
- **Backups and the licence** cover the whole installation: on an installation with more than one hospital only the
  MED-AI provider runs them (hospital administrators see "managed by your provider").
- **Command line:** `unlock`, `reset-mfa` and `create-admin` take `--hospital CODE` when there is more than one
  hospital; `audit-verify` checks every hospital's chain; `rotate-secret` re-encrypts every hospital's settings.

## M0 — Repository setup (2026-12-09)

- **Layout:** the med-ai core now lives at the repository root (`backend/`, `frontend/`, `deploy/`, …); its documents
  are in `docs/`. MedicalAi and Cardiotic-AI moved to `reference/` (read-only until ported).
- **Branding:** the product is called **MED-AI** in the UI defaults, API title, documents, installer messages and
  package names. Existing hospitals keep whatever name they set in Settings → Branding.
  Kept unchanged on purpose (renamed later with a migration, so nothing installed breaks): backup file names
  (`gms-backup-*.gmsbak`, `db/gms.db`), the file-encryption marker, the API-token prefix `gms_`, webhook headers
  `X-GMS-*`, metric names `gms_*`, the session cookie and browser storage keys, Docker image/volume names, the
  container user. The logo image `frontend/public/brand-mark.webp` still shows the GMS logotype — **needs the MED-AI logo**.
- **Roles (from the earlier step):** custom roles with permission checkboxes, built-in roles unchanged
  (see `docs/MED-AI-DESIGN.md`).
- **Licence seats:** anyone who can act as the treating clinician now uses a clinician seat whatever their role is
  called; before, a custom "Doctor + admin" role used no seat.
- **Logo:** placeholder MED-AI mark (`brand-mark.svg`, an "M" on the accent blue) replaces the GMS logotype in the app,
  login page, settings preview and browser tab. The default organisation name is blank (each hospital sets its own);
  prescriptions and the verification page fall back to the product name until it is set.
- **Decisions recorded:** separate patient records per hospital; medicine AI switchable by hospital and by each
  doctor; desk upload now, patient phone upload later; pathology package reads reports/images only; new imaging tests;
  billing outside MED-AI for now.
