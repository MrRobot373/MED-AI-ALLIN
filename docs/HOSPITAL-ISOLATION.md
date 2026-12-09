# Hospital isolation — rules for developers

MED-AI serves several hospitals from one database. Each hospital's people, patients, files, settings and search
indexes are kept apart by `app/tenancy.py`. This page is the short version of what every change must respect.

## How it works

- Every table holding a hospital's data inherits `HospitalScoped` (a non-null, indexed `hospital_id`).
  Platform tables (`hospitals`, `app_settings`) do not.
- A database session is bound to one hospital (`session.info["hospital_id"]`):
  - requests: `api/deps.current_user` binds it to the signed-in person's hospital; partner API keys bind to the
    key's hospital; the public verification page binds to the record's hospital;
  - background work: `db.hospital_session(hospital_id)`;
  - platform work across hospitals (workers, sign-in lookup, licence counts): `db.system_session()` or
    `with tenancy.unscoped(db):` — rare and reviewed.
- On a bound session every ORM SELECT / UPDATE / DELETE on a hospital table is filtered to that hospital
  (relationship loads and `session.get` included), and every new row is stamped with it.
- A session with no hospital **refuses** to read or write hospital tables (`TenancyError`) — it fails closed.
- Writing a row of another hospital, or moving a row to another hospital, is refused.

## Rules

1. Query with ORM classes and attributes (`select(Patient)`, `select(Patient.id)`). **Never** with
   `Model.__table__`, `mapper.columns` or `text()` — those are not filtered. The few reviewed exceptions are listed in
   `tests/test_isolation.py::RAW_SQL_ALLOWED`, and each adds `hospital_id = :h` itself.
2. Background tasks get the hospital id explicitly (`documents.process(doc.id, doc.hospital_id)`), never "the
   current hospital" from a global.
3. Caches keyed by anything hospital-specific are keyed by hospital id too (see `runtime_config._cache`).
4. Files go under `hospitals.uploads_root(db)`; vector collections are named with the hospital's `storage_key`.
   The hospital an older single-clinic install was upgraded into has an empty key, so nothing moved.
5. Unique business keys are unique per hospital: MRN, user email, branch code, role name, letter number, counters.
6. Installation-wide controls (backup, restore, licence) are `InstallationAdmin`: a hospital administrator has them
   only when the installation serves just their hospital.
7. Do not load other hospitals' rows into a request's session (even unscoped): open a separate `system_session()`.

## Sign-in

The same email may exist at several hospitals (a visiting doctor). Sign-in tries the password against each; if it
matches exactly one account that one is used, otherwise the person is asked for the **hospital code**
(`409 hospital_required`). Sign-in links can name the hospital: `https://…/login?h=CODE`.

## Tests

`tests/test_isolation.py` runs two hospitals side by side and, among others, calls **every API route that takes
an id** as one hospital's administrator with the other hospital's ids, asserting nothing is readable and nothing
changes. Add a record kind to `_seed_main` when you add one to the product.

## Staff scope (M2.2)

Inside a hospital, a person with `users.scope = "assigned"` gets a second session filter (`app/services/scope.py`,
activated in `app.api.deps.current_user`): `Patient` and every patient-linked model (appointments, encounters,
prescriptions, orders, letters, conditions, allergies, medications, observations; conversations, AI runs, documents
and chunks when they have a patient) are limited to the patients linked to their doctors and departments. Rules for
new code:

- A new model with a `patient_id` must be added to `scope._REQUIRED` (or `_OPTIONAL` if the patient is optional).
- Work that must see the whole hospital for such a person (MRN uniqueness, duplicate checks, exact lookup) runs
  inside `with scope.off(db):` and must not return clinical detail.
- Raw SQL bypasses this filter just as it bypasses the hospital filter.

## Modules (M1.3)

Every new route belongs to a module. Declare it on the route or router — `dependencies=[needs("letters")]`
(`app.api.deps.needs`) — or call `entitlements.require(db, user, "letters")` inside a service that is reached
some other way (AI tools, background work, the partner API). Use `core` only for what every hospital must have.
In the frontend, tag the nav item, tab, route (`mod(...)` in `router.tsx`) or button with the same key and check
it with `hasModule(me, key)` from `@/lib/modules`.
