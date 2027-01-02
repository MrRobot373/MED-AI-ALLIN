# MED-AI — set up on a Windows PC for testing

This sets MED-AI up on one Windows 10 or 11 PC so you can run the whole test plan
([TEST_PLAN.md](TEST_PLAN.md)). It runs directly on Windows (Python + Node), with no Docker needed.
Allow about **45 minutes** the first time.

You will:

1. Install four free programs.
2. Download the code and run one setup script.
3. Start MED-AI with the **test AI** (no API key) and check that everything opens.
4. Switch to your **real AI models with your API key**.
5. Load the demo hospital and start testing.

> **The API key stays secret.** You type it only into MED-AI's own *Settings → AI models* page. MED-AI stores it
> encrypted in its database and never shows it again. Do **not** put it in `.env`, in a file in the project folder,
> in a screenshot, in a bug report or in a chat.

---

## 0. What you need

| | Minimum | Better |
|---|---|---|
| Windows | Windows 10 (22H2) or 11, 64-bit | Windows 11 |
| Memory | 8 GB | 16 GB |
| Free disk | 10 GB | 20 GB |
| Screen | 1366 × 768 | 1920 × 1080 (also test at 1366 and 1280: see the test plan) |
| Internet | Needed for installing, and for a cloud AI API | — |
| Rights | You can install programs (administrator) | — |

---

## 1. Install the programs (once)

Install each program, then **close and reopen** the Command Prompt so it finds the new programs.

| Program | Where | Notes |
|---|---|---|
| **Python 3.12** (64-bit) | python.org → Downloads → Windows → "Windows installer (64-bit)" | On the first installer screen **tick "Add python.exe to PATH"**. 3.11 and 3.13 also work; 3.12 is the tested one. |
| **Node.js 22 LTS** | nodejs.org → "LTS" → Windows Installer (.msi) | Leave the defaults. You do not need the "tools for native modules" option. |
| **Git for Windows** | git-scm.com → Download for Windows | Leave the defaults. |
| **Microsoft Visual C++ Redistributable** (x64) | Search "Microsoft Visual C++ Redistributable latest supported downloads" → *X64* `vc_redist.x64.exe` | The ECG engine (onnxruntime) needs it. Many PCs already have it. |
| A browser | Chrome or Edge (already on Windows), and **Firefox** for the cross-browser tests | — |

Optional:

| Program | When you need it |
|---|---|
| **Ollama for Windows** (ollama.com) | Only if you want local models (for example local embeddings) instead of, or as well as, the cloud API. |
| **Docker Desktop** | Only for test section **T-INSTALL** in the test plan (the production-style installer). Not needed for the rest. |

**Check them.** Open **Command Prompt** (Start → type `cmd` → Enter) and run:

```bat
python --version
```

```bat
node --version
```

```bat
git --version
```

You should see `Python 3.12.x`, `v22.x.x` and a git version. If `python` opens the Microsoft Store instead, go to
*Settings → Apps → Advanced app settings → App execution aliases*, switch **off** both "python.exe" and "python3.exe",
then reopen Command Prompt.

---

## 2. Get the code

Choose a short folder without spaces, for example `C:\medai`.

```bat
cd /d C:\
```

```bat
git clone https://github.com/MrRobot373/MED-AI-ALLIN.git medai
```

```bat
cd medai
```

The version to test is on `main`:

```bat
git checkout main
```

---

## 3. Run the setup script (once)

```bat
scripts\setup.bat
```

It creates the Python environment in `backend\.venv`, installs everything the server needs, installs the web app's
packages, and creates the settings file **`.env`** with a new secret key. It takes 5–15 minutes. It ends with
`Setup complete.`

