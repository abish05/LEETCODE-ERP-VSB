import { timingSafeEqual } from "node:crypto";

/**
 * Shared-secret auth for the on-campus Windows agent.
 *
 * The agent routes are deliberately outside the admin session guard — the agent
 * has no browser and no Entra identity — so each one must authorise itself.
 * Mirrors the CRON_SECRET pattern in app/api/jobs/run/route.ts.
 */
export function isValidAgentBearer(header: string | null): boolean {
  const secret = process.env.ATTENDANCE_AGENT_SECRET?.trim();
  // Fail closed: an unset secret must never mean "allow everyone".
  if (!secret || secret.length < 16) return false;
  if (!header?.startsWith("Bearer ")) return false;

  const presented = Buffer.from(header.slice(7).trim());
  const expected = Buffer.from(secret);
  if (presented.length !== expected.length) return false;
  return timingSafeEqual(presented, expected);
}
