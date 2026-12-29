import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { getCurrentAdmin } from "@/lib/auth-guard";
import { hasRole, isDepartmentHead } from "@/lib/roles";

import { OdExportView } from "./od-export-view";

export const metadata: Metadata = { title: "OD Reports & Export" };
export const dynamic = "force-dynamic";

export default async function OdReportsPage() {
  const admin = await getCurrentAdmin();
  if (!admin) redirect("/login?callbackUrl=/reports/od");

  if (!hasRole(admin.role, ["SUPER_ADMIN", "ADMIN", "PRINCIPAL", "HOD", "AHOD"])) {
    redirect("/access-denied?reason=insufficient_role");
  }

  return (
    <OdExportView
      scopedDepartment={isDepartmentHead(admin.role) ? admin.department : null}
    />
  );
}
