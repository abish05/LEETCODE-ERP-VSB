import { createHash } from "node:crypto";

/**
 * Upload validation.
 *
 * The governing rule: browser-provided metadata is never trusted. A file's
 * type is determined by reading its leading bytes, and a mismatch between the
 * declared type and the actual signature is rejected rather than corrected —
 * a .pdf that is really an executable is not a naming mistake.
 */

export const MAX_DOCUMENT_BYTES = 25 * 1024 * 1024;

/** Largest ratio of uncompressed to compressed size tolerated in an archive. */
export const MAX_ARCHIVE_EXPANSION_RATIO = 100;
export const MAX_ARCHIVE_UNCOMPRESSED_BYTES = 200 * 1024 * 1024;

export interface SignatureSpec {
  mime: string;
  ext: string;
  /** Byte prefixes, any of which identifies this type. */
  magic: readonly (readonly number[])[];
  /** Offset at which the magic bytes begin. */
  offset?: number;
}

/**
 * Only these types are accepted. The list is an allowlist on purpose: a
 * denylist of dangerous types is always incomplete.
 */
export const ACCEPTED_SIGNATURES: readonly SignatureSpec[] = [
  { mime: "application/pdf", ext: ".pdf", magic: [[0x25, 0x50, 0x44, 0x46]] },
  { mime: "image/jpeg", ext: ".jpg", magic: [[0xff, 0xd8, 0xff]] },
  { mime: "image/png", ext: ".png", magic: [[0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]] },
  { mime: "image/webp", ext: ".webp", magic: [[0x52, 0x49, 0x46, 0x46]] },
  // OOXML and ZIP share a container format; the three ZIP headers are the
  // empty, spanned and ordinary cases.
  {
    mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ext: ".docx",
    magic: [[0x50, 0x4b, 0x03, 0x04], [0x50, 0x4b, 0x05, 0x06], [0x50, 0x4b, 0x07, 0x08]],
  },
  {
    mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    ext: ".xlsx",
    magic: [[0x50, 0x4b, 0x03, 0x04], [0x50, 0x4b, 0x05, 0x06], [0x50, 0x4b, 0x07, 0x08]],
  },
  {
    mime: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    ext: ".pptx",
    magic: [[0x50, 0x4b, 0x03, 0x04], [0x50, 0x4b, 0x05, 0x06], [0x50, 0x4b, 0x07, 0x08]],
  },
  {
    mime: "application/zip",
    ext: ".zip",
    magic: [[0x50, 0x4b, 0x03, 0x04], [0x50, 0x4b, 0x05, 0x06], [0x50, 0x4b, 0x07, 0x08]],
  },
];

function startsWith(bytes: Uint8Array, magic: readonly number[], offset = 0): boolean {
  if (bytes.length < offset + magic.length) return false;
  for (let i = 0; i < magic.length; i++) {
    if (bytes[offset + i] !== magic[i]) return false;
  }
  return true;
}

/** The actual type of a file, read from its bytes. Null when unrecognised. */
export function detectSignature(bytes: Uint8Array): SignatureSpec | null {
  for (const spec of ACCEPTED_SIGNATURES) {
    for (const magic of spec.magic) {
      if (startsWith(bytes, magic, spec.offset ?? 0)) return spec;
    }
  }
  return null;
}

/** Every accepted type whose signature matches — ZIP containers overlap. */
export function candidateTypes(bytes: Uint8Array): string[] {
  return ACCEPTED_SIGNATURES.filter((spec) =>
    spec.magic.some((m) => startsWith(bytes, m, spec.offset ?? 0)),
  ).map((s) => s.mime);
}

export type ValidationFailure =
  | "EMPTY_FILE"
  | "TOO_LARGE"
  | "UNRECOGNISED_TYPE"
  | "DECLARED_TYPE_MISMATCH"
  | "UNSAFE_FILENAME";

export interface ValidationResult {
  ok: boolean;
  failure?: ValidationFailure;
  message?: string;
  detectedMime?: string;
  safeFileName?: string;
  checksum?: string;
}

/** Strips directory components and anything that could escape a path. */
export function sanitizeFileName(name: string): string | null {
  const base = (name || "").split(/[\\/]/).pop() ?? "";
  const cleaned = base.replace(/[^A-Za-z0-9._ -]/g, "_").trim().slice(0, 150);
  if (!cleaned || cleaned === "." || cleaned.includes("..")) return null;
  return cleaned;
}

