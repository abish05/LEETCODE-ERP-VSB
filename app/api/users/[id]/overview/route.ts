import type { NextRequest } from "next/server";

import { handleError, notFound, ok, requireAdmin } from "@/lib/api";
import { ensureCanAccessRecordDepartment } from "@/lib/department-scope";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

function safeHref(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return null;
}

/**
 * GET /api/users/[id]/overview
 * Returns the unified Student Portal profile for an authorized management user:
 * account/class, GitHub (never exposing tokens), LinkedIn, Projects/Deployments,
 * OD Requests + approval trail, Certificates, Achievements, Coding Goals,
 * Placement Applications, and Event Registrations.
 */
export async function GET(_request: NextRequest, { params }: Context) {
  const { admin, response } = await requireAdmin();
  if (response) return response;

  try {
    const { id } = await params;
    const user = await prisma.user.findUnique({
      where: { id },
      select: {
        id: true,
        role: true,
        department: true,
        bio: true,
        githubUrl: true,
        linkedinUrl: true,
        email: true,
        idCardNo: true,
        dateOfBirth: true,
        phone: true,
        studentAccount: {
          select: {
            status: true,
            verifiedEmail: true,
            lastLoginAt: true,
            activatedAt: true,
          },
        },
        classMemberships: {
          where: { isActive: true },
          take: 1,
          include: {
            class: {
              select: {
                label: true,
                academicYear: { select: { label: true } },
                staffAssignments: {
                  where: { isActive: true, assignmentRole: "PRIMARY_OD_REVIEWER" },
                  take: 1,
                  include: { admin: { select: { name: true, email: true } } },
                },
              },
            },
          },
        },
      },
    });

    if (!user) return notFound("User not found");

    const denied = await ensureCanAccessRecordDepartment(
      admin,
      user.department,
      `GET /api/users/${id}/overview`,
    );
    if (denied) return denied;

    const [
      github,
      linkedIn,
      projects,
      odRequests,
      certificates,
      achievements,
      goals,
      applications,
      eventRegistrations,
    ] = await Promise.all([
      prisma.studentGitHubConnection.findUnique({
        where: { userId: id },
        select: {
          username: true,
          profileUrl: true,
          isOAuthConnected: true,
          publicReposCount: true,
          followersCount: true,
          lastSyncedAt: true,
          lastSyncError: true,
          repositories: {
            orderBy: [{ stars: "desc" }, { pushedAt: "desc" }],
            take: 12,
            select: {
              id: true,
              name: true,
              fullName: true,
              htmlUrl: true,
              description: true,
              language: true,
              stars: true,
              forks: true,
              isPrivate: true,
              pushedAt: true,
            },
          },
        },
      }),
      prisma.studentLinkedInProfile.findUnique({
        where: { userId: id },
        select: {
          profileUrl: true,
          headline: true,
          summary: true,
          skills: true,
          education: true,
          experience: true,
          certifications: true,
          achievements: true,
          verifiedAt: true,
          verificationNote: true,
          verifiedBy: { select: { name: true, email: true } },
        },
      }),
      prisma.studentProject.findMany({
        where: {
          OR: [{ ownerId: id }, { members: { some: { userId: id } } }],
        },
        orderBy: { updatedAt: "desc" },
        take: 30,
        select: {
          id: true,
          title: true,
          category: true,
          summary: true,
          techStack: true,
          repoUrl: true,
          deploymentUrl: true,
          status: true,
          visibility: true,
          isTeam: true,
          reviewComment: true,
          submittedAt: true,
          updatedAt: true,
          _count: { select: { members: true } },
          deployments: {
            orderBy: { updatedAt: "desc" },
            take: 1,
            select: {
              state: true,
              url: true,
              lastStatusCode: true,
              lastLatencyMs: true,
              lastCheckedAt: true,
            },
          },
        },
      }),
      prisma.oDRequest.findMany({
        where: { studentId: id },
        orderBy: { createdAt: "desc" },
        take: 30,
        select: {
          id: true,
          eventName: true,
          organizer: true,
          category: true,
          purpose: true,
          venue: true,
          startAt: true,
          endAt: true,
          status: true,
          department: true,
          createdAt: true,
          class: { select: { label: true } },
          assignedStaff: { select: { name: true } },
          assignedHod: { select: { name: true } },
          approvals: {
            orderBy: { createdAt: "asc" },
            select: {
              id: true,
              stage: true,
              decision: true,
              actorRole: true,
              actorEmail: true,
              comment: true,
              createdAt: true,
            },
          },
        },
      }),
      prisma.studentCertificate.findMany({
        where: { userId: id, deletedAt: null },
        orderBy: { issuedOn: "desc" },
        take: 30,
        select: {
          id: true,
          title: true,
          issuer: true,
          category: true,
          issuedOn: true,
          credentialUrl: true,
          verificationStatus: true,
          verifiedAt: true,
        },
      }),
      prisma.studentAchievement.findMany({
        where: { userId: id },
        orderBy: { achievedOn: "desc" },
        take: 30,
        select: {
          id: true,
          title: true,
          eventName: true,
          position: true,
          achievedOn: true,
          description: true,
          proofUrl: true,
          verificationStatus: true,
        },
      }),
      prisma.codingGoal.findMany({
        where: { userId: id },
        orderBy: { createdAt: "desc" },
        take: 20,
        select: {
          id: true,
          title: true,
          targetType: true,
          targetValue: true,
          baselineValue: true,
          endsOn: true,
          status: true,
        },
      }),
      prisma.jobApplication.findMany({
        where: { userId: id },
        orderBy: { appliedAt: "desc" },
        take: 20,
        select: {
          id: true,
          status: true,
          appliedAt: true,
          opportunity: {
            select: {
              title: true,
              kind: true,
              company: { select: { name: true } },
            },
          },
        },
      }),
      prisma.eventRegistration.findMany({
        where: { userId: id },
        orderBy: { registeredAt: "desc" },
        take: 20,
        select: {
          id: true,
          status: true,
          registeredAt: true,
          event: {
            select: {
              title: true,
              category: true,
              venue: true,
              startsAt: true,
            },
          },
        },
      }),
    ]);

    const activeMembership = user.classMemberships[0] ?? null;

    return ok({
      account: {
        hasStudentAccount: Boolean(user.studentAccount),
        status: user.studentAccount?.status ?? null,
        verifiedEmail: user.studentAccount?.verifiedEmail ?? null,
        lastLoginAt: user.studentAccount?.lastLoginAt?.toISOString() ?? null,
        activatedAt: user.studentAccount?.activatedAt?.toISOString() ?? null,
        bio: user.bio ?? null,
        idCardNo: user.idCardNo ?? null,
        // Date only, never a timestamp: a birth date has no time of day, and
        // sending one would let a timezone shift it by a day in the browser.
        dateOfBirth: user.dateOfBirth
          ? user.dateOfBirth.toISOString().slice(0, 10)
          : null,
        phone: user.phone ?? null,
        githubUrl: safeHref(user.githubUrl),
        linkedinUrl: safeHref(user.linkedinUrl),
        classLabel: activeMembership?.class.label ?? null,
        academicYear: activeMembership?.class.academicYear.label ?? null,
        primaryStaff:
          activeMembership?.class.staffAssignments[0]?.admin ?? null,
      },
      github: github
        ? {
            username: github.username,
            profileUrl: safeHref(github.profileUrl) ?? `https://github.com/${encodeURIComponent(github.username)}`,
            isOAuthConnected: github.isOAuthConnected,
            publicReposCount: github.publicReposCount,
            followersCount: github.followersCount,
            lastSyncedAt: github.lastSyncedAt?.toISOString() ?? null,
            lastSyncError: github.lastSyncError,
            repositories: github.repositories.map((r) => ({
              ...r,
              htmlUrl: safeHref(r.htmlUrl),
              pushedAt: r.pushedAt?.toISOString() ?? null,
            })),
          }
        : null,
      linkedIn: linkedIn
        ? {
            profileUrl: safeHref(linkedIn.profileUrl),
            headline: linkedIn.headline,
            summary: linkedIn.summary,
            skills: Array.isArray(linkedIn.skills) ? linkedIn.skills : [],
            verifiedAt: linkedIn.verifiedAt?.toISOString() ?? null,
            verificationNote: linkedIn.verificationNote,
            verifiedByName:
              linkedIn.verifiedBy?.name ?? linkedIn.verifiedBy?.email ?? null,
          }
        : null,
      projects: projects.map((p) => ({
        id: p.id,
        title: p.title,
        category: p.category,
        summary: p.summary,
        techStack: p.techStack,
        repoUrl: safeHref(p.repoUrl),
        deploymentUrl: safeHref(p.deploymentUrl),
        status: p.status,
        visibility: p.visibility,
        isTeam: p.isTeam,
        memberCount: p._count.members,
        reviewComment: p.reviewComment,
        updatedAt: p.updatedAt.toISOString(),
        deployment: p.deployments[0]
          ? {
              ...p.deployments[0],
              url: safeHref(p.deployments[0].url),
              lastCheckedAt: p.deployments[0].lastCheckedAt?.toISOString() ?? null,
            }
          : null,
      })),
      odRequests: odRequests.map((o) => ({
        id: o.id,
        eventName: o.eventName,
        organizer: o.organizer,
        category: o.category,
        purpose: o.purpose,
        venue: o.venue,
        startAt: o.startAt.toISOString(),
        endAt: o.endAt.toISOString(),
        status: o.status,
        classLabel: o.class?.label ?? null,
        assignedStaffName: o.assignedStaff?.name ?? null,
        assignedHodName: o.assignedHod?.name ?? null,
        approvals: o.approvals.map((a) => ({
          ...a,
          decidedAt: a.createdAt.toISOString(),
        })),
      })),
      certificates: certificates.map((c) => ({
        ...c,
        credentialUrl: safeHref(c.credentialUrl),
        issuedOn: c.issuedOn.toISOString(),
        verifiedAt: c.verifiedAt?.toISOString() ?? null,
      })),
      achievements: achievements.map((a) => ({
        ...a,
        proofUrl: safeHref(a.proofUrl),
        achievedOn: a.achievedOn.toISOString(),
      })),
      goals: goals.map((g) => ({
        ...g,
        endsOn: g.endsOn.toISOString(),
      })),
      applications: applications.map((a) => ({
        id: a.id,
        status: a.status,
        appliedAt: a.appliedAt.toISOString(),
        companyName: a.opportunity.company.name,
        opportunityTitle: a.opportunity.title,
        kind: a.opportunity.kind,
      })),
      eventRegistrations: eventRegistrations.map((e) => ({
        id: e.id,
        status: e.status,
        registeredAt: e.registeredAt.toISOString(),
        eventTitle: e.event.title,
        category: e.event.category,
        venue: e.event.venue,
        startsAt: e.event.startsAt.toISOString(),
      })),
    });
  } catch (error) {
    return handleError(error);
  }
}
