/**
 * Scheduled GitHub repository & profile synchronisation worker.
 *
 * Designed to run inside GitHub Actions (or any CLI runner) against PostgreSQL
 * directly so large batches never hit Vercel's serverless timeout.
 *
 *   npm run sync:github                 # sync stale connections (default limit 50)
 *   npm run sync:github -- --limit 100  # sync up to 100 connections
 *   npm run sync:github -- --dry-run    # fetch and report without writing
 */
import { config } from "dotenv";
import { PrismaClient } from "@prisma/client";

import { fetchGitHubProfileAndRepos } from "../lib/github";
import { decryptToken, isTokenEncryptionConfigured } from "../lib/token-crypto";

config();

const prisma = new PrismaClient();

function readFlag(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`);
  if (index === -1) return undefined;
  return process.argv[index + 1];
}

function hasFlag(name: string): boolean {
  return process.argv.includes(`--${name}`);
}

async function main() {
  const started = Date.now();
  const limitRaw = readFlag("limit");
  const limit = limitRaw ? Number(limitRaw) : 50;
  const dryRun = hasFlag("dry-run");

  if (!Number.isFinite(limit) || limit < 1) {
    throw new Error("--limit must be a positive number.");
  }

  console.log("LeetTrack AI — GitHub synchronisation worker");
  console.log(`Started ${new Date().toISOString()}${dryRun ? " (dry run)" : ""}`);

  const connections = await prisma.studentGitHubConnection.findMany({
    where: { revokedAt: null },
    orderBy: [{ lastSyncedAt: "asc" }],
    take: limit,
  });

  if (connections.length === 0) {
    console.log("No active GitHub connections to sync.");
    return;
  }

  const canDecrypt = isTokenEncryptionConfigured();
  let succeeded = 0;
  let failed = 0;

  for (const conn of connections) {
    const syncStarted = new Date();
    let bearerToken: string | undefined;

    if (conn.isOAuthConnected && conn.accessTokenEncrypted && canDecrypt) {
      try {
        bearerToken = decryptToken(conn.accessTokenEncrypted);
      } catch {
        // Fall back to public sync if decryption key changed; never log token data.
        console.warn(`  ! Could not decrypt OAuth token for @${conn.username}; falling back to public sync.`);
      }
    }

    const result = await fetchGitHubProfileAndRepos(conn.username, bearerToken);

    if (dryRun) {
      if (result.ok) {
        succeeded++;
        console.log(`  ✓ @${result.username.padEnd(24)} ${result.repositories.length} repo(s)`);
      } else {
        failed++;
        console.log(`  ✗ @${conn.username.padEnd(24)} ${result.error}`);
      }
      continue;
    }

    if (!result.ok) {
      failed++;
      await prisma.$transaction([
        prisma.studentGitHubConnection.update({
          where: { id: conn.id },
          data: { lastSyncedAt: new Date(), lastSyncError: result.error },
        }),
        prisma.gitHubSyncLog.create({
          data: {
            connectionId: conn.id,
            status: "FAILED",
            reposFetched: 0,
            errorMessage: result.error,
            startedAt: syncStarted,
            finishedAt: new Date(),
          },
        }),
      ]);
      console.log(`  ✗ @${conn.username.padEnd(24)} ${result.error}`);
      continue;
    }

    const now = new Date();
    await prisma.$transaction(async (tx) => {
      await tx.studentGitHubConnection.update({
        where: { id: conn.id },
        data: {
          username: result.username,
          githubUserId: result.githubUserId,
          publicReposCount: result.publicReposCount,
          followersCount: result.followersCount,
          lastSyncedAt: now,
          lastSyncError: null,
        },
      });

      for (const r of result.repositories) {
        await tx.gitHubRepository.upsert({
          where: { githubRepoId: r.githubRepoId },
          create: {
            connectionId: conn.id,
            githubRepoId: r.githubRepoId,
            name: r.name,
            fullName: r.fullName,
            htmlUrl: r.htmlUrl,
            description: r.description,
            language: r.language,
            stars: r.stars,
            forks: r.forks,
            defaultBranch: r.defaultBranch,
            isPrivate: r.isPrivate,
            isArchived: r.isArchived,
            pushedAt: r.pushedAt,
            syncedAt: now,
          },
          update: {
            name: r.name,
            fullName: r.fullName,
            htmlUrl: r.htmlUrl,
            description: r.description,
            language: r.language,
            stars: r.stars,
            forks: r.forks,
            defaultBranch: r.defaultBranch,
            isPrivate: r.isPrivate,
            isArchived: r.isArchived,
            pushedAt: r.pushedAt,
            syncedAt: now,
          },
        });
      }

      await tx.gitHubSyncLog.create({
        data: {
          connectionId: conn.id,
          status: "SUCCESS",
          reposFetched: result.repositories.length,
          startedAt: syncStarted,
          finishedAt: now,
        },
      });
    });

    succeeded++;
    console.log(`  ✓ @${result.username.padEnd(24)} ${result.repositories.length} repo(s)`);
  }

  console.log("\n─────────────────────────────────────────");
  console.log(`Processed     ${connections.length}`);
  console.log(`Succeeded     ${succeeded}`);
  console.log(`Failed        ${failed}`);
  console.log(`Duration      ${((Date.now() - started) / 1000).toFixed(1)}s`);
  console.log("─────────────────────────────────────────");

  if (!dryRun && succeeded === 0 && failed > 0) {
    process.exitCode = 1;
  }
}

main()
  .catch((error) => {
    console.error("\n✗ GitHub sync failed:", error instanceof Error ? error.stack : error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
