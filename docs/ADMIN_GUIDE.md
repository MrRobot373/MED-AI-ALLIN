# Administrator's guide — running MED-AI for your hospital

For the hospital's own administrator (role "Administrator"). Installing the server is in `INSTALL.md`; day-to-day
server care (backups, updates, troubleshooting) is in `OPERATIONS.md`. The MED-AI provider's console is in
`PLATFORM-CONSOLE.md`.

## The first day

1. Sign in with the administrator account you were given and set your own password and authenticator app (two-step
   sign-in is required for administrators in production).
2. The **setup guide** opens by itself (Administration → Setup guide to open it again): hospital name and logo,
   letterhead, departments, doctors and other staff. Each step links to the right page in Settings.
3. **Administration** (`/admin`) is your home: people, roles, departments, branches, modules, your plan, things in
   the audit log that need a look, and recent administrative changes.

## People and what they may do

- **Settings → Users**: create accounts, choose a role, the departments and branches each person works in, and for
  assistants the doctors they work for. New people must change the password at first sign-in. Deactivate an
  account the day someone leaves; you can also sign them out everywhere and reset their two-step sign-in.
- **Settings → Roles**: four built-in roles (Administrator, Clinician, Viewer, Front desk) and templates
  (Radiologist, Pathologist, Cardiologist, Nurse, Lab technician…). Make your own role from a template and tick
  permissions. Signing scan or ECG reports and verifying results also need the person to be **in that
  department**.
- **Scope**: a person set to "assigned" sees only the patients of their doctors and departments; others see the
  whole hospital. Exact MRN look-up works for everyone who may register patients.
- Staff lists can be imported from a spreadsheet (Users → Import).

## Organisation

- **Departments**: OPD, Radiology, Laboratory, Cardiology, Pathology… Each has members, receives the orders of its
  kind, and can have modules switched off for its people.
- **Branches**: each site with its address and phone (printed on its prescriptions) and who works there.
- **Orders & tests**: the catalogue doctors order from (load the starter list, then edit), where each test goes,
  preparation instructions for the patient, and whether results need verification before the doctor sees them.
- **Customization**: menu names, your own fields on registration and visits, and number formats.
- **Letterhead & print**: how prescriptions, letters and reports look on paper.

## Modules and your plan

**Settings → Plan & modules** shows what your package includes and its limits (a warning appears near a limit;
nothing stops working), and lets you switch modules off for the hospital — or, for AI medicine suggestions, per
doctor. A switched-off module disappears from menus and its data stays.

## Clinical settings

- **Consent**: what patients are asked to agree to, and whether AI features need the patient's AI consent.
- **Imaging**: whether the AI drafts a report as soon as a scan is uploaded; whether doctors may sign their own scan
  reports (off by default, for clinics without a radiologist); your own reading instructions for the AI per kind of
  scan and department (see `RADIOLOGY_GUIDE.md`).
- **ECG**: which priorities raise an alert; "decide on every finding before signing"; the hospital's thresholds
  (they must be signed off by a clinician); alert e-mails; machine feeds (folder, DICOM, HL7); Live Assist beds and
  device keys.
- **Clinical content**: review and sign-off of the medical content the AI uses, with its measured quality.
- **Waiting-room screens**: create a screen, open its link on the TV; it shows token numbers only.

## AI models

**Settings → AI models / Embeddings / Retrieval / Vector store** choose which models MED-AI uses (local, or a hosted
service you have a contract with). Keys are stored encrypted and never shown again. If you choose a hosted model,
patient text is sent to that provider: it must be in your privacy notice and your contract. `configuration.md` has
the details. For a model outside the hospital turn on **De-identify what is sent**: the patient's name, record
number, phone, e-mail and address are replaced before the text leaves and put back in the answer (images are sent
as they are).

## SMS and WhatsApp

**Settings → SMS & WhatsApp** sends appointment reminders (the day before, from the hour you choose) and, if you
want, "your token is called". Use your own provider (MSG91, Gupshup, Twilio, a WhatsApp Business provider): enter
its address, key, sender header and the request body it expects; in India each message needs its DLT template ID.
Start with **Outbox only** to see what would be sent, then switch to HTTP API and **Send test**. The outbox shows the
last messages with the last four digits of the number. Patients who opted out, or have no mobile number, are skipped.

## Security

- **Settings → Security**: session length, idle time-out, lockout after failed sign-ins, which roles must use two-step
  sign-in.
- **Settings → E-mail**: your mail server, for ECG alert e-mails (they carry no patient name or number).
- **Integrations**: partner API keys (scoped, expiring, revocable), webhooks and exports — see `PARTNER_API.md`.
- **Audit log** (left rail): every sign-in, view, change, print, export and signature. "Verify" checks that nothing
  was altered or removed.

## Watching the hospital

**Administration → Hospital dashboard**: patients seen, tokens waiting and the longest wait now, each department's
open work and usual turnaround, scan and ECG reading times, and AI use — for 7, 30 or 90 days, all branches or one.

## When something goes wrong

- Someone is locked out: Users → the person → Unlock (or reset their two-step sign-in).
- A department's work is piling up: the dashboard shows where; the department's worklist shows what.
- A document was filed to the wrong patient: it appears in the doctors' inbox as an identity alert; move or remove
  it from the patient's Documents.
- Suspected misuse: export the audit log for the period and contact your MED-AI provider
  (`compliance/INCIDENT_RESPONSE.md`).
