import { redirect } from "next/navigation";

import { signOut } from "@/auth";
import { AdminHeartbeat } from "@/components/layout/admin-heartbeat";
import { AdminShell } from "@/components/layout/admin-shell";
import { getCurrentAdmin } from "@/lib/auth-guard";
import { isDepartmentScoped } from "@/lib/roles";

export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const admin = await getCurrentAdmin();

  // Authoritative server-side check against PostgreSQL (session validity + isActive).
  if (!admin) redirect("/login");

  // Department-scoped roles cannot enter the portal without an assigned department.
  if (isDepartmentScoped(admin.role) && !admin.department?.trim()) {
    redirect("/access-denied?reason=missing_department");
  }

  async function handleSignOut() {
    "use server";
    await signOut({ redirectTo: "/login" });
  }

  return (
    <>
      <AdminHeartbeat />
      <AdminShell
        admin={{
          id: admin.id,
          name: admin.name,
          email: admin.email,
          role: admin.role,
          department: admin.department,
        }}
        signOutAction={handleSignOut}
      >
        {children}
      </AdminShell>
    </>
  );
}
