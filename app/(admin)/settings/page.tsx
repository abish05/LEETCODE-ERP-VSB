import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { getCurrentAdmin } from "@/lib/auth-guard";
import { canViewSettings } from "@/lib/roles";
import { SettingsView } from "./settings-view";

export const metadata: Metadata = { title: "Settings" };
export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const admin = await getCurrentAdmin();
  if (!admin) redirect("/login");
  if (!canViewSettings(admin.role)) {
    redirect("/access-denied?reason=insufficient_role");
  }

  return (
    <SettingsView
      admin={{
        id: admin.id,
        name: admin.name,
        email: admin.email,
        role: admin.role,
      }}
    />
  );
}
