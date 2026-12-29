import type { NextRequest } from "next/server";
import { Prisma } from "@prisma/client";

import { badRequest, handleError, ok, requireWriter } from "@/lib/api";
import { recordAuditLog } from "@/lib/audit";
import { parseSpreadsheet } from "@/lib/import";
import {
  computeUserMergePlan,
  type ExistingUserSnapshot,
  type ImportMode,
} from "@/lib/import-merge";
import {
  classKey,
  planClassEnrolment,
  type AcademicYearRef,
  type ClassRef,
  type EnrolmentPlan,
} from "@/lib/import-enrolment";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

const MAX_BYTES = 8 * 1024 * 1024;
const ALLOWED_EXTENSIONS = [".xlsx", ".xls", ".csv"];
const TX_CHUNK_SIZE = 200;
const TX_OPTIONS = { maxWait: 10_000, timeout: 30_000 } as const;

const BULK_COLUMN_TYPES = {
  name: "text",
  department: "text",
  year: "text",
  section: "text",
  role: '"Role"',
  leetcodeUsername: "text",
  email: "text",
  githubUrl: "text",
  linkedinUrl: "text",
  status: '"UserStatus"',
  idCardNo: "text",
  // The column is DATE; the planner carries the value as ISO "YYYY-MM-DD"
  // text, so the cast happens here rather than through a JS Date that would
  // drag the server's timezone into it.
  dateOfBirth: "date",
  phone: "text",
} as const;

type BulkColumnKey = keyof typeof BULK_COLUMN_TYPES;
const ALLOWED_BULK_COLUMNS = Object.keys(BULK_COLUMN_TYPES) as BulkColumnKey[];

/**
 * Executes updates sharing the same field mask as a single parameterized
 * PostgreSQL `UPDATE ... FROM (VALUES ...)` statement (1 round-trip per chunk
 * instead of N sequential round-trips over remote Neon latency).
 */
async function executeBulkUserUpdates(
  tx: Prisma.TransactionClient,
  items: Array<{
    existingUserId: string;
    updateData: Partial<Record<BulkColumnKey, string | null>>;
  }>,
): Promise<void> {
  const groups = new Map<string, { fields: BulkColumnKey[]; rows: typeof items }>();

  for (const item of items) {
    const fields = ALLOWED_BULK_COLUMNS.filter((f) => f in item.updateData);
    if (fields.length === 0) continue;
    const sig = fields.join(",");
    const group = groups.get(sig) ?? { fields, rows: [] };
    group.rows.push(item);
    groups.set(sig, group);
  }

  for (const { fields, rows } of groups.values()) {
    const setClauses = fields.map(
      (field, idx) => Prisma.raw(`"${field}" = v."c${idx}"`),
    );
    if (fields.includes("leetcodeUsername")) {
      setClauses.push(Prisma.raw(`"syncError" = NULL`));
      // A corrected handle clears a stale INVALID_PROFILE — but only when the
      // sheet did not state a status itself. Writing both would also be a
      // "multiple assignments to same column" error in PostgreSQL.
      if (!fields.includes("status")) {
        setClauses.push(Prisma.raw(`"status" = 'ACTIVE'::"UserStatus"`));
      }
    }
    setClauses.push(Prisma.raw(`"updatedAt" = NOW()`));

    const colNames = [
      Prisma.raw(`"id"`),
      ...fields.map((_, idx) => Prisma.raw(`"c${idx}"`)),
    ];

    const valueTuples = rows.map((row) => {
      const cells = [
        Prisma.sql`${row.existingUserId}::text`,
        ...fields.map((field) => {
          const val = row.updateData[field] ?? null;
          const cast = BULK_COLUMN_TYPES[field];
          return Prisma.sql`${val}::${Prisma.raw(cast)}`;
        }),
      ];
      return Prisma.sql`(${Prisma.join(cells)})`;
    });

    await tx.$executeRaw(
      Prisma.sql`
        UPDATE "users" AS u
        SET ${Prisma.join(setClauses)}
        FROM (VALUES ${Prisma.join(valueTuples)}) AS v(${Prisma.join(colNames)})
        WHERE u."id" = v."id"
      `,
    );
  }
}

