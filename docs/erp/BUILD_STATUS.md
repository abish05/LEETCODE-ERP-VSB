# CONTROL UNIT — build status

Branch `feat/complete-college-erp`. Last updated 2026-12-28.

Gate at every commit: `npm test`, `npm run typecheck`, `npm run lint`,
`npx prisma validate`, `npm run build`, `git diff --check`.

## What shipped

| Milestone | Commit | Content |
|---|---|---|
| M0 | `f7333b6` | Repository audit, architecture, RBAC matrix, security and Drive plans |
| M1 | `1520c91` | eSSL ingest → validate → atomic publish, four dashboards, Windows agent |
| M2+M3 | `e3bdb1c` | Staff master record; versioned, approved attendance policy |
| M4 | `fa46e10` | Conducted sessions, subject attendance, examinations, results |
| M6 | `37ddd87` | Library, hostel, transport, grievances, document requests |
| M5 | `47e024b` | Google Drive document storage, validation, compression policy |
| M7 | `36caa2f` | Placement offers, accreditation reporting, PermissionKey fix |
| M8 | `9bb9f98` | Fee structures, recorded payments, scholarships |
| M9 | `4fe2ecd` | Content-Security-Policy, sign-in throttling |

M5 shipped after M6 because the document pipeline is the only module with an
unresolved external dependency (a Workspace account), and nothing else needed
to wait behind it.

Totals: 105 Prisma models, 84 permission keys, 266 tests.

## Not applied, not deployed

**No migration in this branch has been run against any database.** Seven
migrations are staged, all verified additive — no `DROP`, `TRUNCATE` or
`DELETE` in any of them:

```
20261228120000_attendance_core
20261228123000_staff_and_governance
20261228130000_sessions_and_examinations
20261228140000_student_services
20261228150000_document_storage
20261228160000_placement_offers
20261228170000_fees_and_finance
20261228180000_login_throttle
```

Deploying this code without applying them breaks the new routes at runtime,
because the build runs `prisma generate` and not `db push`.

## Configuration still required

| Variable | Needed by | Without it |
|---|---|---|
| `ENABLE_PERMISSION_OVERRIDES` | OS Office bundle | Per-account grants cannot be assigned at all |
| `ATTENDANCE_AGENT_SECRET` | Windows agent | Agent cannot authenticate; fails closed |
| `GOOGLE_DRIVE_CLIENT_EMAIL` | Documents | Uploads fail closed with a clear message |
| `GOOGLE_DRIVE_PRIVATE_KEY` | Documents | as above |
| `GOOGLE_DRIVE_SHARED_DRIVE_ID` | Documents | Falls back to My Drive; a Shared Drive is strongly preferred |

## Verified against reality

- CSP confirmed in a browser, which caught two blocked Vercel scripts that a
  header check did not. Both load now.
- Attendance pipeline run end to end against a sample eSSL CSV: counters
  matched, duplicates skipped on re-run, an unknown status code published as
  `UNMAPPED`, an incomplete fetch refused.
- `PermissionKey` was `string` before M7; it is now the real 84-key union, and
  a test pins the catalogue size and per-role coverage.

## Not verified — treat as unproven

- **Google Drive.** No call has been made against a live Workspace account.
  Request shapes follow the published API; that is all.
- **The Oracle extraction query.** Still a placeholder. The real
  eTimeTrackLite schema has not been supplied, and the agent warns at startup
  because `source-mapping.json` carries `verified: false`.
- **Compression.** The policy and the keep-the-original rule are implemented
  and tested. Actual image and PDF recompression is not: no codec is a
  dependency, so every document currently stores unchanged and is recorded
  `SKIPPED`, never `COMPRESSED`.
- **No route has been exercised against a live database.** Only pure logic and
  the CSV parser have, because the only database reachable from here is
  production.

## Deliberately out of scope

Source-vs-import monthly reconciliation; the full twelve-export matrix; the
attendance-correction UI (`attendance.correct` exists, no screen); the
device-wise source browser; Playwright end-to-end tests.

## Policies that are defaults, not decisions

The attendance threshold, the fee late-fee rules and the placement counting
rules all ship with engineering defaults. Attendance is the only one wired to
an approval record: until a policy row is approved, every report is served
`isOfficial: false`, the dashboard shows a provisional banner and the student
shortage warning is suppressed.

Grade bands are null by design. No grading formula is invented anywhere, so
results stay unpublishable until the university supplies the official bands.
