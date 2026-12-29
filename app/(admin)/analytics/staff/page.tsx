import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { getCurrentAdmin } from "@/lib/auth-guard";
import { canWriteData, hasRole } from "@/lib/roles";
import { StaffAnalyticsView } from "./staff-view";

export const metadata: Metadata = { title: "Staff Analytics" };
export const dynamic = "force-dynamic";

export default async function StaffAnalyticsPage() {
  const admin = await getCurrentAdmin();
  if (!admin) redirect("/login");
  if (!hasRole(admin.role, ["SUPER_ADMIN", "ADMIN", "PRINCIPAL", "HOD", "AHOD"])) {
    redirect("/access-denied?reason=insufficient_role");
  }

  return <StaffAnalyticsView canEdit={canWriteData(admin.role)} />;
}
