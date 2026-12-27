/**
 * Microsoft 365 Directory Sync helper (safe candidate matching only).
 * Pure matcher + Graph config check so security invariants are unit-tested.
 *
 * Security rules:
 * - Never auto-create canonical `User` records from Entra alone.
 * - Never grant `AdminRole` solely from email or unverified claims.
 * - Disabled M365 accounts flag access suspension, never delete history.
 */

export interface DirectoryUserRecord {
  entraTenantId: string;
  entraOid: string;
  upn: string | null;
  displayName: string | null;
  mail: string | null;
  departmentAttr: string | null;
  accountEnabled: boolean;
}

export interface DirectoryMatchResult {
  matchStatus: "AUTO_MATCHED" | "NEEDS_REVIEW" | "CONFLICT" | "UNMATCHED" | "DISABLED";
  suggestedUserId: string | null;
  suggestedAdminId: string | null;
  matchReason: string;
}

export function isGraphSyncConfigured(
  env: Record<string, string | undefined> = process.env,
): boolean {
  return Boolean(
    env.AUTH_MICROSOFT_ENTRA_ID_ID?.trim() &&
      env.AUTH_MICROSOFT_ENTRA_ID_SECRET?.trim() &&
      env.GRAPH_TENANT_ID?.trim(),
  );
}

/**
 * Classifies one M365 directory user against existing canonical records.
 * Priority: exact `(tid, oid)` -> unique verified email -> `NEEDS_REVIEW`/`UNMATCHED`.
 */
export function classifyDirectoryCandidate(params: {
  directoryUser: DirectoryUserRecord;
  studentByOid: Map<string, string>; // "tid:oid" -> userId
  adminByOid: Map<string, string>; // "tid:oid" -> adminId
  usersByEmail: Map<string, string[]>; // lower mail -> userId[]
  adminsByEmail: Map<string, string[]>; // lower mail -> adminId[]
}): DirectoryMatchResult {
  const { directoryUser, studentByOid, adminByOid, usersByEmail, adminsByEmail } = params;
  const oidKey = `${directoryUser.entraTenantId.toLowerCase()}:${directoryUser.entraOid.toLowerCase()}`;

  const matchedAdminId = adminByOid.get(oidKey) ?? null;
  const matchedStudentUserId = studentByOid.get(oidKey) ?? null;

  if (!directoryUser.accountEnabled) {
    return {
      matchStatus: "DISABLED",
      suggestedUserId: matchedStudentUserId,
      suggestedAdminId: matchedAdminId,
      matchReason: "M365 account is disabled — access should be suspended without deleting academic history.",
    };
  }

  if (matchedAdminId && matchedStudentUserId) {
    return {
      matchStatus: "CONFLICT",
      suggestedUserId: matchedStudentUserId,
      suggestedAdminId: matchedAdminId,
      matchReason: "Same Entra OID matched both an Admin and a StudentAccount.",
    };
  }

  if (matchedAdminId || matchedStudentUserId) {
    return {
      matchStatus: "AUTO_MATCHED",
      suggestedUserId: matchedStudentUserId,
      suggestedAdminId: matchedAdminId,
      matchReason: "Exact immutable (tenantId, objectId) match.",
    };
  }

  const email = (directoryUser.mail || directoryUser.upn || "").trim().toLowerCase();
  if (email) {
    const emailUsers = usersByEmail.get(email) ?? [];
    const emailAdmins = adminsByEmail.get(email) ?? [];

    if (emailUsers.length + emailAdmins.length > 1) {
      return {
        matchStatus: "CONFLICT",
        suggestedUserId: emailUsers[0] ?? null,
        suggestedAdminId: emailAdmins[0] ?? null,
        matchReason: `Ambiguous email "${email}" matched multiple records — manual review required.`,
      };
    }
    if (emailUsers.length === 1 || emailAdmins.length === 1) {
      return {
        matchStatus: "NEEDS_REVIEW",
        suggestedUserId: emailUsers[0] ?? null,
        suggestedAdminId: emailAdmins[0] ?? null,
        matchReason: "Unique email match — requires explicit admin approval before binding OID.",
      };
    }
  }

  return {
    matchStatus: "UNMATCHED",
    suggestedUserId: null,
    suggestedAdminId: null,
    matchReason: "No matching canonical User or Admin record found (never auto-created).",
  };
}
