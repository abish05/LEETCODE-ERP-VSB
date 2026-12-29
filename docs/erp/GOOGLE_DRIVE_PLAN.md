> **Superseded on 2026-12-29.** The college runs Microsoft 365, not Google
> Workspace: mail for `vsbcetc.edu.in` and `vsbcetc.org` both route to
> `mail.protection.outlook.com`. Documents go to SharePoint via Microsoft
> Graph instead, which the institution already owns and which authenticates
> against the same Entra tenant the portal uses. The storage-neutral parts of
> this plan — the folder tree, the upload pipeline, the access rules — carried
> over unchanged; only the provider did not. See `SETUP_RUNBOOK.md` Part B.

# Google Drive Integration Plan

## 1. Current reality

No document storage exists. `lib/storage.ts` validates MIME type, size and path traversal
and generates random object keys — but there is **no SDK, no upload, no download**.
`R2_*` env vars are declared and empty. `isR2StorageConfigured()` returns false.

Four models already carry `objectKey` + `mimeType` + `sizeBytes` and no bytes:
`ODDocument`, `ProjectEvidence`, `ResumeDocument`, `StudentCertificate`.

**The brief's rule "never store binaries in Neon" is already satisfied by design.** What is
missing is anything that stores the bytes somewhere.

## 2. Decision required: Drive vs R2

| | Google Drive | Cloudflare R2 |
|---|---|---|
| Already designed for | — | `lib/storage.ts`, `R2_*` env |
| Cost at college scale | free within Workspace quota | free tier, then cheap |
| Staff can open files directly | yes, in Drive UI | no |
| Per-file ACL | native, but a second permission system to keep in sync | none — app is sole gatekeeper |
| Link leakage risk | **high** — a Drive URL may itself grant access | low — keys are opaque, app-gated |
| API quota | per-user/day limits, 403 on burst | effectively none |
| Latency from Vercel | OAuth + metadata round trips | single S3 PUT |

**Recommendation: Google Drive, as the brief specifies**, because the college already owns
Workspace and staff expect to find documents in Drive. But adopt it with two hard rules:

1. **Drive permissions are not the authorisation model.** Files are owned by a Shared
   Drive and shared with *nobody*. Every read goes through CONTROL UNIT, which checks
   permission and then streams the bytes. A Drive URL is never handed to a browser.
2. **Never `anyoneWithLink`.** Not as a default, not as a convenience, not for previews.

If Workspace turns out to be unavailable, R2 is the fallback and `lib/storage.ts` already
anticipates it — which is why the seam below is storage-agnostic.

## 3. Ownership and authentication

- **Shared Drive**, owned by the college Workspace, not a personal account. A personal
  account takes its files when the person leaves.
- **Service account** with domain-wide delegation, added as a Content Manager on the
  Shared Drive.
- Private key in Vercel environment variables, **server-side only**. It must never appear
  in a client bundle, an API response, or a log line.
- Document owner, quota holder and recovery contact recorded in
  `INTEGRATION_REGISTER.md` before the first upload.

## 4. Schema approach — reuse the `objectKey` seam

The brief specifies a `DocumentAsset` model. Rather than adding `driveFileId` to five
tables, make `DocumentAsset` the single storage record and have existing models point at it:

```
DocumentAsset (id, ownerId, ownerType, documentType, originalFileName, storedFileName,
               mimeType, originalFileSize, finalFileSize, driveFileId, driveFolderId,
               uploadStatus, verificationStatus, checksum, uploadedBy, uploadedAt,
               verifiedBy, verifiedAt, academicYear, metadata)
        ▲            ▲              ▲                 ▲
   ODDocument  ProjectEvidence  ResumeDocument  StudentCertificate
   (documentAssetId, nullable during migration)
```

Existing `objectKey` columns stay until every row is backfilled, then are retired in a
separate, later migration. Nothing is dropped while data still depends on it.

## 5. Folder structure

```
CONTROL UNIT - College ERP/
  Students/            Faculty & Staff/     Academics/
  Examinations/        Placements/          Certificates/
  OD Supporting Documents/                  Official Documents/
  Administrative Records/                   Library/
  Hostel/              Transport/           Archive/
```

Folders are created lazily and memoised by `driveFolderId` in a `DriveFolder` lookup, so a
concurrent upload cannot create a duplicate "Certificates" folder. Folder resolution is
idempotent and keyed by path.

## 6. Upload pipeline

```
Upload → Validate → Malware scan → Format detect → Compress →
Integrity verify → Drive upload → Neon metadata → Publish
```

- **Validate** by *actual* file signature, never the browser-supplied MIME type.
- **Compress** per the brief: PDF stream optimisation preserving signatures (keep the
  original if optimisation would invalidate one); quality-controlled JPEG; lossless PNG;
  embedded-media optimisation for OOXML with structure and formulas intact; ZIP validated
  against archive bombs, not blindly recompressed.
- **If the compressed output is larger, keep the original.** Record original size,
  final size, ratio and checksum either way.
- **Never silently convert formats.**
- Heavy compression runs as a **background job**, not inside a Vercel request. The
  established pattern is GitHub Actions or an agent — see `ERP_ARCHITECTURE.md` §4.

## 7. Access control

Every preview and every download re-checks permission at request time:

| Actor | May read |
|---|---|
| Student | own documents only |
| Class staff | documents for assigned classes |
| HOD | own department |
| Admin | per granted permission |
| Super Admin | institution-wide, audited |

Upload, replacement, verification and deletion are all audited. Sensitive document types
carry a stricter check than the general `documents.read`.

## 8. Failure handling

- **Orphans.** A Drive upload that succeeds while the Neon write fails leaves a file with
  no row. `document-reconciliation.ts` sweeps the Shared Drive against `DocumentAsset` and
  reports both orphaned files and dangling rows. It **reports**; it does not auto-delete.
- **Retries** are idempotent by checksum — re-uploading the same bytes must not create a
  second Drive file.
- **Temporary files** are cleaned on both success and failure paths.
- **No automatic deletion of originals** unless an approved retention policy allows it.

## 9. Honest limits

Nothing here is tested against a real Workspace account. Until it is, this document
describes a plan, not a working integration, and the module must be marked **unconfigured**
in the UI rather than appearing operational. Drive API quotas in particular are a known
unknown: a bulk certificate import could exceed per-day limits, and that needs measuring
against the real account before any bulk path ships.
