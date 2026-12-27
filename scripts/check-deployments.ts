/**
 * Scheduled SSRF-safe deployment reachability monitoring worker.
 *
 * Never downgrades or auto-promotes `FACULTY_APPROVED` deployments.
 *
 *   npm run check:deployments                 # check 50 stalest deployments
 *   npm run check:deployments -- --limit 100  # check up to 100 deployments
 *   npm run check:deployments -- --dry-run    # probe without writing
 */
import { config } from "dotenv";
import { PrismaClient } from "@prisma/client";

import { checkDeploymentReachability } from "../lib/deployment-monitor";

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

  console.log("LeetTrack AI — deployment reachability worker");
  console.log(`Started ${new Date().toISOString()}${dryRun ? " (dry run)" : ""}`);

  const deployments = await prisma.projectDeployment.findMany({
    orderBy: [{ lastCheckedAt: "asc" }],
    take: limit,
  });

  if (deployments.length === 0) {
    console.log("No deployments registered yet.");
    return;
  }

  let reachable = 0;
  let down = 0;

  for (const d of deployments) {
    const outcome = await checkDeploymentReachability(d.url);
    const now = new Date();
    const nextFailures = outcome.reachable ? 0 : d.consecutiveFailures + 1;

    // Never auto-promote URL reachability to FACULTY_APPROVED, and never silently
    // strip verification/approval labels when a temporary outage occurs.
    const nextState =
      d.state === "FACULTY_APPROVED"
        ? d.state
        : outcome.reachable
          ? d.state === "DEPLOYMENT_VERIFIED" || d.state === "REPOSITORY_VERIFIED"
            ? d.state
            : "URL_REACHABLE"
          : "DEPLOYMENT_DOWN";

    if (outcome.reachable) {
      reachable++;
      console.log(
        `  ✓ ${d.url} (${outcome.statusCode ?? "ok"}, ${outcome.latencyMs ?? 0}ms)`,
      );
    } else {
      down++;
      console.log(
        `  ✗ ${d.url} (${outcome.safeErrorCategory ?? "UNREACHABLE"})`,
      );
    }

    if (dryRun) continue;

    await prisma.$transaction([
      prisma.projectDeployment.update({
        where: { id: d.id },
        data: {
          state: nextState,
          lastCheckedAt: now,
          lastStatusCode: outcome.statusCode,
          lastLatencyMs: outcome.latencyMs,
          safeErrorCategory: outcome.safeErrorCategory,
          consecutiveFailures: nextFailures,
        },
      }),
      prisma.deploymentHealthCheck.create({
        data: {
          deploymentId: d.id,
          checkedAt: now,
          reachable: outcome.reachable,
          statusCode: outcome.statusCode,
          latencyMs: outcome.latencyMs,
          safeErrorCategory: outcome.safeErrorCategory,
        },
      }),
    ]);
  }

  console.log("\n─────────────────────────────────────────");
  console.log(`Checked       ${deployments.length}`);
  console.log(`Reachable     ${reachable}`);
  console.log(`Down/Blocked  ${down}`);
  console.log(`Duration      ${((Date.now() - started) / 1000).toFixed(1)}s`);
  console.log("─────────────────────────────────────────");
}

main()
  .catch((error) => {
    console.error("\n✗ Deployment check failed:", error instanceof Error ? error.stack : error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
