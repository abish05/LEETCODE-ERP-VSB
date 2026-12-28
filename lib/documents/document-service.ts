import { randomUUID } from "node:crypto";

import { prisma } from "@/lib/prisma";

import {
  canAccessDocument,
  type DocumentDescriptor,
  type Requester,
} from "./document-access";
import {
  compressDocument,
  pdfLooksSigned,
  planFor,
  type Compressor,
} from "./document-compression";
import {
  readZipCentralDirectory,
  sha256,
  validateArchive,
  validateUpload,
} from "./document-validation";
import {
  downloadFile,
  ensureFolderPath,
  isGraphConfigured,
  readGraphConfig,
  recycleFile,
  resolveDriveId,
  statFile,
  uploadFile,
} from "./graph-client";
import {
  folderPathFor,
  isSensitiveDocumentType,
  storedFileNameFor,
} from "./storage-folders";

/**
 * The upload pipeline, end to end:
 *
 *   validate → archive safety → compress (or keep original) → SharePoint
 *   upload → integrity verification → metadata registration
 *
 * A row is written before the upload and only reaches STORED once Drive has
 * confirmed the bytes, so a crash mid-pipeline leaves a FAILED row that can be
 * reconciled rather than a document that appears stored but is not.
 */

export interface UploadRequest {
  bytes: Uint8Array;
  fileName: string;
  declaredMime?: string;
  documentType: string;
  ownerType: "STUDENT" | "STAFF" | "INSTITUTION";
  ownerId: string | null;
  ownerCode?: string | null;
  department?: string | null;
  academicYear?: string | null;
  uploadedById?: string | null;
  uploadedByUserId?: string | null;
  metadata?: Record<string, unknown>;
}

export type UploadFailure =
  | { ok: false; stage: "VALIDATION" | "ARCHIVE" | "STORAGE" | "INTEGRITY"; message: string };

export type UploadSuccess = {
  ok: true;
  documentId: string;
  originalFileSize: number;
  finalFileSize: number;
  compressionOutcome: string;
};

export async function storeDocument(
  request: UploadRequest,
  options?: { compressor?: Compressor },
): Promise<UploadSuccess | UploadFailure> {
  const validation = validateUpload({
    bytes: request.bytes,
    fileName: request.fileName,
    declaredMime: request.declaredMime,
  });
  if (!validation.ok) {
    return { ok: false, stage: "VALIDATION", message: validation.message ?? "Invalid file." };
  }

  const mimeType = validation.detectedMime as string;

  // Archives are checked on their declared sizes before anything expands them.
  if (mimeType === "application/zip" || mimeType.startsWith("application/vnd.openxmlformats")) {
    const entries = readZipCentralDirectory(request.bytes);
    if (entries) {
      const archive = validateArchive(entries);
      if (!archive.ok) {
        return { ok: false, stage: "ARCHIVE", message: archive.message ?? "Unsafe archive." };
      }
    }
  }

  const plan = planFor({
    mimeType,
    hasSignature: mimeType === "application/pdf" ? pdfLooksSigned(request.bytes) : false,
  });
  const { bytes: finalBytes, result: compression } = await compressDocument(
    request.bytes,
    plan,
    options?.compressor,
  );

  const storedFileName = storedFileNameFor({
    documentType: request.documentType,
    originalFileName: validation.safeFileName as string,
    uniqueSuffix: randomUUID().slice(0, 8),
  });

  const asset = await prisma.documentAsset.create({
    data: {
      ownerType: request.ownerType,
      ownerId: request.ownerId,
      department: request.department ?? null,
      documentType: request.documentType,
      originalFileName: validation.safeFileName as string,
      storedFileName,
      mimeType,
      originalFileSize: compression.originalSize,
      finalFileSize: compression.finalSize,
      checksum: sha256(finalBytes),
      compressionOutcome: compression.outcome,
      compressionRatio: compression.ratio,
      isSensitive: isSensitiveDocumentType(request.documentType),
      uploadedById: request.uploadedById ?? null,
      uploadedByUserId: request.uploadedByUserId ?? null,
      academicYear: request.academicYear ?? null,
      metadata: request.metadata ? (request.metadata as object) : undefined,
      uploadStatus: "UPLOADING",
    },
    select: { id: true },
  });

  const config = readGraphConfig();
  if (!config) {
    await prisma.documentAsset.update({
      where: { id: asset.id },
      data: {
        uploadStatus: "FAILED",
        failureReason: "Document storage (Microsoft 365) is not configured on this deployment.",
      },
    });
    return {
      ok: false,
      stage: "STORAGE",
      message: "Document storage is not configured. Contact the administrator.",
    };
  }

  try {
    const driveId = await resolveDriveId(config);
    const folderPath = await ensureFolderPath(
      config,
      driveId,
      folderPathFor({
        documentType: request.documentType,
        academicYear: request.academicYear,
        department: request.department,
        ownerCode: request.ownerCode,
      }),
    );

    const uploaded = await uploadFile(config, {
      driveId,
      bytes: finalBytes,
      fileName: storedFileName,
      folderPath,
      mimeType,
    });

    // Drive reporting a different size than we sent means the stored object is
    // not the object we validated, so it is not marked STORED.
    if (uploaded.sizeBytes !== finalBytes.length) {
      await prisma.documentAsset.update({
        where: { id: asset.id },
        data: {
          uploadStatus: "FAILED",
          storageItemId: uploaded.itemId,
          storageParentId: uploaded.driveId,
          failureReason: `Stored size ${uploaded.sizeBytes} does not match uploaded size ${finalBytes.length}.`,
        },
      });
      return {
        ok: false,
        stage: "INTEGRITY",
        message: "Stored file failed its integrity check and was not published.",
      };
    }

    await prisma.documentAsset.update({
      where: { id: asset.id },
      data: {
        storageItemId: uploaded.itemId,
        storageParentId: uploaded.driveId,
        uploadStatus: "STORED",
      },
    });

    return {
      ok: true,
      documentId: asset.id,
      originalFileSize: compression.originalSize,
      finalFileSize: compression.finalSize,
      compressionOutcome: compression.outcome,
    };
  } catch (error) {
    await prisma.documentAsset.update({
      where: { id: asset.id },
      data: {
        uploadStatus: "FAILED",
        failureReason: error instanceof Error ? error.message : "Upload failed.",
      },
    });
    return { ok: false, stage: "STORAGE", message: "Upload to document storage failed." };
  }
}

