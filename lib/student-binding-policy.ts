/**
 * Fail-closed student identity binding policy.
 *
 * Pure module (no Prisma/Next imports) so unit & regression tests exercise the
 * exact decision rules enforced by `auth.ts` and `/api/student/activate`.
 *
 * Security invariants:
 * - `VERIFIED_EMAIL` automatic binding is DISABLED by default and only enabled
 *   when `ENABLE_STUDENT_VERIFIED_EMAIL_AUTO_BIND === "true"`.
 * - `PENDING_REVERIFICATION` and `SUSPENDED` accounts can NEVER auto-rebind.
 * - Both `entraTenantId` and `entraOid` must match on existing bindings.
 * - `DirectoryMatchCandidate` conflicts, disabled accounts, rejected entries,
 *   cross-account OIDs, and duplicate non-rejected Entra identities block binding.
 */

export interface ExistingStudentBinding {
  id: string;
  userId: string;
  entraTenantId: string | null;
  entraOid: string | null;
  status: "PENDING_ACTIVATION" | "ACTIVE" | "SUSPENDED" | "PENDING_REVERIFICATION";
}

export interface DirectoryCandidateSnapshot {
  entraTenantId: string;
  entraOid: string;
  upn: string | null;
  mail: string | null;
  accountEnabled: boolean;
  matchStatus: string; // AUTO_MATCHED | NEEDS_REVIEW | CONFLICT | UNMATCHED | DISABLED
  suggestedUserId: string | null;
  suggestedAdminId: string | null;
  resolution: string | null; // APPROVED | REJECTED | IGNORED | null
}

/**
 * Automatic `VERIFIED_EMAIL` binding is opt-in and OFF by default.
 * Unresolved student identities fall through to administrator-issued activation codes.
 */
export function isVerifiedEmailAutoBindEnabled(
  env: Record<string, string | undefined> = process.env,
): boolean {
  return env.ENABLE_STUDENT_VERIFIED_EMAIL_AUTO_BIND?.trim() === "true";
}

/**
 * Returns true if an existing `StudentAccount` already carries a tenant ID or
 * object ID that differs from the incoming verified `(tid, oid)`.
 */
export function hasEntraBindingMismatch(
  existing: Pick<ExistingStudentBinding, "entraTenantId" | "entraOid">,
  tid: string,
  oid: string,
): boolean {
  const normTid = tid.trim().toLowerCase();
  const normOid = oid.trim().toLowerCase();

  if (existing.entraTenantId && existing.entraTenantId.trim().toLowerCase() !== normTid) {
    return true;
  }
  if (existing.entraOid && existing.entraOid.trim().toLowerCase() !== normOid) {
    return true;
  }
  return false;
}

export type AutoEmailBindDecision =
  | { allowed: true }
  | {
      allowed: false;
      outcome: "require_activation_code" | "deny_inactive" | "deny_identity_mismatch";
      reason:
        | "auto_bind_disabled"
        | "email_missing_or_unverified"
        | "ambiguous_or_unmatched_user"
        | "account_suspended"
        | "reverification_required"
        | "identity_mismatch"
        | "already_bound_to_other_state";
    };

/**
 * Decides whether a first-time `VERIFIED_EMAIL` automatic bind may proceed.
 * Always fails closed to activation-code flow or hard denial.
 */
export function evaluateAutoEmailBind(params: {
  autoBindEnabled: boolean;
  email: string | null;
  emailDomainVerified: boolean;
  matchedUserCount: number;
  existingAccount: ExistingStudentBinding | null;
  tid: string;
  oid: string;
}): AutoEmailBindDecision {
  if (!params.autoBindEnabled) {
    return {
      allowed: false,
      outcome: "require_activation_code",
      reason: "auto_bind_disabled",
    };
  }

  if (!params.email || params.emailDomainVerified !== true) {
    return {
      allowed: false,
      outcome: "require_activation_code",
      reason: "email_missing_or_unverified",
    };
  }

  if (params.matchedUserCount !== 1) {
    return {
      allowed: false,
      outcome: "require_activation_code",
      reason: "ambiguous_or_unmatched_user",
    };
  }

  const acc = params.existingAccount;
  if (acc) {
    if (hasEntraBindingMismatch(acc, params.tid, params.oid)) {
      return {
        allowed: false,
        outcome: "deny_identity_mismatch",
        reason: "identity_mismatch",
      };
    }

    if (acc.status === "SUSPENDED") {
      return {
        allowed: false,
        outcome: "deny_inactive",
        reason: "account_suspended",
      };
    }

    if (acc.status === "PENDING_REVERIFICATION") {
      return {
        allowed: false,
        outcome: "require_activation_code",
        reason: "reverification_required",
      };
    }

    if (acc.status !== "PENDING_ACTIVATION" || acc.entraOid !== null) {
      return {
        allowed: false,
        outcome: "require_activation_code",
        reason: "already_bound_to_other_state",
      };
    }
  }

  return { allowed: true };
}

