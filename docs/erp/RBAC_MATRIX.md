# RBAC Matrix

## 1. Current state (verified)

`AdminRole` has **5** values: `SUPER_ADMIN`, `ADMIN`, `PRINCIPAL`, `HOD`, `STAFF`.
`PERMISSION_CATALOG` has **53** keys across 7 modules.
**59 files** branch on `AdminRole`.

Enforcement path:

```
requirePermission(key, { minScope, resource })
   └─ requireAuth()                      session valid, account active
   └─ checkAdminPermission(admin, key)
        └─ getEffectivePermissionsForAdmin(admin)
             ├─ role grants  (RolePermission, 30 s cache)
             └─ per-account overrides  (AdminPermissionOverride)   ← newly wired
   └─ denial ⇒ ACCESS_DENIED_RBAC audit + 403
```

Scope ladder: `OWN < ASSIGNED < DEPARTMENT < INSTITUTION`.

## 2. The 11-role problem

The brief names 11 actors. The enum has 5. Adding six values means a migration plus an
audit of all 59 role-branching files, and it hardcodes org structure into a type.

**The brief itself resolves this:** *"Do not introduce a new AdminRole enum without
architectural justification."*

### Recommendation: bundles over enum values

| Brief actor | Implementation |
|---|---|
| SUPER_ADMIN | existing role |
| ADMIN | existing role |
| PRINCIPAL | existing role |
| HOD | existing role |
| CLASS_STAFF | existing `STAFF` + `FacultyClassAssignment` (already how class scope works) |
| SUBJECT_FACULTY | existing `STAFF` + `ClassSubject` allocation |
| **OS_OFFICE_ATTENDANCE_ADMIN** | **bundle** of `attendance.*` keys via override |
| PLACEMENT_OFFICER | **bundle** of `placements.*` |
| LIBRARIAN | **bundle** of `library.*` |
| HOSTEL_WARDEN | **bundle** of `hostel.*` + assignment row |
| TRANSPORT_ADMIN | **bundle** of `transport.*` |

A bundle is a named constant of permission keys that Super Admin grants to a specific
account. It is least-privilege by construction, revocable per person, fully audited through
`PermissionChangeAudit`, and touches **none** of the 59 role-branching files.

Add an enum value only when a role needs behaviour that is genuinely structural rather than
a set of capabilities. None of the seven above do.

## 3. OS_OFFICE_ATTENDANCE_ADMIN (implemented, uncommitted)

```
attendance.read            attendance.export
attendance.sync_execute    attendance.publish
attendance.mapping_manage  attendance.errors_resolve
attendance.correct
```

Granted at `INSTITUTION` scope via `POST /api/permissions/overrides`
(`bundle: "OS_OFFICE_ATTENDANCE"`).

**Escalation is closed by design.** The endpoint accepts only keys that appear in a
registered bundle (`GRANTABLE_KEYS`). An unrestricted override endpoint would let its
holder grant themselves `permissions.manage` or `roles.manage` and take full control. OS
Office therefore cannot reach Entra configuration, administrator management, database
credentials or audit clearing — those stay role-gated.

## 4. Override activation plan (brief §"safe activation plan")

`ENABLE_PERMISSION_OVERRIDES` is currently unset, so overrides are inert — the code path
short-circuits to role-only resolution. Activating it globally in one step is the risk the
brief warns about. Staged plan:

1. **Verify inertness.** With the flag off, confirm `getEffectivePermissionsForAdmin`
   returns the role map unchanged. (Covered by `__tests__/attendance.test.ts`.)
2. **Enable in preview only.** Set the flag on a Vercel preview deployment pointed at a
   Neon branch. No production account is affected.
3. **Grant one bundle to one test account.** Confirm it gains exactly the seven attendance
   keys and nothing else — explicitly assert `roles.manage` and `permissions.manage`
   remain denied.
4. **Confirm revocation.** Revoke, confirm access disappears within the 30 s cache TTL.
5. **Enable in production.** No override rows exist yet, so enabling the flag changes
   nobody's access on day one — it only makes future grants effective.
6. **Grant to the real OS Office account**, recorded in `PermissionChangeAudit`.

Step 5 is the key property: because the table is empty, the flag is a no-op at the moment
it is turned on. There is no window in which it silently widens anyone's access.

## 5. Scope defaults for new modules

| Permission family | SUPER_ADMIN | ADMIN | PRINCIPAL | HOD | STAFF |
|---|---|---|---|---|---|
| `attendance.read` | INSTITUTION | INSTITUTION | INSTITUTION | DEPARTMENT | ASSIGNED |
| `attendance.sync_execute` | INSTITUTION | INSTITUTION | — | — | — |
| `exams.marks_enter` *(M4)* | INSTITUTION | INSTITUTION | — | DEPARTMENT | ASSIGNED |
| `exams.marks_verify` *(M4)* | INSTITUTION | INSTITUTION | INSTITUTION | DEPARTMENT | — |
| `library.*` *(M6)* | INSTITUTION | INSTITUTION | read | read | — |
| `hostel.*` *(M6)* | INSTITUTION | INSTITUTION | read | — | — |
| `transport.*` *(M6)* | INSTITUTION | INSTITUTION | read | — | — |
| `finance.*` *(M8)* | INSTITUTION | INSTITUTION | read | — | — |

`STAFF` defaults to `ASSIGNED`, never `DEPARTMENT` — class staff see their own classes,
which is tighter and matches `FacultyClassAssignment`.

## 6. Student authorisation

Students never carry permission keys. `requireStudent()` yields a `userId`, and every query
is pinned to it. There is no request parameter by which a student can address another
student's record. This is asserted in `__tests__/student-binding-security.test.ts` and must
remain true for every new student route.

## 7. Testing requirement

Every module adds, at minimum:
- a denied-by-default assertion for each new key across all five roles;
- a cross-department denial (HOD cannot reach another department);
- a cross-assignment denial (class staff cannot reach an unassigned class);
- a cross-student denial (student cannot reach another student).
