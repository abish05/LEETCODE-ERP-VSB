# Implementation Roadmap

Each milestone is independently shippable, independently testable, and gated on the quality
checks in §Gate. Milestones are ordered by genuine dependency, not ambition.

## Gate (every milestone)

```bash
npm test && npm run typecheck && npm run lint && npx prisma validate && npm run build
git diff --check
```

Plus: additive migration reviewed for `DROP`/`TRUNCATE`; RBAC denial tests added;
documentation updated; PR opened — **never merged or deployed without authorisation**.

---

## M0 — Discovery *(this milestone)*
Repository audit, architecture, database design, RBAC matrix, integration register,
security plan, Drive plan, attendance plan, roadmap. **Documentation only — no schema or
route changes.**
*Acceptance:* nine documents in `docs/erp/`, feature branch created, existing work preserved.

## M1 — Finish and land attendance *(recommended next)*
The work is already built and tested; it is the shortest path to a working ERP capability.
- Apply `20261228120000_attendance_core` (Neon branch first).
- Set `ATTENDANCE_AGENT_SECRET`, `ENABLE_PERMISSION_OVERRIDES` per `RBAC_MATRIX.md` §4.
- Add the device registry model the brief requires.
- Commit, PR.
*Acceptance:* OS Office account (via bundle, not Admin) queues a sync; agent CSV run
publishes; student sees own attendance; unconfirmed codes excluded from percentages.

## M2 — Staff master & faculty administration
`StaffProfile`; faculty directory; workload view; subject allocation surfaced.
*Acceptance:* a faculty member exists as an HR record independent of a login account.

## M3 — Academic regulations & attendance policy
`AcademicRegulation`, `AttendancePolicy` — versioned, date-effective, approval history.
Replace `DEFAULT_ATTENDANCE_POLICY` with a database lookup.
*Acceptance:* changing the threshold is a data change, not a deploy. **Blocks any official
shortage report.**

## M4 — Sessions, subject attendance, examinations
`AcademicSession` (held/cancelled/substituted), `SubjectAttendance`, `InternalExam`,
`ExamMark`, `MarkVerification`, `SemesterResult`, `ArrearRecord`.
*Acceptance:* subject attendance derives from conducted sessions, never campus punches;
grade bands come from the regulation, not code.

## M5 — Document storage (Google Drive)
`DocumentAsset`, folder service, upload pipeline, compression, access proxy,
reconciliation. Backfill existing `objectKey` holders.
*Acceptance:* a document uploads, compresses, lands in the Shared Drive, and is
downloadable **only** through a permission check. Orphan sweep reports, never deletes.

## M6 — Student services
Library, Hostel, Transport, Grievances, Document requests.
*Acceptance:* each module is either fully operational or clearly labelled unconfigured —
no shells pretending to work.

## M7 — Placement depth & institutional intelligence
Drive rounds, offers, internships; faculty workload; department analytics;
accreditation evidence.

## M8 — Finance
Fee structures, dues, scholarships, receipts. Gateway deferred until authorised.

## M9 — Hardening
Playwright authorisation E2E, rate limiting, WCAG 2.2 AA audit, performance budget,
reduced-motion, dark theme parity.

---

## Sequencing notes

- **M3 gates anything official.** Shortage lists, eligibility decisions and results all
  depend on a policy the institution has actually approved. Shipping M4 before M3 produces
  numbers nobody can stand behind.
- **M5 gates certificates, OD documents and resumes.** Those models already write
  `objectKey` with nothing behind it.
- **M1 is deliberately first** because it is finished work sitting in a branch. Leaving it
  uncommitted is pure risk.
- Executive Command Centre and Institutional Intelligence are last by design: they
  aggregate everything above.

## What this roadmap refuses to do

- Implement all 18 modules in one change.
- Create empty modules that appear operational.
- Invent university grading rules, attendance thresholds, or Oracle schema.
- Claim biometric or Drive connectivity before testing against real infrastructure.
