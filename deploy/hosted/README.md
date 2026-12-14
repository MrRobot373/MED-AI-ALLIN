# Hosted MED-AI (pattern 1)

One installation serves many hospitals, each with separate records (docs/HOSPITAL-ISOLATION.md).

## What you provide

| Part | Recommended | Why |
|---|---|---|
| Servers | 2+ Linux VMs, 4–8 cores, 16 GB, India region | `web` (requests) and `worker` (background jobs); add web VMs as hospitals grow |
| Database | Managed PostgreSQL 14+ with point-in-time recovery, India region | `DATABASE_URL` |
| Files | S3-compatible bucket with versioning, India region (AWS ap-south-1) | `S3_*`; files are encrypted before upload (`DATA_ENCRYPTION_KEY`) |
| Search | `qdrant` (in this Compose file) on a persistent volume | several app processes need a search server |
| DNS | `*.medai.example.in` and `console.medai.example.in` → the web VM | each hospital at `<code>.medai.example.in` |
| Models | A GPU server with vLLM or Ollama, reached through the AI gateway | `GATEWAY_UPSTREAM_URL` |

## Start

```
cp .env.example .env    # fill it in
docker load -i med-ai.tar
docker compose up -d
docker compose --profile monitoring up -d prometheus    # optional
```

The image must be built with the PostgreSQL driver: `docker build --build-arg WITH_POSTGRES=1 -t med-ai:current .`

The first start builds the PostgreSQL schema. Open `https://console.<base domain>/platform`, sign in with
`PLATFORM_ADMIN_EMAIL`, create hospitals. A hospital's staff sign in at `https://<code>.<base domain>` (or the
hospital's own domain once set in the console and pointed at the web VM; its certificate is issued on the first
visit, and only for addresses that belong to a hospital).

## Backups and recovery

- **Database:** the managed service's point-in-time recovery, plus a nightly `pg_dump -Fc` kept 30 days in another
  region. The built-in backup button is SQLite-only and the scheduled built-in backup is off here.
- **Files:** bucket versioning and a lifecycle rule (keep old versions 90 days); replicate to a second bucket.
- **Keys:** keep `.env` (APP_SECRET_KEY, DATA_ENCRYPTION_KEY, BACKUP_ENCRYPTION_KEY) in a password manager. Without
  them the data cannot be read.
- Test a restore every quarter into a spare database and bucket.

## Monitoring

`/api/hosting/metrics` (token `PLATFORM_METRICS_TOKEN`; Caddy refuses it from outside) gives counts per hospital, AI
failures, stuck documents, the webhook backlog, gateway use, the background-jobs heartbeat, and request rates and
times. `alerts.yml` holds the alert rules; connect Alertmanager to your e-mail or pager.

## AI and privacy

With `AI_DEIDENTIFY=true` every prompt has the patient's name, record number, phone, e-mail and address replaced
before it leaves the app, and they are put back in the answer; the gateway masks phone numbers, e-mails and ID
numbers again. Images are sent as they are (a name burned into a scan is not removed). Gateway keys, limits and use
per customer: console → AI gateway. A site install (pattern 2) points its model connection at
`https://console.<base domain>/gateway/v1` (provider "OpenAI-compatible") with a gateway key.

## Not covered yet

- Moving an existing on-site (SQLite) hospital into the hosted installation: export from the console, import is a
  vendor job.
- Grafana dashboards (Prometheus and alert rules are included).
