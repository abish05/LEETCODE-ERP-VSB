# Database Design

## 1. Current state

**70 models, 22 enums, 14 migrations** on Neon PostgreSQL. Conventions already in force and
worth preserving:

- `cuid()` primary keys; `@@map` to snake_case tables.
- Explicit `@@index` on every foreign key used in a filter.
- History kept in dedicated append-only tables (`AssignmentHistory`,
  `PermissionChangeAudit`, `ODApproval`, `AuditLog`) rather than mutating rows.
- Soft lifecycle via `isActive` + `effectiveFrom` / `effectiveTo`, not deletion.
- `onDelete: Restrict` on anything that would orphan academic history;
  `Cascade` only where the child is meaningless alone.
- Documents are referenced by `objectKey`, never embedded.

## 2. Existing clusters (reuse — do not re-create)

| Cluster | Models |
|---|---|
| Identity & RBAC | `Admin`, `AdminSession`, `LoginAttempt`, `Permission`, `RolePermission`, `AdminPermissionOverride`, `PermissionChangeAudit` |
| Audit | `AuditLog`, `AuditArchive` |
| Students | `User`, `StudentAccount`, `StudentSession`, `StudentActivationCode`, `StudentAuthHandoff` |
| Academic structure | `AcademicYear`, `AcademicTerm`, `Class`, `ClassMembership`, `Subject`, `ClassSubject`, `TimetableEntry` |
| Assignments | `DepartmentHODAssignment`, `FacultyClassAssignment`, `FacultyStudentAssignment`, `AssignmentHistory` |
| OD | `ODRequest`, `ODParticipant`, `ODApproval`, `ODDocument` |
| Attendance *(uncommitted)* | `AttendanceSyncJob`, `AttendanceBatch`, `AttendanceStagingRow`, `AttendanceDaily`, `AttendanceStatusMapping`, `AttendanceMonthlySource` |
| Placements | `Company`, `JobOpportunity`, `OpportunityEligibility`, `JobApplication`, `InterviewSchedule`, `ResumeDocument` |
| Dev intelligence | `StudentGitHubConnection`, `GitHubRepository`, `StudentProject`, `ProjectEvidence`, `ProjectVerification`, `ProjectDeployment`, `DailySnapshot` |
| Communication | `Announcement`, `CampusEvent`, `EventRegistration`, `Notification`, `NotificationPreference` |

## 3. Models to add, by milestone

Grouped so each milestone is independently shippable.

### M2 — Staff master
`StaffProfile` — employee code, designation, joining date, qualification, department.
*Why:* `Admin` is a login identity, not an HR record. Faculty workload and accreditation
reporting both need a record that outlives an account.

### M4 — Regulations, sessions, examinations
- `AcademicRegulation` — regulation code, effective years, **versioned**, approval history.
- `AttendancePolicy` — minimum %, eligible sessions, OD treatment, medical leave,
  holidays, cancelled-class handling, rounding, effective dates, policy version.
  *Versioned and date-effective; never a hardcoded constant.*
- `AcademicSession` — one actually-conducted class: `classSubjectId`, date, period,
  `status` (HELD / CANCELLED / SUBSTITUTED / RESCHEDULED), `conductedByAdminId`.
- `SubjectAttendance` — `sessionId` × `userId` × status. **Derived from sessions, never
  from campus punches.**
- `InternalExam`, `ExamMark`, `MarkVerification`, `SemesterResult`, `ArrearRecord`.
  *No grading formula is invented — grade bands come from `AcademicRegulation`.*

### M5 — Documents
`DocumentAsset` as specified in the brief, **plus** a reconciliation of the four existing
`objectKey` holders. See `GOOGLE_DRIVE_PLAN.md` §4 — the recommendation is to let
`DocumentAsset` own storage and have existing models reference it, rather than duplicating
`driveFileId` across five tables.

### M6 — Student services
- Library: `Book`, `BookCopy`, `BookIssue`, `BookReservation`, `LibraryFine`.
- Hostel: `Hostel`, `HostelRoom`, `HostelAllocation`, `HostelComplaint`.
- Transport: `Vehicle`, `TransportRoute`, `RouteStop`, `TransportAllocation`, `Driver`.
- Support: `Grievance`, `GrievanceUpdate`, `DocumentRequest`.

### M8 — Finance
`FeeStructure`, `FeeComponent`, `StudentFeeAssignment`, `FeeDue`, `FeePayment`,
`Scholarship`, `ScholarshipAward`.
*Payment-gateway integration is out of scope until a provider is authorised; model
`FeePayment` so an external reference can be attached later without migration.*

### M7/M8 — Accreditation
`AccreditationCriterion`, `AccreditationEvidence` (referencing `DocumentAsset`).

## 4. Rules for every new model

1. **Additive only.** No column drop, no type narrowing, no table rename on a populated
   table. Production has real data.
2. **Index what you filter.** Every `where` clause the UI issues needs a supporting index.
3. **Policy is data, not code.** Anything an institution could change by resolution —
   attendance thresholds, grade bands, fine rates — is a versioned, date-effective row.
4. **History is append-only.** Corrections create a new record and keep the old.
5. **Reference, never embed.** Documents by `objectKey` / `DocumentAsset` id.
6. **Scope columns are denormalised deliberately.** `department` is copied onto
   `AttendanceDaily` so department-scoped queries need no join; follow that where a scoped
   dashboard would otherwise join three tables.

## 5. Migration discipline

```bash
npx prisma migrate diff --from-url "$DIRECT_URL" \
  --to-schema-datamodel prisma/schema.prisma --script   # review first
npx prisma migrate deploy                                # then apply
```

The build does **not** run `db push`. A migration must be applied deliberately before the
code that needs it is deployed, or the new routes 500. Review every generated migration for
`DROP`, `TRUNCATE` and `ALTER … DROP` before applying — the generator has already been
observed sweeping unrelated pre-existing drift into a diff.
