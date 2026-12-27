import { lookup } from "node:dns/promises";
import net from "node:net";

/**
 * Strict SSRF & DNS-rebinding defense for student-submitted deployment URLs.
 *
 * Security rules:
 * - HTTPS required by default (HTTP only when `allowHttp: true`).
 * - Blocks non-HTTP(S) schemes, URL credentials, malformed hosts, non-standard ports.
 * - Blocks localhost, loopback, RFC1918 private, link-local / cloud metadata
 *   (169.254.169.254), carrier-grade NAT (100.64/10), multicast, and reserved IPv4/IPv6.
 * - Resolves DNS and validates EVERY returned A/AAAA record.
 */

const BLOCKED_HOSTNAMES = new Set([
  "localhost",
  "localhost.localdomain",
  "ip6-localhost",
  "ip6-loopback",
  "metadata.google.internal",
  "metadata.goog",
]);

function ipv4ToInt(ip: string): number | null {
  const parts = ip.split(".");
  if (parts.length !== 4) return null;
  let num = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const n = Number(part);
    if (n < 0 || n > 255) return null;
    num = (num << 8) + n;
  }
  return num >>> 0;
}

function inCidr4(ipInt: number, base: string, prefix: number): boolean {
  const baseInt = ipv4ToInt(base);
  if (baseInt === null) return false;
  const mask = prefix === 0 ? 0 : (~0 << (32 - prefix)) >>> 0;
  return (ipInt & mask) === (baseInt & mask);
}

/** Returns true if an IPv4 address is internal, private, loopback, link-local, or reserved. */
export function isBlockedIPv4(ip: string): boolean {
  const n = ipv4ToInt(ip);
  if (n === null) return true;
  return (
    inCidr4(n, "0.0.0.0", 8) || // "This" network
    inCidr4(n, "10.0.0.0", 8) || // RFC1918
    inCidr4(n, "100.64.0.0", 10) || // CGNAT
    inCidr4(n, "127.0.0.0", 8) || // Loopback
    inCidr4(n, "169.254.0.0", 16) || // Link-local & cloud metadata
    inCidr4(n, "172.16.0.0", 12) || // RFC1918
    inCidr4(n, "192.0.0.0", 24) || // IETF protocol
    inCidr4(n, "192.0.2.0", 24) || // TEST-NET-1
    inCidr4(n, "192.168.0.0", 16) || // RFC1918
    inCidr4(n, "198.18.0.0", 15) || // Benchmarking
    inCidr4(n, "198.51.100.0", 24) || // TEST-NET-2
    inCidr4(n, "203.0.113.0", 24) || // TEST-NET-3
    inCidr4(n, "224.0.0.0", 4) || // Multicast
    inCidr4(n, "240.0.0.0", 4) // Reserved + broadcast
  );
}

/** Returns true if an IPv6 address is loopback, unique-local, link-local, multicast, or IPv4-mapped internal. */
export function isBlockedIPv6(rawIp: string): boolean {
  const ip = rawIp.trim().toLowerCase().replace(/^\[|\]$/g, "");
  if (ip === "::" || ip === "::1" || ip === "0:0:0:0:0:0:0:1") return true;

  // Handle IPv4-mapped IPv6 addresses (`::ffff:127.0.0.1`)
  const v4Mapped = ip.match(/^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/);
  if (v4Mapped) {
    return isBlockedIPv4(v4Mapped[1]);
  }
  if (ip.startsWith("::ffff:")) return true; // Hex-form mapped v4 — fail closed

  // Unique local (fc00::/7), link-local (fe80::/10), multicast (ff00::/8)
  if (/^(fc|fd|fe[89ab]|ff)/i.test(ip)) return true;

  // Documentation prefix 2001:db8::/32
  if (ip.startsWith("2001:db8:") || ip.startsWith("2001:0db8:")) return true;

  return false;
}

export function isBlockedIp(ip: string): boolean {
  const version = net.isIP(ip.replace(/^\[|\]$/g, ""));
  if (version === 4) return isBlockedIPv4(ip);
  if (version === 6) return isBlockedIPv6(ip);
  return true;
}

