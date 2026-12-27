import type { NextRequest } from "next/server";
import { z } from "zod";

import { badRequest, handleError, ok } from "@/lib/api";
import { recordAuditLog } from "@/lib/audit";
import { isGitHubOAuthConfigured, parseGitHubUsername } from "@/lib/github";
import { prisma } from "@/lib/prisma";
import { requireStudent } from "@/lib/student-auth";

export const dynamic = "force-dynamic";

/** GET /api/student/github — never exposes accessTokenEncrypted! */
export async function GET() {
  const { student, response } = await requireStudent();
  if (response) return response;

  try {
    const conn = await prisma.studentGitHubConnection.findUnique({
      where: { userId: student.userId },
      select: {
        id: true,
        profileUrl: true,
        username: true,
        isOAuthConnected: true,
        scopes: true,
        publicReposCount: true,
        followersCount: true,
        lastSyncedAt: true,
        lastSyncError: true,
        repositories: {
          orderBy: [{ stars: "desc" }, { pushedAt: "desc" }],
          take: 50,
          select: {
            id: true,
            name: true,
            fullName: true,
            htmlUrl: true,
            description: true,
            language: true,
            stars: true,
            forks: true,
            defaultBranch: true,
            isPrivate: true,
            isArchived: true,
            pushedAt: true,
          },
        },
        syncLogs: {
          orderBy: { startedAt: "desc" },
          take: 10,
          select: {
            id: true,
            status: true,
            reposFetched: true,
            errorMessage: true,
            startedAt: true,
          },
        },
      },
    });

    return ok({
      oauthConfigured: isGitHubOAuthConfigured(),
      connection: conn
        ? {
            ...conn,
            lastSyncedAt: conn.lastSyncedAt?.toISOString() ?? null,
            repositories: conn.repositories.map((r) => ({
              ...r,
              pushedAt: r.pushedAt?.toISOString() ?? null,
            })),
            syncLogs: conn.syncLogs.map((l) => ({
              ...l,
              startedAt: l.startedAt.toISOString(),
            })),
          }
        : null,
    });
  } catch (error) {
    return handleError(error);
  }
}

const putSchema = z.object({
  profileUrl: z.string().trim().min(1).max(300),
});

/** PUT /api/student/github — save or update student-submitted GitHub profile URL. */
export async function PUT(request: NextRequest) {
  const { student, response } = await requireStudent();
  if (response) return response;

  try {
    const parsed = putSchema.safeParse(await request.json());
    if (!parsed.success) {
      return badRequest("Please enter a valid GitHub profile URL or username.");
    }

    const username = parseGitHubUsername(parsed.data.profileUrl);
    if (!username) {
      return badRequest(
        "Invalid GitHub profile URL. Example: https://github.com/your-username",
      );
    }

    const profileUrl = `https://github.com/${username}`;

    const conn = await prisma.$transaction(async (tx) => {
      const saved = await tx.studentGitHubConnection.upsert({
        where: { userId: student.userId },
        create: {
          userId: student.userId,
          profileUrl,
          username,
        },
        update: {
          profileUrl,
          username,
          revokedAt: null,
        },
        select: { id: true, profileUrl: true, username: true, isOAuthConnected: true },
      });

      await tx.user.update({
        where: { id: student.userId },
        data: { githubUrl: profileUrl },
      });

      return saved;
    });

    await recordAuditLog({
      action: "GITHUB_CONNECTED",
      targetEmail: student.verifiedEmail,
      metadata: { userId: student.userId, username, method: "profile_url" },
    });

    return ok(conn);
  } catch (error) {
    return handleError(error);
  }
}

/** DELETE /api/student/github — disconnect & revoke stored encrypted token. */
export async function DELETE() {
  const { student, response } = await requireStudent();
  if (response) return response;

  try {
    await prisma.studentGitHubConnection.deleteMany({
      where: { userId: student.userId },
    });
    await prisma.user.update({
      where: { id: student.userId },
      data: { githubUrl: null },
    });

    await recordAuditLog({
      action: "GITHUB_DISCONNECTED",
      targetEmail: student.verifiedEmail,
      metadata: { userId: student.userId },
    });

    return ok({ disconnected: true });
  } catch (error) {
    return handleError(error);
  }
}
