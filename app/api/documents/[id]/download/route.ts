import type { NextRequest } from "next/server";

import { handleError } from "@/lib/api";
import { readDocument } from "@/lib/documents/document-service";
import { checkAdminPermission, requirePermission } from "@/lib/permission-guard";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * GET /api/documents/[id]/download
 *
 * Bytes are proxied through this route rather than redirecting to Drive. A
 * redirect would hand the browser a Drive URL, and a Drive URL in a browser is
 * a credential: it outlives the session, survives being forwarded, and is
 * checked by nobody. Permission is re-checked here on every single request.
 */
export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { admin, response } = await requirePermission("documents.read", {
    resource: "GET /api/documents/[id]/download",
  });
  if (response) return response;

  try {
    const { id } = await context.params;
    const [department, sensitive, institution] = await Promise.all([
      checkAdminPermission(admin, "documents.read", "DEPARTMENT"),
      checkAdminPermission(admin, "documents.sensitive"),
      checkAdminPermission(admin, "documents.read", "INSTITUTION"),
    ]);

    const result = await readDocument(
      id,
      {
        kind: "admin",
        adminId: admin.id,
        role: admin.role,
        department: admin.department ?? null,
        canReadInstitution: institution.allowed,
        canReadDepartment: department.allowed,
        canReadSensitive: sensitive.allowed,
      },
      new URL(request.url).searchParams.get("preview") === "1" ? "PREVIEW" : "DOWNLOAD",
    );

    if (!result.ok) {
      return Response.json({ error: result.message }, { status: result.status });
    }

    return new Response(result.stream, {
      headers: {
        "content-type": result.mimeType,
        // attachment, so a stored HTML or SVG file cannot execute as a page on
        // this origin and read the session cookie.
        "content-disposition": `attachment; filename="${result.fileName.replace(/"/g, "")}"`,
        "cache-control": "private, no-store",
        "x-content-type-options": "nosniff",
      },
    });
  } catch (error) {
    return handleError(error);
  }
}
