import { randomUUID } from "node:crypto";
import path from "node:path";

/**
 * Private object-storage helpers (Cloudflare R2 S3-compatible design).
 * Never exposes public bucket paths, validates actual MIME & size limits,
 * prevents path traversal, and generates random UUID object keys.
 */

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB

export const ALLOWED_EVIDENCE_MIMES: Readonly<Record<string, string>> = Object.freeze({
  "image/png": ".png",
  "image/jpeg": ".jpg",
  "image/webp": ".webp",
  "application/pdf": ".pdf",
});

export function validateUploadMetadata(params: {
  fileName: string;
  mimeType: string;
  sizeBytes: number;
}): { ok: true; safeExt: string; sanitizedName: string } | { ok: false; error: string } {
  const { fileName, mimeType, sizeBytes } = params;
  const ext = ALLOWED_EVIDENCE_MIMES[mimeType.toLowerCase()];
  if (!ext) {
    return {
      ok: false,
      error: "Unsupported file type. Allowed: PNG, JPEG, WebP, or PDF.",
    };
  }
  if (!Number.isFinite(sizeBytes) || sizeBytes <= 0) {
    return { ok: false, error: "File size must be greater than zero." };
  }
  if (sizeBytes > MAX_UPLOAD_BYTES) {
    return { ok: false, error: "File exceeds the 10 MB upload limit." };
  }

  // Strip directory components and unsafe characters to prevent path traversal.
  const base = path.basename(fileName || "file").replace(/[^A-Za-z0-9._-]/g, "_").slice(0, 120);
  if (!base || base.includes("..")) {
    return { ok: false, error: "Invalid file name." };
  }

  return { ok: true, safeExt: ext, sanitizedName: base };
}

export function generateObjectKey(
  prefix: "projects" | "od",
  entityId: string,
  safeExt: string,
): string {
  const safeEntity = entityId.replace(/[^A-Za-z0-9_-]/g, "");
  return `${prefix}/${safeEntity}/${randomUUID()}${safeExt}`;
}

export function isR2StorageConfigured(
  env: Record<string, string | undefined> = process.env,
): boolean {
  return Boolean(
    env.R2_ACCOUNT_ID?.trim() &&
      env.R2_ACCESS_KEY_ID?.trim() &&
      env.R2_SECRET_ACCESS_KEY?.trim() &&
      env.R2_BUCKET_NAME?.trim(),
  );
}
