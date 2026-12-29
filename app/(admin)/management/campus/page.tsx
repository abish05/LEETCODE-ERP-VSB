import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { getCurrentAdmin } from "@/lib/auth-guard";
import { hasRole } from "@/lib/roles";
import { CampusConsole } from "./campus-console";

export const metadata: Metadata = { title: "Campus & Career" };
export const dynamic = "force-dynamic";

export default async function ManagementCampusPage() {
  const admin = await getCurrentAdmin();
  if (!admin) redirect("/login?callbackUrl=/management/campus");
  if (!hasRole(admin.role, ["SUPER_ADMIN", "ADMIN", "PRINCIPAL", "HOD", "AHOD"])) {
    redirect("/access-denied?reason=insufficient_role");
  }

  return <CampusConsole role={admin.role} />;
}
