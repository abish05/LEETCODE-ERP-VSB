import type { NextRequest } from "next/server";

import { handleError, ok, readPagination, requireAuth } from "@/lib/api";
import { resolveDepartmentScope } from "@/lib/department-scope";
import { prisma } from "@/lib/prisma";
import { USER_SELECT } from "@/lib/queries";

export const dynamic = "force-dynamic";

/**
 * GET /api/faculty/students
 *
 * Phase 1 transition behavior:
 * - Preserves existing department-scoped read-only visibility for `STAFF` by default.
 * - When `ENFORCE_FACULTY_ASSIGNMENTS=true`, restricts `STAFF` strictly to
 *   active `FacultyStudentAssignment` records.
 * - `HOD` sees verified department; `PRINCIPAL`/`ADMIN`/`SUPER_ADMIN` see institution.
 */
export async function GET(request: NextRequest) {
  const { admin, response } = await requireAuth();
  if (response) return response;

  try {
    const { searchParams } = new URL(request.url);
    const scope = await resolveDepartmentScope(
      admin,
      searchParams.get("department"),
      "GET /api/faculty/students",
    );
    if (!scope.ok) return scope.response;

    const enforceAssignments =
      process.env.ENFORCE_FACULTY_ASSIGNMENTS === "true" &&
      admin.role === "STAFF";

    const { page, pageSize, skip, take } = readPagination(searchParams);
    const search = (searchParams.get("search") ?? "").trim();

    let assignedIds: string[] | undefined;
    if (enforceAssignments) {
      const rows = await prisma.facultyStudentAssignment.findMany({
        where: { adminId: admin.id, active: true },
        select: { userId: true },
      });
      assignedIds = rows.map((r) => r.userId);
    }

    const where = {
      role: "STUDENT" as const,
      ...(scope.department ? { department: scope.department } : {}),
      ...(assignedIds ? { id: { in: assignedIds } } : {}),
      ...(search
        ? {
            OR: [
              { name: { contains: search, mode: "insensitive" as const } },
              { registerNo: { contains: search, mode: "insensitive" as const } },
              { leetcodeUsername: { contains: search, mode: "insensitive" as const } },
            ],
          }
        : {}),
    };

    const [rows, total] = await Promise.all([
      prisma.user.findMany({
        where,
        orderBy: [{ totalSolved: "desc" }, { name: "asc" }],
        select: {
          ...USER_SELECT,
          bio: true,
          githubUrl: true,
          linkedinUrl: true,
          studentAccount: { select: { status: true, lastLoginAt: true } },
          linkedInProfile: { select: { profileUrl: true, verifiedAt: true } },
        },
        skip,
        take,
      }),
      prisma.user.count({ where }),
    ]);

    return ok({
      scopeMode: enforceAssignments
        ? "assigned_students"
        : scope.isScoped
          ? "department"
          : "institution",
      rows,
      total,
      page,
      pageSize,
      pageCount: Math.max(1, Math.ceil(total / pageSize)),
    });
  } catch (error) {
    return handleError(error);
  }
}
