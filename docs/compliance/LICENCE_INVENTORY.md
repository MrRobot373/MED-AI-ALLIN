# Licence inventory (M10.6)

Generated for the release candidate from what the product ships: the Python packages required by
`backend/requirements.txt` with everything they pull in, and the browser packages in `frontend/package-lock.json`
that are not development tools. Regenerate before each release (the method is at the end).

## Findings

- **No GPL, AGPL or other strong-copyleft code ships.** PyMuPDF (AGPL-3.0) is used only by the developer tool that
  authors the sample patient PDFs; it is not in the application or the image.
- **certifi** is MPL-2.0 (file-level copyleft): shipped unmodified, which needs only the notice. Keep it unmodified.
- **psycopg** (PostgreSQL driver, optional: only in images built with `WITH_POSTGRES=1`) is LGPL-3.0: used as an unmodified,
  separately installed library, which LGPL allows in closed products; ship its licence text and do not modify it.
- **Inter typeface** is SIL OFL 1.1: may be bundled and used; not sold on its own; notice kept.
- Everything else is MIT, BSD, Apache-2.0, ISC, PSF or similar permissive licences — notices are enough.
- Three items need the owner's decision before sale (see "Models" and "Demo data" below): the **CinC 2017**
  terms for the ECG rhythm model, the **MedGemma** terms for the default clinical model, and the **Shenzhen chest
  X-ray** image in the demo set (research and education use).

## Python (57 packages)

| Package | Version | Licence |
|---|---|---|
| Mako | 1.4.3 | MIT |
| MarkupSafe | 3.0.4 | BSD-3-Clause |
| PyYAML | 6.0.4 | MIT License |
| SQLAlchemy | 2.1.10 | MIT |
| alembic | 1.20.1 | MIT |
| annotated-doc | 0.0.7 | MIT |
| annotated-types | 0.8.0 | MIT |
| anyio | 4.16.0 | MIT |
| argon2-cffi | 25.1.0 | MIT |
| argon2-cffi-bindings | 26.2.0 | MIT |
| certifi | 2026.11.20 | Mozilla Public License 2.0 (MPL 2.0) |
| cffi | 2.1.1 | MIT-0 |
| charset-normalizer | 3.5.3 | MIT |
| click | 8.5.1 | BSD-3-Clause |
| cryptography | 51.0.1 | Apache-2.0 OR BSD-3-Clause |
| defusedxml | 0.7.1 | Python Software Foundation License |
| et_xmlfile | 2.0.0 | MIT License |
| fastapi | 0.166.0 | MIT |
| flatbuffers | 25.12.19 | Apache Software License |
| grpcio | 1.86.0 | Apache-2.0 |
| h11 | 0.16.0 | MIT License |
| httpcore | 1.0.9 | BSD-3-Clause |
| httptools | 0.9.0 | MIT |
| httpx | 0.29.0 | BSD-3-Clause |
| idna | 3.21 | BSD-3-Clause |
| lxml | 6.2.1 | BSD-3-Clause |
| numpy | 2.5.5 | BSD-3-Clause AND 0BSD AND MIT AND Zlib AND CC0-1.0 |
| onnxruntime | 1.32.0 | MIT License |
| openpyxl | 3.1.5 | MIT License |
| opentelemetry-api | 1.46.1 | Apache-2.0 |
| packaging | 26.4 | Apache-2.0 OR BSD-2-Clause |
| pillow | 13.0.0 | MIT-CMU |
| portalocker | 4.4.2 | BSD-3-Clause |
| protobuf | 7.36.2 | 3-Clause BSD License |
| pycparser | 3.12 | BSD-3-Clause |
| pydantic | 2.14.4 | MIT |
| pydantic-settings | 2.16.4 | MIT |
| pydantic_core | 2.50.5 | MIT |
| pydicom | 3.0.2 | MIT License |
| pynetdicom | 3.0.4 | MIT License |
| pypdf | 7.3.1 | BSD-3-Clause |
| pypdfium2 | 5.15.2 | BSD-3-Clause, Apache-2.0, dependency licenses |
| python-docx | 1.2.0 | MIT License |
| python-dotenv | 1.2.4 | BSD-3-Clause |
| python-multipart | 0.0.34 | Apache-2.0 |
| qdrant-client | 1.20.0 | Apache Software License |
| reportlab | 5.1.3 | BSD License |
| scipy | 1.18.1 | BSD License |
| sierraecg | 0.4.0 | MIT License |
| starlette | 1.10.0 | BSD-3-Clause |
| typing-inspection | 0.4.5 | MIT |
| typing_extensions | 4.16.0 | PSF-2.0 |
| urllib3 | 2.8.0 | MIT |
| uvicorn | 0.56.0 | BSD-3-Clause |
| uvloop | 0.24.0 | Apache Software License; MIT License |
| watchfiles | 1.3.0 | MIT License |
| websockets | 17.4 | BSD-3-Clause |

