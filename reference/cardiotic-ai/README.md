# Cardiotic AI — what is left of the copy

The ECG engine now lives in `backend/ecg_engine/` and the ECG module in `backend/app/services/ecg/`,
`backend/app/api/ecg.py` and `frontend/src/features/ecg/` (M7–M8). The regulatory drafts moved to
`docs/compliance/ecg/`. One folder stays here:

- `ml/` — the research code, training reports and model artifacts, kept for retraining the models. It is not
  part of the product and not shipped.

The old Cardiotic server was removed after M7b: its cart feeds, HL7 in, Live Assist and alert e-mails now live in
`backend/app/services/ecg/` (`feeds.py`, `hl7in.py`, `live.py`, `notify.py`).
