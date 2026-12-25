import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { getCurrentAdmin } from "@/lib/auth-guard";
import { canAccessImport } from "@/lib/roles";
import { ImportView } from "./import-view";

export const metadata: Metadata = { title: "Bulk Import" };
export const dynamic = "force-dynamic";

export default async function ImportPage() {
  const admin = await getCurrentAdmin();
  if (!admin) redirect("/login");
  if (!canAccessImport(admin.role)) {
    redirect("/access-denied?reason=insufficient_role");
  }

  return <ImportView />;
}
