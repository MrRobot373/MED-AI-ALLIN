# MED-AI — product design (decisions and build status)

Product: **MED-AI**, one platform for hospitals, clinics and doctors containing every feature of the three source
projects (med-ai clinic core + RAG — now the repository root; MedicalAi imaging — ported in M5–M6; Cardiotic ECG — in `reference/` until ported) plus a management layer.
Analysis of the sources: [ANALYSIS.md](ANALYSIS.md).

## Decisions (agreed with the owner)

| Topic | Decision |
|---|---|
| Delivery | **Both**: hosted multi-tenant (we run it, many hospitals) **and** on-premise (one hospital installs it). One codebase; on-prem = a single-tenant deployment. |
| Roles | **Custom roles with permission checkboxes** per hospital, plus one-click templates (nurse, doctor, radiologist, cardiologist, technician, receptionist, manager). |
| Build approach | **Grow MED-AI from the med-ai core** (now the repository root); port Imaging and ECG in as modules. |
| AI hosting | **Configurable per hospital** (central GPU server or the hospital's own endpoint) — already supported by med-ai's runtime settings. |

## Who administers what

| Level | Who | Can |
|---|---|---|
| **Superadmin** (platform) | You / your organisation | Onboard, suspend and delete hospitals; plans and licences; switch modules (Core, Imaging, ECG, ...) per hospital; shared AI endpoints; platform audit; support access. *(not built yet — Phase B)* |
| **Hospital admin / manager** | Hospital's own staff | Users, **roles and permissions**, branches/departments, hospital settings, letterhead, integrations, backups, the hospital's AI endpoint. |
| **Staff roles** | Doctors, nurses, radiologists, receptionists, ... | Only what their role's permissions allow. Small clinics just use the four built-in roles. |

## Tenancy design (Phase B)

- Every tenant-owned table gets `tenant_id` (indexed, NOT NULL); every query goes through a tenant-scoped session so
  a missing filter cannot leak data. Cross-tenant access is tested with an automated isolation suite.
- Hosted: shared database with `tenant_id` + per-tenant encrypted file storage and vector collections; PostgreSQL is the
  production database (SQLite stays for on-prem/dev). On-prem: exactly one tenant, superadmin screens hidden, licence-file driven.
- A `modules` table + per-tenant entitlements decide which module routes and menu items exist for a hospital.
- Superadmin lives in a separate platform user table and login (`/platform`), never inside a hospital's user list.

## Roles and permissions (Phase A — built)

- **Permission catalogue** (`app/core/permissions.py`): keys grouped by module, e.g. `clinical.read`, `clinical.write`,
  `patients.register`, `ai.use`, `admin.manage`, `branches.all`. Future-module keys (`imaging.*`, `ecg.*`,
  `nursing.vitals`, `reception.queue`) are already in the catalogue, marked *planned* (can be ticked, not yet enforced).
- **Roles** (`roles` table, migration `0009`): name, description, permission list, `base_role`. Users get an optional
  `role_id`; without one they keep their built-in role, whose permission set reproduces the old behaviour exactly.
- `base_role` keeps **licence seat classes and the two-step-verification rule** working for custom roles.
- All access checks go through permissions (`require_permission`, `user.can(...)`); the old `AdminUser / WriteUser /
  ClinicalUser / StaffUser / AIUser` dependencies are now permission checks, and the scattered `role == ...` checks are replaced.
- API: `GET /api/permissions`, `GET/POST /api/roles`, `PATCH/DELETE /api/roles/{id}`, `GET /api/roles/templates`;
  users accept `role_id`; `/api/auth/me` returns `role_name` and `permissions`.
- Safety rails: unknown permissions rejected; only roles with base role *admin* may hold `admin.manage`; an administrator
  cannot remove their own admin access; roles in use cannot be deleted or switched off; seat limits re-checked when a role's base changes; every change is audited.
- Tests: `backend/tests/test_roles.py` (10 tests); the full backend suite passes (227).
- **Known limit:** `clinical.write` still gates notes *and* prescriptions together. Splitting it (e.g. a nurse who records
  vitals but cannot prescribe) is the next permission refinement, together with the Nursing module.

## Roadmap

| Phase | Content | Status |
|---|---|---|
| A | Custom roles and permissions in the core (API + tests) | **Done (backend)** |
| A2 | Roles screen in the web UI (role list, permission checkboxes by module, templates, assign to users) | Next |
| B | Multi-tenancy + superadmin platform console (hospitals, plans, module entitlements, platform audit), PostgreSQL | Planned |
| C | Imaging module: port MedicalAi's analyzer, guardrails, modality prompts, viewer into the core on its patient record; results feed RAG | Planned |
| D | ECG module: engine service + review UI; results feed patient timeline and RAG | Planned |
| E | Unification: one installer/updater, cross-module patient dashboard, per-hospital AI endpoint UI, billing/plans | Planned |
| F | Validation: GPU evals, clinical sign-off, pen-test, pilot clinic, regulatory consultant | Planned |
