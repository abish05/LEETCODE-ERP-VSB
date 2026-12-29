import { redirect } from "next/navigation";
import type { LucideIcon } from "lucide-react";

import { ComingSoon } from "@/components/shared/coming-soon";
import { getCurrentAdmin } from "@/lib/auth-guard";
import { hasRole, PLANNED_MODULE_ROLES } from "@/lib/roles";

export async function renderPlannedModule(props: {
  title: string;
  description: string;
  icon: LucideIcon;
  planned: readonly string[];
  note?: string;
}) {
  const admin = await getCurrentAdmin();
  if (!admin) redirect("/login");
  if (!hasRole(admin.role, PLANNED_MODULE_ROLES)) {
    redirect("/access-denied?reason=insufficient_role");
  }

  return <ComingSoon {...props} />;
}
