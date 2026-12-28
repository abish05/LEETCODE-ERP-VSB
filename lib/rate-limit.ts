/**
 * Rate limiting and login throttling.
 *
 * The decision logic here is pure so it can be tested; the counters it reads
 * are supplied by the caller.
 *
 * Important deployment note: this application runs on Vercel, where each
 * serverless instance has its own memory. An in-memory counter therefore
 * limits per instance, not per application, and under concurrency an attacker
 * gets roughly one bucket per instance. For anything security-critical —
 * sign-in above all — the counter must be read from the database, which is why
 * evaluateLoginThrottle takes a persisted attempt count rather than keeping
 * one itself.
 */

export interface RateLimitRule {
  /** Requests permitted per window. */
  limit: number;
  windowSeconds: number;
}

export interface RateLimitDecision {
  allowed: boolean;
  remaining: number;
  /** Seconds until the window resets. */
  retryAfterSeconds: number;
}

export function evaluateRateLimit(
  attemptsInWindow: number,
  rule: RateLimitRule,
  secondsSinceWindowStart: number,
): RateLimitDecision {
  const remaining = Math.max(0, rule.limit - attemptsInWindow);
  const retryAfter = Math.max(
    1,
    Math.ceil(rule.windowSeconds - secondsSinceWindowStart),
  );

  return {
    allowed: attemptsInWindow < rule.limit,
    remaining,
    retryAfterSeconds: remaining > 0 ? 0 : retryAfter,
  };
}

/* ── Login throttling ─────────────────────────────────────────────────── */

export interface LoginThrottleRule {
  /** Failures before the account is temporarily locked. */
  maxFailures: number;
  /** How far back failures are counted. */
  windowSeconds: number;
  /** Base lockout, doubled for each further breach of the threshold. */
  lockoutSeconds: number;
  /** Upper bound, so an account is never locked indefinitely. */
  maxLockoutSeconds: number;
}

export const DEFAULT_LOGIN_THROTTLE: LoginThrottleRule = {
  maxFailures: 5,
  windowSeconds: 900,
  lockoutSeconds: 60,
  maxLockoutSeconds: 3600,
};

export interface LoginThrottleDecision {
  allowed: boolean;
  lockedForSeconds: number;
  failuresRemaining: number;
  reason?: string;
}

/**
 * Whether a sign-in attempt may proceed.
 *
 * Lockout grows geometrically with each further group of failures, so a
 * password-spraying run becomes slow quickly, while a user who mistyped twice
 * is barely inconvenienced.
 */
export function evaluateLoginThrottle(params: {
  recentFailures: number;
  /** Seconds since the most recent failure. */
  secondsSinceLastFailure: number | null;
  rule?: LoginThrottleRule;
}): LoginThrottleDecision {
  const rule = params.rule ?? DEFAULT_LOGIN_THROTTLE;

  if (params.recentFailures < rule.maxFailures) {
    return {
      allowed: true,
      lockedForSeconds: 0,
      failuresRemaining: rule.maxFailures - params.recentFailures,
    };
  }

  const breaches = Math.floor(params.recentFailures / rule.maxFailures);
  const lockout = Math.min(
    rule.maxLockoutSeconds,
    rule.lockoutSeconds * Math.pow(2, breaches - 1),
  );

  const elapsed = params.secondsSinceLastFailure ?? 0;
  if (elapsed >= lockout) {
    // The lockout has expired. One attempt is allowed through; if it fails the
    // count rises and the next lockout is longer.
    return { allowed: true, lockedForSeconds: 0, failuresRemaining: 1 };
  }

  return {
    allowed: false,
    lockedForSeconds: Math.ceil(lockout - elapsed),
    failuresRemaining: 0,
    reason: `Too many failed sign-in attempts. Try again in ${Math.ceil((lockout - elapsed) / 60)} minute(s).`,
  };
}

/**
 * Identity a failure is counted against.
 *
 * Counting by account alone lets one attacker lock a victim out of their own
 * account; counting by address alone lets a botnet spread attempts across
 * addresses. Both are recorded, and either tripping is enough to refuse.
 */
export function throttleKeys(params: {
  email: string;
  ipAddress: string | null;
}): { accountKey: string; addressKey: string | null } {
  return {
    accountKey: `account:${params.email.trim().toLowerCase()}`,
    addressKey: params.ipAddress ? `address:${params.ipAddress}` : null,
  };
}

/* ── Per-route limits ─────────────────────────────────────────────────── */

export const ROUTE_RATE_LIMITS: Readonly<Record<string, RateLimitRule>> = Object.freeze({
  // Sign-in is the one that matters; the rest protect capacity, not secrets.
  "auth.signin": { limit: 10, windowSeconds: 300 },
  "student.signin": { limit: 10, windowSeconds: 300 },
  "documents.upload": { limit: 30, windowSeconds: 600 },
  "attendance.sync": { limit: 5, windowSeconds: 300 },
  "reports.export": { limit: 20, windowSeconds: 600 },
  "api.default": { limit: 300, windowSeconds: 60 },
});

export function ruleFor(route: string): RateLimitRule {
  return ROUTE_RATE_LIMITS[route] ?? ROUTE_RATE_LIMITS["api.default"];
}
