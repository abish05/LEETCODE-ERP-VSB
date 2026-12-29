import type { Role, UserStatus } from "@prisma/client";

/**
 * Pure field-level merge planner for Intelligent Bulk Import.
 * Zero Prisma / Next.js imports so every merge rule is exhaustively unit-tested.
 */

export type ImportMode = "add_only" | "fill_missing" | "update_provided";

export type MergeFieldName =
  | "name"
  | "department"
  | "year"
  | "section"
  | "role"
  | "leetcodeUsername"
  | "email"
  | "githubUrl"
  | "linkedinUrl"
  | "status"
  | "idCardNo"
  | "dateOfBirth"
  | "phone";

export interface IncomingUserRow {
  rowNumber: number;
  registerNo: string;
  name: string | null;
  department: string | null;
  year: string | null;
  section: string | null;
  role: Role | null;
  leetcodeUsername: string | null;
  email: string | null;
  githubUrl: string | null;
  linkedinUrl: string | null;
  status: UserStatus | null;
  idCardNo: string | null;
  /** ISO `YYYY-MM-DD`. */
  dateOfBirth: string | null;
  phone: string | null;
}

export interface ExistingUserSnapshot {
  id: string;
  registerNo: string;
  name: string;
  department: string;
  year: string | null;
  section: string | null;
  role: Role;
  leetcodeUsername: string;
  email: string | null;
  githubUrl: string | null;
  linkedinUrl: string | null;
  status: UserStatus;
  idCardNo: string | null;
  /** ISO `YYYY-MM-DD`, so comparison never depends on a timezone. */
  dateOfBirth: string | null;
  phone: string | null;
  /** True when StudentAccount has already bound a verified M365 email. */
  hasBoundStudentEmail?: boolean;
}

export interface FieldDiff {
  field: MergeFieldName;
  before: string | null;
  after: string;
  kind: "fill" | "overwrite";
  sensitive: boolean;
}

export interface RowIssueLike {
  rowNumber: number;
  registerNo: string;
  leetcodeUsername: string;
  reason: string;
  kind: "invalid" | "duplicate";
}

export interface PlannedRow {
  rowNumber: number;
  registerNo: string;
  existingUserId?: string;
  action: "create" | "enrich" | "update" | "skip";
  createData?: {
    registerNo: string;
    name: string;
    department: string;
    year: string | null;
    section: string | null;
    role: Role;
    leetcodeUsername: string;
    email: string | null;
    githubUrl: string | null;
    linkedinUrl: string | null;
    status: UserStatus;
    idCardNo: string | null;
    dateOfBirth: string | null;
    phone: string | null;
  };
  updateData?: Partial<Record<MergeFieldName, string | null>>;
  diffs: FieldDiff[];
  blockedConflicts: FieldDiff[];
  skipReason?: string;
}

export interface MergePlanSummary {
  totalParsed: number;
  toCreate: number;
  toEnrich: number;
  toUpdate: number;
  withConflicts: number;
  skipped: number;
  duplicates: number;
  invalid: number;
  changedFieldCounts: Record<string, number>;
}

const ALWAYS_SENSITIVE: ReadonlySet<MergeFieldName> = new Set([
  "department",
  "role",
  "leetcodeUsername",
  // Flipping a real person to INACTIVE removes them from every report and
  // every sync. That is not something a stray spreadsheet cell should do.
  "status",
  // Personal details. Filling a blank one is routine; replacing a stored
  // date of birth, phone number or ID card number means the record was
  // wrong before or is being corrupted now, and either way a human should
  // look at it rather than a spreadsheet deciding silently.
  "idCardNo",
  "dateOfBirth",
  "phone",
]);

function isEmpty(value: string | null | undefined): boolean {
  return value === null || value === undefined || value.trim() === "";
}

