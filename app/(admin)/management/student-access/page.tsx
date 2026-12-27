import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { getCurrentAdmin } from "@/lib/auth-guard";
import { canWriteData } from "@/lib/roles";
import { StudentAccessView } from "./student-access-view";

export const metadata: Metadata = { title: "Student Access & Assignments" };
export const dynamic = "force-dynamic";

export default async function StudentAccessPage() {
  const admin = await getCurrentAdmin();
  if (!admin) redirect("/login");
  if (!canWriteData(admin.role)) {
    redirect("/access-denied?reason=insufficient_role");
  }

  return <StudentAccessView isSuperAdmin={admin.role === "SUPER_ADMIN"} />;
}
