# MED-AI

One clinical platform for hospitals, clinics, diagnostic centres and doctors: patient records and an evidence-cited
AI assistant, prescriptions with a safety engine, imaging AI and ECG AI, managed centrally by a superadmin, with
per-hospital modules, roles and customization.

> Clinical decision support. AI output is always a draft for the treating clinician to verify.
> Not cleared as a medical device; see [docs/PENDING_MANAGEMENT.md](docs/PENDING_MANAGEMENT.md).

## Start here

| Document | What it is |
|---|---|
| [docs/MED-AI-PLAN.md](docs/MED-AI-PLAN.md) | **The development plan we follow** (milestones M0–M10, working rules, open questions) |
| [docs/MED-AI-PRODUCT-SPEC.md](docs/MED-AI-PRODUCT-SPEC.md) | What the product is: patient journey, packages, switches, administration, deployment patterns |
| [docs/MED-AI-DESIGN.md](docs/MED-AI-DESIGN.md) | Design decisions (roles and permissions, tenancy) |
| [docs/DESIGN.md](docs/DESIGN.md) | The UI design system — every screen follows it |
| [docs/CHANGELOG.md](docs/CHANGELOG.md) | What changed, milestone by milestone |
| [docs/ANALYSIS.md](docs/ANALYSIS.md) | Analysis of the three source projects |
| [docs/FEATURES.md](docs/FEATURES.md) | Features of the clinic core as inherited from med-ai |

## Repository layout

| Path | Contents |
|---|---|
| `backend/` | FastAPI backend (Python 3.11+): `app/` code, `migrations/` (Alembic), `tests/` |
| `frontend/` | React + TypeScript web app (Vite, Tailwind, Radix) |
| `deploy/`, `Dockerfile`, `docker-compose.yml` | Container build, installer, update and rollback |
| `scripts/` | `setup.sh`, `dev.sh`, `demo.sh`, `make-bundle.sh` |
| `knowledge-packs/`, `patient-files/` | Reference library packs and fictional demo patients |
| `tools/` | Vendor tools (licence issuing, load test) |
| `reference/medicalai` | **Read-only** imaging source (from `TeamAI-work/MedicalAi` @ `5727967`), ported in M5–M6, then deleted |
| `reference/cardiotic-ai` | **Read-only** ECG source (from `MrRobot373/Cardiotic-AI` @ `63b6b2f`), ported in M7–M8, then deleted (its `ml/` research code is kept separately) |
| `docs/history/` | The original med-ai README and build brief |

The product itself grew from `MrRobot373/med-ai` @ `710ece1`.

## Quick start (development)

Requirements: Python 3.11+, Node 20+. Optional: Ollama with a GPU.

```bash
scripts/setup.sh            # virtualenv + backend deps, frontend deps, .env with a fresh secret
scripts/demo.sh --mock      # no models needed: bundled mock AI, demo data, http://localhost:8000
```

Tests:

```bash
cd backend && .venv/bin/python -m pytest -q
cd frontend && npm run typecheck && npm run lint && npm test
```

## Security note

`reference/medicalai` had a hard-coded AI API key, a private server address and a default token secret; they were
removed on import. The key is still in the public source repository's history and must be rotated.
