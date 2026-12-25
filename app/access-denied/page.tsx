import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, LayoutDashboard, ShieldBan } from "lucide-react";

import { CollegeLogo } from "@/components/brand";
import { Button } from "@/components/ui/button";
import { COLLEGE_NAME } from "@/lib/constants";

export const metadata: Metadata = { title: "Access Denied" };

const REASON_COPY: Record<string, { title: string; message: string }> = {
  invalid_tenant: {
    title: "Organization not permitted",
    message:
      "Your Microsoft account belongs to a directory (tenant) that is not approved for LeetCode Monitor. Sign in using your authorized institutional Microsoft 365 account.",
  },
  invalid_claims: {
    title: "Identity verification failed",
    message:
      "The OpenID Connect token returned by Microsoft Entra ID was missing required security claims (issuer, tenant ID, or object ID) or failed validation.",
  },
  identity_mismatch: {
    title: "Account identity mismatch",
    message:
      "This email address is already bound to a different Microsoft Entra ID object identifier. For security, access has been blocked. Contact a Super Administrator.",
  },
  invalid_provider: {
    title: "Unsupported sign-in provider",
    message:
      "Only Microsoft Entra ID (Microsoft 365) authentication is permitted for this portal.",
  },
  insufficient_role: {
    title: "Insufficient permissions",
    message:
      "Your assigned role does not have permission to view this page or perform this action. Contact a Super Administrator if you need elevated access.",
  },
  missing_department: {
    title: "Department assignment required",
    message:
      "Your account role requires an assigned department before you can access the portal. Contact a Super Administrator to assign your department.",
  },
};

export default async function AccessDeniedPage({
  searchParams,
}: {
  searchParams: Promise<{ reason?: string }>;
}) {
  const { reason } = await searchParams;
  const info =
    (reason && REASON_COPY[reason]) || REASON_COPY.insufficient_role;
  const isRoleDenial = !reason || reason === "insufficient_role";

  return (
    <main className="flex min-h-dvh flex-col items-center justify-center bg-background px-6 py-12">
      <div className="w-full max-w-md rounded-2xl border border-border bg-card p-8 text-center shadow-sm sm:p-10">
        <div className="mx-auto mb-5 grid size-14 place-items-center rounded-2xl bg-destructive/12 text-destructive">
          <ShieldBan className="size-7" />
        </div>

        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-destructive">
          403 · Access Denied
        </p>
        <h1 className="mt-2 text-2xl font-bold tracking-tight text-foreground">
          {info.title}
        </h1>
        <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
          {info.message}
        </p>

        <div className="mt-8 flex flex-col gap-2.5 sm:flex-row sm:justify-center">
          {isRoleDenial ? (
            <Button asChild variant="navy">
              <Link href="/dashboard">
                <LayoutDashboard className="size-4" />
                Return to dashboard
              </Link>
            </Button>
          ) : (
            <Button asChild variant="navy">
              <Link href="/login">
                <ArrowLeft className="size-4" />
                Back to sign-in
              </Link>
            </Button>
          )}
        </div>

        <div className="mt-8 flex items-center justify-center gap-2 border-t border-border pt-5 text-xs text-muted-foreground">
          <CollegeLogo size={20} />
          <span>{COLLEGE_NAME}</span>
        </div>
      </div>
    </main>
  );
}
