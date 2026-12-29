import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { getCurrentAdmin } from "@/lib/auth-guard";
import { checkAdminPermission } from "@/lib/permission-guard";
import { DocumentsView } from "./documents-view";

export const metadata: Metadata = { title: "Documents" };
export const dynamic = "force-dynamic";

/**
 * One page for every scope. What a caller may see is decided by the API —
 * department scoping and the sensitive-document filter both live there — so
 * this only decides whether an upload form is worth rendering.
 */
export default async function DocumentsPage() {
  const admin = await getCurrentAdmin();
  if (!admin) redirect("/login");

  const read = await checkAdminPermission(admin, "documents.read");
  if (!read.allowed) redirect("/access-denied?reason=insufficient_role");

  const upload = await checkAdminPermission(admin, "documents.upload");

  return (
    <DocumentsView
      canUpload={upload.allowed}
      scopeLabel={
        read.scope === "DEPARTMENT"
          ? (admin.department ?? "your department")
          : read.scope === "INSTITUTION"
            ? "every department"
            : "your assigned records"
      }
    />
  );
}
