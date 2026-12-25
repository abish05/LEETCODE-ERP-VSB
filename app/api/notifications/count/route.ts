import { handleError, ok, requireAdmin } from "@/lib/api";
import { resolveDepartmentScope } from "@/lib/department-scope";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

export async function GET() {
  const { admin, response } = await requireAdmin();
  if (response) return response;

  try {
    const scope = await resolveDepartmentScope(
      admin,
      undefined,
      "GET /api/notifications/count",
    );
    if (!scope.ok) return scope.response;

    const unread = await prisma.notification.count({
      where: {
        read: false,
        ...(scope.isScoped && scope.department
          ? { user: { department: scope.department } }
          : {}),
      },
    });
    return ok({ unread });
  } catch (error) {
    return handleError(error);
  }
}
