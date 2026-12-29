import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { getCurrentAdmin } from "@/lib/auth-guard";
import { hasRole } from "@/lib/roles";
import { DepartmentAnalyticsView } from "./analytics-view";

export const metadata: Metadata = { title: "Department Analytics" };
export const dynamic = "force-dynamic";

export default async function AnalyticsPage() {
  const admin = await getCurrentAdmin();
  if (!admin) redirect("/login");
  if (!hasRole(admin.role, ["SUPER_ADMIN", "ADMIN", "PRINCIPAL", "HOD", "AHOD"])) {
    redirect("/access-denied?reason=insufficient_role");
  }

  return <DepartmentAnalyticsView />;
}
