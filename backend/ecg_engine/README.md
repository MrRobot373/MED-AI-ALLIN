# ecg_engine

MED-AI's ECG analysis, vendored from Cardiotic AI (`MrRobot373/Cardiotic-AI` @ `63b6b2f`):

- `ecg_engine/` — the engine (`cardiotic_engine`): model registry with SHA-256 checks, ECG file readers
  (DICOM waveform, HL7 aECG, GE MUSE XML, Philips XML, SCP-ECG, EDF, CSV, PDF/image printouts), site operating
  points, and the `Engine` API.
- `ecg_engine/core/` — the signal-processing part of the research code (`cardiotic_ml`) the engine runs:
  filters, QRS detection, measurements, the 12-lead and rhythm pipelines. Training code and PyTorch are not
  included; models run on ONNX Runtime on the CPU.
- `ecg_engine/models/` — the registered ONNX models and `manifest.json`. The engine refuses to load a model
  whose SHA-256 or version differs from the manifest.

Only the package names changed (`cardiotic_engine` → `ecg_engine`, `cardiotic_ml` → `ecg_engine.core`); the code
is otherwise as validated, so it is excluded from MED-AI's formatter. Its tests are in `backend/tests/ecg_engine/`.
The research code and training data stay in the Cardiotic repository (`ml/`).

Not a cleared medical device: every ECG is reviewed and signed by a doctor in MED-AI.
