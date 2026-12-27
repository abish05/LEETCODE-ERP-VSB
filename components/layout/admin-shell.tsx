"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";

import { cn } from "@/lib/utils";
import { AdminRoleProvider, type CurrentAdminInfo } from "./admin-role-context";
import { Sidebar } from "./sidebar";
import { Topbar } from "./topbar";

const SIDEBAR_STORAGE_KEY = "cu.sidebar-collapsed";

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
  const [collapsed, setCollapsed] = useState(false);
  const pathname = usePathname();

  // Close the drawer whenever navigation happens on mobile.
  useEffect(() => setSidebarOpen(false), [pathname]);

  // Restore desktop sidebar preference cleanly on mount.
  useEffect(() => {
    try {
      if (window.localStorage.getItem(SIDEBAR_STORAGE_KEY) === "1") {
        setCollapsed(true);
      }
    } catch {
      // Ignore storage access errors in restricted browsers.
    }
  }, []);

  function toggleCollapsed() {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(SIDEBAR_STORAGE_KEY, next ? "1" : "0");
      } catch {
        // Ignore storage errors.
      }
      return next;
    });
  }

  return (
    <AdminRoleProvider admin={admin}>
      <div className="min-h-dvh bg-background">
        <Sidebar
          role={admin.role}
          open={sidebarOpen}
          collapsed={collapsed}
          onToggleCollapsed={toggleCollapsed}
          onClose={() => setSidebarOpen(false)}
        />

        <div
          className={cn(
            "transition-[padding-left] duration-200 ease-out",
            collapsed ? "lg:pl-[72px]" : "lg:pl-[264px]",
          )}
        >
          <Topbar
            admin={admin}
            collapsed={collapsed}
            onToggleCollapsed={toggleCollapsed}
            onOpenSidebar={() => setSidebarOpen(true)}
            signOutAction={signOutAction}
          />
          <main className="mx-auto max-w-[1600px] px-4 py-6 lg:px-6 lg:py-7">
            {children}
          </main>
        </div>
      </div>
    </AdminRoleProvider>
  );
}
