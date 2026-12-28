# Repository Audit — Milestone 0

**Repository:** `abish05/LEETCODE-ERP-VSB` · **Branch at audit:** `main` @ `732637a`
**Audited:** 2026-12-28 · **Method:** direct inspection of schema, routes, libs and config.

---

## 1. Verified stack

| | Declared | Installed |
|---|---|---|
| Next.js | `^16.5.3` | **16.5.3** |
| React | `19.0.0` | 19.0.0 |
| Prisma / client | `^6.2.1` | 6.19.3 |
| Auth.js (next-auth) | `^5.0.0-beta.32` | beta |
| TypeScript | `^5.7.3` | 5.7.x |
| Node (engines) | `22.x` | — |

Database: **Neon PostgreSQL**. Host: **Vercel**. Identity: **Microsoft Entra ID**.
Scheduled work: **GitHub Actions** (`daily-sync.yml`, `github-sync.yml`, `deployment-checks.yml`).

> The ERP brief states "Next.js 16" — confirmed accurate.

## 2. Scale of what already exists

| Artefact | Count |
|---|---|
| Prisma models | **70** |
| Prisma enums | 22 |
| Migrations | 14 |
| API route handlers | **90** |
| Pages | 46 (20 management, 17 student, 9 other) |
| `lib/` modules | 42 |
| Test files | 11 |
| Permission keys | **53** |
| Audit actions | 57 |

**This is not a greenfield project.** A large share of the ERP brief is already built. The
dominant risk in this programme is *duplicating* existing entities, not missing them.

## 3. Feature inventory — what exists today

### Built and operational
- **Identity & RBAC** — Entra ID auth, server-side session store (`AdminSession`, hashed
  tokens), 5-role `AdminRole`, 53-key permission catalogue, `requirePermission` guard with
  fail-closed department scoping and automatic `ACCESS_DENIED_RBAC` auditing.
- **Audit** — 57 audit actions, `AuditLog` + `AuditArchive`, archive/clear flow,
  `PermissionChangeAudit`.
- **Student identity** — `StudentAccount`, activation codes, handoff, sessions, binding
  policy, host isolation between the two portals.
- **Academic structure** — `AcademicYear`, `Class`, `ClassMembership`,
  `DepartmentHODAssignment`, `FacultyClassAssignment`, `AssignmentHistory`,
  `AcademicTerm`, `Subject`, `ClassSubject`, **`TimetableEntry`**.
- **OD workflow** — full four-stage (`ODRequest`, `ODParticipant`, `ODApproval`,
  `ODDocument`) with reassignment and official export.
- **Placements** — `Company`, `JobOpportunity`, `OpportunityEligibility`,
  `JobApplication`, `InterviewSchedule`, `ResumeDocument`, eligibility engine.
- **Developer intelligence** — LeetCode sync (batched GraphQL), GitHub sync, projects,
  verification, deployments + health checks, LinkedIn, coding goals and challenges.
- **Communication** — `Announcement`, `CampusEvent`, `EventRegistration`,
  `Notification`, `NotificationPreference`.
- **Certificates** — `StudentCertificate`, `StudentAchievement`, faculty verification.
- **Bulk import** — fuzzy header detection, validation, merge.
- **Directory sync** — M365 Graph, `DirectorySyncRun`, `DirectoryMatchCandidate`.

### Built but NOT deployed (uncommitted working tree, 20 files)
- **Central attendance** — `AttendanceSyncJob`, `AttendanceBatch`, `AttendanceStagingRow`,
  `AttendanceDaily`, `AttendanceStatusMapping`, `AttendanceMonthlySource`; 7 API routes;
  Windows sync agent (`agent/`); OS Office bundle; four dashboards; student page.
  Migration `20261228120000_attendance_core` **written but not applied**.
  See `ATTENDANCE_INTEGRATION.md`.

### Scaffolded but inert
- **`lib/storage.ts`** — MIME/size/path-traversal validation and object-key generation for
  a Cloudflare R2 design. **No SDK installed, no upload path, no download path.**
  `isR2StorageConfigured()` exists; `R2_*` env vars are declared and empty.

