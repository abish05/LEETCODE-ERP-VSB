import type { NextRequest } from "next/server";

import { handleError, ok } from "@/lib/api";
import { readDocument } from "@/lib/documents/document-service";
import { prisma } from "@/lib/prisma";
import { requireStudent } from "@/lib/student-auth";

export const dynamic = "force-dynamic";

/**
 * GET /api/student/documents — a student's own documents, and only those.
 *
 * With ?id=, streams that one document; the ownership check lives in
 * readDocument, so this route cannot accidentally widen it.
 */
export async function GET(request: NextRequest) {
  const { student, response } = await requireStudent();
  if (response) return response;

  try {
    const requestedId = new URL(request.url).searchParams.get("id");

    if (requestedId) {
      const result = await readDocument(
        requestedId,
        { kind: "student", userId: student.userId },
        "DOWNLOAD",
      );
      if (!result.ok) {
        return Response.json({ error: result.message }, { status: result.status });
      }
      return new Response(result.stream, {
        headers: {
          "content-type": result.mimeType,
          "content-disposition": `attachment; filename="${result.fileName.replace(/"/g, "")}"`,
          "cache-control": "private, no-store",
          "x-content-type-options": "nosniff",
        },
      });
    }

    const documents = await prisma.documentAsset.findMany({
      where: {
        ownerType: "STUDENT",
        ownerId: student.userId,
        uploadStatus: "STORED",
      },
      orderBy: { uploadedAt: "desc" },
      select: {
        id: true,
        documentType: true,
        originalFileName: true,
        mimeType: true,
        finalFileSize: true,
        verificationStatus: true,
        academicYear: true,
        uploadedAt: true,
        verifiedAt: true,
        rejectionReason: true,
      },
    });

    return ok({ documents });
  } catch (error) {
    return handleError(error);
  }
}
