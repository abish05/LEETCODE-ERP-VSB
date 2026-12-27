import { handleError, ok } from "@/lib/api";
import { getDepartmentName } from "@/lib/departments";
import { prisma } from "@/lib/prisma";
import { requireStudent } from "@/lib/student-auth";

export const dynamic = "force-dynamic";

/** GET /api/student/me — returns only the authenticated student's own record. */
export async function GET() {
  const { student, response } = await requireStudent();
  if (response) return response;

  try {
    const [
      githubConn,
      linkedInProfile,
      projectsCount,
      deploymentsCount,
      odPendingCount,
      unreadNotificationsCount,
    ] = await Promise.all([
      prisma.studentGitHubConnection.findUnique({
        where: { userId: student.userId },
        select: { isOAuthConnected: true, username: true },
      }),
      prisma.studentLinkedInProfile.findUnique({
        where: { userId: student.userId },
        select: { profileUrl: true, verifiedAt: true },
      }),
      prisma.studentProject.count({
        where: {
          OR: [
            { ownerId: student.userId },
            { members: { some: { userId: student.userId } } },
          ],
          status: { not: "ARCHIVED" },
        },
      }),
      prisma.projectDeployment.count({
        where: { project: { ownerId: student.userId } },
      }),
      prisma.oDRequest.count({
        where: {
          studentId: student.userId,
          status: {
            in: ["SUBMITTED", "PENDING_STAFF", "PENDING_HOD", "PENDING_PRINCIPAL", "CHANGES_REQUESTED"],
          },
        },
      }),
      prisma.notification.count({
        where: { userId: student.userId, read: false },
      }),
    ]);

    const profileFields = [
      student.bio,
      student.githubUrl,
      student.linkedinUrl,
      student.leetcodeUsername,
    ];
    const filled = profileFields.filter((v) => Boolean(v && v.trim())).length;
    const profileCompleteness = Math.round((filled / profileFields.length) * 100);

    const githubStatus = githubConn?.isOAuthConnected
      ? "OAUTH_CONNECTED"
      : githubConn || student.githubUrl
        ? "URL_SUBMITTED"
        : "NOT_CONNECTED";

    const linkedinStatus = linkedInProfile?.verifiedAt
      ? "FACULTY_VERIFIED"
      : linkedInProfile?.profileUrl || student.linkedinUrl
        ? "URL_SUBMITTED"
        : "NOT_CONNECTED";

    return ok({
      student: {
        userId: student.userId,
        registerNo: student.registerNo,
        name: student.name,
        department: student.department,
        departmentName: getDepartmentName(student.department),
        year: student.year,
        section: student.section,
        leetcodeUsername: student.leetcodeUsername,
        verifiedEmail: student.verifiedEmail,
        bio: student.bio,
        githubUrl: student.githubUrl,
        linkedinUrl: student.linkedinUrl,
        avatarUrl: student.avatarUrl,
      },
      leetcode: {
        totalSolved: student.totalSolved,
        easySolved: student.easySolved,
        mediumSolved: student.mediumSolved,
        hardSolved: student.hardSolved,
        todaySolved: student.todaySolved,
        currentStreak: student.currentStreak,
        maxStreak: student.maxStreak,
        ranking: student.ranking,
        contestRating: student.contestRating,
        contestsCount: student.contestsCount,
        totalActiveDays: student.totalActiveDays,
        acceptanceRate: student.acceptanceRate,
        lastSyncedAt: student.lastSyncedAt?.toISOString() ?? null,
      },
      status: {
        profileCompleteness,
        github: githubStatus,
        linkedin: linkedinStatus,
        projectsCount,
        deploymentsCount,
        odPendingCount,
        unreadNotificationsCount,
        portfolioVisibility: "INSTITUTION_ONLY",
      },
    });
  } catch (error) {
    return handleError(error);
  }
}
