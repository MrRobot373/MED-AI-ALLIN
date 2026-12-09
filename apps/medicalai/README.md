# MedicalAI

MedicalAI is a multi-hospital clinical workstation. Reception registers patients and runs the queue, doctors review studies and write prescriptions, hospital admins run the facility, and a platform superadmin onboards hospitals and controls what each role can do.

The interface is a React app. The API is FastAPI with a SQLite database. Imaging files stay in a local vault. Diagnostic suggestions come from a local OpenAI-compatible model when one is configured. The application still runs when that model is offline.

## What is implemented

### Roles

| Role | Where they land | What they can do |
| --- | --- | --- |
| Superadmin | `/superadmin` | Platform dashboard, onboard and suspend hospitals, feature access by tier and role, per-hospital operations, global prompt templates, company AI and platform settings |
| Hospital admin | `/admin` | Hospital dashboard, multi-doctor queues, departments, doctor and receptionist accounts, patient registry, Prescription Studio |
| Doctor | `/dashboard` | Day schedule, patient dossier, radiology workspace, prescriptions, settings |
| Receptionist | `/reception` | Live queue, patient registry, registration, queue status changes |

Sign-in is at `/login`. Passwords are stored as bcrypt hashes. The session is a JWT, kept in the browser and in an HttpOnly `medai_session` cookie. Protected routes send anyone without the right role back to their own home screen.

The first time the API starts, it creates one platform account if none exists:

- Username: `superadmin`
- Password: `superadmin123`

Change that password before any shared or deployed use. Hospitals, doctors, and receptionists are not created automatically. The superadmin onboards a hospital, and that hospital’s admin then adds staff.

### Clinical work

- **Reception queue.** Register a walk-in, attach them to a doctor and department, and move them through waiting, in consultation, completed, and no-show. Phone numbers shorter than 7 digits are rejected. A duplicate phone of 7 digits or more warns before a second record is created. The queue follows hospital hours, defaulting to 08:00–14:00 and 16:00–21:00, and can close itself outside those windows.
- **Doctor schedule.** The dashboard shows the selected day’s appointments, with allergy names on the row when the record has them.
- **Patient dossier.** Demographics, contact details, allergies, studies, prescriptions, and an audit trail. Allergy names are kept in the clinical note. A demographic edit records the previous and new phone number and allergy list on the dossier audit trail.
- **Radiology workspace.** Upload JPG, PNG, PDF, or DICOM. The API stores each study under `backend/storage/radiology_vault/{patient}/{study}/`. The viewer supports zoom, pan, brightness, contrast, invert, rotate, and CLAHE enhancement. Vault images are requested with the signed-in session so a plain image tag can load them.
- **AI report.** A study can be analyzed into findings and an impression. The product is built to call a local model only (`STRICT_LOCAL_AI_ONLY`). If that endpoint is unreachable, the screen still opens and the analysis call fails rather than sending the study to a public cloud model.
- **Scan chat.** Doctors can ask questions against the open study. Prompt templates constrain the model by modality.
- **Prescriptions.** Build a prescription from curated medicines and PubChem lookup, check it against documented allergies, and print a slip. The printed slip uses the layout published in Prescription Studio. Hidden sections stay hidden.
- **Audit.** Study actions are written to scan audit logs. Demographic edits are stored on the patient and shown on the dossier audit tab.

### Hospital administration

- Hospital profile, contact details, and operating hours.
- Departments and room allocation, assigned onto doctors and their patients.
- Doctor and receptionist onboarding, role and status changes, and password reset.
- Patient registry and reassignment between doctors.
- Prescription Studio for the hospital’s paper layout (header, demographics, diagnosis, medicines, investigations, advice, signature).
- Operational policies, saved on the hospital record.
- A database snapshot copied with SQLite’s backup API into `backend/backups/`.
- Audit log browse and CSV export for study audit rows.

### Platform administration

- Counts for hospitals, staff, patients, and studies.
- Onboard, edit, deactivate, or remove a hospital.
- Subscription tier and a feature matrix. Each feature can be turned on or off per role. Modules include admissions, the doctor workstation, radiology, scan chat, and literature retrieval.
- Per-hospital queue, staff, patients, and studies.
- Prompt templates for Radiology, Histopathology, Ophthalmology, Dermatology, and General Physician, with dry-run preview, defaults, and hospital-specific overrides.
- Company API address check and appearance settings.

