import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { getCurrentAdmin } from "@/lib/auth-guard";
import { hasRole, isDepartmentHead } from "@/lib/roles";
import { IntelligenceView } from "./intelligence-view";

export const metadata: Metadata = { title: "Platform Intelligence" };
export const dynamic = "force-dynamic";

export default async function ManagementIntelligencePage() {
  const admin = await getCurrentAdmin();
  if (!admin) redirect("/login?callbackUrl=/management/intelligence");
  if (!hasRole(admin.role, ["SUPER_ADMIN", "ADMIN", "PRINCIPAL", "HOD", "AHOD"])) {
    redirect("/access-denied?reason=insufficient_role");
  }

  return (
    <IntelligenceView
      initialDepartment={
        isDepartmentHead(admin.role) ? (admin.department ?? "ALL") : "ALL"
      }
      isScoped={isDepartmentHead(admin.role)}
    />
  );
}