/**
 * Reads the class landscape and works out where each row belongs.
 *
 * Separate from the user merge on purpose: a row can be a perfectly good user
 * and still not be placeable in a class (no section, say), and that must not
 * stop the user from being imported.
 */
async function buildEnrolmentPlan(
  rows: readonly {
    rowNumber: number;
    registerNo: string;
    department: string | null;
    year: string | null;
    section: string | null;
    role: "STUDENT" | "STAFF" | null;
    academicYear: string | null;
  }[],
): Promise<EnrolmentPlan> {
  const [academicYears, existingClasses] = await Promise.all([
    prisma.academicYear.findMany({ select: { id: true, label: true, isActive: true } }),
    prisma.class.findMany({
      select: {
        id: true,
        academicYearId: true,
        department: true,
        year: true,
        section: true,
      },
    }),
  ]);

  const registerNos = rows.map((r) => r.registerNo);
  const memberships =
    registerNos.length === 0
      ? []
      : await prisma.classMembership.findMany({
          where: { isActive: true, user: { registerNo: { in: registerNos } } },
          select: { id: true, classId: true, user: { select: { registerNo: true } } },
        });

  const activeMembershipByRegisterNo = new Map(
    memberships.map(
      (m) =>
        [
          m.user.registerNo.toUpperCase(),
          { membershipId: m.id, classId: m.classId },
        ] as const,
    ),
  );

  return planClassEnrolment({
    rows,
    academicYears: academicYears as AcademicYearRef[],
    existingClasses: existingClasses as ClassRef[],
    activeMembershipByRegisterNo,
  });
}

function parseMode(form: FormData): ImportMode {
  const raw = String(form.get("mode") ?? "").trim();
  if (raw === "add_only" || raw === "fill_missing" || raw === "update_provided") {
    return raw;
  }
  // Backward compatibility with legacy boolean `updateExisting`
  return form.get("updateExisting") === "true" ? "update_provided" : "fill_missing";
}

function toSnapshot(
  u: {
    id: string;
    registerNo: string;
    name: string;
    department: string;
    year: string | null;
    section: string | null;
    role: "STUDENT" | "STAFF";
    leetcodeUsername: string;
    email: string | null;
    githubUrl: string | null;
    linkedinUrl: string | null;
    status: "ACTIVE" | "INACTIVE" | "INVALID_PROFILE";
    idCardNo: string | null;
    dateOfBirth: Date | null;
    phone: string | null;
    studentAccount: { verifiedEmail: string | null; entraOid: string | null } | null;
  },
): ExistingUserSnapshot {
  return {
    id: u.id,
    registerNo: u.registerNo,
    name: u.name,
    department: u.department,
    year: u.year,
    section: u.section,
    role: u.role,
    leetcodeUsername: u.leetcodeUsername,
    email: u.email,
    githubUrl: u.githubUrl,
    linkedinUrl: u.linkedinUrl,
    status: u.status,
    idCardNo: u.idCardNo,
    // Compared as ISO text, never as a Date, so an existing value and an
    // incoming cell cannot differ only by the server's timezone.
    dateOfBirth: u.dateOfBirth ? u.dateOfBirth.toISOString().slice(0, 10) : null,
    phone: u.phone,
    hasBoundStudentEmail: Boolean(
      u.studentAccount?.entraOid && u.studentAccount?.verifiedEmail,
    ),
  };
}

/**
 * POST /api/import — Intelligent two-step field-level bulk import.
 *
 * Form fields:
 * - `file`: .xlsx / .xls / .csv (<= 8 MB)
 * - `action`: "preview" (dry-run, zero DB writes) | "commit" (default)
 * - `mode`: "add_only" | "fill_missing" | "update_provided"
 * - `allowSensitiveOverwrite`: "true" | "false" (default false)
 */
