import type { AdminRole } from "@/lib/roles";

/**
 * Validated state machines for Student Projects and Sequential 4-Stage OD Requests.
 * Pure module so unit tests verify every transition and authorization rule directly.
 *
 * OD Workflow (4 stages — NO Stage 5 Super Admin):
 *   1. Student           -> submits (PENDING_STAFF)
 *   2. Class Staff       -> approves/rejects (PENDING_HOD)
 *   3. Department HOD    -> approves/rejects (PENDING_PRINCIPAL)
 *   4. Principal (Final) -> approves/rejects (APPROVED)
 *
 * SUPER_ADMIN has cross-role institutional authority to act AT the current
 * pending stage in the explicit capacity of Class Staff, Department HOD, or
 * Principal — never skipping stages and never creating a separate Stage 5.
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
  | "PENDING_SUPER_ADMIN" // Legacy DB enum value — no longer an active workflow stage
  | "CHANGES_REQUESTED"
  | "APPROVED"
  | "REJECTED"
  | "WITHDRAWN";

export type ODDecision = "APPROVED" | "CHANGES_REQUESTED" | "REJECTED" | "WITHDRAWN";

export type ODApprovalStage = "STAFF" | "HOD" | "PRINCIPAL";

export type ODActingCapacity = "STAFF" | "HOD" | "PRINCIPAL";

export const OD_STAGE_ROLES: Readonly<
  Record<"PENDING_STAFF" | "PENDING_HOD" | "PENDING_PRINCIPAL", readonly AdminRole[]>
> = {
  PENDING_STAFF: ["STAFF"],
  // The Assistant HOD deputises at stage 3 — see resolveODDecisionTransition,
  // which is where this is actually enforced.
  PENDING_HOD: ["HOD", "AHOD"],
  PENDING_PRINCIPAL: ["PRINCIPAL"],
};

export const OD_CAPACITY_LABELS: Readonly<Record<ODActingCapacity, string>> = {
  STAFF: "Class Staff",
  HOD: "Department HOD",
  PRINCIPAL: "Principal",
};

export function requiredCapacityForStatus(
  status: ODStatus,
): ODActingCapacity | null {
  switch (status) {
    case "PENDING_STAFF":
      return "STAFF";
    case "PENDING_HOD":
      return "HOD";
    case "PENDING_PRINCIPAL":
      return "PRINCIPAL";
    default:
      return null;
  }
}

export function formatActingCapacityTag(actingRole: ODActingCapacity): string {
  return `[Acting as ${OD_CAPACITY_LABELS[actingRole]}]`;
}

export function resolveODDecisionTransition(params: {
  currentStatus: ODStatus;
  decision: ODDecision;
  actorRole: AdminRole;
  actorId: string;
  actorDepartment: string | null;
  requestDepartment: string;
  assignedStaffId: string | null;
  assignedHodId?: string | null;
  actingRole?: ODActingCapacity | null;
  comment?: string | null;
}):
  | {
      ok: true;
      nextStatus: ODStatus;
      stage: ODApprovalStage;
      actingRole: ODActingCapacity;
      isSuperAdminActing: boolean;
    }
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
    actingRole,
    comment,
  } = params;

  if (currentStatus === "PENDING_SUPER_ADMIN") {
    return {
      ok: false,
      status: 400,
      error:
        "Stage 5 (Super Admin) has been removed. The 4-stage OD workflow ends at Principal approval.",
    };
  }

  // Strictly sequential: only pending Stage 2, 3, or 4 accept decisions.
  if (
    currentStatus !== "PENDING_STAFF" &&
    currentStatus !== "PENDING_HOD" &&
    currentStatus !== "PENDING_PRINCIPAL"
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

  const isSuperAdmin = actorRole === "SUPER_ADMIN";
  const requiredCapacity = requiredCapacityForStatus(currentStatus)!;

  // Enforce sequential stage integrity: even SUPER_ADMIN cannot act with a mismatched capacity
  // to skip or jump ahead to a future stage.
  if (isSuperAdmin && actingRole && actingRole !== requiredCapacity) {
    return {
      ok: false,
      status: 400,
      error: `This application is currently at the ${OD_CAPACITY_LABELS[requiredCapacity]} stage. Select "${OD_CAPACITY_LABELS[requiredCapacity]}" to act sequentially.`,
    };
  }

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
    return {
      ok: true,
      nextStatus,
      stage: "STAFF",
      actingRole: "STAFF",
      isSuperAdminActing: isSuperAdmin,
    };
  }

  if (currentStatus === "PENDING_HOD") {
    if (!isSuperAdmin) {
      // The Assistant HOD is a deputy with the same stage-3 authority. The
      // approval record names whoever actually decided, so this widens who may
      // decide without blurring who did.
      if (actorRole !== "HOD" && actorRole !== "AHOD") {
        return {
          ok: false,
          status: 403,
          error: "Stage 3 requires the department HOD or Assistant HOD.",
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
      // An Assistant HOD never holds the department's HOD post, so a request
      // routed to the HOD would be unreachable to them and their stage-3
      // authority would be authority on paper only. The department check above
      // has already run, so an AHOD reaching here belongs to this department.
      if (assignedHodId && assignedHodId !== actorId && actorRole !== "AHOD") {
        return {
          ok: false,
          status: 403,
          error: "Only the assigned department HOD, or their Assistant, can act on Stage 3.",
        };
      }
    }
    const nextStatus: ODStatus =
      decision === "APPROVED"
        ? "PENDING_PRINCIPAL"
        : decision === "CHANGES_REQUESTED"
          ? "CHANGES_REQUESTED"
          : "REJECTED";
    return {
      ok: true,
      nextStatus,
      stage: "HOD",
      actingRole: "HOD",
      isSuperAdminActing: isSuperAdmin,
    };
  }

  // PENDING_PRINCIPAL (Stage 4 — Final Approval)
  if (!isSuperAdmin && actorRole !== "PRINCIPAL") {
    return {
      ok: false,
      status: 403,
      error: "Stage 4 (final approval) requires the Principal approver.",
    };
  }
  const nextStatus: ODStatus =
    decision === "APPROVED"
      ? "APPROVED"
      : decision === "CHANGES_REQUESTED"
        ? "CHANGES_REQUESTED"
        : "REJECTED";
  return {
    ok: true,
    nextStatus,
    stage: "PRINCIPAL",
    actingRole: "PRINCIPAL",
    isSuperAdminActing: isSuperAdmin,
  };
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
