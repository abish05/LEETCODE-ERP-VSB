# CONTROL UNIT — setup runbook

Three optional subsystems. Each is independent; do them in any order, or not
at all. Nothing here is needed for what is already live.

Written 2026-12-29. Every variable name below was read from the code, not
assumed — see the "verify" step at the end of each part.

---

## Part A — the on-campus attendance agent

This is the one that unlocks biometric attendance. Without it, CONTROL UNIT
has no path to your Oracle database, because Vercel cannot reach inside the
college firewall.

### A1. Pick the machine

Any Windows machine that:

- is **on** when the sync runs (it currently has to be awake for the job),
- can reach the eTimeTrackLite **Oracle** server over the LAN,
- can make **outbound HTTPS** calls to `controlunit.vsbcetc.org`.

Your current central PC qualifies. It does not need a public IP, an open
firewall port, or a VPN — the agent only ever dials out.

### A2. Install Node

Install **Node.js 22 LTS or newer** from nodejs.org. Confirm:

```
node --version
```

You do **not** need Oracle Instant Client. The agent uses `node-oracledb` in
Thin mode, which speaks the protocol directly.

### A3. Copy the agent

Copy the `agent/` folder from this repository to the machine, e.g.
`C:\control-unit-agent\`. Then:

```
cd C:\control-unit-agent
npm install
```

### A4. Create the configuration

Copy `agent/.env` from this repo (already written, with the production secret
already in it). It must contain:

| Variable | Value |
|---|---|
| `CONTROL_UNIT_URL` | `https://controlunit.vsbcetc.org` |
| `ATTENDANCE_AGENT_SECRET` | must match Vercel exactly |
| `ORACLE_USER` | a **read-only** eTimeTrackLite account |
| `ORACLE_PASSWORD` | its password |
| `ORACLE_CONNECT_STRING` | `host:port/service`, e.g. `10.0.0.5:1521/XEPDB1` |
| `AGENT_POLL_MS` | `30000` (optional) |
| `AGENT_BATCH_SIZE` | `500` (optional) |

Ask your eTimeTrackLite administrator for a **read-only** Oracle user. The
agent never writes to Oracle, and a read-only account makes that guarantee
structural rather than a promise.

### A5. Prove the pipeline before touching Oracle

Do this first — it separates "the agent works" from "the query is right".

```
npm run dev:csv -- docs/sample-essl-monthly.csv
```

The agent claims a job, pushes the CSV rows and completes. Queue a job for it
first from **Attendance → Sync** in the portal, otherwise it has nothing to
claim and will report `job: null`.

### A6. Fix the extraction query

Open `agent/source-mapping.json`. It has three keys:

- `sql` — the query. Must take exactly two binds, `:dateFrom` and `:dateTo`,
  both `YYYY-MM-DD`.
- `columns` — maps each field CONTROL UNIT needs to a column your query
  returns.
- `verified` — set to `true` once a DBA has confirmed it. While `false` the
  agent prints a warning at startup.

**The shipped query is a guess.** Table names (`ATTENDANCELOGS`, `EMPLOYEES`,
`DEPARTMENTS`) and column names were inferred, not confirmed. Replace them.

The fields that must be produced:

| Field | Meaning |
|---|---|
| `sourceEmployeeCode` | must match `User.idCardNo` (the ID card number, which is the biometric code). Matches `User.registerNo` instead only while someone has no card number on file. |
| `attendanceDate` | `YYYY-MM-DD` |
| `originalStatus` | the raw eSSL code, unmodified |
| `sourceName`, `sourceDepartment` | optional, for reconciliation |
| `firstPunch`, `lastPunch`, `deviceId`, `workedHours` | optional |

No code changes are needed — only this file.

> If eTimeTrackLite stores only raw punches and no per-day status, say so.
> That needs a punch-to-status derivation step, which does not exist yet.

### A7. Run it for real

```
npm run build
npm run once
```

`--once` processes any pending job and exits, which is what you want while
testing. Check **Attendance → Sync** in the portal: counters for fetched,
processed, published, duplicates, unmapped and failed should all add up.

### A8. Schedule it

Windows Task Scheduler → Create Task:

- **Trigger:** daily, a little after your devices finish pushing to
  eTimeTrackLite.
- **Action:** Start a program → `node` → arguments `dist/index.js --once`
  → start in `C:\control-unit-agent`.
- **Settings:** run whether the user is logged on or not; do not stop the task
  if it runs long.

Alternatively drop `--once` and run it continuously; it polls every 30s.

### A9. Verify

```
curl -H "authorization: Bearer <secret>" https://controlunit.vsbcetc.org/api/attendance/agent/jobs
```

`200` with `{"job":null}` means authentication works and nothing is queued.
`401` means the secret does not match Vercel.

---

> **Part B is complete as of 2026-12-29** and verified end to end against the
> live tenant. Recorded here for rotation and troubleshooting, not as work
> still to do.
>
> | | |
> |---|---|
> | Tenant | `e2ec7f96-94e5-42c5-9d14-4c05871e2b58` |
> | App | CONTROL UNIT Documents, `7852faf2-cd9a-4f6d-85d0-7fa9adc11f8a` |
> | Permission | `Sites.Selected` (Application), admin consent granted |
> | Site | `vsbcetccovai.sharepoint.com/sites/controlunit-documents` |
> | Site grant | `write`, on that site only |
> | Secret expires | **2027-06-27** — uploads stop that day unless rotated |
>
> Confirmed by direct Graph calls: the app gets `200` on the granted site and
> `403` on every other site in the tenant, including the root. All eight checks
> in `scripts/verify-graph-storage.ts` passed.

