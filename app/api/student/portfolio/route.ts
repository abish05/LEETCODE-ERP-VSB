import { handleError, ok } from "@/lib/api";
import { getDepartmentName } from "@/lib/departments";
import { prisma } from "@/lib/prisma";
import { requireStudent } from "@/lib/student-auth";

export const dynamic = "force-dynamic";

/** GET /api/student/portfolio — unified portfolio with honest provenance labels. */
export async function GET() {
  const { student, response } = await requireStudent();
  if (response) return response;

  try {
    const [github, linkedin, projects] = await Promise.all([
      prisma.studentGitHubConnection.findUnique({
        where: { userId: student.userId },
        select: {
          profileUrl: true,
          username: true,
          isOAuthConnected: true,
          publicReposCount: true,
          followersCount: true,
          lastSyncedAt: true,
          repositories: {
            orderBy: { stars: "desc" },
            take: 6,
            select: {
              id: true,
              name: true,
              htmlUrl: true,
              language: true,
              stars: true,
              forks: true,
            },
          },
        },
      }),
      prisma.studentLinkedInProfile.findUnique({
        where: { userId: student.userId },
        select: {
          profileUrl: true,
          headline: true,
          summary: true,
          skills: true,
          certifications: true,
          achievements: true,
          verifiedAt: true,
        },
      }),
      prisma.studentProject.findMany({
        where: {
          OR: [
            { ownerId: student.userId },
            { members: { some: { userId: student.userId } } },
          ],
          status: { not: "ARCHIVED" },
        },
        orderBy: { updatedAt: "desc" },
        include: {
          verifications: { select: { dimension: true, source: true, verified: true } },
          deployments: { select: { url: true, state: true, provider: true, lastCheckedAt: true } },
        },
      }),
    ]);

    return ok({
      visibility: "INSTITUTION_ONLY",
      identity: {
        name: student.name,
        registerNo: student.registerNo,
        department: student.department,
        departmentName: getDepartmentName(student.department),
        year: student.year,
        section: student.section,
        bio: student.bio,
        provenance: "API_SOURCED",
      },
      leetcode: {
        username: student.leetcodeUsername,
        totalSolved: student.totalSolved,
        easySolved: student.easySolved,
        mediumSolved: student.mediumSolved,
        hardSolved: student.hardSolved,
        currentStreak: student.currentStreak,
        maxStreak: student.maxStreak,
        lastSyncedAt: student.lastSyncedAt?.toISOString() ?? null,
        provenance: "API_SOURCED",
      },
      github: github
        ? {
            ...github,
            lastSyncedAt: github.lastSyncedAt?.toISOString() ?? null,
            provenance: github.isOAuthConnected ? "API_SOURCED" : "STUDENT_SUBMITTED",
          }
        : null,
      linkedin: linkedin
        ? {
            ...linkedin,
            verifiedAt: linkedin.verifiedAt?.toISOString() ?? null,
            provenance: linkedin.verifiedAt ? "FACULTY_VERIFIED" : "STUDENT_SUBMITTED",
          }
        : null,
      projects: projects.map((p) => ({
        id: p.id,
        title: p.title,
        category: p.category,
        summary: p.summary,
        techStack: p.techStack,
        repoUrl: p.repoUrl,
        deploymentUrl: p.deploymentUrl,
        status: p.status,
        visibility: p.visibility,
        verifications: p.verifications,
        deployments: p.deployments.map((d) => ({
          ...d,
          lastCheckedAt: d.lastCheckedAt?.toISOString() ?? null,
        })),
      })),
    });
  } catch (error) {
    return handleError(error);
  }
}
