import type { NextRequest } from "next/server";

import { badRequest, handleError, ok } from "@/lib/api";
import { recordAuditLog } from "@/lib/audit";
import { isGraphConfigured, storeDocument } from "@/lib/documents/document-service";
import { MAX_DOCUMENT_BYTES } from "@/lib/documents/document-validation";
import { resolveDepartmentScope } from "@/lib/department-scope";
import { checkAdminPermission, requirePermission } from "@/lib/permission-guard";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** GET /api/documents — list document metadata within the caller's scope. */
export async function GET(request: NextRequest) {
  const { admin, scope, response } = await requirePermission("documents.read", {
    resource: "GET /api/documents",
  });
  if (response) return response;

  try {
    const sp = new URL(request.url).searchParams;
    const departmentScope = await resolveDepartmentScope(admin, sp.get("department"), "GET /api/documents");
    if (!departmentScope.ok) return departmentScope.response;

    const sensitive = await checkAdminPermission(admin, "documents.sensitive");

    const where = {
      ...(departmentScope.department ? { department: departmentScope.department } : {}),
      ...(sp.get("ownerId") ? { ownerId: sp.get("ownerId") as string } : {}),
      ...(sp.get("documentType") ? { documentType: sp.get("documentType") as string } : {}),
      // Sensitive rows are filtered out of the list entirely, not merely
      // blocked on download: their presence is itself information.
      ...(sensitive.allowed ? {} : { isSensitive: false }),
    };

    const documents = await prisma.documentAsset.findMany({
      where,
      orderBy: { uploadedAt: "desc" },
      take: Math.min(Number(sp.get("limit") ?? 100), 500),
      select: {
        id: true,
        ownerType: true,
        ownerId: true,
        department: true,
        documentType: true,
        originalFileName: true,
        mimeType: true,
        originalFileSize: true,
        finalFileSize: true,
        compressionOutcome: true,
        uploadStatus: true,
        verificationStatus: true,
        isSensitive: true,
        academicYear: true,
        uploadedAt: true,
        verifiedAt: true,
        failureReason: true,
        // storageItemId and storageParentId are deliberately not selected:
        // a storage id in a response is a document that can be fetched
        // without passing through this system's access checks.
      },
    });

    return ok({
      documents,
      storageConfigured: isGraphConfigured(),
      maxUploadBytes: MAX_DOCUMENT_BYTES,
      sensitiveVisible: sensitive.allowed,
      scope: { department: departmentScope.department, level: scope },
    });
  } catch (error) {
    return handleError(error);
  }
}

/** POST /api/documents — upload a document through the validation pipeline. */
export async function POST(request: NextRequest) {
  const { admin, response } = await requirePermission("documents.upload", {
    resource: "POST /api/documents",
  });
  if (response) return response;

  try {
    const form = await request.formData();
    const file = form.get("file");
    const documentType = String(form.get("documentType") ?? "").trim();
    const ownerType = String(form.get("ownerType") ?? "").trim();
    const ownerId = (form.get("ownerId") as string | null)?.trim() || null;

    if (!(file instanceof File)) return badRequest("A file is required.");
    if (!documentType) return badRequest("documentType is required.");
    if (!["STUDENT", "STAFF", "INSTITUTION"].includes(ownerType)) {
      return badRequest("ownerType must be STUDENT, STAFF or INSTITUTION.");
    }
    if (ownerType !== "INSTITUTION" && !ownerId) {
      return badRequest("ownerId is required for a student or staff document.");
    }

    // Reject on the declared length before reading the body into memory.
    if (file.size > MAX_DOCUMENT_BYTES) {
      return badRequest(
        `File exceeds the ${Math.round(MAX_DOCUMENT_BYTES / 1024 / 1024)} MB limit.`,
      );
    }

    let department = (form.get("department") as string | null)?.trim() || null;
    let ownerCode = (form.get("ownerCode") as string | null)?.trim() || null;

    // Department and register number come from the owning record, not the
    // form, so a caller cannot file a document under another department.
    if (ownerType === "STUDENT" && ownerId) {
      const owner = await prisma.user.findUnique({
        where: { id: ownerId },
        select: { department: true, registerNo: true },
      });
      if (!owner) return badRequest("Student not found.");
      department = owner.department;
      ownerCode = owner.registerNo;
    } else if (ownerType === "STAFF" && ownerId) {
      const owner = await prisma.staffProfile.findUnique({
        where: { id: ownerId },
        select: { department: true, employeeCode: true },
      });
      if (!owner) return badRequest("Staff member not found.");
      department = owner.department;
      ownerCode = owner.employeeCode;
    }

    const result = await storeDocument({
      bytes: new Uint8Array(await file.arrayBuffer()),
      fileName: file.name,
      declaredMime: file.type || undefined,
      documentType,
      ownerType: ownerType as "STUDENT" | "STAFF" | "INSTITUTION",
      ownerId,
      ownerCode,
      department,
      academicYear: (form.get("academicYear") as string | null)?.trim() || null,
      uploadedById: admin.id,
    });

    if (!result.ok) {
      await recordAuditLog({
        actorId: admin.id,
        action: "DOCUMENT_UPLOAD_FAILED",
        metadata: { documentType, stage: result.stage, message: result.message, ownerType },
      });
      return badRequest(result.message);
    }

    await recordAuditLog({
      actorId: admin.id,
      action: "DOCUMENT_UPLOADED",
      metadata: {
        documentId: result.documentId,
        documentType,
        ownerType,
        ownerCode,
        originalFileSize: result.originalFileSize,
        finalFileSize: result.finalFileSize,
        compressionOutcome: result.compressionOutcome,
      },
    });

    return ok(result);
  } catch (error) {
    return handleError(error);
  }
}
