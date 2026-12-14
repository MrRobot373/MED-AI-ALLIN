#!/usr/bin/env bash
# Loads an offline model pack (scripts/make-model-pack.sh) into this install's model server. No internet needed.
#   ./load-model-pack.sh medai-models-YYYYMMDD.tar
# Then: COMPOSE_PROFILES must include ollama (.env), and Settings → AI models point at http://ollama:11434.
set -euo pipefail
PACK="${1:?Usage: ./load-model-pack.sh medai-models-YYYYMMDD.tar}"
[ -f "$PACK.sha256" ] && { sha256sum -c "$PACK.sha256" || { echo "The pack is damaged (checksum)."; exit 1; }; }
WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT
tar -C "$WORK" -xf "$PACK"
DIR=$(find "$WORK" -mindepth 1 -maxdepth 1 -type d | head -n1)
( cd "$DIR" && sha256sum -c --quiet SHA256SUMS ) || { echo "A file in the pack is damaged."; exit 1; }
docker load -i "$DIR/ollama-image.tar"
VOL=$(docker volume ls -q | grep -E '(^|_)ollama-data$' | head -n1)
if [ -z "$VOL" ]; then VOL="gms_ollama-data"; docker volume create "$VOL" >/dev/null; fi  # Compose project "gms"
docker run --rm -v "$VOL:/dest" -v "$DIR/ollama:/src:ro" alpine sh -c 'cp -a /src/. /dest/'
echo "Loaded into volume $VOL:"
cat "$DIR/MODELS.txt"
echo "Restart the model server: docker compose --profile ollama up -d ollama"
