import type { Metadata } from "next";
import Link from "next/link";
import { AlertTriangle, ArrowLeft, UserX } from "lucide-react";

import { CollegeLogo } from "@/components/brand";
import { Button } from "@/components/ui/button";
import { COLLEGE_NAME } from "@/lib/constants";

export const metadata: Metadata = { title: "Unauthorized Access" };

const REASON_COPY: Record<
  string,
  { title: string; message: string; icon: "user" | "warn" }
> = {
  not_registered: {
    title: "Account not authorized",
    message:
      "Your Microsoft 365 account signed in successfully, but it is not registered as an authorized administrator for LeetCode Monitor. Public sign-up is disabled.",
    icon: "user",
  },
  inactive: {
    title: "Account deactivated",
    message:
      "Your administrator account has been deactivated. Contact a Super Administrator if you believe you should have access.",
    icon: "warn",
  },
  session_expired: {
    title: "Session expired",
    message:
      "Your session has expired or was revoked. Please sign in again with your Microsoft 365 account.",
    icon: "warn",
  },
  auth_error: {
    title: "Authentication error",
    message:
      "We could not complete your sign-in verification right now. Please try again in a moment.",
    icon: "warn",
  },
};

export default async function UnauthorizedPage({
  searchParams,
}: {
  searchParams: Promise<{ reason?: string }>;
}) {
  const { reason } = await searchParams;
  const info =
    (reason && REASON_COPY[reason]) || REASON_COPY.not_registered;
  const Icon = info.icon === "user" ? UserX : AlertTriangle;

  return (
    <main className="flex min-h-dvh flex-col items-center justify-center bg-background px-6 py-12">
      <div className="w-full max-w-md rounded-2xl border border-border bg-card p-8 text-center shadow-sm sm:p-10">
        <div className="mx-auto mb-5 grid size-14 place-items-center rounded-2xl bg-amber-500/12 text-amber-600 dark:text-amber-400">
          <Icon className="size-7" />
        </div>

        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
          401 · Unauthorized
        </p>
        <h1 className="mt-2 text-2xl font-bold tracking-tight text-foreground">
          {info.title}
        </h1>
        <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
          {info.message}
        </p>

        <div className="mt-8 flex flex-col gap-2.5 sm:flex-row sm:justify-center">
          <Button asChild variant="navy">
            <Link href="/login">
              <ArrowLeft className="size-4" />
              Back to sign-in
            </Link>
          </Button>
        </div>

        <div className="mt-8 flex items-center justify-center gap-2 border-t border-border pt-5 text-xs text-muted-foreground">
          <CollegeLogo size={20} />
          <span>{COLLEGE_NAME}</span>
        </div>
      </div>
    </main>
  );
}
