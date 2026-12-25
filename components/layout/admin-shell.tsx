"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";

import { AdminRoleProvider, type CurrentAdminInfo } from "./admin-role-context";
import { Sidebar } from "./sidebar";
import { Topbar } from "./topbar";

export function AdminShell({
  admin,
  signOutAction,
  children,
}: {
  admin: CurrentAdminInfo;
  signOutAction: () => Promise<void>;
  children: React.ReactNode;
}) {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const pathname = usePathname();

  // Close the drawer whenever navigation happens on mobile.
  useEffect(() => setSidebarOpen(false), [pathname]);

  return (
    <AdminRoleProvider admin={admin}>
      <div className="min-h-dvh bg-background">
        <Sidebar
          role={admin.role}
          open={sidebarOpen}
          onClose={() => setSidebarOpen(false)}
        />

        <div className="lg:pl-[264px]">
          <Topbar
            admin={admin}
            onOpenSidebar={() => setSidebarOpen(true)}
            signOutAction={signOutAction}
          />
          <main className="px-4 py-6 lg:px-6 lg:py-8">{children}</main>
        </div>
      </div>
    </AdminRoleProvider>
  );
}