export async function POST(request: NextRequest) {
  const { admin: actor, response } = await requireWriter("POST /api/import");
  if (response) return response;

  try {
    const form = await request.formData();
    const file = form.get("file");
    const action = String(form.get("action") ?? "commit").toLowerCase();
    const mode = parseMode(form);
    const allowSensitiveOverwrite = form.get("allowSensitiveOverwrite") === "true";

    if (!(file instanceof File)) return badRequest("No file was uploaded.");
    if (file.size === 0) return badRequest("The uploaded file is empty.");
    if (file.size > MAX_BYTES) {
      return badRequest(
        `The file is ${(file.size / 1024 / 1024).toFixed(1)} MB. The limit is 8 MB.`,
      );
    }

    const lower = file.name.toLowerCase();
    if (!ALLOWED_EXTENSIONS.some((ext) => lower.endsWith(ext))) {
      return badRequest("Unsupported file type. Upload an .xlsx, .xls or .csv file.");
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const parsed = parseSpreadsheet(buffer, file.name, {
      requireCoreColumns: mode === "add_only",
    });

    if (parsed.missingColumns.length > 0) {
      return badRequest(
        `The file is missing required column(s): ${parsed.missingColumns.join(", ")}.`,
        { missingColumns: parsed.missingColumns },
      );
    }

    const registerNos = parsed.valid.map((r) => r.registerNo);
    const usernames = parsed.valid
      .map((r) => r.leetcodeUsername)
      .filter((u): u is string => Boolean(u));
    const emails = parsed.valid
      .map((r) => r.email)
      .filter((e): e is string => Boolean(e));
    const idCardNos = parsed.valid
      .map((r) => r.idCardNo)
      .filter((c): c is string => Boolean(c));

    const existingRows =
      registerNos.length === 0
        ? []
        : await prisma.user.findMany({
            where: {
              OR: [
                { registerNo: { in: registerNos } },
                ...(usernames.length > 0
                  ? [{ leetcodeUsername: { in: usernames, mode: "insensitive" as const } }]
                  : []),
                ...(emails.length > 0
                  ? [{ email: { in: emails, mode: "insensitive" as const } }]
                  : []),
                // Fetch whoever already holds an ID card number in this file,
                // so the planner can name the clash instead of the database
                // rejecting the write.
                ...(idCardNos.length > 0
                  ? [{ idCardNo: { in: idCardNos, mode: "insensitive" as const } }]
                  : []),
              ],
            },
            select: {
              id: true,
              registerNo: true,
              name: true,
              department: true,
              year: true,
              section: true,
              role: true,
              leetcodeUsername: true,
              email: true,
              githubUrl: true,
              linkedinUrl: true,
              status: true,
              idCardNo: true,
              dateOfBirth: true,
              phone: true,
              studentAccount: {
                select: { verifiedEmail: true, entraOid: true },
              },
            },
          });

    const existingByRegisterNo = new Map<string, ExistingUserSnapshot>();
    const existingByUsername = new Map<string, ExistingUserSnapshot>();
    const existingByEmail = new Map<string, ExistingUserSnapshot>();
    const existingByIdCardNo = new Map<string, ExistingUserSnapshot>();

    for (const row of existingRows) {
      const snap = toSnapshot(row);
      existingByRegisterNo.set(snap.registerNo.toUpperCase(), snap);
      existingByUsername.set(snap.leetcodeUsername.toLowerCase(), snap);
      if (snap.email) existingByEmail.set(snap.email.toLowerCase(), snap);
      if (snap.idCardNo) existingByIdCardNo.set(snap.idCardNo.toUpperCase(), snap);
    }

    const plan = computeUserMergePlan({
      rows: parsed.valid,
      existingByRegisterNo,
      existingByUsername,
      existingByEmail,
      existingByIdCardNo,
      mode,
      allowSensitiveOverwrite,
      parserIssues: parsed.issues,
    });

    const enrolClasses = form.get("enrolClasses") !== "false";
    const enrolment = enrolClasses
      ? await buildEnrolmentPlan(parsed.valid)
      : null;

    // ── Dry-run Preview (ZERO database writes) ──────────────────────
    if (action === "preview") {
      return ok({
        action: "preview",
        mode,
        allowSensitiveOverwrite,
        fileName: file.name,
        totalRows: parsed.totalRows,
        detectedColumns: parsed.detectedColumns,
        summary: plan.summary,
        preview: {
          toCreate: plan.planned
            .filter((p) => p.action === "create")
            .slice(0, 150)
            .map((p) => ({
              rowNumber: p.rowNumber,
              registerNo: p.registerNo,
              name: p.createData?.name ?? "",
              department: p.createData?.department ?? "",
              year: p.createData?.year ?? null,
              section: p.createData?.section ?? null,
              role: p.createData?.role ?? "STUDENT",
              leetcodeUsername: p.createData?.leetcodeUsername ?? "",
              email: p.createData?.email ?? null,
            })),
          toEnrich: plan.planned
            .filter((p) => p.action === "enrich")
            .slice(0, 150)
            .map((p) => ({
              rowNumber: p.rowNumber,
              registerNo: p.registerNo,
              diffs: p.diffs,
              blockedConflicts: p.blockedConflicts,
            })),
          toUpdate: plan.planned
            .filter((p) => p.action === "update")
            .slice(0, 150)
            .map((p) => ({
              rowNumber: p.rowNumber,
              registerNo: p.registerNo,
              diffs: p.diffs,
              blockedConflicts: p.blockedConflicts,
            })),
          conflicts: plan.planned
            .filter((p) => p.blockedConflicts.length > 0)
            .slice(0, 150)
            .map((p) => ({
              rowNumber: p.rowNumber,
              registerNo: p.registerNo,
              action: p.action,
              blockedConflicts: p.blockedConflicts,
            })),
        },
        issues: plan.issues.slice(0, 300),
        enrolment: enrolment
          ? {
              summary: enrolment.summary,
              classesToCreate: enrolment.classesToCreate.map((c) => c.label),
              notEnrolled: enrolment.skipped.slice(0, 150),
            }
          : null,
      });
    }

    // ── Commit inside bounded Prisma transactions ───────────────────
    const actionable = plan.planned.filter(
      (p) => p.action === "create" || p.action === "enrich" || p.action === "update",
    );
    const issues = [...plan.issues];
    let created = 0;
    let enriched = 0;
    let updated = 0;
    const skipped = plan.planned.filter((p) => p.action === "skip").length;
    let failed = 0;
    const sampleDiffs: Array<{ registerNo: string; action: string; fields: string[] }> = [];

    for (let i = 0; i < actionable.length; i += TX_CHUNK_SIZE) {
      const chunk = actionable.slice(i, i + TX_CHUNK_SIZE);
      const creates = chunk.filter((item) => item.action === "create" && item.createData);
      const updates = chunk.filter(
        (item): item is typeof item & {
          existingUserId: string;
          updateData: Partial<Record<BulkColumnKey, string | null>>;
        } =>
          (item.action === "enrich" || item.action === "update") &&
          Boolean(item.existingUserId) &&
          Boolean(item.updateData),
      );

      let txCreated = 0;
      let txEnriched = 0;
      let txUpdated = 0;
      const txDiffs: Array<{ registerNo: string; action: string; fields: string[] }> = [];
      try {
        await prisma.$transaction(async (tx) => {
          if (creates.length > 0) {
            const res = await tx.user.createMany({
              data: creates.map((c) => {
                const { dateOfBirth, ...rest } = c.createData!;
                return {
                  ...rest,
                  // The planner carries the date as ISO "YYYY-MM-DD".
                  // Parsing it as UTC midnight keeps the stored DATE equal to
                  // what the spreadsheet said, whatever the server's zone.
                  dateOfBirth: dateOfBirth ? new Date(`${dateOfBirth}T00:00:00Z`) : null,
                };
              }),
            });
            txCreated = res.count;
          }

          if (updates.length > 0) {
            await executeBulkUserUpdates(
              tx,
              updates.map((u) => ({
                existingUserId: u.existingUserId,
                updateData: u.updateData,
              })),
            );
            for (const item of updates) {
              if (item.action === "enrich") txEnriched++;
              else txUpdated++;
              txDiffs.push({
                registerNo: item.registerNo,
                action: item.action,
                fields: item.diffs.map((d) => d.field),
              });
            }
          }
        }, TX_OPTIONS);
        created += txCreated;
        enriched += txEnriched;
        updated += txUpdated;
        for (const d of txDiffs) {
          if (sampleDiffs.length < 50) sampleDiffs.push(d);
        }
      } catch {
        // Fallback to per-row safe execution inside the failing chunk so one bad row
        // never aborts valid rows or hides the exact conflict reason.
        for (const item of chunk) {
          try {
            if (item.action === "create" && item.createData) {
              await prisma.user.create({ data: item.createData });
              created++;
            } else if (
              (item.action === "enrich" || item.action === "update") &&
              item.existingUserId &&
              item.updateData
            ) {
              const data = { ...item.updateData } as Prisma.UserUpdateInput;
              if (item.updateData.leetcodeUsername) {
                data.syncError = null;
                // Explicit Status in the sheet wins over implicit reactivation.
                if (!("status" in item.updateData)) data.status = "ACTIVE";
              }
              await prisma.user.update({
                where: { id: item.existingUserId },
                data,
              });
              if (item.action === "enrich") enriched++;
              else updated++;
            }
          } catch (rowErr) {
            failed++;
            issues.push({
              rowNumber: item.rowNumber,
              registerNo: item.registerNo,
              leetcodeUsername: item.createData?.leetcodeUsername ?? "",
              reason:
                rowErr instanceof Prisma.PrismaClientKnownRequestError &&
                rowErr.code === "P2002"
                  ? "Conflicts with another existing unique record"
                  : "Database error while saving row",
              kind: "duplicate",
            });
          }
        }
      }
    }

    // ── Class enrolment, after the users exist ──────────────────────
    //
    // Runs last because a row created moments ago has no id until the user
    // transaction commits. A failure here must not undo a good user import, so
    // it is reported rather than thrown.
    let enrolmentResult: {
      classesCreated: number;
      enrolled: number;
      moved: number;
      alreadyCorrect: number;
      notEnrolled: number;
      error?: string;
    } | null = null;

    if (enrolment) {
      try {
        let classesCreated = 0;
        if (enrolment.classesToCreate.length > 0) {
          const res = await prisma.class.createMany({
            data: enrolment.classesToCreate.map((c) => ({
              academicYearId: c.academicYearId,
              department: c.department,
              year: c.year,
              section: c.section,
              label: c.label,
            })),
            skipDuplicates: true,
          });
          classesCreated = res.count;
        }

        const wanted = enrolment.enrolments;
        if (wanted.length > 0) {
          // Re-read: ids for the classes just created, and for users that did
          // not exist when the plan was drawn up.
          const [classRows, userRows] = await Promise.all([
            prisma.class.findMany({
              select: {
                id: true,
                academicYearId: true,
                department: true,
                year: true,
                section: true,
              },
            }),
            prisma.user.findMany({
              where: { registerNo: { in: wanted.map((e) => e.registerNo) } },
              select: { id: true, registerNo: true },
            }),
          ]);

          const classIdByKey = new Map(classRows.map((c) => [classKey(c), c.id] as const));
          const userIdByRegisterNo = new Map(
            userRows.map((u) => [u.registerNo.toUpperCase(), u.id] as const),
          );

          const moves = wanted.filter((e) => e.kind === "move");
          if (moves.length > 0) {
            const moveUserIds = moves
              .map((e) => userIdByRegisterNo.get(e.registerNo.toUpperCase()))
              .filter((id): id is string => Boolean(id));
            if (moveUserIds.length > 0) {
              // Close the old membership rather than delete it — a student's
              // class history is a record, not a draft.
              await prisma.classMembership.updateMany({
                where: { userId: { in: moveUserIds }, isActive: true },
                data: { isActive: false, effectiveTo: new Date() },
              });
            }
          }

          const toInsert = wanted
            .map((e) => {
              const userId = userIdByRegisterNo.get(e.registerNo.toUpperCase());
              const classId = classIdByKey.get(classKey(e.target));
              if (!userId || !classId) return null;
              return {
                userId,
                classId,
                reason: e.kind === "move" ? "BULK_IMPORT_SECTION_CHANGE" : "BULK_IMPORT",
                assignedById: actor.id,
              };
            })
            .filter((v): v is NonNullable<typeof v> => v !== null);

          for (let i = 0; i < toInsert.length; i += TX_CHUNK_SIZE) {
            await prisma.classMembership.createMany({
              data: toInsert.slice(i, i + TX_CHUNK_SIZE),
              skipDuplicates: true,
            });
          }
        }

        enrolmentResult = {
          classesCreated,
          enrolled: enrolment.summary.enrol,
          moved: enrolment.summary.move,
          alreadyCorrect: enrolment.summary.alreadyCorrect,
          notEnrolled: enrolment.summary.skipped,
        };
      } catch (enrolErr) {
        enrolmentResult = {
          classesCreated: 0,
          enrolled: 0,
          moved: 0,
          alreadyCorrect: 0,
          notEnrolled: enrolment.summary.skipped,
          error:
            enrolErr instanceof Error
              ? enrolErr.message.split("\n")[0].slice(0, 200)
              : "Class enrolment failed",
        };
      }
    }

    const duplicates = issues.filter((issue) => issue.kind === "duplicate").length;
    const invalid = issues.filter((issue) => issue.kind === "invalid").length;
    const totalFailed = failed + invalid + duplicates;

    await prisma.importLog.create({
      data: {
        fileName: file.name,
        mode,
        totalRows: parsed.totalRows,
        successful: created,
        enriched,
        updated,
        skipped,
        duplicates,
        invalid,
        uploadedById: actor.id,
        uploadedByEmail: actor.email,
        changedFields: {
          changedFieldCounts: plan.summary.changedFieldCounts,
          allowSensitiveOverwrite,
          sampleDiffs,
        } as unknown as Prisma.InputJsonValue,
        errors: issues.slice(0, 500) as unknown as Prisma.InputJsonValue,
      },
    });

    await recordAuditLog({
      action: "BULK_IMPORT_EXECUTED",
      actorId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.role,
      metadata: {
        fileName: file.name,
        mode,
        allowSensitiveOverwrite,
        created,
        enriched,
        updated,
        skipped,
        duplicates,
        invalid,
        failed,
        changedFieldCounts: plan.summary.changedFieldCounts,
        enrolment: enrolmentResult,
      },
    });

    if (created > 0 || enriched > 0 || updated > 0) {
      await prisma.notification.create({
        data: {
          type: "SYSTEM",
          title: "Bulk import completed",
          message: `${file.name} (${mode}): ${created} created, ${enriched} enriched, ${updated} updated, ${skipped} skipped, ${totalFailed} issues.${
            enrolmentResult
              ? ` Classes: ${enrolmentResult.classesCreated} created, ${enrolmentResult.enrolled} enrolled, ${enrolmentResult.moved} moved, ${enrolmentResult.notEnrolled} not placed.`
              : ""
          }`,
        },
      });
    }

    return ok({
      action: "commit",
      mode,
      fileName: file.name,
      totalRows: parsed.totalRows,
      created,
      enriched,
      updated,
      skipped,
      duplicates,
      invalid,
      failed: totalFailed,
      changedFieldCounts: plan.summary.changedFieldCounts,
      issues: issues.slice(0, 300),
      missingColumns: [],
      enrolment: enrolmentResult,
      notEnrolledRows: enrolment ? enrolment.skipped.slice(0, 150) : [],
    });
  } catch (error) {
    return handleError(error);
  }
}

/** Recent import history for the Import page. */
export async function GET() {
  const { response } = await requireWriter("GET /api/import");
  if (response) return response;

  try {
    const rows = await prisma.importLog.findMany({
      orderBy: { createdAt: "desc" },
      take: 15,
    });

    return ok({
      rows: rows.map((row) => ({
        id: row.id,
        fileName: row.fileName,
        mode: row.mode,
        totalRows: row.totalRows,
        successful: row.successful,
        enriched: row.enriched,
        updated: row.updated,
        skipped: row.skipped,
        duplicates: row.duplicates,
        invalid: row.invalid,
        uploadedByEmail: row.uploadedByEmail,
        createdAt: row.createdAt.toISOString(),
      })),
    });
  } catch (error) {
    return handleError(error);
  }
}
