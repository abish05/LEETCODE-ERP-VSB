import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  canAccessDocument,
  toClientDocument,
  type DocumentDescriptor,
  type Requester,
} from "../lib/documents/document-access";
import {
  compressDocument,
  pdfLooksSigned,
  planFor,
} from "../lib/documents/document-compression";
import {
  candidateTypes,
  detectSignature,
  readZipCentralDirectory,
  sanitizeFileName,
  validateArchive,
  validateUpload,
} from "../lib/documents/document-validation";
import {
  folderPathFor,
  isSensitiveDocumentType,
  storedFileNameFor,
} from "../lib/documents/drive-folders";
import { buildAssertion, readDriveConfig } from "../lib/documents/drive-client";

const bytes = (...n: number[]) => new Uint8Array(n);
const pad = (head: number[], len = 64) =>
  new Uint8Array([...head, ...new Array(Math.max(0, len - head.length)).fill(0x20)]);

const PDF = pad([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37]);
const PNG = pad([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const JPEG = pad([0xff, 0xd8, 0xff, 0xe0]);
const ZIP = pad([0x50, 0x4b, 0x03, 0x04]);

describe("file signature detection", () => {
  it("identifies a file from its bytes, not its name", () => {
    assert.equal(detectSignature(PDF)?.mime, "application/pdf");
    assert.equal(detectSignature(PNG)?.mime, "image/png");
    assert.equal(detectSignature(JPEG)?.mime, "image/jpeg");
  });

  it("rejects a type it does not recognise", () => {
    assert.equal(detectSignature(bytes(0x4d, 0x5a, 0x90, 0x00)), null, "MZ is an executable");
    assert.equal(detectSignature(bytes(0x7f, 0x45, 0x4c, 0x46)), null, "ELF is an executable");
  });

  it("refuses an executable renamed as a PDF", () => {
    const r = validateUpload({
      bytes: pad([0x4d, 0x5a, 0x90, 0x00]),
      fileName: "transcript.pdf",
      declaredMime: "application/pdf",
    });
    assert.equal(r.ok, false);
    assert.equal(r.failure, "UNRECOGNISED_TYPE");
  });

  it("refuses a real PNG declared as a PDF", () => {
    const r = validateUpload({ bytes: PNG, fileName: "a.pdf", declaredMime: "application/pdf" });
    assert.equal(r.ok, false);
    assert.equal(r.failure, "DECLARED_TYPE_MISMATCH");
    assert.match(r.message ?? "", /image\/png/);
  });

  it("accepts the overlapping OOXML and ZIP container signatures", () => {
    const types = candidateTypes(ZIP);
    assert.ok(types.includes("application/zip"));
    assert.ok(
      types.includes(
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      ),
      "docx and zip share a header, so both must be candidates",
    );
  });

  it("rejects empty and oversized files", () => {
    assert.equal(validateUpload({ bytes: bytes(), fileName: "a.pdf" }).failure, "EMPTY_FILE");
    assert.equal(
      validateUpload({ bytes: PDF, fileName: "a.pdf", maxBytes: 4 }).failure,
      "TOO_LARGE",
    );
  });

  it("computes a checksum over the accepted bytes", () => {
    const r = validateUpload({ bytes: PDF, fileName: "a.pdf" });
    assert.equal(r.ok, true);
    assert.match(r.checksum ?? "", /^[0-9a-f]{64}$/);
  });
});

describe("file names", () => {
  it("strips directory components", () => {
    assert.equal(sanitizeFileName("../../etc/passwd"), "passwd");
    assert.equal(sanitizeFileName("C:\\Windows\\sys.dll"), "sys.dll");
  });

  it("rejects names that are only traversal", () => {
    assert.equal(sanitizeFileName(".."), null);
    assert.equal(sanitizeFileName(""), null);
  });

  it("makes two uploads of the same name distinct", () => {
    const a = storedFileNameFor({ documentType: "STUDENT_PHOTO", originalFileName: "scan.pdf", uniqueSuffix: "aaaa1111" });
    const b = storedFileNameFor({ documentType: "STUDENT_PHOTO", originalFileName: "scan.pdf", uniqueSuffix: "bbbb2222" });
    assert.notEqual(a, b);
    assert.ok(a.endsWith(".pdf"), "extension is preserved");
  });
});

describe("archive safety", () => {
  it("refuses an archive that expands beyond the ratio limit", () => {
    const r = validateArchive([
      { name: "bomb.txt", compressedSize: 2048, uncompressedSize: 2048 * 5000 },
    ]);
    assert.equal(r.ok, false);
    assert.equal(r.failure, "EXPANSION_RATIO");
  });

  it("refuses an archive that would write outside its directory", () => {
    const r = validateArchive([
      { name: "../../../etc/cron.d/x", compressedSize: 10, uncompressedSize: 10 },
    ]);
    assert.equal(r.ok, false);
    assert.equal(r.failure, "PATH_TRAVERSAL");
  });

  it("refuses an absolute path entry", () => {
    assert.equal(
      validateArchive([{ name: "/etc/shadow", compressedSize: 10, uncompressedSize: 10 }]).failure,
      "PATH_TRAVERSAL",
    );
  });

  it("allows a small archive with a high ratio", () => {
    // 20 bytes expanding to 4 KB is not an attack; the floor prevents a false
    // positive on every tiny well-compressed file.
    const r = validateArchive([{ name: "a.txt", compressedSize: 20, uncompressedSize: 4096 }]);
    assert.equal(r.ok, true);
  });

  it("returns null for bytes that are not a zip", () => {
    assert.equal(readZipCentralDirectory(PDF), null);
  });
});

describe("compression policy", () => {
  it("never recompresses a signed PDF", () => {
    const plan = planFor({ mimeType: "application/pdf", hasSignature: true });
    assert.equal(plan.strategy, "NONE");
    assert.equal(plan.preserveOriginalOnly, true);
    assert.match(plan.note, /signature/i);
  });

  it("detects a signature marker in raw PDF bytes", () => {
    const signed = new Uint8Array(Buffer.from("%PDF-1.7\n/ByteRange[0 100 200 300]"));
    assert.equal(pdfLooksSigned(signed), true);
    assert.equal(pdfLooksSigned(PDF), false);
  });

  it("never converts a format", () => {
    for (const mime of ["image/png", "image/jpeg", "application/pdf"]) {
      assert.equal(planFor({ mimeType: mime }).outputMime, mime);
    }
  });

  it("keeps the original when compression would make it bigger", async () => {
    const input = new Uint8Array(100);
    const { bytes: out, result } = await compressDocument(
      input,
      planFor({ mimeType: "image/png" }),
      async () => new Uint8Array(140),
    );
    assert.equal(result.outcome, "KEPT_ORIGINAL");
    assert.equal(out.length, 100);
    assert.equal(result.finalSize, 100);
  });

  it("keeps the original when the compressor throws", async () => {
    const input = new Uint8Array(100);
    const { bytes: out, result } = await compressDocument(
      input,
      planFor({ mimeType: "image/png" }),
      async () => {
        throw new Error("codec unavailable");
      },
    );
    assert.equal(result.outcome, "FAILED");
    assert.equal(out.length, 100, "a compression failure must never lose the document");
  });

  it("reports SKIPPED rather than COMPRESSED when no compressor is configured", async () => {
    const { result } = await compressDocument(new Uint8Array(100), planFor({ mimeType: "image/png" }));
    assert.equal(result.outcome, "SKIPPED");
    assert.equal(result.finalSize, 100);
    assert.match(result.reason, /No compressor configured/);
  });

  it("records a real reduction", async () => {
    const { result } = await compressDocument(
      new Uint8Array(1000),
      planFor({ mimeType: "image/jpeg" }),
      async () => new Uint8Array(250),
    );
    assert.equal(result.outcome, "COMPRESSED");
    assert.equal(result.ratio, 0.25);
  });
});

describe("folder structure", () => {
  it("derives the path from the document's own attributes", () => {
    assert.deepEqual(
      folderPathFor({
        documentType: "PLACEMENT_OFFER_LETTER",
        academicYear: "2026-27",
        department: "CSE",
        ownerCode: "23CS001",
      }),
      ["CONTROL UNIT - College ERP", "Placements", "2026-27", "CSE", "23CS001"],
    );
  });

  it("cannot be made to escape the root", () => {
    const path = folderPathFor({ documentType: "STUDENT_PHOTO", ownerCode: "../../../root" });
    assert.equal(path[0], "CONTROL UNIT - College ERP");
    assert.ok(!path.some((p) => p.includes("..")), path.join("/"));
  });

  it("files an unknown document type rather than dropping it", () => {
    assert.deepEqual(folderPathFor({ documentType: "SOMETHING_NEW" }), [
      "CONTROL UNIT - College ERP",
      "Administrative Records",
    ]);
  });

  it("marks identity and medical documents sensitive", () => {
    assert.equal(isSensitiveDocumentType("STUDENT_MEDICAL_RECORD"), true);
    assert.equal(isSensitiveDocumentType("STUDENT_ID_PROOF"), true);
    assert.equal(isSensitiveDocumentType("COURSE_CERTIFICATE"), false);
  });
});

describe("document access", () => {
  const doc: DocumentDescriptor = {
    id: "d1",
    ownerType: "STUDENT",
    ownerId: "student-1",
    documentType: "STUDENT_MARKSHEET",
    department: "CSE",
    isSensitive: false,
  };
  const admin = (o: Partial<Extract<Requester, { kind: "admin" }>> = {}): Requester => ({
    kind: "admin",
    adminId: "a1",
    role: "HOD",
    department: "CSE",
    canReadInstitution: false,
    canReadDepartment: true,
    canReadSensitive: false,
    ...o,
  });

  it("lets a student read only their own document", () => {
    assert.equal(canAccessDocument(doc, { kind: "student", userId: "student-1" }).allowed, true);
    assert.equal(canAccessDocument(doc, { kind: "student", userId: "student-2" }).allowed, false);
  });

  it("confines a department grant to that department", () => {
    assert.equal(canAccessDocument(doc, admin({ department: "CSE" })).allowed, true);
    assert.equal(canAccessDocument(doc, admin({ department: "ECE" })).allowed, false);
  });

  it("fails closed when a department-scoped admin has no department", () => {
    const d = canAccessDocument(doc, admin({ department: null }));
    assert.equal(d.allowed, false);
    assert.match(d.reason ?? "", /No department/);
  });

  it("withholds a sensitive document without the separate grant", () => {
    const sensitive = { ...doc, isSensitive: true };
    assert.equal(
      canAccessDocument(sensitive, admin({ canReadInstitution: true, canReadSensitive: false })).allowed,
      false,
      "institution-wide read is not enough for a medical record",
    );
    assert.equal(
      canAccessDocument(sensitive, admin({ canReadInstitution: true, canReadSensitive: true })).allowed,
      true,
    );
  });

  it("refuses an admin with no document grant at all", () => {
    assert.equal(
      canAccessDocument(doc, admin({ canReadDepartment: false, canReadInstitution: false })).allowed,
      false,
    );
  });

  it("records an audit note on every decision, including denials", () => {
    const denied = canAccessDocument(doc, { kind: "student", userId: "student-2" });
    assert.match(denied.auditNote, /DENIED/);
    assert.ok(canAccessDocument(doc, { kind: "student", userId: "student-1" }).auditNote.length > 0);
  });

  it("never hands a Drive identifier to a client", () => {
    const shaped = toClientDocument({
      id: "d1",
      originalFileName: "marksheet.pdf",
      driveFileId: "1AbCdEf",
      driveFolderId: "1XyZ",
    });
    assert.equal("driveFileId" in shaped, false, "a Drive id in a response is a leaked document");
    assert.equal("driveFolderId" in shaped, false);
    assert.equal(shaped.originalFileName, "marksheet.pdf");
  });
});

describe("drive configuration", () => {
  it("reports unconfigured rather than guessing", () => {
    assert.equal(readDriveConfig({}), null);
    assert.equal(readDriveConfig({ GOOGLE_DRIVE_CLIENT_EMAIL: "a@b.iam.gserviceaccount.com" }), null);
  });

  it("restores newlines in a key supplied through an environment variable", () => {
    const config = readDriveConfig({
      GOOGLE_DRIVE_CLIENT_EMAIL: "svc@project.iam.gserviceaccount.com",
      GOOGLE_DRIVE_PRIVATE_KEY: "-----BEGIN PRIVATE KEY-----\\nAAAA\\n-----END PRIVATE KEY-----\\n",
    });
    assert.ok(config);
    assert.ok(config.privateKey.includes("\n"), "escaped newlines must be restored");
    assert.equal(config.privateKey.includes("\\n"), false);
  });

  it("signs an assertion with the scope and audience Google requires", async () => {
    const { generateKeyPairSync } = await import("node:crypto");
    const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
    const pem = privateKey.export({ type: "pkcs8", format: "pem" }) as string;

    const jwt = buildAssertion(
      { clientEmail: "svc@p.iam.gserviceaccount.com", privateKey: pem, sharedDriveId: null, rootFolderId: null },
      1_700_000_000,
    );
    const [header, claims, signature] = jwt.split(".");
    assert.equal(JSON.parse(Buffer.from(header, "base64url").toString()).alg, "RS256");

    const payload = JSON.parse(Buffer.from(claims, "base64url").toString());
    assert.equal(payload.aud, "https://oauth2.googleapis.com/token");
    assert.equal(payload.scope, "https://www.googleapis.com/auth/drive");
    assert.equal(payload.exp - payload.iat, 3600);
    assert.ok(signature.length > 0);
  });
});
