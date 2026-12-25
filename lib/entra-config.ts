/**
 * Microsoft Entra ID OIDC configuration and strict claim validation utilities.
 *
 * Pure module (no Prisma/Next imports) so both `auth.ts` and automated security
 * tests can exercise the exact same validation logic.
 */

export const ENTRA_CONSUMER_TENANT_ID = "9188040d-6c67-4c5b-b112-36a304b66dad";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const MULTI_TENANT_SEGMENTS = new Set(["common", "organizations", "consumers"]);

export function isValidGuid(value: unknown): value is string {
  return typeof value === "string" && UUID_REGEX.test(value.trim());
}

export function normalizeGuid(value: string): string {
  return value.trim().toLowerCase();
}

export function normalizeIssuer(issuer: string): string {
  return issuer.trim().replace(/\/+$/, "").toLowerCase();
}

/**
 * Extracts the tenant segment from an Entra ID v2.0 issuer URL.
 * Supports UUIDs (including hyphens — working around Auth.js's `\w+` regex).
 */
export function extractTenantSegmentFromIssuer(issuer: string): string | null {
  const match = normalizeIssuer(issuer).match(
    /^https:\/\/login\.microsoftonline\.com\/([^/]+)\/v2\.0$/,
  );
  return match?.[1] ?? null;
}

export interface EntraRuntimeConfig {
  configured: boolean;
  clientId: string;
  clientSecret: string;
  issuer: string;
  isMultiTenant: boolean;
  allowedTenants: string[];
  /** Non-fatal human-readable configuration error for login UI diagnostics. */
  configError: string | null;
}

export function getEntraConfig(
  env: Record<string, string | undefined> = process.env,
): EntraRuntimeConfig {
  const clientId = (env.AUTH_MICROSOFT_ENTRA_ID_ID ?? "").trim();
  const clientSecret = (env.AUTH_MICROSOFT_ENTRA_ID_SECRET ?? "").trim();
  const rawIssuer = (env.AUTH_MICROSOFT_ENTRA_ID_ISSUER ?? "").trim();
  const rawAllowed = (env.AUTH_MICROSOFT_ENTRA_ID_ALLOWED_TENANTS ?? "").trim();

  if (!clientId || !clientSecret || !rawIssuer) {
    return {
      configured: false,
      clientId,
      clientSecret,
      issuer: rawIssuer,
      isMultiTenant: false,
      allowedTenants: [],
      configError:
        "Microsoft Entra ID environment variables are not fully configured.",
    };
  }

  const issuer = normalizeIssuer(rawIssuer);
  const segment = extractTenantSegmentFromIssuer(issuer);

  if (!segment) {
    return {
      configured: false,
      clientId,
      clientSecret,
      issuer,
      isMultiTenant: false,
      allowedTenants: [],
      configError:
        "AUTH_MICROSOFT_ENTRA_ID_ISSUER must be https://login.microsoftonline.com/<tenant-id-or-organizations>/v2.0",
    };
  }

  if (MULTI_TENANT_SEGMENTS.has(segment)) {
    const allowedTenants = rawAllowed
      .split(",")
      .map((t) => t.trim().toLowerCase())
      .filter((t) => isValidGuid(t));

    if (allowedTenants.length === 0) {
      return {
        configured: false,
        clientId,
        clientSecret,
        issuer,
        isMultiTenant: true,
        allowedTenants: [],
        configError:
          "Multi-tenant issuer requires at least one valid tenant GUID in AUTH_MICROSOFT_ENTRA_ID_ALLOWED_TENANTS.",
      };
    }

    return {
      configured: true,
      clientId,
      clientSecret,
      issuer,
      isMultiTenant: true,
      allowedTenants: Array.from(new Set(allowedTenants)),
      configError: null,
    };
  }

  if (!isValidGuid(segment)) {
    return {
      configured: false,
      clientId,
      clientSecret,
      issuer,
      isMultiTenant: false,
      allowedTenants: [],
      configError:
        "Single-tenant AUTH_MICROSOFT_ENTRA_ID_ISSUER must contain a valid Directory (tenant) GUID.",
    };
  }

  const issuerTenant = normalizeGuid(segment);
  // If extra allowlist is supplied, ensure issuer tenant is included.
  const extraAllowed = rawAllowed
    .split(",")
    .map((t) => t.trim().toLowerCase())
    .filter((t) => isValidGuid(t));

  const allowedTenants =
    extraAllowed.length > 0
      ? Array.from(new Set(extraAllowed)).filter((t) => t === issuerTenant)
      : [issuerTenant];

  if (allowedTenants.length === 0) {
    return {
      configured: false,
      clientId,
      clientSecret,
      issuer,
      isMultiTenant: false,
      allowedTenants: [],
      configError:
        "AUTH_MICROSOFT_ENTRA_ID_ALLOWED_TENANTS does not include the single-tenant issuer GUID.",
    };
  }

  return {
    configured: true,
    clientId,
    clientSecret,
    issuer,
    isMultiTenant: false,
    allowedTenants,
    configError: null,
  };
}