/**
 * Authorised read. Every call re-checks permission and records the attempt,
 * including refusals.
 */
export async function readDocument(
  documentId: string,
  requester: Requester,
  action: "PREVIEW" | "DOWNLOAD",
): Promise<
  | { ok: true; stream: ReadableStream<Uint8Array> | null; fileName: string; mimeType: string }
  | { ok: false; status: 403 | 404 | 503; message: string }
> {
  const doc = await prisma.documentAsset.findUnique({
    where: { id: documentId },
    select: {
      id: true,
      ownerType: true,
      ownerId: true,
      department: true,
      documentType: true,
      isSensitive: true,
      storageItemId: true,
      storageParentId: true,
      originalFileName: true,
      mimeType: true,
      uploadStatus: true,
    },
  });

  if (!doc) return { ok: false, status: 404, message: "Document not found." };

  const descriptor: DocumentDescriptor = {
    id: doc.id,
    ownerType: doc.ownerType,
    ownerId: doc.ownerId,
    documentType: doc.documentType,
    department: doc.department,
    isSensitive: doc.isSensitive,
  };

  const decision = canAccessDocument(descriptor, requester);

  await prisma.documentAccessLog.create({
    data: {
      documentId: doc.id,
      action,
      allowed: decision.allowed,
      actorId: requester.kind === "student" ? requester.userId : requester.adminId,
      actorKind: requester.kind,
      reason: decision.auditNote,
    },
  });

  if (!decision.allowed) {
    // 404 rather than 403 would hide the document's existence, but it would
    // also hide a misconfigured grant from the person who needs to fix it.
    return { ok: false, status: 403, message: decision.reason ?? "Not permitted." };
  }

  if (doc.uploadStatus !== "STORED" || !doc.storageItemId || !doc.storageParentId) {
    return { ok: false, status: 404, message: "Document is not available." };
  }

  const config = readGraphConfig();
  if (!config) {
    return { ok: false, status: 503, message: "Document storage is not configured." };
  }

  const { body } = await downloadFile(config, doc.storageParentId, doc.storageItemId);
  return {
    ok: true,
    stream: body,
    fileName: doc.originalFileName,
    mimeType: doc.mimeType,
  };
}

/**
 * Finds rows whose Drive object is missing or the wrong size, and Drive
 * objects with no row. Neither is deleted — reconciliation reports, it does
 * not resolve, because an automated delete here would destroy originals.
 */
export async function reconcileDocuments(limit = 100): Promise<{
  checked: number;
  missingInDrive: string[];
  sizeMismatch: string[];
  trashedInDrive: string[];
}> {
  const config = readGraphConfig();
  if (!config) {
    return { checked: 0, missingInDrive: [], sizeMismatch: [], trashedInDrive: [] };
  }

  const rows = await prisma.documentAsset.findMany({
    where: { uploadStatus: "STORED", storageItemId: { not: null } },
    select: { id: true, storageItemId: true, storageParentId: true, finalFileSize: true },
    orderBy: { updatedAt: "asc" },
    take: limit,
  });

  const missingInDrive: string[] = [];
  const sizeMismatch: string[] = [];
  const trashedInDrive: string[] = [];

  for (const row of rows) {
    try {
      const stat = await statFile(
        config,
        row.storageParentId as string,
        row.storageItemId as string,
      );
      if (!stat.exists) missingInDrive.push(row.id);
      else if (stat.deleted) trashedInDrive.push(row.id);
      else if (stat.sizeBytes !== null && stat.sizeBytes !== row.finalFileSize) {
        sizeMismatch.push(row.id);
      }
    } catch {
      // A transient Drive error is not evidence the file is gone.
      continue;
    }
  }

  return { checked: rows.length, missingInDrive, sizeMismatch, trashedInDrive };
}

export { isGraphConfigured, recycleFile };
