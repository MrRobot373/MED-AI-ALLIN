# MED-AI threat model (STRIDE)

Scope: the whole MED-AI product as delivered (one container per installation: web app, API, background workers,
ECG engine, SQLite or PostgreSQL, the vector index, optional DICOM / HL7 listeners), serving **one or more
hospitals** whose data is kept apart (see `docs/HOSPITAL-ISOLATION.md`), and calling AI models that the installation
is configured to use. It replaces the ECG-only draft in `docs/compliance/ecg/THREAT_MODEL.md`, which stays as
background for the ECG engine.

**Assumes** the hospital or the MED-AI provider runs the host: TLS in front (the bundled proxy or the hospital's),
disk encryption, OS and Docker patching, physical security, a time source and off-server backups.
**Not a penetration test.** An independent test is still to be booked (see "Open items").

Last reviewed: M10 (2026-12). Review again at every release that adds a route, a listener, an AI provider or a
new kind of stored data.

## Assets

Patient identity and clinical records (visits, prescriptions, results, documents, scans, ECGs, letters); signed
reports and their QR-verifiable versions; the audit chain; credentials, sessions, partner API keys, device keys and
waiting-room keys; the three installation keys (`APP_SECRET_KEY`, `DATA_ENCRYPTION_KEY`, the backup key); AI
provider keys; ECG model files and hospital thresholds; backups.

## Trust boundaries

1. Browser ⇄ proxy ⇄ API (hospital staff; the platform console for the MED-AI provider).
2. Hospital ⇄ hospital inside one installation (tenancy).
3. API ⇄ AI providers (local models, or a hosted API if the hospital chooses one).
4. Devices ⇄ API: ECG carts (folder, DICOM), the HIS (HL7 MLLP, partner API), bedside monitor gateways (Live Assist).
5. Public ⇄ verify pages (QR codes on printed documents) and waiting-room screens.
6. Host file system, backups, the build and supply chain.

## Threats and controls

| Threat | Where | Controls in place | Gap / next step |
|---|---|---|---|
| **S** Password guessing / theft | sign-in | Argon2 hashes; 12+ characters with a common-password block; lockout after 5 failures (hospital-settable); per-address rate limit on sign-in and on the second step; TOTP two-step, required for administrators in production (more roles settable) | No breached-password (HIBP-style) check; SSO not offered |
| **S** Session theft | browser | HttpOnly, SameSite, Secure cookies (HSTS when secure); idle timeout and absolute session length; sign-out of other devices; password change ends other sessions | — |
| **S** Forged signature on a report | scan / ECG / prescription sign | password re-entry at signing; per-person accounts; signed versions are immutable, amendments make a new version | — |
| **S** Calls without signing in | every route | **Every one of the 352 routes needs a signed-in person** except a reviewed list (sign-in, branding, QR verify, waiting-room screen by key, monitor ingest by device key, partner API by API key, platform sign-in, health). `tests/test_route_guard.py` fails if a new route has no check | — |
| **S** Rogue ECG cart / HIS sender | DICOM, HL7 ports | address allow-list and AE-title allow-list (AE titles are not authentication); listeners off unless switched on; `ECG_FEED_LISTENERS=false` turns ports off for the installation; every message audited | **No TLS on DICOM / HL7 listeners** — keep them on an isolated VLAN or behind a TLS tunnel until added |
| **S** Rogue monitor gateway | Live Assist ingest | one secret device key per bed, stored as a hash, shown once; module must be on | — |
| **T** Altered records or audit | database | keyed hash chain over the audit log per hospital (`audit-verify`); signed reports keep a content hash checked by the QR page | A database administrator can still change clinical rows (only the log is chained) |
| **T** Altered ECG models or thresholds | engine | SHA-256 manifest checked at start; site thresholds need clinical sign-off and are audited | Release not code-signed |
| **T** Malicious upload | documents, scans, ECG files | type sniffing and size limits; optional ClamAV scan that fails closed; XML parsed with defusedxml; DICOM via pydicom; files encrypted at rest (AES-256-GCM) | No fuzzing of the binary readers |
| **T / I** Prompt injection in a document or scan text | AI reading, assistant | AI output is always a draft for a person to accept; answers cite their sources; the model has no tools that change records; abstains when sources do not support an answer | A crafted document can still bias a draft — reviewers must read the source; covered in the evaluation set (M10.1) |
| **R** Repudiation | all actions | per-person accounts; audit of sign-in, views, changes, prints, exports, signatures and settings; support access by the provider is time-limited and audited in both audit logs | Shared logins are a hospital policy matter |
| **I** One hospital seeing another's data | tenancy | every hospital-owned row carries its hospital; sessions are bound to one hospital; files, search indexes, counters and settings are per hospital; `tests/test_isolation.py` walks every route with a second hospital's ids | — |
| **I** Data leaving to an AI provider | AI calls | providers are chosen per installation; local models supported; patient AI consent can be required; provider keys stored encrypted and never returned to the browser | A hospital that picks a hosted model sends record text to it — must be in its DPDP notice and contract |
| **I** Data in alerts and integrations | e-mail, webhooks, partner API | ECG alert e-mails carry no name or MRN; partner keys are scoped and expiring, stored as hashes; webhooks signed; CSV exports guarded against formula injection | — |
| **I** Cross-site scripting / request forgery | web app | strict CSP, `frame-ancestors 'none'`, X-Frame-Options DENY, nosniff, no third-party scripts; state-changing requests from another site refused (Origin / Sec-Fetch-Site) | — |
| **I** Public verify pages leaking | QR check | needs the id **and** the HMAC signature printed in the QR code; rate-limited per address; answers valid / amended, date, hospital, doctor and counts only (no patient, no clinical content); anything else gives 404 | — |
| **D** Resource exhaustion | uploads, AI, analysis | upload size limits; background analysis; rate-limited sign-in; Live Assist buffers are bounded (5 min per bed) | One worker process by default; see `docs/PERFORMANCE.md` for sizing |
| **D** Ransomware / disk loss | host | encrypted, integrity-checked backups; restore drill; non-root container | Off-line copies are the hospital's |
| **E** Privilege escalation | roles | permissions checked per route; department membership checked for worklists, signing and verification; front desk cannot read clinical content; the platform console cannot open patient records except through an audited support session | Administrators are powerful by design |
| Supply chain | build | locked dependencies; CI runs `pip-audit`, `npm audit --audit-level=high` and a key scan of the whole git history on every push | Releases unsigned; no SBOM published with the bundle yet |
| Secrets in the repository | git | key scan in CI; keys live only in `.env` / encrypted settings | The **old MedicalAi key** is in that project's public history — it must be rotated by its owner |

## Open items for the owner

1. **Book an external penetration test** before the first paying hospital (web app, API, tenancy, platform console,
   DICOM / HL7 ports). Give the tester two hospitals on one installation.
2. **Rotate the MedicalAi API key** that is in the original public repository's history.
3. Decide the patch SLA, a vulnerability-disclosure contact and incident-response duties in the customer contract.
4. TLS for the DICOM / HL7 listeners, or document the VLAN / tunnel requirement in the installation checklist.
5. Code-sign releases and publish an SBOM with the delivery bundle.
