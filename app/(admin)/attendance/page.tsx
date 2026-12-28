import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { getCurrentAdmin } from "@/lib/auth-guard";
import { checkAdminPermission } from "@/lib/permission-guard";
import { AttendanceView } from "./attendance-view";

export const metadata: Metadata = { title: "Attendance" };
export const dynamic = "force-dynamic";

/**
 * One page for Principal, HOD and Class Staff. The heading changes to make the
 * scope obvious, but the data boundary is enforced by the API, not here.
 */
export default async function AttendancePage() {
  const admin = await getCurrentAdmin();
  if (!admin) redirect("/login");

  const check = await checkAdminPermission(admin, "attendance.read");
  if (!check.allowed) redirect("/access-denied?reason=insufficient_role");

  const copy =
    check.scope === "ASSIGNED"
      ? {
          title: "Class Attendance",
          description: "Attendance for the classes assigned to you.",
        }
      : check.scope === "DEPARTMENT"
        ? {
            title: "Department Attendance",
            description: `Attendance across ${admin.department ?? "your department"}.`,
          }
        : {
            title: "College Attendance",
            description: "Institution-wide attendance across every department.",
          };

  return <AttendanceView title={copy.title} description={copy.description} />;
}
