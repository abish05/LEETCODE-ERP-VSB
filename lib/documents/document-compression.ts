/**
 * Compression policy.
 *
 * This module decides *whether and how* a document should be compressed and
 * what the outcome means. It does not itself recompress image or PDF streams:
 * that needs a native codec (sharp, or a PDF library), which is not a
 * dependency of this project.
 *
 * A compressor can be supplied by the caller. With none supplied, every
 * document passes through unchanged and is recorded as SKIPPED with the reason
 * "no compressor configured". It is never recorded as compressed, and the
 * stored size always reflects what was actually uploaded.
 */

export type CompressionOutcome =
  | "COMPRESSED"
  | "KEPT_ORIGINAL"
  | "SKIPPED"
  | "FAILED";

export interface CompressionPlan {
  /** What should be attempted for this type. */
  strategy: "PDF_STREAM" | "JPEG_QUALITY" | "PNG_LOSSLESS" | "OOXML_MEDIA" | "ARCHIVE_VERIFY" | "NONE";
  /** Formats are never silently converted, so the output type equals the input. */
  outputMime: string;
  /** Signature-bearing PDFs are left alone — see planFor. */
  preserveOriginalOnly: boolean;
  note: string;
}

export interface CompressionResult {
  outcome: CompressionOutcome;
  originalSize: number;
  finalSize: number;
  /** finalSize / originalSize. 1 means unchanged. */
  ratio: number;
  reason: string;
}

/** A compressor the caller may supply. Returns null when it cannot help. */
export type Compressor = (
  bytes: Uint8Array,
  plan: CompressionPlan,
) => Promise<Uint8Array | null>;

export function planFor(params: {
  mimeType: string;
  /** True when the PDF carries a digital signature. */
  hasSignature?: boolean;
}): CompressionPlan {
  const mime = params.mimeType.toLowerCase();

  if (mime === "application/pdf") {
    if (params.hasSignature) {
      // Recompressing a signed PDF invalidates the signature, which destroys
      // the only property that made the document worth keeping.
      return {
        strategy: "NONE",
        outputMime: mime,
        preserveOriginalOnly: true,
        note: "Signed PDF retained as-is; optimisation would invalidate the signature.",
      };
    }
    return {
      strategy: "PDF_STREAM",
      outputMime: mime,
      preserveOriginalOnly: false,
      note: "Stream optimisation and embedded image recompression.",
    };
  }

  if (mime === "image/jpeg") {
    return {
      strategy: "JPEG_QUALITY",
      outputMime: mime,
      preserveOriginalOnly: false,
      note: "Quality-controlled lossy recompression.",
    };
  }

  if (mime === "image/png") {
    return {
      strategy: "PNG_LOSSLESS",
      outputMime: mime,
      preserveOriginalOnly: false,
      note: "Lossless recompression; pixels unchanged.",
    };
  }

  if (mime.startsWith("application/vnd.openxmlformats-officedocument")) {
    return {
      strategy: "OOXML_MEDIA",
      outputMime: mime,
      preserveOriginalOnly: false,
      note: "Embedded media optimised; structure, formulas and formatting untouched.",
    };
  }

  if (mime === "application/zip") {
    return {
      strategy: "ARCHIVE_VERIFY",
      outputMime: mime,
      preserveOriginalOnly: true,
      note: "Archive validated, not recompressed.",
    };
  }

  return {
    strategy: "NONE",
    outputMime: mime,
    preserveOriginalOnly: true,
    note: "No compression strategy for this type.",
  };
}

/**
 * Runs the plan and decides what to store.
 *
 * The decisive rule: if the compressed output is not smaller than the
 * original, the original is stored. Compression that makes a file bigger is a
 * loss on every axis, and for lossy formats it also costs quality.
 */
export async function compressDocument(
  bytes: Uint8Array,
  plan: CompressionPlan,
  compressor?: Compressor,
): Promise<{ bytes: Uint8Array; result: CompressionResult }> {
  const originalSize = bytes.length;
  const unchanged = (outcome: CompressionOutcome, reason: string) => ({
    bytes,
    result: { outcome, originalSize, finalSize: originalSize, ratio: 1, reason },
  });

  if (plan.preserveOriginalOnly || plan.strategy === "NONE") {
    return unchanged("SKIPPED", plan.note);
  }
  if (!compressor) {
    return unchanged("SKIPPED", "No compressor configured; original stored unchanged.");
  }

  let output: Uint8Array | null;
  try {
    output = await compressor(bytes, plan);
  } catch (error) {
    // A compression failure must never lose the document.
    return unchanged(
      "FAILED",
      `Compression failed (${error instanceof Error ? error.message : "unknown"}); original stored.`,
    );
  }

  if (!output) {
    return unchanged("SKIPPED", "Compressor declined this file; original stored.");
  }
  if (output.length >= originalSize) {
    return unchanged(
      "KEPT_ORIGINAL",
      `Compressed output was ${output.length} bytes against an original of ${originalSize}; original kept.`,
    );
  }

  return {
    bytes: output,
    result: {
      outcome: "COMPRESSED",
      originalSize,
      finalSize: output.length,
      ratio: Math.round((output.length / originalSize) * 10000) / 10000,
      reason: plan.note,
    },
  };
}

/** True when a PDF appears to carry a signature dictionary. */
export function pdfLooksSigned(bytes: Uint8Array): boolean {
  // Signature dictionaries are not compressed in the object stream, so the
  // marker is findable in the raw bytes. A false positive only means the file
  // is left uncompressed, which is the safe direction to err in.
  const haystack = Buffer.from(bytes.subarray(0, Math.min(bytes.length, 2_000_000))).toString(
    "latin1",
  );
  return haystack.includes("/ByteRange") || haystack.includes("/adbe.pkcs7");
}