## 4. Missing ERP functionality

Against the brief's 18 modules:

| Module | State |
|---|---|
| 1 Executive Command Centre | Partial — `management/intelligence` exists |
| 2 Student Information | **Exists** |
| 3 Faculty & Staff | Partial — assignments exist; no staff master record |
| 4 Department & Academic Admin | **Exists** |
| 5 Central Attendance | **Built, undeployed** |
| 6 Timetable & Sessions | Partial — `TimetableEntry` exists; **no conducted-session model** |
| 7 Examination & Results | **Missing entirely** |
| 8 OD & Approvals | **Exists** |
| 9 Placements | **Exists** |
| 10 LeetCode / Dev Intelligence | **Exists** |
| 11 Library | **Missing entirely** |
| 12 Hostel | **Missing entirely** |
| 13 Transport | **Missing entirely** |
| 14 Fee & Finance | **Missing entirely** |
| 15 Document & Certificate | Partial — metadata models exist; **no storage backend** |
| 16 Communication & Support | Partial — **no grievance/helpdesk** |
| 17 Governance & Sysadmin | **Exists** |
| 18 Institutional Intelligence | Partial — no accreditation evidence model |

Genuinely absent: **Examinations/Results, Library, Hostel, Transport, Finance,
Grievances, conducted academic sessions, document storage, academic regulations.**

## 5. Findings that change the plan

**F1 — `objectKey` indirection already exists.** `ODDocument`, `ProjectEvidence`,
`ResumeDocument` and `StudentCertificate` all store `objectKey` + `mimeType` + `sizeBytes`,
never bytes. The brief's "no binaries in Neon" rule is *already satisfied by design*.
Google Drive should therefore be introduced **behind the existing `objectKey` seam**, not
by retrofitting a new `DocumentAsset` onto four working models.

**F2 — storage was designed for R2, the brief specifies Drive.** This is a direct conflict
requiring a decision (see `GOOGLE_DRIVE_PLAN.md` §2). Nothing is written yet, so the cost
of choosing now is zero; the cost of choosing later is a migration of every document row.

**F3 — `AdminPermissionOverride` was dead code.** The model existed but was only ever
*counted*; `checkAdminPermission` resolved by role alone. It is now wired into enforcement
(uncommitted). `ENABLE_PERMISSION_OVERRIDES` is still unset, so overrides are inert.

**F4 — the brief names 11 roles; the enum has 5.** `OS_OFFICE`, `CLASS_STAFF`,
`SUBJECT_FACULTY`, `PLACEMENT_OFFICER`, `LIBRARIAN`, `HOSTEL_WARDEN`, `TRANSPORT_ADMIN`
do not exist. 59 files branch on `AdminRole`. See `RBAC_MATRIX.md` §3 for the
bundle-over-enum recommendation the brief itself endorses.

**F5 — no conducted-session model.** `TimetableEntry` says what *should* happen. Subject
attendance requires what *did* happen (held / cancelled / substituted). Without it, the
brief's rule "do not calculate subject attendance from campus punches alone" cannot be
honoured.

**F6 — 11 test files for 90 routes.** Tests are pure-function only; there is no
integration or Playwright layer. Every new module must not worsen this ratio.

**F7 — Oracle schema is unknown.** The attendance agent ships a *placeholder* query
marked `verified: false`. No eTimeTrackLite table or column names have been confirmed.

## 6. Constraints carried into every milestone

- Production Neon holds **1,582 students / 143,117 snapshots** — additive migrations only.
- Build is `prisma generate && next build` with **no `db push`** — migrations must be
  applied deliberately, or new routes 500 on deploy.
- Two hosts are isolated (`controlunit.` / `students.`); host isolation is asserted in
  `__tests__/unified-portal.test.ts` and must not regress.
- The four-stage OD workflow is covered by tests and must not gain a fifth stage.
