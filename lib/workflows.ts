import type { AdminRole } from "@/lib/roles";

/**
 * Validated state machines for Student Projects and Sequential OD Requests.
 * Pure module so unit tests verify every forbidden transition directly.
 */

export type ProjectStatus =
  | "DRAFT"
  | "SUBMITTED"
  | "UNDER_REVIEW"
  | "CHANGES_REQUESTED"
  | "RESUBMITTED"
  | "FACULTY_APPROVED"
  | "REJECTED"
  | "ARCHIVED";

export const PROJECT_TRANSITIONS: Readonly<Record<ProjectStatus, readonly ProjectStatus[]>> = {
  DRAFT: ["SUBMITTED", "ARCHIVED"],
  SUBMITTED: ["UNDER_REVIEW", "CHANGES_REQUESTED", "FACULTY_APPROVED", "REJECTED"],
  UNDER_REVIEW: ["CHANGES_REQUESTED", "FACULTY_APPROVED", "REJECTED"],
  CHANGES_REQUESTED: ["RESUBMITTED", "ARCHIVED"],
  RESUBMITTED: ["UNDER_REVIEW", "CHANGES_REQUESTED", "FACULTY_APPROVED", "REJECTED"],
  FACULTY_APPROVED: ["ARCHIVED"],
  REJECTED: ["ARCHIVED"],
  ARCHIVED: [],
};

export function canTransitionProject(
  from: ProjectStatus,
  to: ProjectStatus,
): boolean {
  return PROJECT_TRANSITIONS[from]?.includes(to) ?? false;
}

export function validateProjectDecision(
  from: ProjectStatus,
  to: "UNDER_REVIEW" | "CHANGES_REQUESTED" | "FACULTY_APPROVED" | "REJECTED",
  comment: string | null | undefined,
): { ok: true } | { ok: false; error: string } {
  if (!canTransitionProject(from, to)) {
    return {
      ok: false,
      error: `Invalid project transition from ${from} to ${to}.`,
    };
  }
  if (
    (to === "CHANGES_REQUESTED" || to === "REJECTED") &&
    (!comment || comment.trim().length < 5)
  ) {
    return {
      ok: false,
      error: "A comment (at least 5 characters) is required when requesting changes or rejecting.",
    };
  }
  return { ok: true };
}

export type ODStatus =
  | "DRAFT"
  | "SUBMITTED"
  | "PENDING_STAFF"
  | "PENDING_HOD"
  | "PENDING_PRINCIPAL"
  | "PENDING_SUPER_ADMIN"
  | "CHANGES_REQUESTED"
  | "APPROVED"
  | "REJECTED"
  | "WITHDRAWN";

export type ODDecision = "APPROVED" | "CHANGES_REQUESTED" | "REJECTED" | "WITHDRAWN";

export type ODApprovalStage = "STAFF" | "HOD" | "PRINCIPAL" | "SUPER_ADMIN";

export const OD_STAGE_ROLES: Readonly<
  Record<
    "PENDING_STAFF" | "PENDING_HOD" | "PENDING_PRINCIPAL" | "PENDING_SUPER_ADMIN",
    readonly AdminRole[]
  >
> = {
  PENDING_STAFF: ["STAFF"],
  PENDING_HOD: ["HOD"],
  PENDING_PRINCIPAL: ["PRINCIPAL"],
  PENDING_SUPER_ADMIN: ["SUPER_ADMIN"],
};

