# MED-AI — intended use statement (DRAFT for decision)

*To be reviewed by a regulatory-affairs consultant before it is used in a contract, on the website or with CDSCO.
Builds on `DEVICE_REGULATORY_POSITION.md` (records + decision support) and the ECG options in
`ecg/INTENDED_USE_DRAFT.md` (Option A recommended). Every claim made in sales material must match these words.*

## Statement

> MED-AI is hospital software for registered medical practitioners and the staff who work with them. It keeps
> patient records, runs the out-patient day (registration, tokens, consultation, prescriptions, orders and
> results), and presents information that supports — but does not replace — the practitioner's own judgement:
> safety alerts on prescriptions, draft summaries and letters, draft reports of medical images for a radiologist or
> pathologist to review and sign, an automated pre-read of ECGs for a cardiologist to review and sign, and advisory
> flags from bedside ECG monitors. It does not diagnose, prescribe, treat or raise alarms on its own. Every AI output
> is a draft until a qualified person accepts or signs it, and that person remains responsible for every clinical
> decision.

## Users

Registered medical practitioners (general and specialist), radiologists, pathologists, cardiologists, nurses,
laboratory and ECG technicians, reception and records staff, hospital administrators. Not patients.

## Settings

Out-patient clinics and hospitals; in-patient units only for Live Assist (advisory, beside the hospital's own
monitors and alarms).

## What each part is for

| Part | Intended use | Not intended for |
|---|---|---|
| Records, OPD, orders, results, timeline, inbox | Storing and presenting the patient's information; routing work | — |
| Prescription checks (rules) | Alerting the prescriber to interactions, doses, allergies and contraindications for their review | Blocking or changing a prescription |
| AI assistant, summaries, pre-visit brief, second look | Drafts and answers with sources for the practitioner to verify | Use without reading the cited sources; patient-facing advice |
| Imaging drafts | A draft report for a radiologist or pathologist (or, where the hospital allows, the treating doctor) to check against the images, edit and sign | Unsupervised reporting; screening programmes; use on modalities and body parts not listed as supported |
| ECG pre-read | Measurements and findings for a cardiologist (or the treating doctor) to accept or reject finding by finding before signing | Unsupervised interpretation; paediatric ECGs; pacemaker analysis (not validated) |
| Live Assist | Advisory flags (possible AF, ventricular run, pause, rate) for staff to review | Alarms, alarm silencing or delay; replacing the bedside monitor; silent-mode flags until the hospital's study is done |

## Limitations to state

- AI models can be wrong, including confidently. Sources and images must be checked.
- Results depend on the models the installation is configured with; the hospital chooses and validates them
  (M10.1 evaluation report).
- ECG engine validation: adult 12-lead and Holter recordings; see `ecg/MODEL_CARDS.md`.
- Not validated for children for imaging or ECG drafts.

## Decisions for the owner

1. Approve the wording above (or narrow it).
2. Decide whether Live Assist is sold at all before a clinical study (it ships switched off and in silent mode).
3. Decide which imaging modalities are claimed as supported, based on the M10.1 evaluation.
