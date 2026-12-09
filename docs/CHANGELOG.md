# Changelog

## M0 — Repository setup (2026-12-09)

- **Layout:** the med-ai core now lives at the repository root (`backend/`, `frontend/`, `deploy/`, …); its documents
  are in `docs/`. MedicalAi and Cardiotic-AI moved to `reference/` (read-only until ported).
- **Branding:** the product is called **MED-AI** in the UI defaults, API title, documents, installer messages and
  package names. Existing hospitals keep whatever name they set in Settings → Branding.
  Kept unchanged on purpose (renamed later with a migration, so nothing installed breaks): backup file names
  (`gms-backup-*.gmsbak`, `db/gms.db`), the file-encryption marker, the API-token prefix `gms_`, webhook headers
  `X-GMS-*`, metric names `gms_*`, the session cookie and browser storage keys, Docker image/volume names, the
  container user. The logo image `frontend/public/brand-mark.webp` still shows the GMS logotype — **needs the MED-AI logo**.
- **Roles (from the earlier step):** custom roles with permission checkboxes, built-in roles unchanged
  (see `docs/MED-AI-DESIGN.md`).
- **Licence seats:** anyone who can act as the treating clinician now uses a clinician seat whatever their role is
  called; before, a custom "Doctor + admin" role used no seat.
