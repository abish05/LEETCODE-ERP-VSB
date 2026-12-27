import { validateDeploymentUrlWithDns } from "@/lib/ssrf";

export interface HealthCheckOutcome {
  reachable: boolean;
  statusCode: number | null;
  latencyMs: number;
  safeErrorCategory: string | null;
}

const MAX_REDIRECTS = 2;
const REQUEST_TIMEOUT_MS = 6_000;

/**
 * SSRF-safe HTTP(S) deployment reachability checker.
 * - Re-validates DNS on the initial URL AND every redirect target.
 * - Sends NO cookies, authorization headers, or internal identifiers.
 * - Cancels response body immediately so large payloads never buffer in memory.
 * - Never exposes raw internal network errors.
 */
export async function checkDeploymentReachability(
  rawUrl: string,
): Promise<HealthCheckOutcome> {
  const startedAt = Date.now();
  let currentUrl = rawUrl;

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const validated = await validateDeploymentUrlWithDns(currentUrl, {
      allowHttp: false,
    });

    if (!validated.ok) {
      return {
        reachable: false,
        statusCode: null,
        latencyMs: Date.now() - startedAt,
        safeErrorCategory: validated.reason,
      };
    }

    try {
      const res = await fetch(validated.url.toString(), {
        method: "HEAD",
        redirect: "manual",
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        headers: {
          "User-Agent": "LeetTrack-AI-Deployment-Monitor/1.0",
        },
        cache: "no-store",
      });

      // Handle redirects explicitly by re-running SSRF + DNS validation.
      if (res.status >= 300 && res.status < 400) {
        const location = res.headers.get("location");
        await res.body?.cancel().catch(() => {});
        if (!location) {
          return {
            reachable: false,
            statusCode: res.status,
            latencyMs: Date.now() - startedAt,
            safeErrorCategory: "INVALID_REDIRECT",
          };
        }
        currentUrl = new URL(location, validated.url).toString();
        continue;
      }

      await res.body?.cancel().catch(() => {});
      const latencyMs = Date.now() - startedAt;

      // Some hosts reject HEAD with 405 — try a minimal GET with aborted body.
      if (res.status === 405) {
        const getRes = await fetch(validated.url.toString(), {
          method: "GET",
          redirect: "manual",
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
          headers: {
            "User-Agent": "LeetTrack-AI-Deployment-Monitor/1.0",
            Range: "bytes=0-1024",
          },
          cache: "no-store",
        });
        await getRes.body?.cancel().catch(() => {});
        const ok = getRes.status >= 200 && getRes.status < 400;
        return {
          reachable: ok,
          statusCode: getRes.status,
          latencyMs: Date.now() - startedAt,
          safeErrorCategory: ok ? null : `HTTP_${getRes.status}`,
        };
      }

      const reachable = res.status >= 200 && res.status < 400;
      return {
        reachable,
        statusCode: res.status,
        latencyMs,
        safeErrorCategory: reachable ? null : `HTTP_${res.status}`,
      };
    } catch (err) {
      const name = err instanceof Error ? err.name : "";
      return {
        reachable: false,
        statusCode: null,
        latencyMs: Date.now() - startedAt,
        safeErrorCategory:
          name === "TimeoutError" || name === "AbortError"
            ? "TIMEOUT"
            : "NETWORK_ERROR",
      };
    }
  }

  return {
    reachable: false,
    statusCode: null,
    latencyMs: Date.now() - startedAt,
    safeErrorCategory: "TOO_MANY_REDIRECTS",
  };
}
