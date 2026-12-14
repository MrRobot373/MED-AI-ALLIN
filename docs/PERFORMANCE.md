# Performance — measured

Measured with `tools/loadtest.py` on the container's own application server (one process, SQLite in WAL mode), 4 CPU cores,
**20,000 patients and 24,000 lab results**, virtual staff signed in as doctors repeating a realistic mix (day list, patient search,
open a chart, read results, read prescriptions, write a problem-list entry) with 0.2–1 s think time.

| Concurrent staff | Requests/s | Errors | Typical (p50) | Slowest 1 in 20 (p95) | Verdict |
|---|---|---|---|---|---|
| **15** | 22 | 0 | 9–21 ms | **24–69 ms** (every action) | Comfortable: a clinic of this size will not notice the system |
| 30 | 35 | 0 | 16–47 ms | 74–750 ms; saving a change up to ~3 s | Works, but writes queue — SQLite allows one writer at a time |

Reading the table honestly: it is **about 15 people working at the same time** (not 15 accounts: a 50-person clinic rarely has more than
15 active in the same second). Past about 30 simultaneous *writers*, plan for PostgreSQL (a deployment change, not a rewrite: see
the M10 measurements below and OPERATIONS.md). AI features are not included here: their speed
depends on the model server and is measured by `python -m app.cli eval`.

Tuning found by measuring: search used to return up to 200 enriched rows per keystroke (mean 291 ms at 30 users); it now returns 50 (mean 81 ms).
SQLite page cache and busy timeout were raised so a momentary write lock waits instead of failing.

Reproduce: start the app in development mode with `LOGIN_RATE_LIMIT_ATTEMPTS=100000`, create accounts `load0..N@test.local`, and run
`python tools/loadtest.py --url http://localhost:8011 --users 15 --seconds 40 --password <password>`.


## M10 — several hospitals, SQLite and PostgreSQL (2026-12-12)

Data made with `tools/loadgen.py`: **3 hospitals × 5,000 invented patients** (15,000 in all) with 1–4 visits each, 3 lab
results and a prescription per visit, and open orders for about 30% of patients (≈ 37,000 visits, 112,000 lab results),
on top of the demo hospital. Staff are spread evenly over the three hospitals. The mix is the one above plus the patient
timeline and the inbox. Same machine (4 CPU cores), with the load generator, the application and PostgreSQL 16 all on it,
so the numbers are conservative. 40 seconds per run, think time 0.2–1 s. p95 = the slowest 1 in 20.

| Database | App processes | Staff at once | Requests/s | Errors | Typical (p50) | p95 (range over actions) |
|---|---|---|---|---|---|---|
| SQLite | 1 | 15 | 18 | 0 | 16–72 ms | 30–240 ms |
| SQLite | 1 | 30 | 32 | 0 | 80–227 ms | 295–1,082 ms |
| PostgreSQL | 1 | 15 | 22 | 0 | 21–84 ms | 54–156 ms |
| PostgreSQL | 1 | 30 | 35 | 0 | 80–350 ms | 280–827 ms |
| **PostgreSQL** | **3** | **30** | 41 | 0 | **24–94 ms** | **79–239 ms** |
| PostgreSQL | 3 | 60 | 57 | 0 | 157–525 ms | 367–1,553 ms (saving a change: p99 2.7 s) |

What this says:

- **15 people at once** are comfortable on either database. The heaviest screens are the timeline and the inbox (they gather
  every module), still well under a quarter of a second for 19 of every 20 clicks.
- **One application process** is the limit at about 30 people, whichever database: the process's CPU, not the database, is busy.
  SQLite installs run one process; **PostgreSQL lets you run several** (`--workers`), which brings 30 people back to the
  15-person feel. Several processes also need a search server (`VECTOR_STORE_URL`): the built-in search store can be
  opened by one process only. Background jobs (backups, webhooks, ECG feeds and receivers, alert e-mails) run in one
  process at a time whatever the number (a leader lock; see OPERATIONS.md), and sign-in limits are counted in the
  database so they hold across processes.
- At 60 people on this 4-core machine everything (load generator, three app processes, PostgreSQL) competes for the same CPUs;
  on a hosted server with the database on its own machine, plan one application process per 2 CPU cores and about 20 active
  staff per process. Sizing: SERVER_SIZING.md.
- **No request failed** in any run, and hospitals never saw each other's patients (each person's lists come only from their own
  hospital; enforced by the isolation tests).

Found and fixed by this run: several application processes starting at the same moment raced to set up the database (two
inserted the same branch membership and the server refused to start). Start-up now takes a lock (a PostgreSQL advisory lock,
or a lock file next to the SQLite database), so processes and machines take turns. Also found: a test left a database
session open, which PostgreSQL (unlike SQLite) waits on; the test set-up now closes leftover sessions. The whole backend test
suite passes on PostgreSQL 16 (the built-in backup tests are skipped there: PostgreSQL is backed up with `pg_dump`).

Reproduce (development mode, never on a production database):

```
cd backend
python ../tools/loadgen.py --hospitals 3 --patients 5000 --doctors 20 --password <password>
LOGIN_RATE_LIMIT_ATTEMPTS=100000 uvicorn app.main:app --port 8011 --workers 3     # --workers > 1 only on PostgreSQL
python ../tools/loadtest.py --url http://localhost:8011 --users 30 --hospitals 3 \
    --email-pattern "load{n}@h{h}.test" --seconds 40 --password <password>
```
