# Attendance Integration — eSSL → eTimeTrackLite → Oracle → CONTROL UNIT

## 1. Status

**Built, tested, uncommitted, undeployed.** 20 files in the working tree.
Migration `20261228120000_attendance_core` written; **not applied**. Production has none of
the six attendance tables. Pressing SYNC ENTIRE COLLEGE today would 500.

## 2. Why the agent pushes rather than the server pulling

CONTROL UNIT runs on Vercel and **cannot reach on-premise Oracle behind the college
firewall**. The data flow is therefore inverted from the obvious reading:

```
OS Office clicks SYNC ENTIRE COLLEGE
        │
        ▼
  AttendanceSyncJob (PENDING)          ← server only queues
        │
        ▼  campus agent polls every 30 s
  claim → read Oracle → push numbered batches → signal complete
                                                      │
                                                      ▼
                            validate → map → dedupe → publish atomically
```

This satisfies "use a durable background job, not a long Vercel request" for free: **the
agent is the durable runner**. Every server request stays small and bounded. No VPN, no
Oracle driver on Vercel, no 60 s limit.

## 3. Data separation

| Table | Holds | Mutable |
|---|---|---|
| `AttendanceStagingRow` | raw source rows, verbatim `originalStatus`, device id, punches | never |
| `AttendanceDaily` | published day-level truth, **both** `originalStatus` and `normalizedStatus` | by correction only |
| `AttendanceStatusMapping` | admin-confirmed meaning of each eSSL code | by `attendance.mapping_manage` |
| `AttendanceMonthlySource` | the source's own monthly totals, verbatim | never |
| `AttendanceSyncJob` / `AttendanceBatch` | run + batch audit | append |

Source Oracle records are **read-only**. Nothing in this system writes to eTimeTrackLite.
No fingerprint or facial template is read, stored or transmitted — only the status the
source has already computed, plus punch times.

## 4. Status codes are not assumed

`P, A, L, H, HP, WO, WOP` are seeded with `isUnmapped: true`. Until an administrator
confirms each meaning on the mapping screen:

- the code publishes as `UNMAPPED` — **never** silently as Present or Absent;
- those days are excluded from both numerator and denominator of every percentage;
- the count is surfaced on the sync screen and on each dashboard.

Verified end-to-end against a sample export: an unconfirmed `HP` day left the student's
percentage at 100% over one counted day, rather than distorting it.

## 5. Publication is all-or-nothing

`buildPublicationPlan` refuses with a typed reason:

| Code | Trigger |
|---|---|
| `INCOMPLETE_BATCHES` | fewer batches arrived than the agent promised |
| `ROW_COUNT_MISMATCH` | agent reported rows, none reached staging |
| `ALL_RECORDS_FAILED` | every row failed validation |
| `NOTHING_TO_PUBLISH` | no row matched a student |

On refusal nothing is written and the previously published range is untouched. On success
the whole range lands in one `prisma.$transaction`.

## 6. The Oracle contract — the one unresolved dependency

**No eTimeTrackLite table or column name has been confirmed.** The shipped query in
`agent/source-mapping.json` is a placeholder marked `"verified": false`, which makes the
agent warn at startup.

The seam is deliberate: SQL and the column map live in that one JSON file. Confirming the
schema is a config edit, not a code change. The contract it must satisfy:

| Field | Required | Meaning |
|---|---|---|
| `sourceEmployeeCode` | yes | joins to `User.idCardNo` — the number on the college ID card, which is the code the eSSL devices enrol people under. Falls back to `User.registerNo` only for people who have no card number recorded yet. |
| `attendanceDate` | yes | `YYYY-MM-DD` |
| `originalStatus` | yes | raw eSSL code |
| `sourceName`, `sourceDepartment`, `firstPunch`, `lastPunch`, `deviceId`, `workedHours` | no | retained if present |

The query **must** bind `:dateFrom` and `:dateTo`; the agent refuses to run otherwise, so a
mistake cannot read the entire history by accident.

Until Oracle access exists, the whole pipeline runs from a CSV export:

```powershell
npx tsx src/index.ts --once --source=csv ..\docs\sample-essl-monthly.csv
```

## 7. Still outstanding

| Item | Needed for |
|---|---|
| Apply `20261228120000_attendance_core` | anything to work at all |
| `ATTENDANCE_AGENT_SECRET` (≥16 chars) | agent authentication |
| `ENABLE_PERMISSION_OVERRIDES=true` | OS Office bundle to be grantable |
| Real Oracle schema → `source-mapping.json` | live sync |
| Device registry model | brief §"device registry"; not yet built |
| Reconciliation report (source vs imported) | brief §D; data is retained for it |
| Subject-level attendance | **blocked on `AcademicSession`** (M4) |

## 8. Explicitly not done

Subject-wise attendance is **not** derivable from the campus entry/exit punches this
pipeline ingests, and the brief forbids pretending otherwise. It requires
`AcademicSession` (what was actually conducted) and `AttendancePolicy`, both scheduled for
Milestone 4. Day-level attendance is what this integration publishes, and the student page
says so.

## 9. Policy warning

`DEFAULT_ATTENDANCE_POLICY` (75% threshold; PRESENT and ON_DUTY count; HOLIDAY and
WEEKLY_OFF excluded) is an engineering default, **not** the college's regulation. It is
passed as an argument, never hardcoded into a calculation. No shortage list produced from
it should be treated as official until the policy is authorised and recorded as an
`AttendancePolicy` row.
