import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { Lock } from "lucide-react";

import { CollegeLogo } from "@/components/brand";
import { getCurrentAdmin } from "@/lib/auth-guard";
import {
  APP_NAME,
  APP_TAGLINE,
  COLLEGE_LOCATION,
  COLLEGE_MOTTO,
  COLLEGE_NAME,
} from "@/lib/constants";
import { getEntraConfig } from "@/lib/entra-config";
import {
  classifyHost,
  isStudentPath,
  sanitizePortalCallbackUrl,
} from "@/lib/hosts";
import { getCurrentStudent } from "@/lib/student-auth";

import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Sign in · LeetTrack AI" };
export const dynamic = "force-dynamic";

const AUTH_ERROR_MESSAGES: Record<string, string> = {
  Configuration:
    "Authentication service configuration error. Please contact your administrator.",
  AccessDenied:
    "Access denied. Your Microsoft account is not authorized to access this portal.",
  Verification:
    "The sign-in verification link expired or was already used. Please try again.",
  OAuthSignin:
    "Could not initialize Microsoft Entra ID sign-in. Please try again.",
  OAuthCallback:
    "Microsoft sign-in could not be completed. Please try again.",
  OAuthCallbackError:
    "Microsoft sign-in returned an error. Please try again.",
  OAuthAccountNotLinked:
    "You are already signed in with a different account. Please sign out first before switching Microsoft accounts.",
  SessionRequired: "Please sign in with your Microsoft 365 account to continue.",
  Default: "Unable to sign you in. Please try again.",
};

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; callbackUrl?: string }>;
}) {
  const params = await searchParams;
  const h = await headers();
  const hostInfo = classifyHost(h.get("host") || h.get("x-forwarded-host"));

  const isSharedPortalHost = hostInfo.isLocalDev || hostInfo.isPreviewHost;
  const isStudentPortal =
    hostInfo.portal === "student" ||
    (isSharedPortalHost && isStudentPath(params.callbackUrl ?? ""));

  const portal: "student" | "management" = isStudentPortal ? "student" : "management";
  const callbackUrl = sanitizePortalCallbackUrl(params.callbackUrl, portal);

  // Check authoritative server-side session for the active portal only.
  if (isStudentPortal) {
    const student = await getCurrentStudent();
    if (student) redirect(callbackUrl);
  } else {
    const admin = await getCurrentAdmin();
    if (admin) redirect(callbackUrl);
  }

  const entraConfig = getEntraConfig();
  const initialError = params.error
    ? (AUTH_ERROR_MESSAGES[params.error] ?? AUTH_ERROR_MESSAGES.Default)
    : null;

  return (
    <main className="grid min-h-dvh pb-[48px] lg:grid-cols-[1.08fr_1fr]">
      {/* ── Brand panel ─────────────────────────────────────────────── */}
      <section className="brand-gradient relative hidden flex-col justify-between overflow-hidden p-12 lg:flex">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-24 -top-24 size-96 rounded-full bg-white/5 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-24 -left-16 size-80 rounded-full bg-indigo-400/15 blur-3xl"
        />

        <div className="relative flex items-center gap-4">
          <span className="grid size-16 place-items-center rounded-2xl bg-white p-2 shadow-lg">
            <CollegeLogo size={56} priority />
          </span>
          <div className="leading-tight text-white">
            <p className="text-lg font-bold tracking-tight">
              {isStudentPortal ? "Student Portal" : "LeetCode Monitor"}
            </p>
            <p className="text-sm text-white/65">
              {APP_NAME} · {APP_TAGLINE}
            </p>
          </div>
        </div>

        <div className="relative max-w-lg text-white">
          <h1 className="text-4xl font-bold leading-[1.15] tracking-tight">
            {isStudentPortal ? (
              <>
                Your coding progress,
                <span className="block text-sky-300">all in one portfolio.</span>
              </>
            ) : (
              <>
                Every student&rsquo;s progress,
                <span className="block text-sky-300">in one daily picture.</span>
              </>
            )}
          </h1>
          <p className="mt-5 text-[15px] leading-relaxed text-white/75">
            {isStudentPortal
              ? "Track your LeetCode growth, manage your profile, prepare projects, and follow institutional approvals — secured with Microsoft 365 single sign-on."
              : "LeetTrack AI syncs public LeetCode profiles daily, delivers department-wise analytics, leaderboards, and faculty tools — secured with Microsoft 365 single sign-on."}
          </p>

          <dl className="mt-10 grid grid-cols-3 gap-6 border-t border-white/15 pt-7">
            {[
              ["OIDC", "Entra ID SSO"],
              [isStudentPortal ? "1:1" : "RBAC", isStudentPortal ? "Verified Link" : "5 Access Roles"],
              ["Audit", "Logged Events"],
            ].map(([value, label]) => (
              <div key={label}>
                <dt className="text-2xl font-bold text-sky-300">{value}</dt>
                <dd className="mt-1 text-xs uppercase tracking-wide text-white/55">
                  {label}
                </dd>
              </div>
            ))}
          </dl>
        </div>

        <div className="relative text-xs text-white/50">
          <p className="font-semibold text-white/75">{COLLEGE_NAME}</p>
          <p className="mt-1">
            {COLLEGE_LOCATION} &nbsp;·&nbsp; {COLLEGE_MOTTO}
          </p>
        </div>
      </section>

      {/* ── Sign-in panel ───────────────────────────────────────────── */}
      <section className="flex items-center justify-center bg-background px-6 py-12">
        <div className="w-full max-w-md rounded-2xl border border-border bg-card p-8 shadow-sm sm:p-10">
          <div className="mb-8 flex flex-col items-center text-center">
            <div className="mb-4 grid size-16 place-items-center rounded-2xl bg-secondary/70 p-2 ring-1 ring-border lg:hidden">
              <CollegeLogo size={52} priority />
            </div>
            <span className="mb-3 hidden size-12 place-items-center rounded-xl bg-primary/10 text-primary lg:grid">
              <Lock className="size-6" />
            </span>
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-primary">
              {isStudentPortal ? "Student Portal" : "LeetCode Monitor"}
            </p>
            <h2 className="mt-2 text-2xl font-bold tracking-tight text-foreground">
              {isStudentPortal ? "Student sign-in" : "Faculty & Admin sign-in"}
            </h2>
            <p className="mt-2 text-sm text-muted-foreground">
              Sign in with your authorized Microsoft 365 organizational account
              to access the portal.
            </p>
          </div>

          <LoginForm
            callbackUrl={callbackUrl}
            portal={portal}
            showPortalToggle={isSharedPortalHost}
            initialError={initialError}
            configured={entraConfig.configured}
          />

          <div className="mt-8 rounded-lg border border-border/70 bg-secondary/40 px-4 py-3 text-center text-xs leading-relaxed text-muted-foreground">
            <p className="font-medium text-foreground/80">
              Restricted organizational portal
            </p>
            <p className="mt-1">
              {isStudentPortal
                ? "First-time access requires a verified college email mapping or a one-time activation code issued by your department."
                : "Public registration is disabled. Only pre-authorized accounts approved by a Super Administrator can sign in."}
            </p>
          </div>
        </div>
      </section>

      <footer className="fixed bottom-0 left-0 right-0 z-50 bg-navy py-3 text-center text-xs font-medium text-white/80 sm:text-sm">
        © 2026 VSB College of Engineering Technical Campus | All Rights Reserved.
        Developed By <span className="font-bold text-white">Abish, Anand</span>
      </footer>
    </main>
  );
}