export function validateUpload(params: {
  bytes: Uint8Array;
  fileName: string;
  /** What the browser claimed. Checked against the bytes, never believed. */
  declaredMime?: string;
  maxBytes?: number;
}): ValidationResult {
  const max = params.maxBytes ?? MAX_DOCUMENT_BYTES;

  if (params.bytes.length === 0) {
    return { ok: false, failure: "EMPTY_FILE", message: "The file is empty." };
  }
  if (params.bytes.length > max) {
    return {
      ok: false,
      failure: "TOO_LARGE",
      message: `File exceeds the ${Math.round(max / 1024 / 1024)} MB limit.`,
    };
  }

  const safeFileName = sanitizeFileName(params.fileName);
  if (!safeFileName) {
    return { ok: false, failure: "UNSAFE_FILENAME", message: "Invalid file name." };
  }

  const detected = detectSignature(params.bytes);
  if (!detected) {
    return {
      ok: false,
      failure: "UNRECOGNISED_TYPE",
      message: "File type is not recognised or not permitted.",
    };
  }

  if (params.declaredMime) {
    const declared = params.declaredMime.toLowerCase().split(";")[0].trim();
    if (!candidateTypes(params.bytes).includes(declared)) {
      return {
        ok: false,
        failure: "DECLARED_TYPE_MISMATCH",
        message: `File content is ${detected.mime}, not the declared ${declared}.`,
        detectedMime: detected.mime,
      };
    }
  }

  return {
    ok: true,
    detectedMime: params.declaredMime
      ? params.declaredMime.toLowerCase().split(";")[0].trim()
      : detected.mime,
    safeFileName,
    checksum: sha256(params.bytes),
  };
}

export function sha256(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

/* ── Archive safety ───────────────────────────────────────────────────── */

export interface ArchiveEntry {
  name: string;
  compressedSize: number;
  uncompressedSize: number;
}

export type ArchiveFailure =
  | "NOT_AN_ARCHIVE"
  | "EXPANSION_RATIO"
  | "TOTAL_TOO_LARGE"
  | "PATH_TRAVERSAL";

/**
 * Reads a ZIP central directory without decompressing anything, so an archive
 * bomb is rejected on its declared sizes rather than by exhausting memory.
 */
export function readZipCentralDirectory(bytes: Uint8Array): ArchiveEntry[] | null {
  const SIG = 0x02014b50;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const entries: ArchiveEntry[] = [];

  for (let i = 0; i + 46 <= bytes.length; i++) {
    if (view.getUint32(i, true) !== SIG) continue;
    const compressedSize = view.getUint32(i + 20, true);
    const uncompressedSize = view.getUint32(i + 24, true);
    const nameLen = view.getUint16(i + 28, true);
    const extraLen = view.getUint16(i + 30, true);
    const commentLen = view.getUint16(i + 32, true);
    if (i + 46 + nameLen > bytes.length) break;

    entries.push({
      name: new TextDecoder().decode(bytes.subarray(i + 46, i + 46 + nameLen)),
      compressedSize,
      uncompressedSize,
    });
    i += 45 + nameLen + extraLen + commentLen;
  }

  return entries.length > 0 ? entries : null;
}

export function validateArchive(
  entries: readonly ArchiveEntry[],
  limits?: { maxRatio?: number; maxTotalBytes?: number },
): { ok: boolean; failure?: ArchiveFailure; message?: string; totalUncompressed: number } {
  const maxRatio = limits?.maxRatio ?? MAX_ARCHIVE_EXPANSION_RATIO;
  const maxTotal = limits?.maxTotalBytes ?? MAX_ARCHIVE_UNCOMPRESSED_BYTES;

  let totalCompressed = 0;
  let totalUncompressed = 0;

  for (const e of entries) {
    if (e.name.includes("..") || e.name.startsWith("/") || /^[A-Za-z]:/.test(e.name)) {
      return {
        ok: false,
        failure: "PATH_TRAVERSAL",
        message: `Archive entry "${e.name}" would write outside its directory.`,
        totalUncompressed,
      };
    }
    totalCompressed += e.compressedSize;
    totalUncompressed += e.uncompressedSize;
  }

  if (totalUncompressed > maxTotal) {
    return {
      ok: false,
      failure: "TOTAL_TOO_LARGE",
      message: "Archive expands beyond the permitted total size.",
      totalUncompressed,
    };
  }

  // Ratio is only meaningful once there is something to divide by; a tiny
  // archive with a high ratio is harmless.
  if (totalCompressed > 1024 && totalUncompressed / totalCompressed > maxRatio) {
    return {
      ok: false,
      failure: "EXPANSION_RATIO",
      message: `Archive expands ${Math.round(totalUncompressed / totalCompressed)}× — refused as a possible archive bomb.`,
      totalUncompressed,
    };
  }

  return { ok: true, totalUncompressed };
}
