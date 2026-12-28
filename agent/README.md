# CONTROL UNIT Attendance Agent

Reads attendance from the college's central **eTimeTrackLite Oracle** database
and pushes it to CONTROL UNIT.

## Why an agent exists

CONTROL UNIT runs on Vercel and **cannot reach an on-premise Oracle database**
behind the college firewall. So the flow is inverted: CONTROL UNIT only queues
a job, and this agent — running on a campus machine that *can* see Oracle —
claims it, reads the data, and pushes it back over HTTPS.

That also means the agent is the durable runner. No server request has to stay
open while a whole college is read, so nothing hits a serverless time limit.

```
OS Office clicks SYNC ENTIRE COLLEGE
        │
        ▼
  job queued (PENDING)
        │
        ▼                     ← this agent polls every 30s
  claim → read Oracle → push batches → signal complete
                                            │
                                            ▼
                         CONTROL UNIT validates, then publishes
                         the whole range atomically (or nothing)
```

## Requirements

- Windows machine on the campus LAN, able to reach Oracle **and** make
  outbound HTTPS calls to CONTROL UNIT
- Node.js 20+
- No Oracle Instant Client needed — `node-oracledb` 6 runs in Thin mode

## Install

```powershell
cd agent
npm install
npm run build
```

## Configure

Create `agent\.env` (or set these as machine environment variables):

```
CONTROL_UNIT_URL=https://your-control-unit-domain
ATTENDANCE_AGENT_SECRET=<same value as the server's ATTENDANCE_AGENT_SECRET>

ORACLE_USER=<etimetracklite reader>
ORACLE_PASSWORD=<password>
ORACLE_CONNECT_STRING=<host>:<port>/<service>

# optional
AGENT_POLL_MS=30000
AGENT_BATCH_SIZE=500
```

Generate the shared secret once with `openssl rand -hex 32` and set the **same
value** on the server. Use a read-only Oracle account: the agent never writes
to eTimeTrackLite.

## The Oracle query lives in `source-mapping.json`

This is the only file to edit when the real schema is confirmed. Nothing in
`src/` needs to change.

```jsonc
{
  "sql": "SELECT ... WHERE a.ATTENDANCEDATE BETWEEN TO_DATE(:dateFrom,...) AND TO_DATE(:dateTo,...)",
  "columns": {
    "sourceEmployeeCode": "EMP_CODE",   // must join to the student register number
    "attendanceDate":     "ATT_DATE",   // YYYY-MM-DD
    "originalStatus":     "ATT_STATUS"  // the raw eSSL code, e.g. P / A / WO
    // ... optional: sourceName, sourceDepartment, firstPunch, lastPunch, deviceId, workedHours
  },
  "verified": false
}
```

The query **must** bind `:dateFrom` and `:dateTo` — the agent refuses to run
otherwise, so a mistake cannot read the entire history by accident. Set
`"verified": true` once a DBA has confirmed it, to silence the startup warning.

> The shipped query is a **placeholder** written before the schema was
> available. Treat the table and column names in it as guesses.

## Run

```powershell
npm start              # poll forever (normal operation)
npm run once           # claim at most one job, then exit
```

### Before Oracle access exists

The whole pipeline can be exercised from a CSV export of the eSSL Monthly
Status Report, with no Oracle driver and no credentials:

```powershell
npx tsx src/index.ts --once --source=csv ..\docs\sample-essl-monthly.csv
```

## Run it on a schedule (Windows Task Scheduler)

No service wrapper is needed.

1. Task Scheduler → **Create Task**
2. General → *Run whether user is logged on or not*
3. Triggers → **Daily**, a little after the college day ends; optionally repeat
   every 15 minutes so manually-queued syncs are picked up promptly
4. Actions → Start a program
   - Program: `C:\Program Files\nodejs\node.exe`
   - Arguments: `dist\index.js --once`
   - Start in: `C:\control-unit\agent`
5. Settings → *Stop the task if it runs longer than 2 hours*

Use `--once` for scheduled runs. Use `npm start` only if you prefer one
long-lived process instead of a schedule.

## What it guarantees

- **No duplicates.** Every row is hashed; re-running the same export is counted
  as skipped, not re-recorded.
- **Resumable.** Batches are numbered, so a dropped connection retries that
  batch instead of restarting the college.
- **All-or-nothing publication.** If batches go missing or every record fails,
  the server publishes nothing and the previously published range is untouched.
- **Never writes to Oracle.** Raw biometric records are only ever read.

## Troubleshooting

| Symptom | Cause |
| --- | --- |
| `ATTENDANCE_AGENT_SECRET is not set` | Missing env var, or shorter than 16 chars (the server rejects short secrets) |
| `401 Stale claim token` | Another agent took the job, or this one stalled past the 10-minute heartbeat window |
| `sql must bind both :dateFrom and :dateTo` | `source-mapping.json` query is missing its bind parameters |
| `The 'oracledb' package is not installed` | Run `npm install` in `agent/`, or use `--source=csv` |
| Job stays PENDING | Agent not running, or `CONTROL_UNIT_URL` is wrong |
| Lots of "unresolved students" | `sourceEmployeeCode` does not match student register numbers — check the column choice |
