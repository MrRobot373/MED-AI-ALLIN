# Cardiotic AI — what is left of the copy

The ECG engine now lives in `backend/ecg_engine/` and the ECG module in `backend/app/services/ecg/`,
`backend/app/api/ecg.py` and `frontend/src/features/ecg/` (M7–M8). The regulatory drafts moved to
`docs/compliance/ecg/`. Two folders stay here:

- `ml/` — the research code, training reports and model artifacts, kept for retraining the models. It is not
  part of the product and not shipped.
- `server/` — the old Cardiotic server, kept only as the source for M7b (cart feeds: watched folder, DICOM
  receiver, HL7 ADT/orders in; Live Assist; email for critical ECGs). Delete it when M7b is done.
