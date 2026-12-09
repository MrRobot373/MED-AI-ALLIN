# MED-AI — Product specification (owner's vision, mapped to the code)

Source: the owner's description of the product (2026-12-09), analysed against the three merged codebases.
Status legend: **Exists** = built and tested in one of the source apps · **Partial** = parts exist, needs work ·
**Build** = not in any source app.

---

## 1. The product in one paragraph

MED-AI is one hospital/clinic platform sold in **packages**. You (the **superadmin**) decide, per customer, which
modules they get and what they can switch on. A patient registers at the desk (or brings old reports), gets a **token**,
sees the doctor; the doctor sees the full history with an **AI summary and recommendations** (final decision always the
doctor's), prescribes with **medicine history and safety checks**, and **orders tests**. An X-ray order goes to the
**radiology department's own queue**, the scan comes back into the system, the **imaging AI** drafts a report, the
radiologist verifies, and the result lands back with the ordering doctor. Large hospitals add **ECG monitoring** and a
full **administration module** with per-department configuration.

---

## 2. The patient journey (core flow)

| # | Step | Who | Status | Where it comes from / what to build |
|---|---|---|---|---|
| 1 | Register patient (UHID/MRN, phone, demographics), duplicate warning | Reception | **Exists** | med-ai front desk |
| 2 | Patient brings / submits old reports; they are read, dated, filed, wrong-patient files quarantined | Reception (or patient) | **Exists** at the desk · **Build** for patient self-upload (QR link / phone) | med-ai ingestion; self-upload is new |
| 3 | Patient "opts in" to this hospital (consent to use their records and AI) | Patient | **Build** | Consent record + printable/OTP consent (needed for India's DPDP Act anyway) |
| 4 | **Token number** per doctor/department, live queue, call next, display screen | Reception | **Partial** | med-ai day list + MedicalAi queue states; token numbering, "call next" and a waiting-room display are new |
| 5 | Doctor sees the patient's whole history: problems, medicines, labs with trends, past visits, scans, ECGs | Doctor | **Exists** (records, labs) · **Build** unified timeline incl. scans + ECGs | med-ai chart |
| 6 | **Pre-visit brief**: what changed since last time, questions to ask | Doctor | **Exists** | med-ai consult co-pilot |
| 7 | Doctor enters symptoms/vitals; **AI recommendation**: diagnosis second look, differentials, red flags, tests that would help | Doctor | **Exists** (needs real-model validation) | med-ai consult co-pilot |
| 8 | **Medicine section**: "last time you gave X"; repeat-last; safety check (kidney, liver, age, allergies, interactions); AI dose review | Doctor | **Exists** | med-ai prescription engine + India formulary |
| 9 | **AI suggests medicines for this visit** (not just checks them) | Doctor | **Build** (careful) | See §6 — highest-risk feature; off by default, switchable |
| 10 | Doctor **orders a test** (X-ray chest, CBC, ECG…) with the clinical question | Doctor | **Exists** (order) · **Build** routing to a department | med-ai orders |
| 11 | Order appears in the **radiology department's worklist** (its own reception/technician) | Radiology | **Build** | New department worklist; MedicalAi has the workspace but no order queue |
| 12 | Scan taken → arrives in MED-AI (upload JPG/PDF, or DICOM straight from the machine/PACS) | Technician | **Partial** | Upload exists (both apps); DICOM receive pattern exists in Cardiotic (for ECG); PACS link is new |
| 13 | **Imaging AI** drafts a structured report (findings, red flags, measurements, differentials); department-specific prompts | Radiologist | **Exists** in MedicalAi · **Partial** per-department prompts (it has per-hospital) | Port MedicalAi imaging module |
| 14 | Radiologist **verifies and signs**; result goes back to the ordering doctor's inbox, read against the original question | Radiologist → Doctor | **Partial** | Sign: MedicalAi; "result back" inbox and order matching: med-ai |
| 15 | Same flow for **ECG** in big hospitals (ECG cart → analysis → cardiologist signs → doctor) | Cardiology | **Exists** in Cardiotic · **Build** order link + module packaging | Port Cardiotic ECG module |
| 16 | Prescription and visit summary printed; next visit uses everything above | Doctor | **Exists** | med-ai |

---

## 3. Packages (what the superadmin sells)

The same product; the superadmin turns modules on per customer. Suggested packages:

| Package | For | Modules on |
|---|---|---|
| **Clinic Basic** | Solo doctor / 2–3 doctor clinic, no server | Patients, front desk + tokens, chart, prescriptions (rules only), printing |
| **Clinic AI** | Same, wants AI | + AI history summary, pre-visit brief, recommendations, report reading, assistant; medicine-AI optional |
| **Diagnostics – Imaging** | Standalone radiology centre / scan centre | Imaging module only: worklist, upload/DICOM, AI report, radiologist sign, report print/share |
| **Diagnostics – Lab** | Small pathology lab | Lab report reading + histopathology/cytology images (vision); *blood-test lab workflow (samples, machines) is a separate future module* |
| **Hospital** | Multi-department hospital | Everything in Clinic AI + departments, department worklists, imaging, administration module, per-department configuration |
| **Hospital + Cardiac** | Large hospital, ICU/OT | + ECG module: ECG reading, Holter, Live Assist monitoring, HIS links |

Small customers are **hosted by you** (no server needed); large hospitals can be hosted or **on-premise** (same code).

---

## 3a. Deployment modes (owner's decision: both)

| | **Connected (central)** | **Isolated (on-premise, "no external attachment")** |
|---|---|---|
| Who it's for | Clinics, labs, scan centres, hospitals happy to be hosted | Hospitals that refuse any outside connection |
| Where it runs | Your central platform; every customer is a tenant | The hospital's own server, inside its network |
| Superadmin | Central console, manages all connected customers live | A **local superadmin console** on that server, used by your engineer on site (or over a hospital-approved remote session) |
| Module switches / plan | Changed live from the central console | Set by a **signed licence file** (modules, seats, expiry) that only you can issue; the local superadmin imports it. Without a valid file, locked modules stay locked |
| Updates | Automatic, by you | Offline update package, installed on site with backup + automatic rollback (exists in med-ai) |
| Data | In your cloud (India region) | Never leaves the hospital |
| Optional middle option | — | **Outbound-only "phone home"**: only licence/usage counts and update checks, no patient data; the hospital can switch it off |

Design rules that make both work from one codebase:
- The local install is simply the platform with exactly one tenant; the superadmin screens are the same.
- The local superadmin account is **sealed for the vendor**: the hospital's own admins cannot see or change plan/module
  settings, and every superadmin action on site is written to the audit log the hospital can read.
- Module/feature locks are checked on the server from the licence (offline) or the central plan (connected), never only in the UI.
- med-ai already has signed offline licences (Ed25519) with seats and branches; they are extended with module entitlements.

---

## 4. Switches: who can turn what on/off

A layered switch system so the superadmin decides what is *possible*, the hospital decides what is *used*:

```
Superadmin (plan / deal)  →  Hospital admin  →  Department  →  Individual doctor (preference)
   module allowed?            switched on?        on here?        "hide medicine suggestions for me"
```

Examples from the owner:
- Pathology lab bought "Diagnostics – Lab": everything else is invisible and blocked on the server.
- A clinic does not trust medicine suggestions → switched off at hospital level (or one doctor turns them off for themself only).
- ECG only for the Cardiology department of a big hospital.

Status: **Build** (the roles/permissions layer is built; module entitlements and layered switches are not).

---

## 5. Administration

| Customer size | How admin works | Status |
|---|---|---|
| Small clinic (2–3 doctors) | One doctor is also the admin: users, permissions, logs, subscription. Simple settings, no extra screens. | **Partial**: custom role "Doctor + admin" possible now; subscription screen is **Build** |
| Large hospital | A separate **administration module** for admin staff: departments, users per department, roles, logs, settings, integrations | **Partial**: med-ai admin + roles exist; department scoping and log management are **Build** |

### 5.1 Per-person, per-department configuration (big hospitals)
- Each doctor can have **their own receptionist** who sees only that doctor's queue and patients.
- The **radiology department has its own reception** and worklist.
- Permissions = **role** (what you can do) + **scope** (where: hospital / department / branch / specific doctors).
- Status: roles **Exist (backend)**; scopes **Build**.

### 5.2 Logs that are easy to manage
- Every action is already logged in a tamper-evident audit log with CSV export (med-ai; Cardiotic adds keyed chain + read-access logging).
- **Build**: filters by department/user/patient/action/date, saved views, "who viewed this patient", alerts (e.g. bulk export, after-hours access), retention policy, export per department, and a platform-level view for the superadmin.

### 5.3 Custom features for big hospitals
Large customers will ask for extras. To keep one product (not one fork per hospital):
1. **Configuration first** – forms, prompts, print layouts, workflows, roles are data, editable per hospital.
2. **Integration API + webhooks** (exists in med-ai) for connecting their HIS, billing, PACS, lab machines.
3. **Customer extension modules** – small add-on modules switched on only for that customer, living in the same codebase.
Never copy the code per customer.

---

## 6. AI medicine suggestions — recommendation

This is the feature that creates most clinical and regulatory risk. Recommended design:
- **Default off**; switchable by superadmin (per plan), hospital and individual doctor.
- Built on what exists: last visit's medicines, the safety engine, and the AI dose review. The AI may *propose* lines,
  but each line is run through the deterministic safety engine before it is shown, with the reason and source.
- Clearly labelled "suggestion – doctor decides"; nothing is added to a prescription without the doctor's click; every accept/reject is logged (also gives you data to prove it is useful).
- Positioned as decision support, not prescribing, in all sales material.

---

## 7. What must be built (beyond porting the three apps)

| # | Item | Size |
|---|---|---|
| 1 | Multi-tenancy (hospital isolation), hosted mode on PostgreSQL | L |
| 2 | Superadmin console: hospitals, packages, deals, module switches, platform logs | L |
| 3 | Layered feature switches (plan → hospital → department → doctor) | M |
| 4 | Departments + permission scopes (doctor-specific reception, department reception) | M |
| 5 | Tokens, call-next, waiting-room display, SMS/WhatsApp token alert | M |
| 6 | Order routing to departments + department worklists (radiology, lab, cardiology) | M |
| 7 | Imaging module port (MedicalAi) on the shared patient record; DICOM receive; PACS link later | L |
| 8 | ECG module port (Cardiotic) linked to orders and patient timeline | L |
| 9 | Unified patient timeline (visits, labs, scans, ECGs) | M |
| 10 | Patient consent + optional patient self-upload of old reports (QR/phone link) | M |
| 11 | AI medicine suggestions (guarded, §6) | M |
| 12 | Administration module: log management, department admin, subscription screen | M |
| 13 | Subscription & billing of customers (plans, invoices, payment gateway e.g. Razorpay) | M |
| 14 | Roles screen in the UI | S |
| 15 | One installer/updater, hosted deployment, monitoring | M |

Plus non-code work: clinical validation of every AI part on a real GPU model, pen-test, DPDP compliance, MedGemma and
dataset licences, regulatory classification (CDSCO; FDA if US).

---

## 8. Questions for the owner — answered 2026-12-09 (see MED-AI-PLAN.md "Answered questions")

1. **Patient identity across hospitals** — if a patient visits two MED-AI hospitals, is it one patient record they share
   (with consent), or completely separate records per hospital?
2. **Old reports** — submitted only at the reception desk, or also by the patient from their phone (link/QR/WhatsApp) before the visit?
3. **Pathology lab package** — reading blood-test reports and microscope images only, or also running the lab (samples, barcodes, machine results)?
4. **Medicine-AI switch** — at hospital level only, or can each doctor switch it off for themself?
5. **Customer billing** — should MED-AI charge customers itself (online payment, invoices), or do you invoice outside the product?
6. **Hosting** — for hosted customers, which cloud/region (India data residency)?

---

## 9. Deployment patterns we support (owner's decision: all four)

| # | Pattern | App runs | AI runs | Database | Package | Control by superadmin |
|---|---|---|---|---|---|---|
| 1 | **Hosted** – client gets a link | Our cloud (multi-hospital) | Our GPU pool | PostgreSQL | Docker on our servers | Live, central console |
| 2 | **Hybrid** – software on site, AI on our server | Client server or PC | Our GPU pool via the **AI Gateway** | SQLite (PostgreSQL optional) | Docker (server) or Windows installer (PC) | Licence file + online check through the AI Gateway |
| 3 | **Fully on site**, AI included | Client server | Client GPU | SQLite / PostgreSQL | Docker + bundled model server and offline model pack | Signed licence file, vendor-sealed local superadmin |
| 4 | **Simple Windows install** on a normal PC | One clinic PC (others connect over the clinic LAN) | Our AI Gateway, or no AI | SQLite | Windows installer, no Docker, runs as a service | Licence file + online check when AI is used |

### 9.1 One codebase, three settings
- `DEPLOYMENT_MODE` = `hosted` | `site` | `desktop` – multi-hospital or single-hospital, which database, which screens.
- AI endpoint per hospital = **our AI Gateway** | **local model server** | **none** (already supported by med-ai runtime settings).
- `CONNECTED` = yes | no – whether licence/usage/update checks may go out (never patient data).

### 9.2 New pieces this requires
| Piece | Needed by | What it is |
|---|---|---|
| **AI Gateway** (our server) | 1, 2, 4 | One front door to our GPUs: per-clinic API key from the licence, queue + rate limits, usage metering for billing, no storage of requests, counts-only logs, licence/module check |
| **De-identification** | 2, 4 | Strip name, phone, address, MRN before patient context goes to our AI; re-attach on return |
| **Graceful AI-off mode** | all | If the GPU or internet is down, records, prescriptions (rule engine), printing and ECG keep working; AI tasks wait and show "AI unavailable" |
| **Windows installer** | 2 (PC), 4 | Bundled Python + built web app + SQLite + embedded vector store + ECG ONNX models; Windows service; LAN access; signed auto-updates; automatic encrypted backup to USB/cloud |
| **Offline model pack** | 3 | Model files + model server shipped as an installable, versioned package |
| Multi-hospital + superadmin + module switches | all (hosted uses it live; others via licence) | As in §3a / §4 |

### 9.3 Bottlenecks and how we handle them
| Bottleneck | Patterns | Mitigation |
|---|---|---|
| GPU cost grows with clinics; rush hours | 1, 2, 4 | Gateway queue + per-plan limits; smaller models for routine tasks, large model on demand; meter usage and price by it |
| Normal PC cannot run the AI | 4 | AI always via our Gateway (or none); ECG models run on CPU |
| Patient data leaves the site for AI | 1, 2, 4 | Consent, TLS, de-identification, no retention, data-processing agreement, India-region servers |
| Internet outage | 2, 4 | AI-off mode; everything else local |
| Single PC fails / data loss | 4 | Mandatory automatic encrypted backups, restore wizard |
| Client GPU hardware | 3 | Published sizing: ~12 GB GPU minimum, ~18 GB recommended, ~32 GB for MedGemma 27B (med-ai `SERVER_SIZING.md`) |
| Updates across many sites | 2, 3, 4 | Signed update packages, backup-before-update, automatic rollback (exists in med-ai) |
| Docker too heavy for clinic PCs | 4 (and 2 on PC) | Native Windows installer |

### 9.4 Build order
1. **Foundation** (all patterns): multi-hospital accounts, superadmin console, module switches, licence with modules, deployment-mode setting.
2. **Pattern 1 (hosted)** + **AI Gateway** + de-identification + AI-off mode.
3. **Pattern 2**: site install pointed at the Gateway (mostly config once step 2 exists).
4. **Imaging module** port, then **ECG module** port (sold in every pattern).
5. **Pattern 3**: offline model pack + bundled model server.
6. **Pattern 4**: Windows installer with backups and auto-update.
