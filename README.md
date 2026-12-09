# MED-AI-ALLIN

One product for hospitals, clinics and doctors, merged from three projects. Start with [docs/ANALYSIS.md](docs/ANALYSIS.md).

| Folder | Role | Origin |
|---|---|---|
| `apps/med-ai` | **Core platform**: patients, records, RAG assistant, prescriptions, audit | `MrRobot373/med-ai` @ `710ece1` |
| `apps/medicalai` | **Vision AI**: MedGemma imaging workflow (X-ray, CT/MRI, derm, histology, fundus) | `TeamAI-work/MedicalAi` @ `5727967` |
| `apps/cardiotic-ai` | **ECG AI**: ECG engine, server, review UI | `MrRobot373/Cardiotic-AI` @ `63b6b2f` |

Development plan: [docs/MED-AI-PLAN.md](docs/MED-AI-PLAN.md). Product spec: [docs/MED-AI-PRODUCT-SPEC.md](docs/MED-AI-PRODUCT-SPEC.md).

Imported as-is (no git history) so each app still runs from its own folder. Integration plan: `docs/ANALYSIS.md` §6–7.

Changes made on import to `apps/medicalai`: removed the hard-coded AI API key, the private server IP and the
default JWT secret from `backend/app/config.py` and `backend/storage/ai_runtime_config.json` (set them in
`backend/.env`), and removed a stray `.bak` file. **The old key is still in the public source repo's history; rotate it.**
