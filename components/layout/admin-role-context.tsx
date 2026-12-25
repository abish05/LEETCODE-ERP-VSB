"use client";

import { createContext, useContext } from "react";
import type { AdminRole } from "@/lib/roles";

export interface CurrentAdminInfo {
  id: string;
  name: string;
  email: string;
  role: AdminRole;
  department: string | null;
}

const AdminRoleContext = createContext<CurrentAdminInfo | null>(null);

export function AdminRoleProvider({
  admin,
  children,
}: {
  admin: CurrentAdminInfo;
  children: React.ReactNode;
}) {
  return (
    <AdminRoleContext.Provider value={admin}>
      {children}
    </AdminRoleContext.Provider>
  );
}

export function useCurrentAdmin(): CurrentAdminInfo {
  const ctx = useContext(AdminRoleContext);
  if (!ctx) {
    // Least-privilege fallback if rendered outside AdminShell.
    return {
      id: "",
      name: "Administrator",
      email: "",
      role: "STAFF",
      department: null,
    };
  }
  return ctx;
}
