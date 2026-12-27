import { handleError, notFound, ok } from "@/lib/api";
import { recordAuditLog } from "@/lib/audit";
import { fetchGitHubProfileAndRepos } from "@/lib/github";
import { prisma } from "@/lib/prisma";
import { requireStudent } from "@/lib/student-auth";
import { decryptToken, isTokenEncryptionConfigured } from "@/lib/token-crypto";

export const dynamic = "force-dynamic";

/** POST /api/student/github/sync — fetches public profile & repositories from official GitHub API. */
export async function POST() {
  const { student, response } = await requireStudent();
  if (response) return response;

  try {
    const conn = await prisma.studentGitHubConnection.findUnique({
      where: { userId: student.userId },
    });
    if (!conn) return notFound("Save a GitHub profile URL first.");

    let bearerToken: string | undefined;
    if (conn.isOAuthConnected && conn.accessTokenEncrypted && isTokenEncryptionConfigured()) {
      try {
        bearerToken = decryptToken(conn.accessTokenEncrypted);
      } catch {
        bearerToken = undefined;
      }
    }

    const startedAt = new Date();
    const res = await fetchGitHubProfileAndRepos(conn.username, bearerToken);

    if (!res.ok) {
      await prisma.$transaction([
        prisma.studentGitHubConnection.update({
          where: { id: conn.id },
          data: { lastSyncError: res.error },
        }),
        prisma.gitHubSyncLog.create({
          data: {
            connectionId: conn.id,
            status: "FAILED",
            reposFetched: 0,
            errorMessage: res.error,
            startedAt,
            finishedAt: new Date(),
          },
        }),
      ]);
      return ok({ synced: false, error: res.error }, { status: 502 });
    }

    const now = new Date();
    await prisma.$transaction(async (tx) => {
      await tx.studentGitHubConnection.update({
        where: { id: conn.id },
        data: {
          username: res.username,
          profileUrl: `https://github.com/${res.username}`,
          publicReposCount: res.publicReposCount,
          followersCount: res.followersCount,
          lastSyncedAt: now,
          lastSyncError: null,
        },
      });

      for (const repo of res.repositories) {
        await tx.gitHubRepository.upsert({
          where: { githubRepoId: repo.githubRepoId },
          create: {
            connectionId: conn.id,
            ...repo,
            syncedAt: now,
          },
          update: {
            name: repo.name,
            fullName: repo.fullName,
            htmlUrl: repo.htmlUrl,
            description: repo.description,
            language: repo.language,
            stars: repo.stars,
            forks: repo.forks,
            defaultBranch: repo.defaultBranch,
            isPrivate: repo.isPrivate,
            isArchived: repo.isArchived,
            pushedAt: repo.pushedAt,
            syncedAt: now,
          },
        });
      }

      await tx.gitHubSyncLog.create({
        data: {
          connectionId: conn.id,
          status: "SUCCESS",
          reposFetched: res.repositories.length,
          startedAt,
          finishedAt: now,
        },
      });
    });

    await recordAuditLog({
      action: "GITHUB_SYNC_COMPLETED",
      targetEmail: student.verifiedEmail,
      metadata: {
        userId: student.userId,
        username: res.username,
        reposFetched: res.repositories.length,
      },
    });

    return ok({
      synced: true,
      username: res.username,
      reposFetched: res.repositories.length,
      publicReposCount: res.publicReposCount,
      followersCount: res.followersCount,
    });
  } catch (error) {
    return handleError(error);
  }
}