export function resolveODDecisionTransition(params: {
  currentStatus: ODStatus;
  decision: ODDecision;
  actorRole: AdminRole;
  actorId: string;
  actorDepartment: string | null;
  requestDepartment: string;
  assignedStaffId: string | null;
  assignedHodId?: string | null;
  comment?: string | null;
}):
  | { ok: true; nextStatus: ODStatus; stage: ODApprovalStage }
  | { ok: false; status: 400 | 403; error: string } {
  const {
    currentStatus,
    decision,
    actorRole,
    actorId,
    actorDepartment,
    requestDepartment,
    assignedStaffId,
    assignedHodId,
    comment,
  } = params;

  // No stage skipping: only pending approval stages accept faculty/management decisions.
  if (
    currentStatus !== "PENDING_STAFF" &&
    currentStatus !== "PENDING_HOD" &&
    currentStatus !== "PENDING_PRINCIPAL" &&
    currentStatus !== "PENDING_SUPER_ADMIN"
  ) {
    return {
      ok: false,
      status: 400,
      error: `OD request in status "${currentStatus}" is not awaiting approval.`,
    };
  }

  if (decision === "WITHDRAWN") {
    return {
      ok: false,
      status: 403,
      error: "Only the submitting student can withdraw a pending OD request.",
    };
  }

  if (
    (decision === "CHANGES_REQUESTED" || decision === "REJECTED") &&
    (!comment || comment.trim().length < 5)
  ) {
    return {
      ok: false,
      status: 400,
      error: "A reason (at least 5 characters) is required when requesting changes or rejecting.",
    };
  }

  // Strict 5-stage approval chain:
  // STUDENT -> ASSIGNED CLASS STAFF -> DEPARTMENT HOD -> PRINCIPAL -> SUPER ADMIN
  // Per approved institutional policy, SUPER_ADMIN has full override authority
  // to act at any pending stage (still advancing sequentially with full audit history).
  const isSuperAdmin = actorRole === "SUPER_ADMIN";

  if (currentStatus === "PENDING_STAFF") {
    if (!isSuperAdmin) {
      if (actorRole !== "STAFF") {
        return {
          ok: false,
          status: 403,
          error: "Stage 2 requires the assigned primary class STAFF reviewer.",
        };
      }
      if (!assignedStaffId || assignedStaffId !== actorId) {
        return {
          ok: false,
          status: 403,
          error: "Only the assigned primary class staff reviewer can act on Stage 2.",
        };
      }
    }
    const nextStatus: ODStatus =
      decision === "APPROVED"
        ? "PENDING_HOD"
        : decision === "CHANGES_REQUESTED"
          ? "CHANGES_REQUESTED"
          : "REJECTED";
    return { ok: true, nextStatus, stage: "STAFF" };
  }

  if (currentStatus === "PENDING_HOD") {
    if (!isSuperAdmin) {
      if (actorRole !== "HOD") {
        return {
          ok: false,
          status: 403,
          error: "Stage 3 requires the department HOD approver.",
        };
      }
      if (
        !actorDepartment ||
        actorDepartment.trim().toUpperCase() !== requestDepartment.trim().toUpperCase()
      ) {
        return {
          ok: false,
          status: 403,
          error: "Only the HOD of the student's department can approve Stage 3.",
        };
      }
      if (assignedHodId && assignedHodId !== actorId) {
        return {
          ok: false,
          status: 403,
          error: "Only the assigned department HOD for this request can act on Stage 3.",
        };
      }
    }
    const nextStatus: ODStatus =
      decision === "APPROVED"
        ? "PENDING_PRINCIPAL"
        : decision === "CHANGES_REQUESTED"
          ? "CHANGES_REQUESTED"
          : "REJECTED";
    return { ok: true, nextStatus, stage: "HOD" };
  }

  if (currentStatus === "PENDING_PRINCIPAL") {
    if (!isSuperAdmin && actorRole !== "PRINCIPAL") {
      return {
        ok: false,
        status: 403,
        error: "Stage 4 requires the PRINCIPAL approver.",
      };
    }
    const nextStatus: ODStatus =
      decision === "APPROVED"
        ? "PENDING_SUPER_ADMIN"
        : decision === "CHANGES_REQUESTED"
          ? "CHANGES_REQUESTED"
          : "REJECTED";
    return { ok: true, nextStatus, stage: "PRINCIPAL" };
  }

  // PENDING_SUPER_ADMIN (Stage 5 — Final Approval)
  if (actorRole !== "SUPER_ADMIN") {
    return {
      ok: false,
      status: 403,
      error: "Stage 5 (final approval) requires a SUPER_ADMIN approver.",
    };
  }
  const nextStatus: ODStatus =
    decision === "APPROVED"
      ? "APPROVED"
      : decision === "CHANGES_REQUESTED"
        ? "CHANGES_REQUESTED"
        : "REJECTED";
  return { ok: true, nextStatus, stage: "SUPER_ADMIN" };
}

export function canStudentWithdrawOD(status: ODStatus): boolean {
  return (
    status === "DRAFT" ||
    status === "SUBMITTED" ||
    status === "PENDING_STAFF" ||
    status === "PENDING_HOD" ||
    status === "CHANGES_REQUESTED"
  );
}
