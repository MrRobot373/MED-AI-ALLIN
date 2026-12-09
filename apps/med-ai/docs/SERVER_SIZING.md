# What to ask for on a shared GPU server

For a server shared with other projects (for example one NVIDIA RTX 6000 Ada, 48 GB, 128 GB RAM, Windows).
GPU figures are **estimates** (4-bit model weights plus an 8,000-token context, which is what the app requests) — confirm with
`ollama ps` once loaded.

## GPU memory — pick one tier

| Tier | Models | GPU memory | When |
|---|---|---|---|
| **Minimum** | `qwen3.5:9b` (everything) + `qwen3-embedding:0.6b` · Settings → AI models → clinical: *use the main model* | **~12 GB** | Internal demo; enough to show every feature |
| **Recommended** | the above + `medgemma:4b` as the clinical model | **~18 GB** | Demo where the medical-specialist model matters |
| **Full** | `qwen3.5:9b` + `qwen3-embedding:0.6b` + `medgemma:27b` | **~32 GB** | Quality evaluation (`python -m app.cli eval`) and pilots |

Running **without** the GPU (CPU only) works but each answer takes tens of seconds — not suitable in front of clients.

## Everything else (small)

App container: **4 CPU cores, 8 GB RAM, 50 GB disk**. Measured comfortable for ~15 people working at once (`PERFORMANCE.md`).
Ollama itself uses a few GB of system RAM on top of the GPU memory.

## Sharing the GPU with other projects

- Run **one Ollama** for all projects on the server; projects that use the same model share one copy in memory.
- Set on the Ollama machine (Windows: System → Environment Variables, then restart Ollama):
  - `OLLAMA_KEEP_ALIVE=30m` (or `-1` during a demo) — otherwise an idle model is unloaded after 5 minutes and the next question waits 10–20 s while it reloads.
  - `OLLAMA_MAX_LOADED_MODELS=3` and `OLLAMA_NUM_PARALLEL=2` — each parallel slot adds context memory; keep it low on a shared card.
- If other projects fill the GPU, Ollama silently falls back to the CPU and everything becomes very slow. **Book the GPU for the demo hour**, then
  warm the models up 10 minutes before: open the app, ask the assistant one question, open one patient's pre-visit brief.

## Windows notes

- Install **Ollama for Windows** natively (it uses the GPU directly) and **Docker Desktop** (WSL 2 backend) for the app.
- The app reaches Ollama at `http://host.docker.internal:11434` (already the default). If *Settings → AI models → Test* cannot reach it, set
  `OLLAMA_HOST=0.0.0.0:11434` on the Ollama machine and allow port 11434 **only from this server** in Windows Firewall.
- The demo steps in `DEPLOY_LOCAL.md` are written for Linux. In PowerShell use `copy .env.example .env` instead of `cp`, and edit `.env` in Notepad;
  the `docker compose ...` commands are the same. The production installer for Windows (`deploy/install.ps1`) has not yet been tested on Windows.
