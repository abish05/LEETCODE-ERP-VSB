import type { NextRequest } from "next/server";

import { handleError, ok, requireRole } from "@/lib/api";
import { buildSafeCsv } from "@/lib/audit-utils";
import { resolveDepartmentScope } from "@/lib/department-scope";
import { getAllOfficialDepartmentCodes } from "@/lib/departments";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

/**
 * GET /api/management/intelligence
 * Unified institutional / department-scoped analytics across LeetCode, GitHub,
 * LinkedIn, Projects, Deployments, and OD requests (supports `?format=csv`).
 */
export async function GET(request: NextRequest) {
  const { admin, response } = await requireRole(
    ["SUPER_ADMIN", "ADMIN", "PRINCIPAL", "HOD", "AHOD"],
    { resource: "GET /api/management/intelligence" },
  );
  if (response) return response;

  try {
    const { searchParams } = new URL(request.url);
    const scope = await resolveDepartmentScope(
      admin,
      searchParams.get("department"),
      "GET /api/management/intelligence",
    );
    if (!scope.ok) return scope.response;

    const deptWhere = scope.department ? { department: scope.department } : {};

    const [
      totalStudents,
      activatedStudents,
      githubConnected,
      githubOAuth,
      linkedinSubmitted,
      linkedinVerified,
      projectGroups,
      deploymentGroups,
      odGroups,
      studentsWithProjects,
    ] = await Promise.all([
      prisma.user.count({ where: { ...deptWhere, role: "STUDENT" } }),
      prisma.studentAccount.count({
        where: { status: "ACTIVE", user: deptWhere },
      }),
      prisma.studentGitHubConnection.count({ where: { user: deptWhere } }),
      prisma.studentGitHubConnection.count({
        where: { isOAuthConnected: true, user: deptWhere },
      }),
      prisma.studentLinkedInProfile.count({ where: { user: deptWhere } }),
      prisma.studentLinkedInProfile.count({
        where: { verifiedAt: { not: null }, user: deptWhere },
      }),
      prisma.studentProject.groupBy({
        by: ["status"],
        where: { owner: deptWhere },
        _count: { _all: true },
      }),
      prisma.projectDeployment.groupBy({
        by: ["state"],
        where: { project: { owner: deptWhere } },
        _count: { _all: true },
      }),
      prisma.oDRequest.groupBy({
        by: ["status"],
        where: deptWhere,
        _count: { _all: true },
      }),
      prisma.studentProject.groupBy({
        by: ["ownerId"],
        where: { owner: deptWhere, status: { not: "ARCHIVED" } },
      }),
    ]);

    const projectByStatus = Object.fromEntries(
      projectGroups.map((g) => [g.status, g._count._all]),
    );
    const deploymentByState = Object.fromEntries(
      deploymentGroups.map((g) => [g.state, g._count._all]),
    );
    const odByStatus = Object.fromEntries(
      odGroups.map((g) => [g.status, g._count._all]),
    );

    const payload = {
      generatedAt: new Date().toISOString(),
      scopeDepartment: scope.department ?? "ALL",
      availableDepartments: scope.isScoped && scope.department
        ? [scope.department]
        : getAllOfficialDepartmentCodes(),
      adoption: {
        totalStudents,
        activatedStudents,
        githubConnected,
        githubOAuth,
        linkedinSubmitted,
        linkedinVerified,
        studentsWithProjects: studentsWithProjects.length,
        studentsWithoutProjects: Math.max(0, totalStudents - studentsWithProjects.length),
      },
      projects: {
        total: projectGroups.reduce((s, g) => s + g._count._all, 0),
        byStatus: projectByStatus,
      },
      deployments: {
        total: deploymentGroups.reduce((s, g) => s + g._count._all, 0),
        byState: deploymentByState,
      },
      od: {
        total: odGroups.reduce((s, g) => s + g._count._all, 0),
        byStatus: odByStatus,
      },
    };

    if (searchParams.get("format") === "csv") {
      const csv = buildSafeCsv(
        ["Metric", "Value", "Scope", "Generated At"],
        [
          ["Total Students", totalStudents, payload.scopeDepartment, payload.generatedAt],
          ["Activated Student Accounts", activatedStudents, payload.scopeDepartment, payload.generatedAt],
          ["GitHub URL Connected", githubConnected, payload.scopeDepartment, payload.generatedAt],
          ["GitHub OAuth Connected", githubOAuth, payload.scopeDepartment, payload.generatedAt],
          ["LinkedIn Profiles Submitted", linkedinSubmitted, payload.scopeDepartment, payload.generatedAt],
          ["LinkedIn Faculty Verified", linkedinVerified, payload.scopeDepartment, payload.generatedAt],
          ["Students With Projects", payload.adoption.studentsWithProjects, payload.scopeDepartment, payload.generatedAt],
          ["Students Without Projects", payload.adoption.studentsWithoutProjects, payload.scopeDepartment, payload.generatedAt],
          ["Total Projects", payload.projects.total, payload.scopeDepartment, payload.generatedAt],
          ["Total Deployments", payload.deployments.total, payload.scopeDepartment, payload.generatedAt],
          ["Total OD Requests", payload.od.total, payload.scopeDepartment, payload.generatedAt],
        ],
      );
      return new Response(csv, {
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="control-unit-intelligence-${payload.scopeDepartment.toLowerCase()}.csv"`,
          "Cache-Control": "no-store",
        },
      });
    }

    return ok(payload);
  } catch (error) {
    return handleError(error);
  }
}
