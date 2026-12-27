import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from "node:crypto";

/**
 * AES-256-GCM envelope encryption for external OAuth tokens (e.g., GitHub).
 * Format: `v1:<ivBase64Url>:<authTagBase64Url>:<ciphertextBase64Url>`
 *
 * Never stores plaintext tokens in PostgreSQL, logs, or API responses.
 */
const ALGORITHM = "aes-256-gcm";
const IV_LENGTH = 12;
const KEY_VERSION = "v1";

function deriveKey(rawSecret?: string): Buffer {
  const source =
    rawSecret?.trim() ||
    process.env.TOKEN_ENCRYPTION_KEY?.trim() ||
    "";
  if (source.length < 32) {
    throw new Error(
      "TOKEN_ENCRYPTION_KEY must be configured with at least 32 characters.",
    );
  }
  return createHash("sha256").update(source).digest();
}

export function isTokenEncryptionConfigured(
  env: Record<string, string | undefined> = process.env,
): boolean {
  return (env.TOKEN_ENCRYPTION_KEY?.trim() ?? "").length >= 32;
}

export function encryptToken(
  plaintext: string,
  secretOverride?: string,
): { ciphertext: string; keyVersion: string } {
  const key = deriveKey(secretOverride);
  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv(ALGORITHM, key, iv);
  const encrypted = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return {
    ciphertext: `${KEY_VERSION}:${iv.toString("base64url")}:${tag.toString("base64url")}:${encrypted.toString("base64url")}`,
    keyVersion: KEY_VERSION,
  };
}

export function decryptToken(
  encoded: string,
  secretOverride?: string,
): string {
  const parts = encoded.split(":");
  if (parts.length !== 4 || parts[0] !== KEY_VERSION) {
    throw new Error("Invalid encrypted token format.");
  }
  const [, ivStr, tagStr, ctStr] = parts;
  const key = deriveKey(secretOverride);
  const decipher = createDecipheriv(
    ALGORITHM,
    key,
    Buffer.from(ivStr, "base64url"),
  );
  decipher.setAuthTag(Buffer.from(tagStr, "base64url"));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(ctStr, "base64url")),
    decipher.final(),
  ]);
  return decrypted.toString("utf8");
}