export interface ValidatedEntraClaims {
  oid: string;
  tid: string;
  iss: string;
  email: string | null;
  name: string;
  emailDomainVerified: boolean;
}

export type EntraClaimValidationResult =
  | { ok: true; claims: ValidatedEntraClaims }
  | {
      ok: false;
      reason: "invalid_claims" | "invalid_tenant";
      detail: string;
      oid?: string;
      tid?: string;
      email?: string | null;
    };

/**
 * Validates Entra ID ID-token claims (`oid`, `tid`, `iss`) against the
 * configured single-tenant or approved multitenant policy.
 *
 * Fail-closed: any missing, malformed, mismatched, or disallowed claim is rejected.
 */
export function validateEntraClaims(
  profile: Record<string, unknown> | undefined | null,
  config: EntraRuntimeConfig = getEntraConfig(),
): EntraClaimValidationResult {
  if (!config.configured) {
    return {
      ok: false,
      reason: "invalid_claims",
      detail: config.configError ?? "Entra ID is not configured.",
    };
  }

  if (!profile || typeof profile !== "object") {
    return {
      ok: false,
      reason: "invalid_claims",
      detail: "Missing OpenID Connect profile claims.",
    };
  }

  const rawOid = profile.oid;
  const rawTid = profile.tid;
  const rawIss = profile.iss;

  const rawEmail =
    (typeof profile.email === "string" && profile.email.trim()) ||
    (typeof profile.preferred_username === "string" &&
      profile.preferred_username.trim()) ||
    "";
  const email = rawEmail ? rawEmail.toLowerCase() : null;

  if (!isValidGuid(rawOid)) {
    return {
      ok: false,
      reason: "invalid_claims",
      detail: "Missing or invalid Entra Object ID (oid) claim.",
      tid: isValidGuid(rawTid) ? normalizeGuid(rawTid) : undefined,
      email,
    };
  }

  if (!isValidGuid(rawTid)) {
    return {
      ok: false,
      reason: "invalid_claims",
      detail: "Missing or invalid Entra Tenant ID (tid) claim.",
      oid: normalizeGuid(rawOid),
      email,
    };
  }

  const oid = normalizeGuid(rawOid);
  const tid = normalizeGuid(rawTid);

  if (typeof rawIss !== "string" || !rawIss.trim()) {
    return {
      ok: false,
      reason: "invalid_claims",
      detail: "Missing OpenID Connect issuer (iss) claim.",
      oid,
      tid,
      email,
    };
  }

  const iss = normalizeIssuer(rawIss);
  const expectedIssuer = `https://login.microsoftonline.com/${tid}/v2.0`;

  if (iss !== expectedIssuer) {
    return {
      ok: false,
      reason: "invalid_claims",
      detail: `Token issuer "${iss}" does not match expected tenant issuer "${expectedIssuer}".`,
      oid,
      tid,
      email,
    };
  }

  // Reject personal Microsoft accounts unless explicitly allowlisted.
  if (!config.allowedTenants.includes(tid)) {
    return {
      ok: false,
      reason: "invalid_tenant",
      detail:
        tid === ENTRA_CONSUMER_TENANT_ID
          ? "Personal Microsoft accounts are not allowed."
          : `Tenant ${tid} is not in the approved tenant allowlist.`,
      oid,
      tid,
      email,
    };
  }

  const rawName =
    (typeof profile.name === "string" && profile.name.trim()) ||
    email ||
    "Administrator";

  // `xms_edov` is boolean when present in Entra v2.0 tokens.
  // If explicitly false, treat email as unverified and disallow pre-provisioned binding.
  const emailDomainVerified = profile.xms_edov !== false;

  return {
    ok: true,
    claims: {
      oid,
      tid,
      iss,
      email,
      name: rawName,
      emailDomainVerified,
    },
  };
}

/** Formats composite provider account key `${tid}:${oid}`. */
export function formatEntraAccountKey(tid: string, oid: string): string {
  return `${normalizeGuid(tid)}:${normalizeGuid(oid)}`;
}

/** Parses composite provider account key `${tid}:${oid}` with strict GUID validation. */
export function parseEntraAccountKey(
  key: string | null | undefined,
): { tid: string; oid: string } | null {
  if (!key || typeof key !== "string") return null;
  const parts = key.split(":");
  if (parts.length !== 2) return null;
  const [tid, oid] = parts;
  if (!isValidGuid(tid) || !isValidGuid(oid)) return null;
  return { tid: normalizeGuid(tid), oid: normalizeGuid(oid) };
}
