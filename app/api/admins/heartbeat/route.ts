import { handleError, ok, requireAuth } from "@/lib/api";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

/** POST /api/admins/heartbeat — updates lastActive for the authenticated admin by ID. */
export async function POST() {
  const { admin, response } = await requireAuth();
  if (response) return response;

  try {
    await prisma.admin.update({
      where: { id: admin.id },
      data: { lastActive: new Date() },
    });
    return ok({ success: true });
  } catch (error) {
    return handleError(error);
  }
}