function normalizeCompare(field: MergeFieldName, value: string | null | undefined): string {
  if (isEmpty(value)) return "";
  const trimmed = value!.trim();
  if (field === "email" || field === "leetcodeUsername") return trimmed.toLowerCase();
  if (
    field === "department" ||
    field === "section" ||
    field === "role" ||
    field === "status" ||
    field === "idCardNo"
  ) {
    return trimmed.toUpperCase();
  }
  return trimmed;
}

function isSensitiveField(field: MergeFieldName, existing: ExistingUserSnapshot): boolean {
  if (ALWAYS_SENSITIVE.has(field)) return true;
  if (field === "email" && existing.hasBoundStudentEmail) return true;
  return false;
}

const MERGE_FIELDS: readonly MergeFieldName[] = [
  "name",
  "department",
  "year",
  "section",
  "role",
  "leetcodeUsername",
  "email",
  "githubUrl",
  "linkedinUrl",
  "status",
  "idCardNo",
  "dateOfBirth",
  "phone",
];

/**
 * Computes the exact field-level merge plan for a batch of parsed spreadsheet rows.
 * Never mutates the database and never replaces populated values with empty values.
 */
export function computeUserMergePlan(params: {
  rows: IncomingUserRow[];
  existingByRegisterNo: Map<string, ExistingUserSnapshot>;
  existingByUsername: Map<string, ExistingUserSnapshot>;
  existingByEmail?: Map<string, ExistingUserSnapshot>;
  /** Keyed by upper-cased ID card number. */
  existingByIdCardNo?: Map<string, ExistingUserSnapshot>;
  mode: ImportMode;
  allowSensitiveOverwrite: boolean;
  parserIssues?: RowIssueLike[];
}): {
  planned: PlannedRow[];
  issues: RowIssueLike[];
  summary: MergePlanSummary;
} {
  const {
    rows,
    existingByRegisterNo,
    existingByUsername,
    existingByEmail,
    existingByIdCardNo,
    mode,
    allowSensitiveOverwrite,
    parserIssues = [],
  } = params;

  const planned: PlannedRow[] = [];
  const issues: RowIssueLike[] = [...parserIssues];
  const claimedUsernames = new Map<string, string>(); // lower username -> registerNo
  const claimedEmails = new Map<string, string>(); // lower email -> registerNo
  const claimedIdCards = new Map<string, string>(); // upper ID card -> registerNo
  const changedFieldCounts: Record<string, number> = {};

  let toCreate = 0;
  let toEnrich = 0;
  let toUpdate = 0;
  let withConflicts = 0;
  let skipped = 0;

  for (const row of rows) {
    const existing = existingByRegisterNo.get(row.registerNo);

    // Guard cross-user LeetCode handle collision.
    if (row.leetcodeUsername) {
      const key = row.leetcodeUsername.toLowerCase();
      const dbOwner = existingByUsername.get(key);
      if (dbOwner && (!existing || dbOwner.id !== existing.id)) {
        issues.push({
          rowNumber: row.rowNumber,
          registerNo: row.registerNo,
          leetcodeUsername: row.leetcodeUsername,
          reason: `LeetCode username "${row.leetcodeUsername}" is already assigned to ${dbOwner.registerNo}`,
          kind: "duplicate",
        });
        continue;
      }
      const batchOwner = claimedUsernames.get(key);
      if (batchOwner && batchOwner !== row.registerNo) {
        issues.push({
          rowNumber: row.rowNumber,
          registerNo: row.registerNo,
          leetcodeUsername: row.leetcodeUsername,
          reason: `LeetCode username "${row.leetcodeUsername}" conflicts with row for ${batchOwner}`,
          kind: "duplicate",
        });
        continue;
      }
    }

    // Guard cross-user ID card collision. The column is unique in the
    // database, so without this the whole chunk's write fails with a
    // constraint error naming no row; here the offending row is named and
    // every other row still lands.
    if (row.idCardNo) {
      const cardKey = row.idCardNo.toUpperCase();
      const cardOwner = existingByIdCardNo?.get(cardKey);
      if (cardOwner && (!existing || cardOwner.id !== existing.id)) {
        issues.push({
          rowNumber: row.rowNumber,
          registerNo: row.registerNo,
          leetcodeUsername: row.leetcodeUsername ?? "",
          reason: `ID card number ${row.idCardNo} is already assigned to ${cardOwner.registerNo}`,
          kind: "duplicate",
        });
        continue;
      }
      const cardBatchOwner = claimedIdCards.get(cardKey);
      if (cardBatchOwner && cardBatchOwner !== row.registerNo) {
        issues.push({
          rowNumber: row.rowNumber,
          registerNo: row.registerNo,
          leetcodeUsername: row.leetcodeUsername ?? "",
          reason: `ID card number ${row.idCardNo} conflicts with row for ${cardBatchOwner}`,
          kind: "duplicate",
        });
        continue;
      }
      claimedIdCards.set(cardKey, row.registerNo);
    }

    // Guard cross-user email collision when email is supplied.
    if (row.email && existingByEmail) {
      const emailKey = row.email.toLowerCase();
      const emailOwner = existingByEmail.get(emailKey);
      if (emailOwner && (!existing || emailOwner.id !== existing.id)) {
        issues.push({
          rowNumber: row.rowNumber,
          registerNo: row.registerNo,
          leetcodeUsername: row.leetcodeUsername ?? "",
          reason: `Email "${row.email}" is already assigned to ${emailOwner.registerNo}`,
          kind: "duplicate",
        });
        continue;
      }
      const batchEmailOwner = claimedEmails.get(emailKey);
      if (batchEmailOwner && batchEmailOwner !== row.registerNo) {
        issues.push({
          rowNumber: row.rowNumber,
          registerNo: row.registerNo,
          leetcodeUsername: row.leetcodeUsername ?? "",
          reason: `Email "${row.email}" appears on another row (${batchEmailOwner})`,
          kind: "duplicate",
        });
        continue;
      }
    }

    // ── Case A: New user (registerNo does not exist in DB) ───────────
    if (!existing) {
      const missing: string[] = [];
      if (isEmpty(row.name)) missing.push("Name");
      if (isEmpty(row.department)) missing.push("Department");
      if (isEmpty(row.leetcodeUsername)) missing.push("LeetCode Username");
      if (missing.length > 0) {
        issues.push({
          rowNumber: row.rowNumber,
          registerNo: row.registerNo,
          leetcodeUsername: row.leetcodeUsername ?? "",
          reason: `New user is missing required field(s): ${missing.join(", ")}`,
          kind: "invalid",
        });
        continue;
      }

      const role: Role = row.role ?? "STUDENT";
      const createData = {
        registerNo: row.registerNo,
        name: row.name!.trim(),
        department: row.department!.trim(),
        year: role === "STAFF" ? null : row.year,
        section: role === "STAFF" ? null : row.section,
        role,
        leetcodeUsername: row.leetcodeUsername!.trim(),
        email: row.email ? row.email.trim().toLowerCase() : null,
        githubUrl: row.githubUrl,
        linkedinUrl: row.linkedinUrl,
        // A new row with no Status cell is an active user — matching the
        // column default rather than inventing a state the sheet never gave.
        status: row.status ?? "ACTIVE",
        idCardNo: row.idCardNo,
        dateOfBirth: row.dateOfBirth,
        phone: row.phone,
      };
      claimedUsernames.set(createData.leetcodeUsername.toLowerCase(), row.registerNo);
      if (createData.email) claimedEmails.set(createData.email, row.registerNo);

      planned.push({
        rowNumber: row.rowNumber,
        registerNo: row.registerNo,
        action: "create",
        createData,
        diffs: [],
        blockedConflicts: [],
      });
      toCreate++;
      continue;
    }

    // ── Case B: Existing user in `add_only` mode -> skip ─────────────
    if (mode === "add_only") {
      skipped++;
      planned.push({
        rowNumber: row.rowNumber,
        registerNo: row.registerNo,
        existingUserId: existing.id,
        action: "skip",
        diffs: [],
        blockedConflicts: [],
        skipReason: "Already exists (Add new users only mode)",
      });
      continue;
    }

    // ── Case C: Existing user in `fill_missing` or `update_provided` ─
    const effectiveRole: Role =
      mode === "update_provided" && allowSensitiveOverwrite && row.role
        ? row.role
        : existing.role;

    const updateData: Partial<Record<MergeFieldName, string | null>> = {};
    const diffs: FieldDiff[] = [];
    const blockedConflicts: FieldDiff[] = [];

    for (const field of MERGE_FIELDS) {
      const incomingRaw = row[field];
      // Never replace existing populated data with empty/null/whitespace!
      if (isEmpty(incomingRaw)) continue;

      // Staff never carry year or section.
      if (effectiveRole === "STAFF" && (field === "year" || field === "section")) {
        continue;
      }

      const incomingValue =
        field === "email"
          ? incomingRaw!.trim().toLowerCase()
          : incomingRaw!.trim();
      const existingRaw = existing[field];
      const existingVal = isEmpty(existingRaw) ? null : String(existingRaw).trim();

      if (normalizeCompare(field, existingVal) === normalizeCompare(field, incomingValue)) {
        continue; // Identical — no change needed.
      }

      const sensitive = isSensitiveField(field, existing);

      if (existingVal === null) {
        // Fill missing field — always allowed in both fill_missing & update_provided!
        updateData[field] = incomingValue;
        diffs.push({
          field,
          before: null,
          after: incomingValue,
          kind: "fill",
          sensitive,
        });
      } else {
        // Conflict: both DB and incoming spreadsheet have different non-empty values.
        const diff: FieldDiff = {
          field,
          before: existingVal,
          after: incomingValue,
          kind: "overwrite",
          sensitive,
        };

        if (mode === "fill_missing") {
          blockedConflicts.push(diff);
        } else if (sensitive && !allowSensitiveOverwrite) {
          blockedConflicts.push(diff);
        } else {
          updateData[field] = incomingValue;
          diffs.push(diff);
        }
      }
    }

    if (blockedConflicts.length > 0) withConflicts++;

    if (Object.keys(updateData).length === 0) {
      skipped++;
      planned.push({
        rowNumber: row.rowNumber,
        registerNo: row.registerNo,
        existingUserId: existing.id,
        action: "skip",
        diffs: [],
        blockedConflicts,
        skipReason:
          blockedConflicts.length > 0
            ? "Conflicting fields preserved (not overwritten)"
            : "Already up to date",
      });
      continue;
    }

    // Track claimed username/email if updated.
    if (updateData.leetcodeUsername) {
      claimedUsernames.set(updateData.leetcodeUsername.toLowerCase(), row.registerNo);
    }
    if (updateData.email) {
      claimedEmails.set(updateData.email.toLowerCase(), row.registerNo);
    }

    for (const d of diffs) {
      changedFieldCounts[d.field] = (changedFieldCounts[d.field] ?? 0) + 1;
    }

    const hasOverwrite = diffs.some((d) => d.kind === "overwrite");
    const action: "enrich" | "update" = hasOverwrite ? "update" : "enrich";
    if (action === "update") toUpdate++;
    else toEnrich++;

    planned.push({
      rowNumber: row.rowNumber,
      registerNo: row.registerNo,
      existingUserId: existing.id,
      action,
      updateData,
      diffs,
      blockedConflicts,
    });
  }

  return {
    planned,
    issues,
    summary: {
      totalParsed: rows.length,
      toCreate,
      toEnrich,
      toUpdate,
      withConflicts,
      skipped,
      duplicates: issues.filter((i) => i.kind === "duplicate").length,
      invalid: issues.filter((i) => i.kind === "invalid").length,
      changedFieldCounts,
    },
  };
}
