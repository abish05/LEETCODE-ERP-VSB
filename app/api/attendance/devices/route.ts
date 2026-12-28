import { handleError, ok } from "@/lib/api";
import { requirePermission } from "@/lib/permission-guard";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

/** GET /api/attendance/devices — biometric devices seen in the source feed. */
export async function GET() {
  const { response } = await requirePermission("attendance.read", {
    resource: "GET /api/attendance/devices",
  });
  if (response) return response;

  try {
    const devices = await prisma.attendanceDevice.findMany({
      orderBy: [{ isActive: "desc" }, { lastSeenAt: "desc" }],
    });

    // "Silent" = registered but absent from the feed for a week; usually an
    // unplugged or failed unit, which is exactly what the office needs to see.
    const silentAfter = Date.now() - 7 * 86_400_000;

    return ok({
      total: devices.length,
      silent: devices.filter(
        (d) => d.isActive && d.lastSeenAt.getTime() < silentAfter,
      ).length,
      rows: devices.map((d) => ({
        id: d.id,
        deviceId: d.deviceId,
        label: d.label,
        location: d.location,
        isActive: d.isActive,
        isSilent: d.isActive && d.lastSeenAt.getTime() < silentAfter,
        firstSeenAt: d.firstSeenAt.toISOString(),
        lastSeenAt: d.lastSeenAt.toISOString(),
        lastRowCount: d.lastRowCount,
        totalRows: d.totalRows,
      })),
    });
  } catch (error) {
    return handleError(error);
  }
}