## Part B — SharePoint for documents

The college runs Microsoft 365, not Google Workspace — mail for both
`vsbcetc.edu.in` and `vsbcetc.org` routes to `mail.protection.outlook.com`.
So documents go to SharePoint, which the institution already owns and which
authenticates against the **same Entra tenant** the portal already uses.

Until this is done, uploads fail closed with a clear message. Nothing is
broken; the feature is simply unavailable.

### B1. Register an application

Entra admin centre → **App registrations** → New registration.

- Name: `CONTROL UNIT Documents`
- Supported account types: **this organizational directory only**
- No redirect URI — this is a daemon, not a sign-in flow.

Record the **Application (client) ID** and **Directory (tenant) ID**.

### B2. Grant application permissions

The app has no signed-in user, so these must be **Application** permissions,
not Delegated.

API permissions → Add → Microsoft Graph → **Application permissions**:

| Permission | Why |
|---|---|
| `Sites.ReadWrite.All` | read and write the document library |

Then **Grant admin consent**. Without that click the permission is requested
but not active, and every call returns 403.

> `Sites.Selected` is tighter and preferable if your tenant admin will grant
> per-site access: it limits the app to one site rather than all of them. It
> needs an extra step to assign the site, so start with `Sites.ReadWrite.All`
> only if that is not available to you.

### B3. Create a client secret

Certificates & secrets → New client secret. Copy the **Value** immediately —
it is shown once. Note its expiry; it will need rotating.

### B4. Create the SharePoint site

SharePoint admin → Create site → Team site, e.g. `ControlUnit`.
Its address becomes `vsbcetc.sharepoint.com/sites/ControlUnit`.

### B5. Set four variables in Vercel

Settings → Environment Variables → Production:

| Variable | Value |
|---|---|
| `GRAPH_TENANT_ID` | Directory (tenant) ID from B1 |
| `GRAPH_CLIENT_ID` | Application (client) ID from B1 |
| `GRAPH_CLIENT_SECRET` | the secret **value** from B3 |
| `GRAPH_SITE_PATH` | `vsbcetc.sharepoint.com:/sites/ControlUnit` |

`GRAPH_DRIVE_ID` may be given instead of `GRAPH_SITE_PATH` and is preferred
once known, because it skips a lookup on every cold start. Configuration with
credentials but **neither** of those is rejected rather than falling back to
storage nobody owns.

### B6. Prove it works before trusting it

With the four values in your shell (not yet in Vercel):

```bash
GRAPH_TENANT_ID=... GRAPH_CLIENT_ID=... GRAPH_CLIENT_SECRET=... \
GRAPH_SITE_PATH=... npx tsx scripts/verify-graph-storage.ts
```

It authenticates, resolves the library, creates a folder twice (the second
must not duplicate it), uploads a file, stats it, downloads it and compares
the bytes, then recycles it. Any failure stops with the Graph status code,
which tells you which step is wrong:

| Failure | Usually means |
|---|---|
| step 1 | wrong tenant, client id or secret |
| step 2 | `GRAPH_SITE_PATH` wrong, or admin consent not granted |
| step 5 | permission is Delegated rather than Application |

Run this **before** B7. A green run means the integration works; the only
thing left is configuration.

### B7. Redeploy, then verify

Env changes only apply to a new deployment. Redeploy, then upload a small PDF
from the Documents screen. Expect:

- the upload succeeds,
- a folder tree appears in the library under `CONTROL UNIT - College ERP/`,
- the response contains **no** storage id — downloads are proxied, so the
  browser never receives one.

Until `scripts/verify-graph-storage.ts` passes on your tenant, this
integration is unproven: the request shapes follow Graph v1.0 as published,
but nothing here has spoken to real SharePoint.

## Part C — grade bands

Results stay unpublishable until these exist. That is deliberate: no grading
formula is invented anywhere in this system.

### C1. Get the official bands

From your university's regulation document — the real one, not a
reconstruction. For each grade you need the mark range and the grade point.

### C2. Store them on the regulation

`AcademicRegulation.gradeBands` is JSON, in exactly this shape:

```json
[
  { "grade": "O",  "min": 91, "max": 100, "point": 10 },
  { "grade": "A+", "min": 81, "max": 90,  "point": 9  },
  { "grade": "A",  "min": 71, "max": 80,  "point": 8  },
  { "grade": "B+", "min": 61, "max": 70,  "point": 7  },
  { "grade": "B",  "min": 50, "max": 60,  "point": 6  },
  { "grade": "U",  "min": 0,  "max": 49,  "point": 0  }
]
```

Bands must not overlap and must leave no gap. `gradeFor()` returns `null` for
a percentage outside every band rather than guessing, so a gap silently
produces ungraded students.

### C3. Verify

`gradeFor(85, bands)` should give `A+`. With `gradeBands` null, every lookup
returns null and nothing can be published — which is the current state.

---

## Verifying any of this

Variable names drift. To confirm what the code actually reads:

```bash
# the agent
grep -rhoE 'required\("[A-Z_]+"\)|process\.env\.[A-Z_]+' agent/src/*.ts | sort -u

# Google Drive
grep -n 'env\.GOOGLE_DRIVE' lib/documents/drive-client.ts
```
