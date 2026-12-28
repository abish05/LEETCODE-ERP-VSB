import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { getCurrentAdmin } from "@/lib/auth-guard";
import { checkAdminPermission } from "@/lib/permission-guard";
import { AttendanceSyncView } from "./sync-view";

export const metadata: Metadata = { title: "Attendance Sync" };
export const dynamic = "force-dynamic";

export default async function AttendanceSyncPage() {
  const admin = await getCurrentAdmin();
  if (!admin) redirect("/login");

  // Permission, not role: this is how an OS Office account reaches the page
  // without being promoted to Admin.
  const check = await checkAdminPermission(admin, "attendance.sync_execute");
  if (!check.allowed) redirect("/access-denied?reason=insufficient_role");

  return <AttendanceSyncView />;
}
