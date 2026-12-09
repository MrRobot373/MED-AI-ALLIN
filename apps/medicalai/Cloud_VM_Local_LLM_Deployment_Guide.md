# Deploy a Free, Self-Hosted LLM on a Cloud Virtual Machine

**Practical deployment runbook — Ubuntu + Docker Compose + Ollama + Qwen + Open WebUI**  
**Prepared:** 23 November 2026  
**Reference:** `LLMOps.md` (user-provided architecture blueprint)  
**Primary example:** Oracle Cloud Infrastructure (OCI) Always Free Ampere A1 VM  
**Scope:** Single-server, CPU-only, private personal/development deployment. No paid LLM inference API required.

> **What you will build:** A remotely hosted, self-managed language model that answers questions in a web interface and via an OpenAI-compatible HTTP API. The model computes **inside your cloud VM**, not on an external paid LLM API. The VM's cost is zero **only if** your resources stay inside the cloud provider's applicable Always Free allowances. Access is secured with SSH tunneling rather than exposing unauthenticated AI endpoints to the internet.
>
> **Important:** This runbook is designed to be executed, but it has **not been executed on your actual VM**. Provider quotas, console labels, package versions, and model support may change. Check the official links in [References](#references) before deployment.

---

## Contents

1. [Overview and prerequisites](#1-overview-and-prerequisites)
2. [Choose a free-tier VM](#2-choose-a-free-tier-vm)
3. [Create the Oracle Cloud VM](#3-create-the-oracle-cloud-vm)
4. [Connect securely with SSH](#4-connect-securely-with-ssh)
5. [Prepare Ubuntu](#5-prepare-ubuntu)
6. [Install Docker and Docker Compose](#6-install-docker-and-docker-compose)
7. [Create the LLM deployment](#7-create-the-llm-deployment)
8. [Download and test a local language model](#8-download-and-test-a-local-language-model)
9. [Use the model from your computer](#9-use-the-model-from-your-computer)
10. [Add document question answering (optional RAG)](#10-add-document-question-answering-optional-rag)
11. [Integrate applications through the API](#11-integrate-applications-through-the-api)
12. [Optional authenticated FastAPI gateway](#12-optional-authenticated-fastapi-gateway)
13. [Operations, updates, backups, and performance](#13-operations-updates-backups-and-performance)
14. [Troubleshooting](#14-troubleshooting)
15. [Security and cost checklist](#15-security-and-cost-checklist)
16. [Acceptance test checklist](#16-acceptance-test-checklist)
17. [How this relates to LLMOps.md](#17-how-this-relates-to-llmopsmd)
18. [References](#references)

---

## 1. Overview and prerequisites

### Target architecture

```text
YOUR LAPTOP / WINDOWS PC
   | Browser: http://localhost:3000
   | API:     http://localhost:11435/v1
   |
   | SSH encrypted tunnel (TCP 22)
   v
CLOUD VM (Ubuntu 24.04 LTS, ARM64)
   |
   +-- Docker Compose
       |
       +-- Open WebUI container
       |     Host bind: 127.0.0.1:3000 -> container:8080
       |     Chat history and users in persistent Docker volume
       |
       +-- Ollama container
             Host bind: 127.0.0.1:11434 -> container:11434
             Qwen model weights in persistent Docker volume
             Open WebUI connects privately to http://ollama:11434
```

**Included in the primary setup:** Ubuntu VM, Docker, Ollama, a Qwen model, Open WebUI, persistent storage, local API, and encrypted SSH forwarding.

**Optional, added only after the basic deployment works:** document retrieval/RAG, a custom FastAPI gateway, monitoring, CI/CD, and public HTTPS behind an authenticated reverse proxy. The original `LLMOps.md` lists these as architectural components; it does not provide complete working implementations for all of them.

### What you need

- A cloud account with a compatible Linux VM. Instructions below use **Oracle Cloud Always Free**.
- Your own computer with an SSH client (Windows PowerShell, macOS Terminal, or Linux shell).
- A stable internet connection for installation and first model download.
- Ability to keep an SSH private key securely on your computer.
- Approximately 50 GB of VM boot storage; start with a small model to conserve CPU and RAM.

### What "free" means

- **Model:** `qwen2.5:1.5b` can run locally without token-based fees from a commercial AI API. Its listed model licence is Apache-2.0; always check the individual model's current licence before redistribution or commercial use.
- **Software:** Ollama, Docker Engine, and other components can be installed without a hosted inference subscription. Review their respective software licences for your use case.
- **Cloud:** Oracle Always Free resources can remain free, but **paid shapes, extra storage, snapshots, networking services, or usage beyond free limits can cost money**. Review costs before creating anything.
- **Speed:** CPU-only free VMs are substantially slower than high-end GPU servers. No tokens/second value is guaranteed here.

---

## 2. Choose a free-tier VM

### Recommended: OCI Ampere A1

As documented on **23 November 2026**, Oracle's current Always Free resource documentation identifies the following for **Always Free-only tenancies**:

| Resource | Setup value | Notes |
|---|---|---|
| Provider | Oracle Cloud Infrastructure | Home region must support A1 capacity |
| Shape | `VM.Standard.A1.Flex` | ARM64 / Ampere A1 |
| CPU | **2 OCPUs** | Total allowance for an Always Free-only tenancy |
| Memory | **12 GB** | Total allowance for an Always Free-only tenancy |
| OS | Ubuntu 24.04 LTS ARM64 | Select an image marked Always Free eligible |
| Boot volume | 50 GB | Counts toward the free block-volume allowance |
| GPU | None | CPU inference only |
| Primary model | `qwen2.5:1.5b` | Start with a small quantized model |

**Correction to your original `LLMOps.md`:** It describes an Oracle A1 allowance of 4 OCPUs / 24 GB RAM. Oracle's current [Always Free resources page](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm) now lists **2 OCPUs / 12 GB RAM for Always Free-only tenancies**. Some older or differently scoped Oracle material still quotes 4/24 or other allocations. **Do not assume the higher allowance applies to your account.** Inspect the Console's Always Free eligibility and estimated pricing before proceeding.

Oracle also documents **1,500 OCPU-hours** and **9,000 GB-hours** per month for A1 at the cited allowance. Idle Always Free instances may be reclaimed, and A1 capacity is not guaranteed in every home region. The provider can modify its free-tier offer.

If you instead have an existing Ubuntu VM with sufficient resources, skip Section 3 and adapt the SSH username, IP address, architecture and cloud firewall to that provider.

---

## 3. Create the Oracle Cloud VM

1. Open <https://www.oracle.com/cloud/free/> and create/sign in to an OCI account.
2. Complete any identity/payment-card verification required by Oracle. Verification does **not** itself authorize paid resource use, but you must still review all charges and upgrades.
3. Choose a **home region**. Oracle requires Always Free compute instances in the tenancy's home region. Availability varies by region.
4. In OCI Console, go to **Compute → Instances → Create instance** (console wording may vary).
5. Set instance name: `llm-server`.
6. Select a compatible **Ubuntu 24.04 LTS ARM64** image marked **Always Free Eligible**.
7. Choose `VM.Standard.A1.Flex`, **2 OCPUs / 12 GB RAM**, *if* the console confirms these are within your Always Free allowance. Otherwise adjust to the actual free allowance shown for your account.
8. Use the default or approximately **50 GB boot volume**, again checking free eligibility.
9. Create/use a VCN and **public subnet** with outbound internet access and assign a **public IPv4 address**. A public subnet normally needs an Internet Gateway and route `0.0.0.0/0` to that gateway; use the wizard-generated network if available.
10. Under SSH authentication, generate a new key pair and **download the private key** to your computer. The private key is required to log in. Never share it or add it to Git.
11. Review the final estimated price: verify the instance, volume, network, and any other selected resources remain within the available **Always Free** allowances. Do not create a paid load balancer, NAT gateway, or extra chargeable service for this guide.
12. Create the instance and wait for **Running**. Copy its **public IPv4 address**.

### Firewall / network rule

Allow **SSH TCP port 22** inbound from your own current public IP address (ideally a `/32` rule), in the instance's Network Security Group (NSG) or subnet security list. Ensure outgoing HTTPS traffic is permitted for downloads.

**Do NOT add public inbound rules for these ports:**

| Port | Function | Public inbound rule? |
|---|---|---|
| `22/tcp` | SSH | **Yes, ideally only from your IP** |
| `3000/tcp` | Open WebUI | **No** |
| `11434/tcp` | Ollama HTTP API | **No** |
| `8000/tcp` | Optional FastAPI | **No** |

This guide binds the AI ports to the VM's **loopback interface** and uses SSH forwarding from your computer.

### If instance creation fails

- **Out of host capacity:** Try another availability domain **in the same home region**, or retry later. Do not silently switch to a paid shape.
- **No free A1 shape:** Check whether the region/account has any A1 entitlement and remaining quota.
- **Unexpected estimate:** Stop and inspect the selected shape, storage, location and networking resources.

---

## 4. Connect securely with SSH

Replace the placeholders below:

- `YOUR_VM_PUBLIC_IP`: the public IPv4 address copied from the OCI Console.
- `C:\path\to\oracle-llm.key`: the actual location of the downloaded SSH **private** key on your Windows computer.

### Windows PowerShell (run on your own computer)

```powershell
ssh -i "C:\path\to\oracle-llm.key" ubuntu@YOUR_VM_PUBLIC_IP
```

### macOS/Linux (run on your own computer)

```bash
chmod 600 ~/Downloads/oracle-llm.key
ssh -i ~/Downloads/oracle-llm.key ubuntu@YOUR_VM_PUBLIC_IP
```

The default Oracle Ubuntu image username is typically **`ubuntu`**. If your provider/image uses another username, use the one shown in its documentation.

A successful login gives you a prompt **inside the Ubuntu VM**. All Linux commands in Sections 5–8 are run **inside the VM**, not in Windows PowerShell.

> On Windows, if SSH rejects a private key for permissive file permissions, restrict the private key's ACL to your own user account. Do not make the key world-readable.

---

## 5. Prepare Ubuntu

Run **inside the Ubuntu VM**:

```bash
sudo apt-get update
sudo apt-get upgrade -y
sudo apt-get install -y ca-certificates curl gnupg openssl python3
```

Verify architecture, CPU, memory and disk:

```bash
cat /etc/os-release
uname -m
nproc
free -h
df -h /
```

**Expected:** `aarch64` for Oracle A1 ARM64, approximately 12 GB provisioned RAM (the operating system shows somewhat less usable memory), and sufficient free disk space.

A reboot after kernel updates may be appropriate:

```bash
sudo reboot
```

If you reboot, reconnect using the SSH command from Section 4 before continuing.

---

## 6. Install Docker and Docker Compose

Use Docker's **official Ubuntu apt repository**, which supports ARM64. Execute on the VM:

```bash
sudo apt-get update
sudo apt-get install -y ca-certificates curl
sudo install -m 0755 -d /etc/apt/keyrings
sudo curl -fsSL https://download.docker.com/linux/ubuntu/gpg \
  -o /etc/apt/keyrings/docker.asc
sudo chmod a+r /etc/apt/keyrings/docker.asc

sudo tee /etc/apt/sources.list.d/docker.sources > /dev/null <<EOF
Types: deb
URIs: https://download.docker.com/linux/ubuntu
Suites: $(. /etc/os-release && echo "${UBUNTU_CODENAME:-$VERSION_CODENAME}")
Components: stable
Architectures: $(dpkg --print-architecture)
Signed-By: /etc/apt/keyrings/docker.asc
EOF

sudo apt-get update
sudo apt-get install -y docker-ce docker-ce-cli containerd.io \
  docker-buildx-plugin docker-compose-plugin
sudo systemctl enable --now docker
```

Verify the install:

```bash
sudo docker version
sudo docker compose version
sudo docker run --rm hello-world
```

**Expected:** Docker version, Compose version, and a successful hello-world message. Continue using `sudo docker ...` so you do not need to add your account to the privileged Docker group.

---

## 7. Create the LLM deployment

We use **two containers** on a private Docker network: one for model inference and one for the browser interface. This avoids the fragility of manually mixing a system Ollama installation with a separate Docker container.

### 7.1 Create a project directory

```bash
mkdir -p ~/llm-cloud
cd ~/llm-cloud
```

### 7.2 Generate a persistent WebUI signing secret

```bash
umask 077
printf 'WEBUI_SECRET_KEY=%s\n' "$(openssl rand -hex 32)" > .env
chmod 600 .env
```

Do **not** upload `.env` to GitHub, paste it into public logs, or change the secret casually after users are created.

### 7.3 Create the Docker Compose file

Copy the **entire** block below into the VM terminal:

```bash
cat > compose.yaml <<'YAML'
services:
  ollama:
    image: ollama/ollama:latest
    restart: unless-stopped
    environment:
      OLLAMA_NUM_PARALLEL: "1"
      OLLAMA_MAX_LOADED_MODELS: "1"
    ports:
      - "127.0.0.1:11434:11434"
    volumes:
      - ollama_data:/root/.ollama

  open-webui:
    image: ghcr.io/open-webui/open-webui:main
    restart: unless-stopped
    depends_on:
      - ollama
    environment:
      OLLAMA_BASE_URL: http://ollama:11434
      WEBUI_SECRET_KEY: ${WEBUI_SECRET_KEY}
    ports:
      - "127.0.0.1:3000:8080"
    volumes:
      - webui_data:/app/backend/data

volumes:
  ollama_data:
    name: llm_cloud_ollama
  webui_data:
    name: llm_cloud_webui
YAML
```

**Why these settings matter:**

- `127.0.0.1:...` makes the published ports reachable **on the VM itself**, not directly over the public network.
- `OLLAMA_BASE_URL=http://ollama:11434` uses Docker's private service-name networking.
- The two named volumes preserve model downloads and Open WebUI accounts/chat history across container restarts and image updates.
- The default Open WebUI `main` image is used rather than `slim` because the standard image includes dependencies for optional local document processing and embeddings. It consumes more disk and memory than a chat-only `slim` image.
- The images have **floating tags** for an accessible first deployment; pin tested version tags/digests before treating this as a controlled production system.

### 7.4 Start the services

```bash
cd ~/llm-cloud
sudo docker compose config --quiet
sudo docker compose up -d
sudo docker compose ps
```

**Expected:** `ollama` and `open-webui` show a running state. The first image download can take time, depending on VM network speed.

Inspect logs if needed:

```bash
sudo docker compose logs --tail=100 ollama
sudo docker compose logs --tail=100 open-webui
```

### 7.5 Check HTTP endpoints inside the VM

```bash
curl -fsS http://127.0.0.1:11434/api/tags
curl -I http://127.0.0.1:3000/
```

**Expected:** Ollama returns JSON (initially perhaps an empty model list), and Open WebUI returns HTTP headers. For the WebUI, an HTTP redirect or another non-error response may be normal.

Verify private port binding:

```bash
sudo ss -ltnp | grep -E ':(3000|11434)\b'
```

The host-side listeners should be on `127.0.0.1`, **not** `0.0.0.0` or an external address.

---

## 8. Download and test a local language model

### 8.1 Download Qwen 2.5 1.5B

Inside the VM:

```bash
cd ~/llm-cloud
sudo docker compose exec ollama ollama pull qwen2.5:1.5b
```

This tag is listed by Ollama as approximately **986 MB** for the quantized model download. Actual runtime memory will be higher and depends on context and workload.

Verify the model is installed:

```bash
sudo docker compose exec ollama ollama list
```

### 8.2 Test interactively

```bash
sudo docker compose exec ollama ollama run qwen2.5:1.5b
```

At the model prompt, type:

```text
Explain in three sentences what a cloud virtual machine is.
```

Exit the interactive chat using `/bye`.

### 8.3 Test Ollama's OpenAI-compatible endpoint

```bash
curl -sS http://127.0.0.1:11434/v1/chat/completions \
  -H 'Content-Type: application/json' \
  -d '{
    "model": "qwen2.5:1.5b",
    "messages": [
      {"role": "user", "content": "Reply with only: LLM deployment successful"}
    ],
    "stream": false
  }' | python3 -m json.tool
```

**Expected:** JSON containing `choices[0].message.content` with an LLM response. The exact wording is nondeterministic.

### 8.4 Optional: try a larger model only after the first works

```bash
sudo docker compose exec ollama ollama pull qwen2.5:3b
sudo docker compose exec ollama ollama run qwen2.5:3b
```

The Qwen 2.5 3B tag is approximately **1.9 GB** for the model download and may deliver better answers but is heavier/slower on a 2-OCPU VM. **Licence note:** Qwen's 3B model is listed under a different Qwen licence rather than the Apache-2.0 licence listed for the 1.5B tag. Check intended-use terms independently.

---

## 9. Use the model from your computer

There is **no need to open public HTTP ports**. Keep the VM running and create one SSH tunnel from your computer.

### 9.1 Windows PowerShell — new terminal on your own computer

```powershell
ssh -i "C:\path\to\oracle-llm.key" `
  -N `
  -L 3000:127.0.0.1:3000 `
  -L 11435:127.0.0.1:11434 `
  ubuntu@YOUR_VM_PUBLIC_IP
```

Keep the PowerShell window open while using the website/API. `-N` means SSH creates the tunnels without opening a remote interactive shell.

### 9.2 macOS/Linux — on your own computer

```bash
ssh -i ~/Downloads/oracle-llm.key -N \
  -L 3000:127.0.0.1:3000 \
  -L 11435:127.0.0.1:11434 \
  ubuntu@YOUR_VM_PUBLIC_IP
```

### 9.3 Open the browser interface

On your **computer**, navigate to:

- **Chat website:** <http://localhost:3000>
- **Local API base URL:** `http://localhost:11435/v1`

Create the initial Open WebUI administrator account, choose `qwen2.5:1.5b`, and enter a test question. Use a strong admin password. **The initial admin page is only intended to be reached through your SSH tunnel.**

### 9.4 Test the API from your computer

Open a **second** PowerShell terminal while keeping the SSH tunnel active:

```powershell
$body = @{
    model = 'qwen2.5:1.5b'
    stream = $false
    messages = @(
        @{ role = 'user'; content = 'Name three benefits of a local LLM.' }
    )
} | ConvertTo-Json -Depth 5

Invoke-RestMethod `
  -Uri 'http://localhost:11435/v1/chat/completions' `
  -Method Post `
  -ContentType 'application/json' `
  -Body $body
```

The response comes from the LLM hosted on your **cloud VM**, even though the URL is `localhost` on your PC. The SSH tunnel securely forwards the request.

**Port conflict:** If your computer already uses local port `3000` or `11435`, choose another **left-hand** number in the `-L` argument, then use that new local number in your browser/API client.

---

## 10. Add document question answering (optional RAG)

Your `LLMOps.md` proposes: document ingestion → chunking → embeddings → vector search → retrieved-context injection → Ollama completion. There are two implementation options.

### Option A — easiest: Open WebUI built-in document retrieval

Open WebUI already provides document/knowledge-base features; this is the simplest starting point, without building the custom ChromaDB application described in the blueprint.

1. Verify ordinary chat works in Open WebUI first.
2. In the VM, download an embedding model:

   ```bash
   cd ~/llm-cloud
   sudo docker compose exec ollama ollama pull nomic-embed-text
   ```

3. In Open WebUI, as admin, open its **Documents / RAG settings** (labels vary by release). Configure the embedding engine to **Ollama** and model to **`nomic-embed-text`**. Save/apply the setting. You may need to re-index previously uploaded files if you change the embedding model.
4. Create a knowledge base in **Workspace → Knowledge**, or upload a small text/Markdown document directly into a chat.
5. Ask a question whose answer is explicitly present in the document. Confirm the answer actually reflects the uploaded content.
6. Start with small documents. Long context, extensive PDF parsing and local embeddings can exhaust a CPU-only free VM.

Official instructions: <https://docs.openwebui.com/features/chat-conversations/rag/> and <https://docs.openwebui.com/features/workspace/knowledge/>.

### Option B — separate custom RAG microservice (future extension)

Your source blueprint specifically calls for:

- Loaders for Markdown, PDFs, and text.
- ~512-token text chunks with ~64-token overlap (design targets from the source document, not a hard universal optimum).
- Local embeddings (`nomic-embed-text` via Ollama or `all-MiniLM-L6-v2`).
- ChromaDB persistent vector database.
- Top-k semantic retrieval and optional reranking.
- Prompt assembly that injects retrieved passages before model inference.

**Not included as an operational service in this deployment:** a custom ChromaDB ingestion/retrieval API. The source `LLMOps.md` provides an architecture and suggested files, **not executable code** for these components. Do not describe the custom RAG system as deployed merely because the Ollama/Open WebUI stack is running.

---

## 11. Integrate applications through the API

For a single user, the built-in Ollama OpenAI-compatible API is sufficient. The app connects over the SSH tunnel to `http://localhost:11435/v1`. No external paid API key is used.

### Example Python client (run on your PC after creating the tunnel)

Install the Python SDK on your computer:

```bash
python -m pip install openai
```

Create `test_client.py`:

```python
from openai import OpenAI

client = OpenAI(
    base_url="http://127.0.0.1:11435/v1",
    api_key="ollama",  # Placeholder for SDK compatibility; not a real credential.
    timeout=180.0,
)

response = client.chat.completions.create(
    model="qwen2.5:1.5b",
    messages=[
        {"role": "system", "content": "Give concise, factual answers."},
        {"role": "user", "content": "What is Docker Compose?"},
    ],
)

print(response.choices[0].message.content)
```

Run:

```bash
python test_client.py
```

**Security distinction:** The placeholder `api_key="ollama"` is **not an authentication control**. The local Ollama API has no built-in user authentication. The SSH connection is the security boundary. Never forward its port publicly for unrestricted clients.

---

## 12. Optional authenticated FastAPI gateway

**Skip this section for ordinary chat/API usage.** Ollama already exposes the required OpenAI-compatible endpoint. Add a gateway only if you need a separate integration surface, custom request checks or future application logic.

This example implements a **minimal authenticated, non-streaming** `/v1/chat/completions` pass-through with a health endpoint. It is **not** a complete production gateway: streaming, request limits, rate limiting, abuse handling, and advanced telemetry are deliberately not claimed.

Run the following **on the VM** from `~/llm-cloud`.

### 12.1 Create an API key

```bash
cd ~/llm-cloud
printf 'GATEWAY_API_KEY=%s\n' "$(openssl rand -hex 32)" >> .env
chmod 600 .env
```

### 12.2 Write the gateway implementation

```bash
mkdir -p api

cat > api/requirements.txt <<'EOF'
fastapi
uvicorn
httpx
EOF

cat > api/app.py <<'PY'
import os
import secrets

import httpx
from fastapi import FastAPI, Header, HTTPException
from fastapi.responses import Response

app = FastAPI(title="Private LLM Gateway")
API_KEY = os.environ["GATEWAY_API_KEY"]
OLLAMA_URL = "http://ollama:11434/v1/chat/completions"

@app.get("/health")
async def health():
    return {"status": "ok"}

@app.post("/v1/chat/completions")
async def chat_completions(
    payload: dict,
    authorization: str | None = Header(default=None),
):
    if not secrets.compare_digest(authorization or "", f"Bearer {API_KEY}"):
        raise HTTPException(status_code=401, detail="Unauthorized")

    if payload.get("stream", False):
        raise HTTPException(status_code=400, detail="Streaming is not implemented")

    try:
        async with httpx.AsyncClient(timeout=180.0) as client:
            upstream = await client.post(OLLAMA_URL, json=payload)
    except httpx.RequestError as exc:
        raise HTTPException(status_code=502, detail="Inference server unavailable") from exc

    return Response(
        content=upstream.content,
        status_code=upstream.status_code,
        media_type="application/json",
    )
PY

cat > api/Dockerfile <<'EOF'
FROM python:3.11-slim
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY app.py .
CMD ["uvicorn", "app:app", "--host", "0.0.0.0", "--port", "8000"]
EOF
```

### 12.3 Add a Compose overlay

```bash
cat > compose.gateway.yaml <<'YAML'
services:
  gateway:
    build: ./api
    restart: unless-stopped
    environment:
      GATEWAY_API_KEY: ${GATEWAY_API_KEY}
    ports:
      - "127.0.0.1:8000:8000"
YAML
```

Start the gateway **alongside** the existing stack:

```bash
sudo docker compose -f compose.yaml -f compose.gateway.yaml up -d --build
curl -fsS http://127.0.0.1:8000/health
```

To access this gateway from your computer, add `-L 8000:127.0.0.1:8000` to your SSH forwarding command and use `http://localhost:8000/v1/chat/completions` with the `Authorization: Bearer <GATEWAY_API_KEY>` header. Retrieve the API key from the VM's protected `.env` file; do not expose it publicly.

For production-grade use, pin dependency versions, add tests, protect secrets, apply request size and concurrency limits, and consider a proxy with proper authentication, TLS and monitoring.

**From this point onward:** if you activated the gateway, use `sudo docker compose -f compose.yaml -f compose.gateway.yaml ...` for commands intended to manage **all three** services. Ordinary two-service commands can still be used when you specifically mean only Ollama and Open WebUI.

---

## 13. Operations, updates, backups, and performance

All commands in this section run **inside the VM** unless otherwise indicated. The base examples manage the two-service installation.

### Service health

```bash
cd ~/llm-cloud
sudo docker compose ps
sudo docker compose logs --tail=100 ollama
sudo docker compose logs --tail=100 open-webui
sudo docker stats --no-stream
free -h
df -h /
```

### Restart / stop / start

```bash
sudo docker compose restart
sudo docker compose stop
sudo docker compose start
```

### Reboot persistence

Both containers use `restart: unless-stopped`; Docker starts at boot through `systemctl enable docker`. Check after a VM reboot:

```bash
sudo docker compose ps
```

### List, remove, or change models

```bash
sudo docker compose exec ollama ollama list
sudo docker compose exec ollama ollama pull qwen2.5:1.5b
# Only run the following if you actually want to delete this model:
# sudo docker compose exec ollama ollama rm qwen2.5:1.5b
```

### Update carefully

```bash
cd ~/llm-cloud
sudo docker compose pull
sudo docker compose up -d
sudo docker compose ps
```

The `:latest` and `:main` image tags can change over time. **Back up Open WebUI data first** and pin release versions in a stable deployment. Read release notes before upgrading, especially when databases or application settings may migrate.

### Back up Open WebUI data (chat accounts, conversations, settings)

```bash
cd ~/llm-cloud
mkdir -p backups
sudo docker compose stop open-webui
sudo docker run --rm \
  -v llm_cloud_webui:/data:ro \
  -v "$PWD/backups:/backup" \
  alpine sh -c 'cd /data && tar -czf /backup/webui-backup.tar.gz .'
sudo docker compose start open-webui
ls -lh backups/
```

This is a **local backup on the same VM**. To protect against VM reclamation, failure or accidental deletion, securely copy the backup to storage **outside** the VM and consider its cloud transfer/storage costs. Protect backup files: they can contain sensitive user information. The Ollama volume stores downloaded model assets; models can generally be re-downloaded if needed.

### Never delete volumes accidentally

```bash
# Normal stop/removal of containers while preserving data:
sudo docker compose down

# DANGEROUS: the following also deletes stored model/UI data. Do not run casually.
# sudo docker compose down -v
```

### Check throughput / token generation timing

Ollama's **native** `/api/generate` endpoint can include request timing statistics. Run:

```bash
curl -sS http://127.0.0.1:11434/api/generate \
  -H 'Content-Type: application/json' \
  -d '{
    "model": "qwen2.5:1.5b",
    "prompt": "Give five facts about Linux.",
    "stream": false
  }' | python3 -m json.tool
```

Where the response includes `eval_count` and `eval_duration`, calculate approximate decoding throughput as:

```text
tokens_per_second = eval_count / (eval_duration_nanoseconds / 1,000,000,000)
```

This is **observed throughput for that request**, not an assumed 15–25 tokens/s guarantee from the original LLMOps blueprint. A CPU-only 2-OCPU VM may be slower and is sensitive to prompt size, load and model selection.

### Keep memory usage manageable

- Start with a single small model (`qwen2.5:1.5b`).
- Keep only one concurrent model/request during early testing (`OLLAMA_NUM_PARALLEL=1`, `OLLAMA_MAX_LOADED_MODELS=1` in `compose.yaml`).
- Avoid very long conversation contexts or large simultaneous document ingestion jobs.
- Monitor `free -h`, `docker stats`, swap pressure and kernel OOM messages.
- If the VM is memory-constrained, a chat-only Open WebUI `slim` build may reduce memory/disk usage, but **it omits several built-in document/RAG processing dependencies**; follow the official `slim` limitations before changing it.

### Monitoring and CI/CD roadmap (from your source document)

Your source also proposes **Prometheus, Grafana and GitHub Actions**. These are **not enabled by the base Compose file**. To add them, implement metrics exporters, appropriate scrape targets, Grafana provisioning, authenticated access, CI tests and deployment secrets. Do not assume Ollama automatically provides a Prometheus `/metrics` endpoint at the paths proposed for other servers.

---

## 14. Troubleshooting

| Problem | Likely cause | Diagnostic / next action |
|---|---|---|
| SSH `Connection timed out` | VM not reachable, port 22 blocked, wrong IP/VCN route | Confirm Running, public IP, Internet Gateway/route and ingress rule TCP 22 from your source IP |
| SSH `Permission denied (publickey)` | Wrong username/key or key permissions | Use `ubuntu` for the Ubuntu image; confirm downloaded *private* key and secure permissions |
| `docker: command not found` | Docker not installed | Repeat Section 6; check `sudo docker version` |
| `docker compose` unavailable | Compose plugin missing | Check `docker-compose-plugin` package installation |
| Compose service repeatedly restarts | Bad config, resource failure or image issue | `sudo docker compose ps` and `sudo docker compose logs --tail=200` |
| `ollama list` is empty | No model downloaded to the active Ollama instance | `sudo docker compose exec ollama ollama pull qwen2.5:1.5b` |
| Model download fails | Insufficient free disk, DNS, internet or registry issue | `df -h`, `curl -I https://ollama.com`, retry after fixing network |
| Open WebUI shows no models | Ollama not running or not reachable via container network | Inspect `open-webui` logs; verify `OLLAMA_BASE_URL=http://ollama:11434` |
| WebUI does not load in browser | SSH tunnel closed, browser port mismatch or WebUI not ready | Keep tunnel window open; on VM run `curl -I http://127.0.0.1:3000/` |
| `localhost:3000` already in use on your PC | Another process uses local port | Change SSH's **left-side** port mapping to `3001` and use `http://localhost:3001` |
| API says model not found | Misspelled model tag or model not pulled | `sudo docker compose exec ollama ollama list` |
| Very slow output | CPU-only execution; bigger model/context; competing VM workloads | Try 1.5B, shorten prompts, check `sudo docker stats --no-stream` |
| Process killed or VM hangs | Out-of-memory | Inspect `free -h`, `sudo journalctl -k --no-pager | tail -60` and model/context size |
| `out of host capacity` in OCI | No A1 VM inventory in the chosen availability domain | Try another domain in your **home region** or retry later; do not switch to paid resources without checking charges |
| API works locally but not from the internet | **Expected security behavior** | Use the SSH tunnel; do **not** expose an unauthenticated Ollama port to fix this |

Useful diagnostics:

```bash
cd ~/llm-cloud
sudo docker compose ps
sudo docker compose logs --tail=100
curl -sS http://127.0.0.1:11434/api/tags
sudo ss -ltnp | grep -E ':(22|3000|11434)\b'
free -h
df -h /
```

---

## 15. Security and cost checklist

Before considering the installation complete:

- [ ] The VM shape and its RAM/CPU are explicitly **Always Free eligible** for **your** account.
- [ ] The instance is located in the tenancy's home region.
- [ ] The boot volume, backup usage, networking and other cloud services are within eligible free allowances.
- [ ] SSH private key is stored securely **only on trusted machines**.
- [ ] Inbound TCP 22 is limited to a known source IP when feasible.
- [ ] **No public ingress** rules allow TCP 3000, 11434 or 8000.
- [ ] The Compose file uses host bindings `127.0.0.1:3000:8080` and `127.0.0.1:11434:11434`.
- [ ] Open WebUI has a strong administrator password.
- [ ] `.env`, SSH private keys and API credentials are not in Git or publicly readable logs.
- [ ] The server's operating system and containers are periodically updated after backup and review.
- [ ] You understand that cloud administrators/provider services may still have access to underlying storage/metadata according to provider terms; local inference does **not** mean the documents never leave your cloud account.
- [ ] You understand that a free VM is not a service-level-availability guarantee. Keep important data backed up elsewhere.

**Never publish the unauthenticated Ollama API directly on `0.0.0.0:11434` without a properly designed and audited access-control layer.** For internet-facing multi-user use, design HTTPS, authentication, authorization, rate limits, abuse controls, logging and operational maintenance separately.

---

## 16. Acceptance test checklist

Complete these tests **in order**:

1. [ ] Cloud Console shows `llm-server` is running and its selected resources are free-tier eligible.
2. [ ] SSH from your computer successfully logs into the Ubuntu VM.
3. [ ] `uname -m`, `free -h`, `df -h` show expected VM architecture/resources.
4. [ ] `sudo docker version` and `sudo docker compose version` succeed.
5. [ ] `sudo docker compose ps` shows both `ollama` and `open-webui` running.
6. [ ] Ollama's `/api/tags` HTTP request succeeds from inside the VM.
7. [ ] `ollama list` shows `qwen2.5:1.5b`.
8. [ ] A CLI prompt to the model produces a response.
9. [ ] A request to `/v1/chat/completions` returns JSON and answer text.
10. [ ] SSH port forwarding from your computer stays connected.
11. [ ] `http://localhost:3000` opens Open WebUI on your computer.
12. [ ] Open WebUI lists the selected Qwen model and generates a response.
13. [ ] `http://localhost:11435/v1/chat/completions` works from your computer via the tunnel.
14. [ ] No cloud firewall rules expose the model/UI HTTP ports publicly.
15. [ ] You have a verified backup method for your persistent data.

**Pass condition:** The cloud-hosted model answers in both Open WebUI and API while the inference/API remain private and the selected cloud resources remain eligible for zero cloud charges.

---

## 17. How this relates to `LLMOps.md`

The **uploaded source** outlines the following areas. This guide implements or scopes them as follows:

| Original `LLMOps.md` element | Status in this guide |
|---|---|
| Free-tier ARM/CPU VM | **Implemented as an OCI creation walkthrough**; current 2-OCPU/12-GB guidance replaces outdated 4/24 assumption |
| Quantized LLM served by Ollama | **Implemented** using Ollama Docker container and Qwen 2.5 1.5B |
| OpenAI-compatible chat API | **Implemented** using Ollama's built-in API; FastAPI not required |
| Browser/app client | **Implemented** using Open WebUI |
| RAG embedding/vector search | **Optional:** Open WebUI knowledge features; custom ChromaDB microservice still needs development |
| FastAPI reverse/API gateway | **Optional:** a minimal authenticated, non-streaming reference gateway is provided |
| Prometheus / Grafana | **Future enhancement**; monitoring targets, dashboards and configs must be implemented/tested |
| GitHub Actions CI/CD | **Future enhancement**; requires project repository, tests, image/version strategy and SSH secrets |
| vLLM CPU or GPT4All alternatives | **Not installed:** the source lists them, but the simplest verified baseline is Ollama; adding them is a separate task |

The original source is a **project architecture proposal**, not a complete runnable repository. This deployment guide therefore focuses on a single, operational baseline first, clearly labeling the optional extensions.

---

## References

**User-supplied source**

- `LLMOps.md` — *LLMOps on a Free-Tier VM: End-to-End CPU Inference Stack* (provided by the user; original architectural intentions and component list).

**Official documentation verified 23 November 2026**

1. Oracle Cloud Always Free resource allowances and reclamation: <https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm>
2. Oracle Free Tier and post-trial behavior: <https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier.htm>
3. Oracle launch-first-Linux-instance walkthrough: <https://docs.oracle.com/en-us/iaas/Content/Compute/tutorials/first-linux-instance/overview.htm>
4. Oracle VCN network security practices: <https://docs.oracle.com/en-us/iaas/Content/Security/Reference/configuration_tasks.htm>
5. Docker Engine installation for Ubuntu (including ARM64): <https://docs.docker.com/engine/install/ubuntu/>
6. Ollama Docker deployment: <https://docs.ollama.com/docker>
7. Ollama Linux installation (alternative to the Docker strategy): <https://docs.ollama.com/linux>
8. Ollama OpenAI API compatibility: <https://docs.ollama.com/api/openai-compatibility>
9. Qwen2.5 model sizes and licence distinctions: <https://ollama.com/library/qwen2.5>
10. Open WebUI Docker quick start, supported architectures, and image variants: <https://docs.openwebui.com/getting-started/quick-start/>
11. Open WebUI connection troubleshooting and security: <https://docs.openwebui.com/troubleshooting/connection-error/>
12. Open WebUI document RAG: <https://docs.openwebui.com/features/chat-conversations/rag/>
13. Open WebUI knowledge bases: <https://docs.openwebui.com/features/workspace/knowledge/>

---

**End of runbook.** Start at Section 3, complete the acceptance tests in Section 16, and add optional features only after the basic private deployment works.
