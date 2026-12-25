import { redirect } from "next/navigation";

import { signOut } from "@/auth";
import { AdminHeartbeat } from "@/components/layout/admin-heartbeat";
import { AdminShell } from "@/components/layout/admin-shell";
import { getCurrentAdmin } from "@/lib/auth-guard";

export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const admin = await getCurrentAdmin();

  // Authoritative server-side check against PostgreSQL (session validity + isActive).
  if (!admin) redirect("/login");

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
        }}
        signOutAction={handleSignOut}
      >
        {children}
      </AdminShell>
    </>
  );
}
