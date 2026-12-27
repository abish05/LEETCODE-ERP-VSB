import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * Cryptographic helpers for student identity activation, handoff tickets,
 * and pending-activation cookies.
 *
 * Security invariants:
 * - Activation codes are CSPRNG-generated (16+ random bytes -> readable groups),
 *   stored ONLY as SHA-256 hashes in PostgreSQL, single-use, and expiring.
 * - Register numbers alone can NEVER activate or link a student account.
 * - Pending activation cookies are HMAC-SHA256 signed with AUTH_SECRET and
 *   carry NO portal data access permissions.
 */

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // No 0/O/1/I confusion

export function generateActivationCode(): string {
  // 16 characters from a 32-char alphabet = 80 bits of entropy (grouped 4-4-4-4).
  const bytes = randomBytes(16);
  let raw = "";
  for (let i = 0; i < 16; i++) {
    raw += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  }
  return `${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}-${raw.slice(12, 16)}`;
}

export function normalizeActivationCode(input: string): string {
  return (input ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
}

export function hashActivationCode(input: string): string {
  const normalized = normalizeActivationCode(input);
  return createHash("sha256").update(`lt-act:${normalized}`).digest("hex");
}

export function generateOpaqueToken(bytes = 32): string {
  return randomBytes(bytes).toString("base64url");
}

export function hashOpaqueToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export interface PendingStudentIdentity {
  tid: string;
  oid: string;
  email: string | null;
  name: string;
  exp: number; // Unix ms
}

function getSigningSecret(): string {
  const secret = process.env.AUTH_SECRET?.trim();
  if (!secret || secret.length < 16) {
    throw new Error("AUTH_SECRET must be configured with at least 16 characters.");
  }
  return secret;
}

export function signPendingIdentity(
  identity: Omit<PendingStudentIdentity, "exp">,
  ttlMs = 15 * 60_000,
): string {
  const payload: PendingStudentIdentity = {
    ...identity,
    exp: Date.now() + ttlMs,
  };
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = createHmac("sha256", getSigningSecret())
    .update(encoded)
    .digest("base64url");
  return `${encoded}.${sig}`;
}

export function verifyPendingIdentity(
  token: string | null | undefined,
): PendingStudentIdentity | null {
  if (!token || typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;

  try {
    const expected = createHmac("sha256", getSigningSecret())
      .update(encoded)
      .digest("base64url");
    const bufA = Buffer.from(sig);
    const bufB = Buffer.from(expected);
    if (bufA.length !== bufB.length || !timingSafeEqual(bufA, bufB)) {
      return null;
    }

    const parsed = JSON.parse(
      Buffer.from(encoded, "base64url").toString("utf8"),
    ) as PendingStudentIdentity;

    if (
      !parsed ||
      typeof parsed.tid !== "string" ||
      typeof parsed.oid !== "string" ||
      typeof parsed.exp !== "number" ||
      parsed.exp <= Date.now()
    ) {
      return null;
    }

    return parsed;
  } catch {
    return null;
  }
}

export function safeUrlOrNull(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const u = new URL(trimmed);
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    return u.toString();
  } catch {
    return null;
  }
}
