import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { getCurrentAdmin } from "@/lib/auth-guard";
import { AdministratorsView } from "./administrators-view";

export const metadata: Metadata = { title: "Administrators" };
export const dynamic = "force-dynamic";

export default async function AdministratorsPage() {
  const admin = await getCurrentAdmin();
  if (!admin) redirect("/login");
  if (admin.role !== "SUPER_ADMIN") {
    redirect("/access-denied?reason=insufficient_role");
  }

  return (
    <AdministratorsView
      currentAdmin={{
        id: admin.id,
        name: admin.name,
        email: admin.email,
        role: admin.role,
        department: admin.department,
      }}
    />
  );
}
