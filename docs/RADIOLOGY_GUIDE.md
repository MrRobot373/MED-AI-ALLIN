# Radiology and pathology guide — reading scans and slides in MED-AI

For radiologists, pathologists and their desks. ECG reading is in `DOCTOR_GUIDE.md` (ECG and Holter).

## Where the work is

- **Imaging** (top menu) is the reading list: **To read** (critical and red-flag studies first, then oldest), Signed,
  AI failed, All. Search by patient, MRN or accession number (IMG-2026-…).
- Your **Inbox** shows scan reports waiting for your signature in your departments and any critical finding nobody
  has acknowledged.
- The department **Worklist** shows scan orders arriving from doctors, with the patient's preparation; mark them
  scheduled / in progress as the patient moves.

## A study arrives

The desk (or a doctor) uploads the pictures from the order in the worklist, from the patient's Scans tab, or from
the front desk — JPEG/PNG, DICOM (single files or a series) and PDF reports. MED-AI finds the open order by itself,
reads the DICOM header, and warns when the name in the file does not match the patient or the kind of scan does not
match the order. Pathology works from photographs of slides and from written reports.

## Reading

1. Open the study. The viewer has zoom, pan, brightness/contrast, an enhanced view for faint X-rays, and the series
   frames along the bottom.
2. **The AI draft** (made at upload, or when you press **Draft with AI**, as set in Settings → Imaging) fills the
   report: technique, image quality, findings by area (normal / abnormal / uncertain), measurements, impression,
   recommendation, differentials, comparison, and whether it answers the doctor's question.
3. **Checks run on every draft**: left/right mix-ups, measurements outside plausible ranges, findings mentioned in the
   text but dropped from the impression, and critical findings (red flags). These appear above the report and must
   be looked at.
4. Edit anything. Every save keeps the previous version; **Redo AI draft** makes a new draft and keeps yours as an
   earlier version.
5. **Ask about this study** (scan chat): questions answered from the key images, the report and the patient's
   record, with sources. Answers are advice for you, not part of the report.

## Signing

**Sign** asks for your password again. The signed report:
- goes to the ordering doctor's inbox as the order's result, and into the patient's record and timeline;
- prints with your name, registration number and a QR code anyone can scan to check it is genuine;
- cannot be edited. **Amend** makes a new version with a reason; the earlier version stays, marked superseded.

Only members of the study's department with the "sign imaging reports" permission can sign. If the hospital has
switched on "Doctors may sign their own scan reports", the ordering doctor can sign too, and the report says it was
reported by the treating doctor, not a radiologist.

## Critical findings

A red flag (from the AI checks or marked by you) puts the study at the top of the reading list and sends a critical
alert to the inbox of everyone who may view scans, until someone acknowledges it or the report is signed.
**Telephone the doctor as your hospital's critical-result policy requires** — the alert does not replace the call.

## Reading instructions for the AI

Settings → Imaging → **Reading instructions** (administrators): your own instructions per speciality, kind of scan
and department — the way you would brief a junior colleague (house style, measurements to always give, phrasing for
normal studies). "What the AI is told" shows the full instructions sent with a study.

## Never

- Sign a report you have not read against the images. The AI draft is a draft.
- Use the scan chat answer as the report.
- Sign under someone else's account.
