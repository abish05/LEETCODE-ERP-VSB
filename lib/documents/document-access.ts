import type { AdminRole } from "@/lib/roles";

/**
 * Who may read a stored document.
 *
 * The rule this file exists to enforce: possession of a Drive file id or URL
 * is not authorization. Every preview and every download re-checks here, and
 * the Drive link is never the thing being checked.
 */

export type OwnerType = "STUDENT" | "STAFF" | "INSTITUTION";

export interface DocumentDescriptor {
  id: string;
  ownerType: OwnerType;
  /** The student or staff member the document belongs to. */
  ownerId: string | null;
  documentType: string;
  department: string | null;
  /** Medical records, disciplinary papers and similar. */
  isSensitive: boolean;
}

export type Requester =
  | { kind: "student"; userId: string }
  | {
      kind: "admin";
      adminId: string;
      role: AdminRole;
      department: string | null;
      /** From the permission catalogue, resolved before calling. */
      canReadInstitution: boolean;
      canReadDepartment: boolean;
      canReadSensitive: boolean;
    };

export interface AccessDecision {
  allowed: boolean;
  reason?: string;
  /** Recorded on every decision, allow or deny — denials are the useful ones. */
  auditNote: string;
}

export function canAccessDocument(
  doc: DocumentDescriptor,
  requester: Requester,
): AccessDecision {
  if (requester.kind === "student") {
    // A student sees their own documents and nothing else. Not their class's,
    // not their department's.
    if (doc.ownerType === "STUDENT" && doc.ownerId === requester.userId) {
      return { allowed: true, auditNote: `student ${requester.userId} read own ${doc.documentType}` };
    }
    return {
      allowed: false,
      reason: "You can only access your own documents.",
      auditNote: `student ${requester.userId} DENIED document ${doc.id}`,
    };
  }

  if (doc.isSensitive && !requester.canReadSensitive) {
    return {
      allowed: false,
      reason: "This document is restricted.",
      auditNote: `admin ${requester.adminId} DENIED sensitive document ${doc.id}`,
    };
  }

  if (requester.canReadInstitution) {
    return {
      allowed: true,
      auditNote: `admin ${requester.adminId} (institution) read document ${doc.id}`,
    };
  }

  if (requester.canReadDepartment) {
    if (!requester.department) {
      // Fail closed. A department-scoped grant with no department resolves to
      // nothing, not to everything.
      return {
        allowed: false,
        reason: "No department assigned to your account.",
        auditNote: `admin ${requester.adminId} DENIED document ${doc.id} (no department)`,
      };
    }
    if (doc.department === requester.department) {
      return {
        allowed: true,
        auditNote: `admin ${requester.adminId} (department) read document ${doc.id}`,
      };
    }
    return {
      allowed: false,
      reason: "This document belongs to another department.",
      auditNote: `admin ${requester.adminId} DENIED cross-department document ${doc.id}`,
    };
  }

  return {
    allowed: false,
    reason: "Insufficient permission.",
    auditNote: `admin ${requester.adminId} DENIED document ${doc.id} (no grant)`,
  };
}

/**
 * What a client is allowed to see about a document.
 *
 * The storage identifiers are deliberately absent from the return type.
 * Downloads are proxied through an authorised server route, so the browser
 * never receives an identifier it could use to reach SharePoint directly, and
 * a leaked response body cannot become a leaked document.
 */
export function toClientDocument<
  T extends { storageItemId?: string | null; storageParentId?: string | null },
>(doc: T): Omit<T, "storageItemId" | "storageParentId"> {
  const { storageItemId: _item, storageParentId: _parent, ...rest } = doc;
  void _item;
  void _parent;
  return rest;
}
