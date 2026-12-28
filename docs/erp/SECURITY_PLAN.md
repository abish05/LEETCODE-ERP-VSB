# Security Plan

## 1. What is already strong

- **Fail-closed authorisation.** `requirePermission` denies on any error, including an
  exception inside the permission lookup. Department-scoped roles with no assigned
  department are denied, not widened.
- **Denials are evidence.** Every refusal writes `ACCESS_DENIED_RBAC` with actor, resource
  and requested scope.
- **Sessions are hashed at rest.** `AdminSession.sessionTokenHash` stores a SHA-256 digest,
  so a read-only database compromise cannot replay a cookie.
- **Host isolation.** Student and management portals are separate origins, asserted in
  `__tests__/unified-portal.test.ts`.
- **Constant-time secret comparison** for agent and cron bearers (`timingSafeEqual`), with
  a length check first.
- **SSRF protection** exists (`lib/ssrf.ts`) for deployment reachability probes.
- **Student queries are identity-pinned.** No request parameter addresses another student.

## 2. Risks this programme introduces

| # | Risk | Mitigation |
|---|---|---|
| R1 | Override endpoint becomes an escalation path | Allowlist: only keys in a registered bundle are grantable. `roles.manage` / `permissions.manage` can never be overridden. |
| R2 | Drive URL leaks become data leaks | Files shared with nobody; all reads proxied through a permission check; never `anyoneWithLink`. |
| R3 | Service-account key exposure | Server-only env var; never in a bundle, response or log. Rotation owner recorded. |
| R4 | Malicious upload | Validate by file signature not browser MIME; size caps; archive-bomb guard; scanning when a provider is selected. |
| R5 | Attendance tampering | Raw staging immutable; corrections append; publication audited with actor and range. |
| R6 | Biometric privacy | Only computed status and punch times ingested. **No templates, ever.** |
| R7 | Cross-department leakage in new modules | Every new route goes through `resolveDepartmentScope`; every module ships a cross-department denial test. |
| R8 | Mass data exposure via export | Exports obey the caller's scope; export actions are audited. |
| R9 | Agent machine compromise | Agent holds only a push secret and a read-only Oracle credential; it cannot read other students' data back out. |
| R10 | Migration applied to wrong database | Review generated SQL for `DROP`/`TRUNCATE` before every apply; prefer a Neon branch first. |

## 3. Non-negotiable rules

1. Authorisation is server-side. Hiding a control in the UI is presentation, never
   protection.
2. No binaries in Neon.
3. Raw biometric records are read-only; CONTROL UNIT never writes to Oracle.
4. No fingerprint or facial template is read, stored or transmitted.
5. Secrets fail closed — a missing or short secret denies, never allows.
6. Additive migrations only against production.
7. Every destructive or cross-boundary action is audited with actor, target and reason.

## 4. Testing the boundary

Per module, minimum:

- each new permission key denied by default for every role that should not hold it;
- HOD blocked from another department;
- class staff blocked from an unassigned class;
- student blocked from another student;
- unauthenticated request rejected;
- download/preview re-checks permission, not just the original upload.

## 5. Known gaps

- **No integration or E2E tests.** 11 pure-function test files cover 90 routes. Guards are
  reasoned about, not exercised end-to-end. Playwright coverage of the authorisation
  boundary is the highest-value addition and is scheduled for M9.
- **No malware scanner selected** — uploads rely on allowlisting until one is.
- **No rate limiting** on authenticated routes.
- **Central attendance PC is a personal machine** — single point of failure and an
  unmanaged trust anchor.
