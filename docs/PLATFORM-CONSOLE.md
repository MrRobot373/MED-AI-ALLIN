# MED-AI provider console (`/platform`)

The console is where the MED-AI provider (you) manages every hospital, clinic and lab on an installation.
It is separate from the hospital app: its own accounts, its own sign-in cookie, and nothing in a hospital
lists or counts console users.

## First account

Either set, before the first start:

```ini
PLATFORM_ADMIN_EMAIL=you@your-company.example
PLATFORM_ADMIN_PASSWORD=<at least 14 characters>
PLATFORM_ADMIN_NAME=Your Name
```

or, on a running installation:

```bash
python -m app.cli create-platform-admin you@your-company.example "Your Name"
```

It asks for a starting password (at least 14 characters). At the first sign-in at `https://<server>/platform` the person must
choose their own password and, in production (`APP_ENV=production`), set up two-step sign-in.

## What the console does

| Screen | What you can do |
|---|---|
| Overview | Totals, hospitals near or over their package limits, recent console activity. |
| Hospitals | Search, create a hospital with its first administrator (temporary password shown once). |
| Hospital detail | Change package, see usage against limits, edit details, suspend / reactivate, reset or add an administrator, open as support, export all data, delete. |
| Packages | Edit the modules and limits of each package, create new ones, retire old ones. |
| Activity | Everything done in the console, filterable by hospital and action; "Verify the log" checks the hash chain. |
| Team | Add console users (temporary password shown once), stop someone signing in. |

## Rules that protect hospitals

- **Suspend** signs everyone at the hospital out at once and blocks sign-in. No data changes.
- **Delete** requires: the hospital is suspended, its data was exported in the last 7 days, the hospital's
  code is typed, and it is not the last hospital of the installation. Records, files and search indexes are removed.
- **Support sessions** need a written reason (at least 10 characters) and last 5 minutes to 4 hours. The hospital's
  own audit log shows who, why and everything done; a banner is visible on every page; the session ends at the
  set time even if it is in use. Support accounts are never listed in the hospital and never count as seats.
- **Licence and backups** are installation-wide. With one hospital its administrator still manages them; with
  more than one, only the console does.

## API

All endpoints are under `/api/platform` and need the console cookie. See `backend/app/api/platform.py`.
