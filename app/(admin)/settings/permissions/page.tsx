import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { getCurrentAdmin } from "@/lib/auth-guard";
import { isSuperAdmin } from "@/lib/roles";
import { PermissionsConsole } from "./permissions-console";

export const metadata: Metadata = { title: "Roles & Permissions" };
export const dynamic = "force-dynamic";

export default async function PermissionsPage() {
  const admin = await getCurrentAdmin();
  if (!admin) redirect("/login?callbackUrl=/settings/permissions");
  if (!isSuperAdmin(admin.role)) {
    redirect("/access-denied?reason=insufficient_role");
  }

  return <PermissionsConsole />;
}
