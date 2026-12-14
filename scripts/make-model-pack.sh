#!/usr/bin/env bash
# D4: an offline model pack for on-site installs with a GPU and no (or slow) internet.
# Run on a machine WITH internet and Docker:
#   scripts/make-model-pack.sh                       → dist/medai-models-<date>.tar (+ .sha256)
#   MODELS="qwen3.5:9b qwen3-embedding:0.6b" scripts/make-model-pack.sh
# On the hospital server (offline): ./load-model-pack.sh medai-models-<date>.tar  (in the install folder)
# Check each model's licence before shipping it (docs/compliance/LICENCE_INVENTORY.md).
set -euo pipefail
cd "$(dirname "$0")/.."
MODELS="${MODELS:-qwen3.5:9b qwen3-embedding:0.6b}"
OLLAMA_IMAGE="${OLLAMA_IMAGE:-ollama/ollama:0.12.6}"
STAMP=$(date +%Y%m%d)
OUT="dist/medai-models-${STAMP}"
mkdir -p "$OUT/ollama"
CID=$(docker run -d --rm -v "$PWD/$OUT/ollama:/root/.ollama" "$OLLAMA_IMAGE")
trap 'docker stop "$CID" >/dev/null 2>&1 || true' EXIT
sleep 3
for m in $MODELS; do
  echo "Pulling $m"
  docker exec "$CID" ollama pull "$m"
done
docker exec "$CID" ollama list > "$OUT/MODELS.txt"
docker stop "$CID" >/dev/null
trap - EXIT
docker pull "$OLLAMA_IMAGE" >/dev/null
docker save "$OLLAMA_IMAGE" -o "$OUT/ollama-image.tar"
cp deploy/load-model-pack.sh "$OUT/"
( cd "$OUT" && find . -type f ! -name SHA256SUMS -print0 | sort -z | xargs -0 sha256sum > SHA256SUMS )
tar -C dist -cf "$OUT.tar" "$(basename "$OUT")"
sha256sum "$OUT.tar" > "$OUT.tar.sha256"
rm -rf "$OUT"
echo "Done: $OUT.tar ($(du -h "$OUT.tar" | cut -f1)) — models: $MODELS"
