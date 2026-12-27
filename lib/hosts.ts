/**
 * Strict hostname allowlisting and portal classification.
 *
 * Security invariants:
 * - Never trust arbitrary `Host` or `X-Forwarded-Host` headers.
 * - Unknown hosts are rejected rather than falling back to a portal.
 * - In development only, localhost / 127.0.0.1 are permitted.
 * - On localhost, both portals can be previewed cleanly without DNS changes;
 *   path prefix (`/student/*` vs admin routes) determines portal in dev, while
 *   production strictly isolates `students.vsbcetc.org` vs management hosts
 *   (`controlunit.vsbcetc.org` and transition host `leetcodemonitor.vsbcetc.org`).
 */

export type PortalKind = "student" | "management" | "unknown";

const DEFAULT_ADMIN_HOSTS = [
  "controlunit.vsbcetc.org",
  "leetcodemonitor.vsbcetc.org",
];
const DEFAULT_STUDENT_HOSTS = ["students.vsbcetc.org"];
const DEV_HOSTS = ["localhost", "127.0.0.1"];

function parseHostList(raw: string | undefined, fallback: string[]): Set<string> {
  const source = raw?.trim()
    ? raw
        .split(",")
        .map((h) => normalizeHost(h))
        .filter(Boolean)
    : fallback.map((h) => normalizeHost(h));
  return new Set(source);
}

/** Strips port, lowercases, trims whitespace, rejects malformed host strings. */
export function normalizeHost(raw: string | null | undefined): string {
  if (!raw || typeof raw !== "string") return "";
  // Use only the first comma-separated entry if a proxy appended multiple.
  const first = raw.split(",")[0]?.trim().toLowerCase() ?? "";
  if (!first || /[\s/\\@?#]/.test(first)) return "";

  // Handle IPv6 literals or hostname:port
  if (first.startsWith("[")) {
    const end = first.indexOf("]");
    return end > 0 ? first.slice(0, end + 1) : "";
  }
  const colonIdx = first.indexOf(":");
  const hostname = colonIdx >= 0 ? first.slice(0, colonIdx) : first;

  // Reject invalid hostname characters.
  if (!/^[a-z0-9.-]+$/.test(hostname) || hostname.startsWith(".") || hostname.endsWith(".")) {
    return "";
  }
  return hostname;
}

export interface HostAllowlistConfig {
  adminHosts: Set<string>;
  studentHosts: Set<string>;
  allowLocalhost: boolean;
  /** Exact Vercel-assigned Preview hostname (ONLY populated when VERCEL_ENV === "preview"). */
  previewHost: string;
}

export function getHostAllowlist(
  env: Record<string, string | undefined> = process.env,
): HostAllowlistConfig {
  const isProd = env.NODE_ENV === "production";
  const isPreview = env.VERCEL_ENV === "preview";
  const previewHost = isPreview ? normalizeHost(env.VERCEL_URL) : "";
  return {
    adminHosts: parseHostList(env.ALLOWED_ADMIN_HOSTS, DEFAULT_ADMIN_HOSTS),
    studentHosts: parseHostList(env.ALLOWED_STUDENT_HOSTS, DEFAULT_STUDENT_HOSTS),
    allowLocalhost: !isProd || env.ALLOW_LOCALHOST_PORTALS === "true",
    previewHost,
  };
}

export function classifyHost(
  rawHost: string | null | undefined,
  config: HostAllowlistConfig = getHostAllowlist(),
): {
  portal: PortalKind;
  hostname: string;
  isLocalDev: boolean;
  isPreviewHost: boolean;
} {
  const hostname = normalizeHost(rawHost);
  if (!hostname) {
    return { portal: "unknown", hostname: "", isLocalDev: false, isPreviewHost: false };
  }

  if (config.studentHosts.has(hostname)) {
    return { portal: "student", hostname, isLocalDev: false, isPreviewHost: false };
  }

  if (config.adminHosts.has(hostname)) {
    return { portal: "management", hostname, isLocalDev: false, isPreviewHost: false };
  }

  // Exact-match Vercel system preview hostname only — never wildcard, never in Production.
  if (config.previewHost && hostname === config.previewHost) {
    return { portal: "management", hostname, isLocalDev: false, isPreviewHost: true };
  }

  if (config.allowLocalhost && DEV_HOSTS.includes(hostname)) {
    // In local dev both portals share localhost; caller inspects path/cookie.
    return { portal: "management", hostname, isLocalDev: true, isPreviewHost: false };
  }

  return { portal: "unknown", hostname, isLocalDev: false, isPreviewHost: false };
}

/** Strict check for student-only path prefixes. */
export function isStudentPath(pathname: string): boolean {
  return (
    pathname === "/student" ||
    pathname.startsWith("/student/") ||
    pathname === "/api/student" ||
    pathname.startsWith("/api/student/")
  );
}

/** Strict check for faculty path prefixes (served on management host). */
export function isFacultyPath(pathname: string): boolean {
  return (
    pathname === "/faculty" ||
    pathname.startsWith("/faculty/") ||
    pathname === "/api/faculty" ||
    pathname.startsWith("/api/faculty/")
  );
}

/** Paths allowed identically on both student and management hosts. */
export function isSharedPath(pathname: string): boolean {
  return (
    pathname === "/login" ||
    pathname === "/unauthorized" ||
    pathname === "/access-denied" ||
    pathname.startsWith("/api/auth/") ||
    pathname === "/api/health"
  );
}

/**
 * Validates callback URLs safely per portal, preventing open redirects,
 * auth loops, and cross-portal bounces.
 */
export function sanitizePortalCallbackUrl(
  raw: string | null | undefined,
  portal: "student" | "management",
): string {
  const fallback = portal === "student" ? "/student/dashboard" : "/dashboard";
  if (!raw || typeof raw !== "string") return fallback;

  const trimmed = raw.trim();
  if (
    !trimmed.startsWith("/") ||
    trimmed.startsWith("//") ||
    trimmed.startsWith("/\\")
  ) {
    return fallback;
  }

  if (
    trimmed.startsWith("/login") ||
    trimmed.startsWith("/unauthorized") ||
    trimmed.startsWith("/access-denied") ||
    trimmed.startsWith("/api/")
  ) {
    return fallback;
  }

  if (portal === "student") {
    return isStudentPath(trimmed) ? trimmed : fallback;
  }

  return isStudentPath(trimmed) ? fallback : trimmed;
}