### Modalities and sample files

Upload classification and the seeded prompts cover radiology (X-ray, CT, MRI, ultrasound), histopathology, ophthalmology, dermatology, and general physician visits. Sample images and reports for a local demo sit in `public/demo_scans/` and `public/sample_scans/`.

## Requirements

- Python 3.11 or newer
- Node.js 20 or newer
- A local OpenAI-compatible model endpoint, only if you want AI reports and scan chat

## Run the project

Use two terminals from the repository root.

### 1. API

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
python main.py
```

On macOS or Linux, activate the virtual environment with `source .venv/bin/activate` instead.

The API listens at http://127.0.0.1:8001 and reloads when backend files change. Interactive docs are at http://127.0.0.1:8001/docs. A health check is at http://127.0.0.1:8001/health.

The first start creates `backend/medicalai.db`, applies SQLite column updates, creates the superadmin account if needed, and inserts the default prompt templates.

### 2. Web app

From the repository root, in a second terminal:

```powershell
npm install
npm run dev
```

Open http://localhost:5175. The dev server proxies `/api` and `/storage` to the API on port 8001.

Sign in as `superadmin` / `superadmin123`, then use **Onboard hospital** to create the first facility and its admin. Sign in as that admin to add doctors and receptionists.

### Production build of the interface

```powershell
npm run build
npm run preview
```

`npm run build` writes the static site to `dist/`. Preview serves that build. The API still has to be running on port 8001, because the built pages call `http://127.0.0.1:8001` directly.

## Configure the local model

Copy nothing into source files. Put overrides in `backend/.env`. The API reads that file on startup. Names that matter:

| Variable | Purpose |
| --- | --- |
| `JWT_SECRET_KEY` | Signing key for session tokens. Replace the built-in default before any shared use. |
| `JWT_ALGORITHM` | Default `HS256` |
| `ACCESS_TOKEN_EXPIRE_MINUTES` | Default 1440 (24 hours) |
| `COOKIE_SECURE` | Set `true` only when the site is served over HTTPS |
| `DATABASE_URL` | Optional. Leave unset to use `backend/medicalai.db` |
| `LOCAL_AI_BASE_URL` | Base URL of the local OpenAI-compatible server |
| `LOCAL_AI_API_KEY` | Key that server expects |
| `LOCAL_AI_MODEL` | Model name sent with analysis and chat requests |
| `OLLAMA_BASE_URL` | Optional local Ollama address, default `http://127.0.0.1:11434` |
| `STRICT_LOCAL_AI_ONLY` | Keep `true` so studies are not sent to a public model API |

`Cloud_VM_Local_LLM_Deployment_Guide.md` is the step-by-step for hosting that model on a cloud VM. `LLMOps.md` describes a separate CPU inference stack (Ollama, a gateway, and monitoring) and is not required to start this application.

Superadmin **Settings** can point the company API address at the same local server and run **Check connection**.

## Layout

```
src/                  React application
  features/auth       Sign-in
  features/reception  Queue and registration
  features/dashboard  Doctor schedule
  features/patients   Patient dossier
  features/radiology  Workspace, viewer, upload, scan chat
  features/prescriptions
  features/admin      Hospital admin and Prescription Studio
  features/superadmin Platform console and prompt templates
  features/settings   Doctor, receptionist, and admin settings
backend/
  main.py             Starts uvicorn on port 8001
  app/api             HTTP routes
  app/models          SQLite tables
  app/services        Feature catalog, prompts, imaging helpers
  medicalai.db        Created on first start
  storage/radiology_vault
  backups/            Database snapshots
public/               Logos and demo scans
```

## Useful commands

| Command | Where | What it does |
| --- | --- | --- |
| `python main.py` | `backend/` | API with reload |
| `npm run dev` | repository root | Web app on port 5175 |
| `npm run build` | repository root | Static build in `dist/` |
| `npm run lint` | repository root | ESLint |
