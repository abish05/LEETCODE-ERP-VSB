# ERP Architecture — CONTROL UNIT

## 1. One platform, two portals

```
        controlunit.vsbcetc.org              students.vsbcetc.org
        (management portal)                  (student portal)
                │                                   │
        getCurrentAdmin()                    requireStudent()
        requirePermission(key, scope)        own-records-only, no scope param
                │                                   │
                └───────────────┬───────────────────┘
                                │
                      Next.js 16 route handlers
                                │
                   lib/  — pure domain logic
                                │
                        Prisma → Neon PostgreSQL
                                │
         ┌──────────────────────┼──────────────────────┐
   GitHub Actions        Windows Sync Agent       Google Drive
   (scheduled jobs)      (on-campus, pushes)      (document bytes)
```

Host isolation is already enforced and tested. Keep it: a student session must never
authenticate against the management host, and vice versa.

## 2. Layering rules (already the house style — keep it)

| Layer | Contains | Must not |
|---|---|---|
| `app/(admin)` `app/(student)` | Pages, view components | Query Prisma for authorisation decisions |
| `app/api/**/route.ts` | Guard → validate → delegate → respond | Hold business rules |
| `lib/*.ts` | Domain logic, pure where possible | Import `next/server` unless it is a guard |
| `prisma/` | Schema + additive migrations | Destructive change |

**Guards are the boundary.** Every management route begins with `requirePermission(...)`;
every student route begins with `requireStudent()`. There are no exceptions, including
agent routes — those authenticate with a shared secret in constant time
(`lib/attendance-agent-auth.ts`), because they are deliberately outside the session guard.

**Pure logic is where tests live.** `attendance-normalize`, `attendance-calc`,
`attendance-publish`, `eligibility`, `department-correction`, `od-export` are all
Prisma-free and unit-tested. New modules follow this: the rules in `lib/`, the plumbing in
the route.

## 3. Authorisation model

Three independent axes, all enforced server-side:

1. **Identity** — Entra (staff) or student session.
2. **Permission** — a `module.action` key from `PERMISSION_CATALOG`, resolved through role
   grants plus per-account overrides.
3. **Scope** — `OWN < ASSIGNED < DEPARTMENT < INSTITUTION`, enforced by
   `resolveDepartmentScope` / `applyDepartmentWhere` and by explicit assignment lookups
   (`FacultyClassAssignment`, `DepartmentHODAssignment`).

A page may hide a control, but hiding is never the control. `app/(admin)/attendance/page.tsx`
is the reference implementation: it reads `checkAdminPermission(...).scope` only to choose
*wording*, while the data boundary lives in `app/api/attendance/report/route.ts`.

## 4. Long-running work

Vercel functions cap at 60 s. Three patterns exist; use the matching one:

| Pattern | Use for | Example |
|---|---|---|
| **Agent pushes** | Anything behind the campus firewall | Attendance (Oracle) |
| **GitHub Actions** | Bulk outbound sync we control | `daily-sync.yml` (LeetCode) |
| **Bounded batch + resume** | Work the browser initiates | `/api/sync` with `limit` |

Never add a fourth. In particular, never attempt Vercel → private Oracle.

## 5. Data separation the brief requires

These are five distinct things and must stay distinct:

```
raw punches  →  daily biometric attendance  →  published subject attendance
                                                      ↑
              timetable (planned)  →  conducted session (actual)
```

- `AttendanceStagingRow` — raw, verbatim, never mutated.
- `AttendanceDaily` — published day-level truth, keeps `originalStatus` *and*
  `normalizedStatus`.
- `TimetableEntry` — what was planned.
- **`AcademicSession` (to build)** — what was actually held, cancelled or substituted.
- **`SubjectAttendance` (to build)** — per-session, per-student, derived from a session
  plus a policy, *never* from campus entry punches.

## 6. Module dependency order

Later modules genuinely depend on earlier ones; this ordering is not arbitrary.

```
RBAC + roles ──┬── Academic regulations ── Sessions ── Subject attendance ── Exams
               ├── Document storage ─────── Certificates / OD docs / Resumes
               ├── Attendance (daily) ───── OD reconciliation
               └── Library / Hostel / Transport / Finance (independent)
```

Executive Command Centre and Institutional Intelligence are **last**: they aggregate
everything above and are meaningless before it exists.

## 7. Non-negotiables

- Additive migrations only; production carries 1,582 students and 143,117 snapshots.
- No module ships as an empty shell pretending to work — if it is unconfigured, it says so.
- No new `AdminRole` value without written justification (see `RBAC_MATRIX.md`).
- No binaries in Neon.
- Raw biometric records are read-only, always.
- No fingerprint or facial templates are collected, stored or transmitted, ever.
