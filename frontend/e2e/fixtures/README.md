# ECG fixtures for the browser tests

- `ecg-12lead.csv`: PTB-XL 1.0.3 record 3009 (12 leads, mV), taken down to 250 samples a second. Wagner P et al.,
  Scientific Data 7:154 (2020), PhysioNet, CC BY 4.0.
- `holter-strip.csv`: MIT-BIH Arrhythmia Database record 233, lead MLII, 600–660 s (360 samples a second, mV).
  Moody GB, Mark RG, IEEE Eng Med Biol 20(3):45-50 (2001), PhysioNet, ODC-By 1.0.

The same recordings are used by the engine's tests (`backend/tests/ecg_engine/fixtures`).
