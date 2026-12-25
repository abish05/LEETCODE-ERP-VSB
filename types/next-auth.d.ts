import type { DefaultSession } from "next-auth";
import type { AdminRole } from "@/lib/roles";

declare module "next-auth" {
  interface Session {
    user: {
      id: string;
      role: AdminRole;
      department: string | null;
      isActive: boolean;
      entraOid: string | null;
      entraTenantId: string | null;
    } & DefaultSession["user"];
  }

  interface User {
    role?: AdminRole;
    department?: string | null;
    isActive?: boolean;
    entraOid?: string | null;
    entraTenantId?: string | null;
  }
}

declare module "next-auth/adapters" {
  interface AdapterUser {
    role?: AdminRole;
    department?: string | null;
    isActive?: boolean;
    entraOid?: string | null;
    entraTenantId?: string | null;
  }
}

export {};
