import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { getCurrentAdmin } from "@/lib/auth-guard";
import { hasRole } from "@/lib/roles";
import { AssignmentsConsole } from "./assignments-console";

export const metadata: Metadata = { title: "Department & Faculty Assignments" };
export const dynamic = "force-dynamic";

export default async function ManagementAssignmentsPage() {
  const admin = await getCurrentAdmin();
  if (!admin) redirect("/login?callbackUrl=/management/assignments");
  if (!hasRole(admin.role, ["SUPER_ADMIN", "ADMIN", "PRINCIPAL", "HOD", "AHOD"])) {
    redirect("/access-denied?reason=insufficient_role");
  }

  return (
    <AssignmentsConsole
      role={admin.role}
      department={admin.department}
    />
  );
}
