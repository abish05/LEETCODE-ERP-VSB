/**
 * The institutional folder tree in the SharePoint document library.
 *
 * Folder paths are derived from the document's own attributes rather than
 * supplied by a caller, so the same kind of document always lands in the same
 * place and no caller can write outside the tree by passing a path.
 */

export const STORAGE_ROOT_FOLDER = "CONTROL UNIT - College ERP";

export const STORAGE_SECTIONS = [
  "Students",
  "Faculty & Staff",
  "Academics",
  "Examinations",
  "Placements",
  "Certificates",
  "OD Supporting Documents",
  "Official Documents",
  "Administrative Records",
  "Library",
  "Hostel",
  "Transport",
  "Archive",
] as const;

export type StorageSection = (typeof STORAGE_SECTIONS)[number];

/** Which section a document type belongs in. */
export const DOCUMENT_TYPE_SECTION: Readonly<Record<string, StorageSection>> = Object.freeze({
  STUDENT_PHOTO: "Students",
  STUDENT_ID_PROOF: "Students",
  STUDENT_MARKSHEET: "Academics",
  STUDENT_TRANSFER_CERTIFICATE: "Official Documents",
  STUDENT_COMMUNITY_CERTIFICATE: "Students",
  STUDENT_MEDICAL_RECORD: "Students",
  OD_SUPPORTING: "OD Supporting Documents",
  EXAM_ANSWER_SCRIPT: "Examinations",
  EXAM_RESULT_SHEET: "Examinations",
  PLACEMENT_OFFER_LETTER: "Placements",
  PLACEMENT_RESUME: "Placements",
  COURSE_CERTIFICATE: "Certificates",
  ACHIEVEMENT_CERTIFICATE: "Certificates",
  STAFF_QUALIFICATION: "Faculty & Staff",
  STAFF_APPOINTMENT_ORDER: "Faculty & Staff",
  CIRCULAR: "Administrative Records",
  LIBRARY_RECORD: "Library",
  HOSTEL_RECORD: "Hostel",
  TRANSPORT_DOCUMENT: "Transport",
});

/** Document types holding information that needs stricter handling. */
export const SENSITIVE_DOCUMENT_TYPES: ReadonlySet<string> = new Set([
  "STUDENT_MEDICAL_RECORD",
  "STUDENT_ID_PROOF",
  "STUDENT_COMMUNITY_CERTIFICATE",
  "EXAM_ANSWER_SCRIPT",
]);

export function isSensitiveDocumentType(documentType: string): boolean {
  return SENSITIVE_DOCUMENT_TYPES.has(documentType);
}

/**
 * Only characters that are safe in a SharePoint folder name survive.
 *
 * Runs of dots are collapsed to one. Drive addresses folders by id rather than
 * by path, so "_.._" could not traverse anything, but a folder name carrying
 * a traversal sequence is not something to leave lying in a document store.
 */
function segment(value: string): string {
  const cleaned = value
    .replace(/[^A-Za-z0-9._ &-]/g, "_")
    .replace(/\.{2,}/g, ".")
    .replace(/^[._ ]+|[._ ]+$/g, "")
    .trim()
    .slice(0, 80);
  return cleaned || "Unspecified";
}

export interface FolderPathInput {
  documentType: string;
  academicYear?: string | null;
  department?: string | null;
  /** Register number or employee code — never a database id. */
  ownerCode?: string | null;
}

/**
 * The folder path for a document, as an array of segments under the root.
 *
 * Grouping by academic year first keeps any single folder from growing without
 * bound, which SharePoint handles poorly and humans handle worse.
 */
export function folderPathFor(input: FolderPathInput): string[] {
  const section = DOCUMENT_TYPE_SECTION[input.documentType] ?? "Administrative Records";
  const path: string[] = [STORAGE_ROOT_FOLDER, section];

  if (input.academicYear) path.push(segment(input.academicYear));
  if (input.department) path.push(segment(input.department));
  if (input.ownerCode) path.push(segment(input.ownerCode));

  return path;
}

/**
 * The stored file name. Prefixed with the document type and a short unique
 * suffix so two uploads of "scan.pdf" cannot collide, while the original name
 * is retained separately in the database for display.
 */
export function storedFileNameFor(params: {
  documentType: string;
  originalFileName: string;
  uniqueSuffix: string;
}): string {
  const dot = params.originalFileName.lastIndexOf(".");
  const ext = dot > 0 ? params.originalFileName.slice(dot).toLowerCase() : "";
  const stem = (dot > 0 ? params.originalFileName.slice(0, dot) : params.originalFileName)
    .replace(/[^A-Za-z0-9._-]/g, "_")
    .slice(0, 60);
  return `${segment(params.documentType)}__${stem}__${params.uniqueSuffix}${ext}`;
}
