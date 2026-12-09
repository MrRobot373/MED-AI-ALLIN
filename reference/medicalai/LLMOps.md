# 🚀 LLMOps on a Free-Tier VM: End-to-End CPU Inference Stack

[![Docker](https://img.shields.io/badge/Docker-Containerized-2496ED?logo=docker&logoColor=white)](https://www.docker.com/)
[![Ollama](https://img.shields.io/badge/Ollama-CPU%20Inference-black?logo=ollama&logoColor=white)](https://ollama.ai/)
[![FastAPI](https://img.shields.io/badge/FastAPI-OpenAI%20Compatible-009688?logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com/)
[![ChromaDB](https://img.shields.io/badge/ChromaDB-Vector%20Store-FC60A8)](https://www.trychroma.com/)
[![Prometheus](https://img.shields.io/badge/Prometheus-Metrics-E6522C?logo=prometheus&logoColor=white)](https://prometheus.io/)
[![Grafana](https://img.shields.io/badge/Grafana-Monitoring-F46800?logo=grafana&logoColor=white)](https://grafana.com/)
[![CI/CD](https://img.shields.io/badge/GitHub_Actions-Automated_CI%2FCD-2088FF?logo=github-actions&logoColor=white)](https://github.com/features/actions)

> **Portfolio Showcase Project**: Demonstrating how to design, deploy, and operate a production-ready, resource-efficient Large Language Model (LLM) stack on zero-cost, CPU-only cloud instances (e.g., Oracle Cloud Always Free, GCP e2, or AWS Free Tier) without relying on expensive enterprise cloud GPUs.

---

## 📋 Table of Contents

- [Overview](#-overview)
- [System Architecture](#-system-architecture)
- [Core Components](#-core-components)
- [Model Serving Layer](#-model-serving-layer)
  - [1. Ollama (GGUF Quantization)](#1-ollama-gguf-quantization)
  - [2. vLLM (CPU Execution Mode)](#2-vllm-cpu-execution-mode)
  - [3. GPT4All (Headless CPU Inference)](#3-gpt4all-headless-cpu-inference)
- [RAG Pipeline Architecture](#-rag-pipeline-architecture)
- [Monitoring & Observability](#-monitoring--observability)
- [CI/CD Pipeline](#-cicd-pipeline)
- [Project Directory Structure](#-project-directory-structure)
- [Key Engineering Competencies Demonstrated](#-key-engineering-competencies-demonstrated)
- [Portfolio Integration Guide](#-portfolio-integration-guide)

---

## 💡 Overview

Deploying generative AI workloads typically requires dedicated GPU infrastructure costing hundreds of dollars per month. This project proves that with modern **4-bit quantization (GGUF/AWQ)** and **CPU-optimized inference runtimes**, developers can host responsive, reliable LLM microservices with integrated RAG and full telemetry on **100% free-tier VM resources**.

### Key Objectives
* **Zero Infrastructure Cost**: Designed for free cloud tiers (e.g., Oracle Cloud ARM 4 vCPU / 24GB RAM or standard 2 vCPU / 4GB RAM VMs).
* **Enterprise Architecture**: Complete decoupling of Model Serving, API Gateway, Vector Database, and Observability.
* **Production Observability**: Real-time tracking of token throughput, inference latency (TTFT), memory saturation, and request volume.
* **Automated Delivery**: End-to-end GitHub Actions workflow validating endpoints, building containers, and deploying via SSH.

---

## 🏛 System Architecture

```text
                     +---------------------------------------+
                     |         Client Applications           |
                     | (Web UI, Mobile, External Services)   |
                     +-------------------+-------------------+
                                         |
                                         | HTTPS / REST
                                         v
                     +-------------------+-------------------+
                     |      Reverse Proxy / API Gateway      |
                     |   (FastAPI / Nginx / Rate Limiter)    |
                     +---------+-------------------+---------+
                               |                   |
            +------------------+                   +------------------+
            | (Chat / Completions)                                    | (Semantic Search)
            v                                                         v
+-----------+-----------+                                 +-----------+-----------+
|  Model Serving Layer  |                                 |     RAG Pipeline      |
|  - Ollama (GGUF)      | <------- Context Injection -----+  - ChromaDB / SQLite  |
|  - vLLM (CPU Mode)    |                                 |  - nomic-embed-text   |
|  - GPT4All Engine     |                                 |  - Chunking & Rerank  |
+-----------+-----------+                                 +-----------------------+
            |
            | Metrics Scraping (/metrics)
            v
+-----------+-----------+          +-------------------+
|      Prometheus       +--------> | Grafana Dashboard |
|  (Time-Series Engine) |          | (Visual Telemetry)|
+-----------------------+          +-------------------+
```

---

## 🧩 Core Components

| Component | Technology | Role & Purpose | Free-Tier Footprint |
| :--- | :--- | :--- | :--- |
| **Model Serving** | **Ollama / vLLM / GPT4All** | Executes quantized 4-bit/8-bit models (Qwen 2.5 1.5B/3B, Llama 3.2 1B/3B) | 1.2 GB – 2.8 GB RAM |
| **API Gateway** | **FastAPI** | OpenAI-compatible `/v1/chat/completions` REST interface with token streaming | ~80 MB RAM |
| **Vector Store** | **ChromaDB / SQLite** | Local persistent embeddings storage for Retrieval-Augmented Generation | ~150 MB RAM |
| **Telemetry** | **Prometheus** | Pulls scrapers for latency, memory, CPU load, and token generation rates | ~100 MB RAM |
| **Dashboards** | **Grafana** | Visual real-time dashboards for latency, throughput, and error rates | ~120 MB RAM |
| **Automation** | **GitHub Actions** | Automated linting, endpoint regression testing, Docker builds, and CD deploy | Serverless (GitHub-hosted) |

---

## ⚙️ Model Serving Layer

### 1. Ollama (GGUF Quantization)
Ollama provides out-of-the-box CPU optimization, memory-mapped model weights, and automatic thread scheduling.

```bash
# Pull a lightweight, state-of-the-art model optimized for CPU inference
ollama pull qwen2.5:1.5b

# Verify and execute interactive run
ollama run qwen2.5:1.5b "Explain LLMOps in two sentences."

# Standard OpenAI-compatible API endpoint exposed automatically
# Base URL: http://localhost:11434/v1/
curl http://localhost:11434/v1/chat/completions \
  -H "Content-Type: application/json" \
  -d '{
    "model": "qwen2.5:1.5b",
    "messages": [{"role": "user", "content": "Hello LLM!"}]
  }'
```

### 2. vLLM (CPU Execution Mode)
For production-grade high-throughput environments supporting PagedAttention on x86/ARM CPUs:

```bash
# Build the CPU-optimized Docker image
docker build -f Dockerfile.cpu -t vllm-cpu .

# Spin up high-performance OpenAI-compatible serving container
docker run -d \
  --name vllm-cpu-service \
  -p 8000:8000 \
  --ipc=host \
  vllm-cpu \
  --model Qwen/Qwen2-1.5B-Instruct \
  --device cpu \
  --dtype float32

# Verify inference endpoint
curl http://localhost:8000/v1/completions \
  -H "Content-Type: application/json" \
  -d '{
    "model": "Qwen/Qwen2-1.5B-Instruct",
    "prompt": "Optimize CPU memory allocation by",
    "max_tokens": 64
  }'
```

### 3. GPT4All (Headless CPU Inference)
Lightweight alternative with native C/C++ bindings for minimal memory overhead:

```bash
# Run headless server instance
gpt4all --model mistral-7b-openorca.Q4_0.gguf --serve --port 4891
```

---

## 🔍 RAG Pipeline Architecture

The Retrieval-Augmented Generation subsystem runs locally alongside the LLM without requiring external API keys.

```text
[Raw Documents] -> [Chunking Engine (RecursiveTextSplitter)]
                       |
                       v
               [Embeddings Engine] (nomic-embed-text via Ollama)
                       |
                       v
               [ChromaDB Local Vector Index]
                       |
                       +<--- [User Query]
                       |
                       v
               [Top-K Semantic Matches]
                       |
                       v
               [Augmented Prompt] -> [Local CPU LLM] -> [Synthesized Answer]
```

### Workflow Steps
1. **Document Ingestion & Chunking**: Splits Markdown, PDFs, and text docs into 512-token chunks with 64-token overlap.
2. **Local Embedding Generation**: Uses lightweight local embedding models (`nomic-embed-text` or `all-MiniLM-L6-v2`).
3. **Persistent Vector Indexing**: Stores vector representations inside a persistent local **ChromaDB** volume.
4. **Context Retrieval & Reranking**: Executes cosine-similarity lookup to fetch top-$k$ relevant passages.
5. **Contextual Synthesis**: Injects retrieved passages into the system prompt and streams output from the local LLM.

---

## 📊 Monitoring & Observability

Production LLMOps demands continuous tracking of performance metrics to prevent CPU saturation:

```text
+-------------------+      +-------------------+      +-------------------+
|  FastAPI / vLLM   | ---> |    Prometheus     | ---> |      Grafana      |
|  (/metrics export)|      | (Scrapes every 5s)|      | (Visual Dashboard)|
+-------------------+      +-------------------+      +-------------------+
```

### Essential Metrics Monitored
* **Time To First Token (TTFT)**: Measures prompt processing time before streaming begins.
* **Token Generation Throughput**: Tokens per second (target: 15–25 tokens/sec on modern 4-core CPUs).
* **RAM & CPU Saturation**: Ensures memory consumption remains safely within the free-tier quota (e.g., $< 85\%$).
* **Request Latency (p50, p95, p99)**: End-to-end turnaround time per request.
* **Error Rate (4xx / 5xx)**: Tracks rejected payloads or timeout events.

---

## 🔄 CI/CD Pipeline

Automated with **GitHub Actions** to ensure continuous quality control and seamless updates to the free-tier VM:

```yaml
# .github/workflows/deploy.yml
name: LLMOps Pipeline

on:
  push:
    branches: [ main ]

jobs:
  test-and-deploy:
    runs-on: ubuntu-latest
    steps:
      - name: Checkout Code
        uses: actions/checkout@v4

      - name: Set up Python
        uses: actions/setup-python@v5
        with:
          python-version: '3.11'

      - name: Run Unit & Regression Tests
        run: |
          pip install -r api/requirements.txt pytest
          pytest tests/test_endpoints.py

      - name: Build & Package Docker Image
        run: |
          docker build -t ${{ secrets.DOCKER_USER }}/llmops-gateway:latest api/

      - name: Deploy to Free-Tier VM via SSH
        uses: appleboy/ssh-action@v1.0.3
        with:
          host: ${{ secrets.VM_HOST }}
          username: ${{ secrets.VM_USER }}
          key: ${{ secrets.VM_SSH_KEY }}
          script: |
            cd /opt/llmops
            git pull origin main
            docker compose pull
            docker compose up -d --remove-orphans
            docker system prune -f
```

---

## 📁 Project Directory Structure

```text
llmops-free-vm/
├── .github/
│   └── workflows/
│       └── deploy.yml              # GitHub Actions CI/CD pipeline
├── api/
│   ├── app/
│   │   ├── main.py                 # FastAPI application gateway
│   │   ├── router.py               # OpenAI-compatible /v1 endpoints
│   │   └── telemetry.py            # Prometheus metrics middleware
│   ├── Dockerfile                  # Lightweight gateway container
│   └── requirements.txt            # Python dependencies
├── model-serving/
│   ├── Dockerfile.cpu              # vLLM / Ollama CPU runtime definition
│   ├── Modelfile                   # Custom Ollama quantization parameters
│   └── start_inference.sh          # Daemon process supervisor
├── rag/
│   ├── ingest.py                   # Document loader and chunking logic
│   ├── embeddings.py               # Local embedding abstraction layer
│   └── vector_store.py             # ChromaDB vector index wrapper
├── monitoring/
│   ├── prometheus.yml              # Scrape configurations and intervals
│   └── grafana/
│       └── dashboards/
│           └── llm_performance.json# Preconfigured LLM metrics dashboard
├── docker-compose.yml              # Full multi-container composition
└── README.md                       # Documentation & model cards
```

---

## 🏆 Key Engineering Competencies Demonstrated

* **Model Quantization & Selection**: Evaluating GGUF precision (Q4_K_M vs. Q8_0) to balance perplexity and CPU inference speed.
* **Low-Resource Engineering**: Extracting maximum compute efficiency from limited CPU threads without out-of-memory (OOM) crashes.
* **API Standardization**: Providing drop-in compatibility with the official OpenAI SDK and client ecosystems.
* **Production RAG Systems**: Building self-contained vector search pipelines without external proprietary dependencies.
* **Full-Stack Observability**: Setting up metrics exporters, Prometheus time-series scraping, and Grafana visualization.
* **Containerization & IaC**: Structuring resilient multi-container environments with Docker Compose and automated CI/CD.

---

## 💼 Portfolio Integration Guide

To showcase this project effectively to hiring managers and technical leads:

1. **Replace Placeholders**: Copy this document as the root `README.md` in your public repository.
2. **Add Visual Proof**: Insert screenshots of your live **Grafana dashboard** and **Prometheus metrics graph** in the monitoring section.
3. **Include Performance Benchmarks**: Add a table showing tokens/sec across different models (e.g., Qwen 2.5 1.5B vs. Llama 3.2 1B).
4. **Attach Demo Media**: Add a brief GIF or terminal recording demonstrating streaming completions from the CPU instance.
5. **Link GitHub Actions**: Showcase passing workflow runs and automated deployment logs.