export type DirectoryConflictCheckResult =
  | { blocked: false }
  | {
      blocked: true;
      reason:
        | "directory_account_disabled"
        | "directory_candidate_rejected"
        | "directory_oid_linked_to_other_record"
        | "directory_conflict_unresolved"
        | "directory_review_pending"
        | "duplicate_entra_identity";
      detail: string;
    };

/**
 * Evaluates staged `DirectoryMatchCandidate` rows before allowing any student
 * account binding (both gated `VERIFIED_EMAIL` and `ACTIVATION_CODE` paths).
 */
export function evaluateDirectoryCandidateConflicts(params: {
  mode: "auto_email" | "activation_code";
  tid: string;
  oid: string;
  targetUserId: string;
  email: string | null;
  candidates: DirectoryCandidateSnapshot[];
}): DirectoryConflictCheckResult {
  const normTid = params.tid.trim().toLowerCase();
  const normOid = params.oid.trim().toLowerCase();
  const selfKey = `${normTid}:${normOid}`;
  const normEmail = params.email?.trim().toLowerCase() || null;

  const isSameOid = (c: DirectoryCandidateSnapshot) =>
    c.entraTenantId.trim().toLowerCase() === normTid &&
    c.entraOid.trim().toLowerCase() === normOid;

  const matchesEmail = (c: DirectoryCandidateSnapshot) => {
    if (!normEmail) return false;
    return (
      c.mail?.trim().toLowerCase() === normEmail ||
      c.upn?.trim().toLowerCase() === normEmail
    );
  };

  // 1. Direct checks against the authenticating Entra (tid, oid) candidate.
  const selfCandidates = params.candidates.filter(isSameOid);
  for (const c of selfCandidates) {
    if (!c.accountEnabled || c.matchStatus === "DISABLED") {
      return {
        blocked: true,
        reason: "directory_account_disabled",
        detail: "Entra account is marked disabled in directory sync.",
      };
    }
    if (c.resolution === "REJECTED") {
      return {
        blocked: true,
        reason: "directory_candidate_rejected",
        detail: "Entra account was explicitly rejected during directory review.",
      };
    }
    if (
      c.suggestedAdminId !== null ||
      (c.suggestedUserId !== null && c.suggestedUserId !== params.targetUserId)
    ) {
      return {
        blocked: true,
        reason: "directory_oid_linked_to_other_record",
        detail: "Entra identity maps to a different Admin or User record.",
      };
    }
    if (c.matchStatus === "CONFLICT" && c.resolution !== "APPROVED") {
      return {
        blocked: true,
        reason: "directory_conflict_unresolved",
        detail: "Unresolved directory conflict for this Entra identity.",
      };
    }
    if (
      params.mode === "auto_email" &&
      c.matchStatus === "NEEDS_REVIEW" &&
      c.resolution !== "APPROVED"
    ) {
      return {
        blocked: true,
        reason: "directory_review_pending",
        detail: "Directory match requires administrator approval before auto-binding.",
      };
    }
  }

  // 2. Check all candidates associated with the target User or matching email.
  const relatedActiveKeys = new Set<string>();
  for (const c of params.candidates) {
    const relatedToUser = c.suggestedUserId === params.targetUserId;
    const relatedToEmail = matchesEmail(c);
    if (!relatedToUser && !relatedToEmail) continue;

    // Ignore explicitly rejected or ignored candidates when checking active duplicates.
    if (c.resolution === "REJECTED" || c.resolution === "IGNORED") continue;

    if (c.matchStatus === "CONFLICT" && c.resolution !== "APPROVED") {
      return {
        blocked: true,
        reason: "directory_conflict_unresolved",
        detail: "Unresolved directory conflict affects this student record or email.",
      };
    }

    if (
      params.mode === "auto_email" &&
      c.matchStatus === "NEEDS_REVIEW" &&
      c.resolution !== "APPROVED"
    ) {
      return {
        blocked: true,
        reason: "directory_review_pending",
        detail: "Pending directory review affects this student record or email.",
      };
    }

    if (c.accountEnabled && c.matchStatus !== "DISABLED") {
      relatedActiveKeys.add(
        `${c.entraTenantId.trim().toLowerCase()}:${c.entraOid.trim().toLowerCase()}`,
      );
    }
  }

  // If more than one non-rejected active Entra identity maps to this student or email,
  // reject binding until an administrator resolves the duplicate identities.
  if (relatedActiveKeys.size > 1) {
    return {
      blocked: true,
      reason: "duplicate_entra_identity",
      detail: "Multiple active Entra accounts match this student record or email.",
    };
  }

  // If exactly one active non-rejected candidate exists for this student or email
  // and it belongs to a DIFFERENT (tenantId, objectId) than the authenticating user,
  // fail closed so an unrecorded/foreign identity cannot claim the student record.
  if (relatedActiveKeys.size === 1 && !relatedActiveKeys.has(selfKey)) {
    return {
      blocked: true,
      reason: "directory_oid_linked_to_other_record",
      detail:
        "A different active Entra identity is already matched to this student record or email.",
    };
  }

  return { blocked: false };
}