export type UrlValidationResult =
  | { ok: true; url: URL; hostname: string }
  | { ok: false; reason: string };

/** Pure static URL validation (no DNS). Safe for client-free unit tests and form checks. */
export function validateDeploymentUrlSyntax(
  raw: string,
  options?: { allowHttp?: boolean },
): UrlValidationResult {
  if (!raw || typeof raw !== "string") {
    return { ok: false, reason: "INVALID_URL" };
  }
  const trimmed = raw.trim();
  if (trimmed.length > 500) {
    return { ok: false, reason: "URL_TOO_LONG" };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, reason: "INVALID_URL" };
  }

  const allowedProtocols = options?.allowHttp ? ["https:", "http:"] : ["https:"];
  if (!allowedProtocols.includes(parsed.protocol)) {
    return { ok: false, reason: "UNSUPPORTED_SCHEME" };
  }

  if (parsed.username || parsed.password) {
    return { ok: false, reason: "CREDENTIALS_NOT_ALLOWED" };
  }

  // Only allow default ports (empty, 443 for https, 80 for http).
  if (
    parsed.port &&
    !((parsed.protocol === "https:" && parsed.port === "443") ||
      (parsed.protocol === "http:" && parsed.port === "80"))
  ) {
    return { ok: false, reason: "DISALLOWED_PORT" };
  }

  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (!hostname || BLOCKED_HOSTNAMES.has(hostname) || hostname.endsWith(".local") || hostname.endsWith(".internal")) {
    return { ok: false, reason: "BLOCKED_HOST" };
  }

  if (net.isIP(hostname) !== 0 && isBlockedIp(hostname)) {
    return { ok: false, reason: "BLOCKED_IP" };
  }

  return { ok: true, url: parsed, hostname };
}

/**
 * Full SSRF validation including DNS resolution of every returned A/AAAA record.
 * Returns the validated safe resolved IP so callers can pin or verify destination.
 */
export async function validateDeploymentUrlWithDns(
  raw: string,
  options?: { allowHttp?: boolean },
): Promise<
  | { ok: true; url: URL; hostname: string; resolvedAddresses: string[] }
  | { ok: false; reason: string }
> {
  const syntax = validateDeploymentUrlSyntax(raw, options);
  if (!syntax.ok) return syntax;

  if (net.isIP(syntax.hostname) !== 0) {
    if (isBlockedIp(syntax.hostname)) {
      return { ok: false, reason: "BLOCKED_IP" };
    }
    return {
      ok: true,
      url: syntax.url,
      hostname: syntax.hostname,
      resolvedAddresses: [syntax.hostname],
    };
  }

  let records: Array<{ address: string; family: number }>;
  try {
    records = await lookup(syntax.hostname, { all: true, verbatim: true });
  } catch {
    return { ok: false, reason: "DNS_RESOLUTION_FAILED" };
  }

  if (records.length === 0) {
    return { ok: false, reason: "DNS_RESOLUTION_FAILED" };
  }

  for (const rec of records) {
    if (isBlockedIp(rec.address)) {
      return { ok: false, reason: "BLOCKED_IP" };
    }
  }

  return {
    ok: true,
    url: syntax.url,
    hostname: syntax.hostname,
    resolvedAddresses: records.map((r) => r.address),
  };
}

/** Detects hosting provider from hostname for clean UI categorization. */
export function inferHostingProvider(
  rawUrl: string,
): "VERCEL" | "RENDER" | "NETLIFY" | "AWS" | "OTHER" {
  try {
    const h = new URL(rawUrl).hostname.toLowerCase();
    if (h.endsWith(".vercel.app") || h.endsWith(".vercel.sh")) return "VERCEL";
    if (h.endsWith(".onrender.com")) return "RENDER";
    if (h.endsWith(".netlify.app")) return "NETLIFY";
    if (
      h.endsWith(".amazonaws.com") ||
      h.endsWith(".cloudfront.net") ||
      h.endsWith(".amplifyapp.com")
    ) {
      return "AWS";
    }
    return "OTHER";
  } catch {
    return "OTHER";
  }
}
