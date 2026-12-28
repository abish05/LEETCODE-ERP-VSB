import { prisma } from "@/lib/prisma";

import {
  DEFAULT_LOGIN_THROTTLE,
  evaluateLoginThrottle,
  throttleKeys,
  type LoginThrottleDecision,
} from "@/lib/rate-limit";

/**
 * Database-backed sign-in throttling.
 *
 * The counter lives in the database rather than in memory because this
 * application runs on Vercel, where each serverless instance has its own
 * memory: an in-memory counter limits per instance, which under concurrency
 * gives an attacker roughly one bucket per instance.
 *
 * This is NOT password protection. There is no password in this application —
 * both portals authenticate through Microsoft Entra ID, which owns credential
 * verification, lockout and MFA. What this limits is the cost of repeated
 * rejected sign-in callbacks, each of which runs several queries and writes an
 * audit row, and it blunts account enumeration through the portal.
 */

export type Portal = "ADMIN" | "STUDENT";

/** Checks both the account and the address; either tripping refuses. */
export async function checkLoginAllowed(params: {
  email: string;
  ipAddress: string | null;
  portal: Portal;
}): Promise<LoginThrottleDecision> {
  const { accountKey, addressKey } = throttleKeys(params);
  const since = new Date(Date.now() - DEFAULT_LOGIN_THROTTLE.windowSeconds * 1000);
  const keys = addressKey ? [accountKey, addressKey] : [accountKey];

  const decisions = await Promise.all(
    keys.map(async (throttleKey) => {
      const failures = await prisma.loginAttempt.findMany({
        where: {
          key: throttleKey,
          portal: params.portal,
          succeeded: false,
          createdAt: { gte: since },
        },
        orderBy: { createdAt: "desc" },
        select: { createdAt: true },
      });

      return evaluateLoginThrottle({
        recentFailures: failures.length,
        secondsSinceLastFailure:
          failures.length > 0
            ? Math.floor((Date.now() - failures[0].createdAt.getTime()) / 1000)
            : null,
      });
    }),
  );

  // The strictest decision wins.
  const blocked = decisions.filter((d) => !d.allowed);
  if (blocked.length > 0) {
    return blocked.reduce((worst, d) =>
      d.lockedForSeconds > worst.lockedForSeconds ? d : worst,
    );
  }

  return decisions.reduce((least, d) =>
    d.failuresRemaining < least.failuresRemaining ? d : least,
  );
}

/**
 * Records an attempt against both keys.
 *
 * A success clears the account's failures, so someone who eventually gets in
 * is not still throttled. The address's history is kept: one correct sign-in
 * should not reset a spraying run coming from the same place.
 */
export async function recordLoginAttempt(params: {
  email: string;
  ipAddress: string | null;
  userAgent: string | null;
  portal: Portal;
  succeeded: boolean;
}): Promise<void> {
  const { accountKey, addressKey } = throttleKeys(params);
  const keys = addressKey ? [accountKey, addressKey] : [accountKey];

  await prisma.loginAttempt.createMany({
    data: keys.map((throttleKey) => ({
      key: throttleKey,
      portal: params.portal,
      succeeded: params.succeeded,
      ipAddress: params.ipAddress,
      userAgent: params.userAgent?.slice(0, 300) ?? null,
    })),
  });

  if (params.succeeded) {
    await prisma.loginAttempt.deleteMany({
      where: { key: accountKey, portal: params.portal, succeeded: false },
    });
  }
}

/** Removes attempts outside any window. Called by the maintenance job. */
export async function pruneLoginAttempts(olderThanDays = 7): Promise<number> {
  const { count } = await prisma.loginAttempt.deleteMany({
    where: {
      createdAt: { lt: new Date(Date.now() - olderThanDays * 86_400_000) },
      // Only rows this module wrote. The student-activation throttle manages
      // its own rows and clears them on success.
      portal: { not: null },
    },
  });
  return count;
}
