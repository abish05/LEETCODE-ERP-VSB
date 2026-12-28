# Integration Register

Every external dependency, its auth model, its owner, and its current state.

| # | Integration | Purpose | Auth | State |
|---|---|---|---|---|
| 1 | **Microsoft Entra ID** | Staff identity | OIDC, tenant-pinned | **Live** |
| 2 | **Neon PostgreSQL** | Primary datastore | Connection string, pooled + direct | **Live** |
| 3 | **Vercel** | Hosting, env, preview deploys | Platform | **Live** |
| 4 | **GitHub Actions** | Scheduled sync jobs | `CRON_SECRET`, repo secrets | **Live** |
| 5 | **LeetCode public GraphQL** | Student coding stats | None (public) | **Live** |
| 6 | **GitHub API** | Repository intelligence | `GITHUB_API_TOKEN` | **Live** |
| 7 | **Microsoft Graph** | Directory sync | App registration | **Live** |
| 8 | **eTimeTrackLite / Oracle** | Biometric attendance | Oracle read-only user | **Contract only — schema unconfirmed** |
| 9 | **Windows Sync Agent** | Oracle → CONTROL UNIT | `ATTENDANCE_AGENT_SECRET` | **Built, not deployed** |
| 10 | **Google Drive** | Document bytes | Service account + Shared Drive | **Planned, not started** |
| 11 | **Cloudflare R2** | Alternative document storage | `R2_*` | **Scaffold only, inert** |
| 12 | Malware scanning | Upload safety | TBD | **Not selected** |
| 13 | Payment gateway | Fee collection | TBD | **Not authorised** |

## Per-integration notes

### 8 · eTimeTrackLite / Oracle — **highest-risk dependency**
No table or column name is confirmed. The agent ships a placeholder query marked
`verified: false`. Required: a read-only Oracle account, the connect string, and a DBA
confirming the extraction query. Until then the pipeline runs from CSV.
**Never modifies source records. Never reads biometric templates.**

### 9 · Windows Sync Agent
Needs a campus machine that is powered on when the sync runs, with LAN access to Oracle and
outbound HTTPS to CONTROL UNIT. Currently the "central computer" is a personal Windows PC —
that is a single point of failure and should become a managed machine before this is relied
upon operationally.

### 10 · Google Drive
Before first use, record: Workspace domain, Shared Drive ID, service-account address, key
rotation owner, quota ceiling, and recovery contact. See `GOOGLE_DRIVE_PLAN.md`.

### 12 · Malware scanning
The brief requires scanning "where available". No provider is chosen. Until one is, uploads
are restricted to a validated MIME allowlist with signature checking, and that limitation
is stated in the UI rather than implied away.

### 13 · Payment gateway
Out of scope until authorised. `FeePayment` is modelled so an external reference can be
attached later without a migration.

## Secret handling

All secrets live in Vercel environment variables or GitHub repository secrets. None appear
in the repository, in a client bundle, or in a log line. `ATTENDANCE_AGENT_SECRET` is
rejected below 16 characters — the server fails closed rather than open.