If it stops with an error, see [Troubleshooting](#10-troubleshooting).

### 3.1 Settings in `.env` (once)

Open `C:\medai\.env` in Notepad. Change or add these lines and save. **No API key goes here.**

```ini
APP_ENV=demo
APP_TIMEZONE=Asia/Kolkata

# The MED-AI provider console (superadmin) at http://localhost:8000/platform — needed for test section T-CONSOLE
PLATFORM_ADMIN_EMAIL=owner@med-ai.test
PLATFORM_ADMIN_PASSWORD=Console-Pass-2026!x

# Needed to test encrypted uploads and backups (test sections T-BACKUP, T-SECURITY)
DATA_ENCRYPTION_KEY=<paste key 1>
BACKUP_ENCRYPTION_KEY=<paste key 2>
```

Make the two keys (run this twice, and paste one result into each line):

```bat
python -c "import secrets,base64;print(base64.urlsafe_b64encode(secrets.token_bytes(32)).decode())"
```

Do not change `APP_SECRET_KEY` after you have saved the API key in MED-AI: it is what encrypts the API key.
If you change it, enter the API key again.

Rules worth knowing:

- `APP_ENV=demo` is for testing. `production` refuses to start without HTTPS, real keys and other protections,
  and is tested separately (test section T-PROD).
- The console password must be at least 14 characters. You are asked to change it at first sign-in.

---

## 4. First start, with the test AI (no API key)

This checks that the installation works before any real AI is involved.

```bat
scripts\demo.bat --mock
```

What happens: the web app is built, a small **test AI** starts in a second, minimised window (port 9100), the demo
hospital is loaded (15 patients with their reports, scans and ECGs, plus departments OPD, Cardiology and Radiology),
and the server starts. Loading the demo takes 2–5 minutes the first time. When you see
`Uvicorn running on http://0.0.0.0:8000`, open **http://localhost:8000**.

Windows Firewall may ask whether Python may use the network: allow **Private networks** (needed only if other PCs,
the waiting-room screen or a phone will connect).

### 4.1 Demo accounts

| Who | E-mail | Password |
|---|---|---|
| Hospital administrator (runs the hospital; no clinical work, no AI) | `admin@demo-clinic.example` | `Admin@2026` |
| Doctor (internal medicine) | `ananya.rao@demo-clinic.example` | `Clinic@2026` |
| Front desk | `meera.pillai@demo-clinic.example` | `Desk@2026` |
| Read-only viewer (auditor) | `rahul.menon@demo-clinic.example` | `Audit@2026` |
| Radiologist | `farah.khan@hospital.example` | `Demo-Hospital@2026` (asks for a new password at first sign-in) |
| Cardiologist | `arjun.nair@hospital.example` | `Demo-Hospital@2026` (same) |
| Radiology desk | `sunita.radiology@hospital.example` | `Demo-Hospital@2026` (same) |
| MED-AI console (superadmin) | the `PLATFORM_ADMIN_EMAIL` from `.env`, at **http://localhost:8000/platform** | the password from `.env` (changed at first sign-in) |

Write down every new password you choose: the test plan signs in as each person many times.

Since Round 1 the administrator manages the hospital only: no consultations, prescriptions, signing or AI. A doctor
who also runs the hospital gets the role **Doctor + administrator** (Settings → Users → the person → Role). To make
the very first account of a new installation a Doctor + administrator, put `BOOTSTRAP_ADMIN_ROLE=doctor_admin` in
`.env` before the first start. Whether a hospital's administrators may change the AI settings is decided in the
MED-AI console (the hospital's page → **AI settings**).

### 4.2 Quick check (5 minutes)

1. Sign in as the doctor. The dashboard shows **Today's patients** (5 people).
2. Open **Rohit Verma** → **Orders & results → Results**: values and trend charts.
3. **More → Assistant**: ask "What is the latest HbA1c?". An answer with citation chips appears. Answers from the
   test AI are marked `[mock]` and are not medicine.
4. Sign out, sign in as the front desk: no clinical content and no AI, only registration, day list and uploads.

If all four work, the installation is good. Stop the server with **Ctrl + C** in its window, and close the
"MED-AI mock AI" window.

### 4.3 Optional: the automated tests on Windows

These are the same checks the developers run. They need the demo above, freshly loaded, with the test AI.

```bat
cd backend
```

```bat
.venv\Scripts\python -m pytest -q
```

Then, in a second window, with `scripts\demo.bat --mock` running on a **fresh** data folder (see §8):

```bat
cd C:\medai\frontend
```

```bat
npx playwright install chromium firefox
```

```bat
set E2E_BASE_URL=http://localhost:8000
```

```bat
npx playwright test --trace off --reporter=line
```

Expected: all backend tests and all 28 browser tests pass. The ECG upload tests pass only once per database
(a repeated upload is correctly refused as a duplicate), so reload the demo before running them a second time.

---

## 5. Switch to your real AI models and API key

MED-AI uses up to four AI roles. Each one is set in the app, can use a different service, and is checked with **Test**
before **Save**.

| Role | Used for | Needs |
|---|---|---|
| **Language model** | Assistant answers, case summary, clinical tools, reading reports | A chat model, ideally a large instruction model |
| **Vision** | Reading scanned pages and photos, and the **Imaging AI** draft reports | A model that accepts images, or the language model if it is multimodal |
| **Clinical reasoning model** | Pre-visit brief, diagnosis second look, dose review, medicine suggestions, reading a result against the question asked | A medical or strong reasoning model; or "use the main language model" |
| **Embeddings** | Searching documents and the library (Assistant evidence) | An embedding model |
| Reranker (optional) | A better order of search results | Off is fine for the first tests |

The **ECG AI does not use any API**: it runs inside MED-AI on the PC's processor.

### 5.1 Start clean

The test-AI run filled the database with answers from the test AI. Start the real-model run on a new data folder:

1. Make sure the server and the mock window are closed.
2. Rename the folder `C:\medai\data` to `C:\medai\data-mock` (keep it to compare with later).
3. Start the server **without** demo data and **without** the test AI:

```bat
scripts\run.bat
```

4. Open http://localhost:8000 and sign in as `admin@demo-clinic.example` / `Admin@2026`.

### 5.2 Enter the models and the key

**Settings → AI models → Language model**

1. **Provider preset**: choose your provider (OpenAI, OpenRouter, Groq, Together, **NVIDIA API**, or *Custom…*).
   For any service that offers an "OpenAI-compatible" API, choose *Custom…*, set **API protocol** to
   *OpenAI-compatible* and type its **Base URL** (it usually ends in `/v1`).
2. **API key**: paste the key. After saving, only a short masked preview is shown ("Stored encrypted"), with *Replace* and *Remove*; the key itself is never sent back to the browser.
3. **Model**: press **Fetch models** and pick one, or type the exact model id from your provider's catalogue.
4. Leave Temperature, Max output tokens and Context window as they are for the first test. Set **Request timeout**
   to 120 seconds for a cloud API.
5. A yellow notice says the endpoint is **not local**: patient text will be sent to that service. For the demo
   patients this is fine. Switch on **De-identify what is sent** if you want to test it (test T-AI-07).
6. Press **Test**. You should see: *connected*, *model found*, and a short reply. Then press **Save**.

**Vision** (same page, further down)

- If your language model accepts images, leave **Use the language model for vision** on.
- Otherwise switch it off and fill in a vision model the same way (provider, key, model) → **Test** → **Save**.
- If the vision test or a scan analysis fails with "too large" / HTTP 413, lower **Max image dimension** to 1024
  (some APIs accept only small inline images), then test again.

**Clinical reasoning model**

- Either switch on **Use the main language model**, or fill in a separate model and key → **Test** → **Save**.
- Give it a generous timeout (300 s or more): these answers are long.

**Settings → Embeddings & reranking**

- **Preset**: pick your provider (for NVIDIA: *NVIDIA API · NV-EmbedQA*), paste the **API key**, check the
  **Model** → **Test** → **Save**.
- No embedding API? Install Ollama for Windows, run `ollama pull qwen3-embedding:0.6b` in Command Prompt, and choose
  the preset *Ollama · Qwen3 Embedding* (no key). It runs fine on the processor.
- Reranker: leave **Off** for now.

**Settings → System status**: every dot should be green (database, vector store, language model, vision, clinical,
embeddings). A red dot says what is wrong.

### 5.3 Load the demo hospital with the real models

The demo's reports are now read and indexed by your real models. The server must be **stopped** while loading
(the built-in search index allows one program at a time).

1. Press **Ctrl + C** in the server window.
2. Load the demo:

```bat
cd C:\medai\backend
```

```bat
.venv\Scripts\python -m app.seed demo
```

```bat
.venv\Scripts\python -m app.seed big-hospital
```

The first command reads 83 documents with your AI. It takes 5–30 minutes depending on the service. Errors for single
documents are listed at the end. A document that failed can be retried later from the app (document → *Reprocess*)
or for all of them with `.venv\Scripts\python -m app.seed reprocess`.

3. Start again:

```bat
cd C:\medai
```

```bat
scripts\run.bat
```

From now on, always start with `scripts\run.bat`. Do **not** run `scripts\demo.bat --mock` again on this data:
`--mock` switches every AI role back to the test AI and you would have to enter the real models again.

### 5.4 Check the real AI (5 minutes)

1. Doctor → **Rohit Verma** → **Consultation** → the **pre-visit brief** appears with suggested questions.
2. **More → Assistant**: "How has kidney function changed?" A cited answer with no `[mock]` markers.
3. **Imaging** → any X-ray: the AI draft report is there (or press **Draft with AI**).
4. **ECG** → any ECG: AI findings and measurements (this one is local, no API).

Now follow [TEST_PLAN.md](TEST_PLAN.md), most easily in the interactive page **`docs\testing-guide.html`** (double-click it: tick steps, mark tests, write bug reports, export to Excel).

---

## 6. Use it from other PCs, a phone and a TV (needed for some tests)

Find this PC's address: `ipconfig` → "IPv4 Address", for example `192.168.1.20`.

- Other PCs on the same network open `http://192.168.1.20:8000`.
- If they cannot connect, allow the port in the firewall (Command Prompt **as administrator**):

```bat
netsh advfirewall firewall add rule name="MED-AI test" dir=in action=allow protocol=TCP localport=8000 profile=private
```

- The **waiting-room screen** (test T-TOKENS) is a browser in full screen (F11) on any PC or smart TV opening the
  display address shown in *Settings → Waiting-room screens*.
- **Upload from a phone** (test T-PHONE) needs the phone on the same Wi-Fi. The QR code contains the PC's address;
  if it shows `localhost`, open MED-AI on this PC by its IP address (`http://192.168.1.20:8000`) before making the code.

Remove the firewall rule after testing:

```bat
netsh advfirewall firewall delete rule name="MED-AI test"
```

---

## 7. Optional extras for specific tests

| Test | Extra |
|---|---|
| T-ECG-FEED (ECG machine folder) | Nothing to install; MED-AI watches `data\feeds\<hospital code>\<feed>` |
| T-ECG-HL7 / DICOM receiver | The receivers open ports 2576 and 11112 on this PC; allow them in the firewall like port 8000 if a real cart sends |
| T-LIVE (Live Assist simulator) | `backend\.venv\Scripts\python -m app.cli live-simulator --help` |
| T-MAIL (critical ECG e-mail) | An SMTP account (for example a test mailbox), entered in *Settings → E-mail* |
| T-SMS | A messaging provider account (entered in *Settings → SMS & WhatsApp*). Without one, the outbox and retries can still be checked |
| T-EVAL ECG suite | Internet once, to download the PTB-XL test set: `.venv\Scripts\python -m app.cli eval-data ptbxl --count 300` |
| T-PG (PostgreSQL) | PostgreSQL 16 for Windows, `pip install -e "backend[postgres]"`, `DATABASE_URL=postgresql+psycopg://user:pass@localhost/medai` |
| T-INSTALL (production installer) | Docker Desktop; see `deploy\install.ps1` (never yet run on a real Windows PC: this test is its first run) |

---

## 8. Reset, back up, update

- **Start completely fresh**: stop the server, rename or delete `C:\medai\data`, then run `scripts\demo.bat --mock`
  (test AI) or follow §5 again (real AI).
- **Keep a copy of a good state**: stop the server and copy the whole `data` folder.
- **Update to a newer version of the code**:

```bat
cd /d C:\medai
```

```bat
git pull
```

```bat
scripts\setup.bat
```

The database is upgraded automatically at the next start.

---

## 9. Where things are

| What | Where |
|---|---|
| Settings file | `C:\medai\.env` |
| Database, uploads, search index, backups, ECG feed folders | `C:\medai\data\` |
| Server messages (errors) | The server's Command Prompt window. Copy the lines around an error into the bug report (never the API key) |
| Demo patients' files (to upload during tests) | `C:\medai\patient-files\` |
| ECG test files | `C:\medai\frontend\e2e\fixtures\` (`ecg-12lead.csv`, `holter-strip.csv`) and each demo patient's `ECG & cardiology` folder |
| DICOM scans | `C:\medai\patient-files\13 - Ramesh Patil (LCM-10243)\Radiology\`, `15 - Suresh Babu Reddy (LCM-10245)\Radiology\` |

---

## 10. Troubleshooting

| Problem | What to do |
|---|---|
| `python` is not recognised / opens the Store | Reinstall Python with "Add python.exe to PATH" ticked; switch off the App execution aliases (§1) |
| setup.bat: `pip` fails building a package | Use 64-bit Python **3.12** (all packages have ready-made Windows builds for it). Delete `backend\.venv` and run setup again |
| setup.bat: `npm ci` fails | Node must be 20 or 22. Delete `frontend\node_modules` and run setup again |
| `DLL load failed` for onnxruntime when the server starts | Install the Visual C++ Redistributable x64 (§1) and restart the PC |
| `UnicodeEncodeError` in a command window | Run `set PYTHONUTF8=1` first (the scripts do this themselves) |
| `Address already in use` / port 8000 busy | Another program uses port 8000: close it, or start uvicorn with `--port 8010` and open that port |
| `database is locked` or the vector store "already accessed by another instance" | The server was running while you ran a `python -m app.seed …` or `app.cli` command: stop the server first |
| AI **Test** says HTTP 401 / 403 | Wrong or expired key, or the key has no access to that model. Paste it again and **Save** |
| AI **Test** says HTTP 404 / model not found | The model id is wrong for that service: use **Fetch models** |
| AI **Test** says HTTP 429 | The service's rate limit. Lower **Concurrent generations** to 1 and test again later |
| AI answers time out | Raise **Request timeout** (clinical model: 300–600 s) |
| Scan analysis fails with HTTP 413 / "too large" | Lower **Max image dimension** to 1024 or 768 (vision settings) |
| Embeddings test fails with HTTP 400 | Check the model id; for NVIDIA use the *NVIDIA API · NV-EmbedQA* preset |
| After changing the embedding model, the Assistant finds nothing | *Settings → Embeddings & reranking → Re-index* and wait for it to finish |
| Sign-in says "too many attempts" | Wait 10 minutes, or set `LOGIN_RATE_LIMIT_ATTEMPTS=1000` in `.env` for testing and restart |
| A demo account is locked | `backend\.venv\Scripts\python -m app.cli unlock <e-mail>` (server stopped) |
| Forgot the console password | `backend\.venv\Scripts\python -m app.cli create-platform-admin <new e-mail> "Name"` |
| Everything is slow the first minute | Windows Defender scans new files: wait, or add `C:\medai` to its exclusions on a test PC only |
| Anything else | `backend\.venv\Scripts\python -m app.cli doctor` checks the configuration and lists problems |

---

## 11. Before handing the PC back

1. Remove the API key: *Settings → AI models* → **Remove** next to the key → **Save** (for each role that had one, and
   in *Embeddings & reranking*), or delete the `data` folder.
2. Revoke or rotate the key at the AI provider if it was used on a shared PC.
3. Remove the firewall rule (§6).
