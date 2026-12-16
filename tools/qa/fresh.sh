#!/usr/bin/env bash
# A fresh demo (clinic + larger hospital) on :8050 for tools/qa/journey.py and crawl.mjs. Development machines only.
# Needs the mock AI server: python -m app.devtools.mock_ai --port 9100   (from backend/)
#   QA_DIR=/tmp/medai-qa PYTHON=backend/.venv/bin/python tools/qa/fresh.sh
set -euo pipefail
cd "$(dirname "$0")/../../backend"
QA_DIR="${QA_DIR:-/tmp/medai-qa}"; PY="${PYTHON:-python}"
[ -f "$QA_DIR/pid" ] && kill "$(cat "$QA_DIR/pid")" 2>/dev/null || true
sleep 2
mkdir -p "$QA_DIR"; rm -rf "$QA_DIR"/app.db* "$QA_DIR/uploads" "$QA_DIR/vectors"
export DATA_DIR="$QA_DIR" DATABASE_URL="sqlite:///$QA_DIR/app.db" APP_ENV=demo \
  PLATFORM_ADMIN_EMAIL=owner@med-ai.test PLATFORM_ADMIN_PASSWORD='Console-Pass-2026!x' \
  HOSTING_ASK_TOKEN=ask-live PLATFORM_METRICS_TOKEN=met-live
"$PY" -m app.seed use-mock-ai http://127.0.0.1:9100/v1 > "$QA_DIR/seed.log" 2>&1
"$PY" -m app.seed demo >> "$QA_DIR/seed.log" 2>&1
"$PY" -m app.seed big-hospital >> "$QA_DIR/seed.log" 2>&1
LOGIN_RATE_LIMIT_ATTEMPTS=100000 nohup "$PY" -m uvicorn app.main:app --port 8050 > "$QA_DIR/server.log" 2>&1 &
echo $! > "$QA_DIR/pid"
for _ in $(seq 40); do curl -sf localhost:8050/api/health >/dev/null && break; sleep 1; done
echo "ready on http://localhost:8050 (log: $QA_DIR/server.log)"
