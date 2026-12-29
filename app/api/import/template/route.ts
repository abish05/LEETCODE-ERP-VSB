import { handleError, requireWriter } from "@/lib/api";
import { buildTemplateWorkbook } from "@/lib/import";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET() {
  const { response } = await requireWriter("GET /api/import/template");
  if (response) return response;

  try {
    // The Reference sheet lists what this installation will actually accept,
    // so an admin can match academic years and sections exactly instead of
    // guessing and having rows fall out of class enrolment.
    const [academicYears, classes] = await Promise.all([
      prisma.academicYear.findMany({
        select: { label: true, isActive: true },
        orderBy: [{ isActive: "desc" }, { startsOn: "desc" }],
      }),
      prisma.class.findMany({
        where: { isActive: true },
        select: { department: true, year: true, section: true },
        orderBy: [{ department: "asc" }, { year: "asc" }, { section: "asc" }],
      }),
    ]);

    const buffer = buildTemplateWorkbook({ academicYears, classes });

    return new Response(new Uint8Array(buffer), {
      headers: {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition":
          'attachment; filename="control-unit-import-template.xlsx"',
        "Content-Length": String(buffer.byteLength),
      },
    });
  } catch (error) {
    return handleError(error);
  }
}