## Browser (244 packages)

By licence: MIT 219, ISC 20, OFL-1.1 1, Apache-2.0 1, BSD-3-Clause 1, 0BSD 1, MIT AND ISC 1. Everything that is not plain MIT:

| Package | Version | Licence |
|---|---|---|
| @fontsource-variable/inter | 5.3.0 | OFL-1.1 |
| @ungap/structured-clone | 1.4.0 | ISC |
| class-variance-authority | 0.7.1 | Apache-2.0 |
| cliui | 6.0.0 | ISC |
| d3-array | 3.2.4 | ISC |
| d3-color | 3.1.0 | ISC |
| d3-ease | 3.0.1 | BSD-3-Clause |
| d3-format | 3.1.2 | ISC |
| d3-interpolate | 3.0.1 | ISC |
| d3-path | 3.1.0 | ISC |
| d3-scale | 4.0.2 | ISC |
| d3-shape | 3.2.0 | ISC |
| d3-time | 3.1.0 | ISC |
| d3-time-format | 4.1.0 | ISC |
| d3-timer | 3.0.1 | ISC |
| get-caller-file | 2.0.5 | ISC |
| internmap | 2.0.3 | ISC |
| lucide-react | 0.577.0 | ISC |
| require-main-filename | 2.0.0 | ISC |
| set-blocking | 2.0.0 | ISC |
| tslib | 2.8.1 | 0BSD |
| victory-vendor | 37.3.6 | MIT AND ISC |
| which-module | 2.0.1 | ISC |
| y18n | 4.0.3 | ISC |
| yargs-parser | 18.1.3 | ISC |

## Models

The product ships only the ECG engine's models; the AI models are chosen and downloaded by each installation.

| Model | Where | Licence / terms | Note |
|---|---|---|---|
| ECG engine models (12-lead statements, rhythm, beats) | shipped in `backend/ecg_engine/models` | Ours; trained on PTB-XL (CC BY 4.0), Chapman–Shaoxing–Ningbo (CC BY 4.0), MIT-BIH (ODC-By 1.0), PhysioNet/CinC Challenge 2017 | **Owner: confirm CinC 2017 terms for commercial use** before selling the rhythm model; attribution for CC BY / ODC-By in THIRD_PARTY_NOTICES |
| Qwen3.5 9B (default language and vision model) | pulled by the installation (Ollama) | Apache-2.0 | — |
| MedGemma 27B (default clinical reasoning model) | pulled by the installation (Ollama) | Health AI Developer Foundations terms of use (Google), with its prohibited-use policy | **Owner: review the terms with counsel**, including what they say about clinical use, and pass them on to hospitals that use the model |
| Qwen3-Embedding 0.6B (default embeddings) | pulled by the installation | Apache-2.0 | — |
| Hosted providers (if a hospital chooses one) | provider's servers | provider's contract | Data processing agreement needed (DPDP) |

## Demo data

Fictional patients; real, de-identified images and signals from open datasets, credited per patient in
`patient-files/*/IMAGE_SOURCES.md`.

| Source | Used for | Licence | Note |
|---|---|---|---|
| NIH ChestX-ray14 | 5 chest X-rays | Released without restriction by the NIH Clinical Center | — |
| COVID-19 CT Lung and Infection Segmentation (Zenodo 3757476) | HRCT chest | CC BY 4.0 | — |
| Brain Tumor MRI Dataset (Hugging Face mirror) | MRI brain | CC0 1.0 as stated by the mirror | Mirror licence — confirm against the original |
| TEKNOFEST 2021 stroke CT (Türkiye Ministry of Health) | CT brain | Released openly; mirror Apache-2.0 | — |
| Kermany et al., chest X-ray (Mendeley v2) | Paediatric chest X-ray | CC BY 4.0 | — |
| HC18 fetal head ultrasound | Fetal head image | CC BY 4.0 | — |
| FracAtlas | Wrist X-ray | CC BY 4.0 | — |
| BUSI breast ultrasound (mirror) | Breast ultrasound | CC BY 4.0 as stated by the mirror | Mirror licence — confirm against the original |
| **Shenzhen chest X-ray set (NLM)** | 1 chest X-ray | "Publicly available for research and education" | **Owner: replace with an NIH ChestX-ray14 image before the demo build is given to customers**, or confirm NLM's terms allow it |
| PTB-XL (PhysioNet) | 12-lead ECGs (paper images and signal) | CC BY 4.0 | — |
| MIT-BIH Arrhythmia (PhysioNet) | Holter strip | ODC-By 1.0 | — |

## How to regenerate

Python: walk `backend/requirements.txt` with `importlib.metadata` (each package's licence expression or classifier)
in the release environment. Browser: read `frontend/package-lock.json`, skipping `dev` packages, and take each
package's `license`. No third-party licence tool is needed.
