"use client";

import { useActionState, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, Loader2, Lock, ShieldCheck } from "lucide-react";

import { CollegeLogo, ControlUnitMark } from "@/components/brand";
import { Button } from "@/components/ui/button";
import {
  APP_TAGLINE,
  COLLEGE_LOCATION,
  COLLEGE_MOTTO,
  COLLEGE_NAME,
} from "@/lib/constants";
import { sanitizePortalCallbackUrl } from "@/lib/hosts";
import {
  buildPortalSwitchHref,
  getPortalCopy,
  type LoginPortal,
} from "@/lib/login-portal";

import { signInWithMicrosoft, type LoginState } from "./actions";

function MicrosoftLogo({ className }: { className?: string }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 21 21"
      className={className}
      aria-hidden="true"
    >
      <rect x="1" y="1" width="9" height="9" fill="#F25022" />
      <rect x="11" y="1" width="9" height="9" fill="#7FBA00" />
      <rect x="1" y="11" width="9" height="9" fill="#00A4EF" />
      <rect x="11" y="11" width="9" height="9" fill="#FFB900" />
    </svg>
  );
}

export function LoginForm({
  callbackUrl = "/dashboard",
  portal: selectedPortal = "management",
  showPortalToggle = false,
  onPortalChange,
  initialError,
  configured = true,
}: {
  callbackUrl?: string;
  portal?: LoginPortal;
  showPortalToggle?: boolean;
  onPortalChange?: (next: LoginPortal) => void;
  initialError?: string | null;
  configured?: boolean;
}) {
  const [state, formAction, pending] = useActionState<LoginState, FormData>(
    signInWithMicrosoft,
    {},
  );
  const [localPortal, setLocalPortal] = useState<LoginPortal>(selectedPortal);
  const activePortal = onPortalChange ? selectedPortal : localPortal;
  const effectiveCallback = sanitizePortalCallbackUrl(callbackUrl, activePortal);
  const copy = getPortalCopy(activePortal);
  const errorMessage = state.error ?? initialError ?? null;

  function handleSelect(next: LoginPortal) {
    if (onPortalChange) {
      onPortalChange(next);
    } else {
      setLocalPortal(next);
    }
  }

  return (
    <form action={formAction} className="space-y-5">
      <input type="hidden" name="callbackUrl" value={effectiveCallback} />
      <input type="hidden" name="portal" value={activePortal} />

      {showPortalToggle ? (
        <div
          className="grid grid-cols-2 gap-1 rounded-lg border border-border bg-secondary/40 p-1"
          role="group"
          aria-label="Portal selection"
        >
          <button
            type="button"
            aria-pressed={activePortal === "management"}
            onClick={() => handleSelect("management")}
            className={`rounded-md py-1.5 text-xs font-semibold transition-colors ${
              activePortal === "management"
                ? "bg-card text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            Faculty / Admin
          </button>
          <button
            type="button"
            aria-pressed={activePortal === "student"}
            onClick={() => handleSelect("student")}
            className={`rounded-md py-1.5 text-xs font-semibold transition-colors ${
              activePortal === "student"
                ? "bg-card text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            Student Portal
          </button>
        </div>
      ) : null}

      {!configured ? (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-lg border border-amber-500/35 bg-amber-500/10 px-3.5 py-3 text-sm text-amber-800 dark:text-amber-200"
        >
          <AlertCircle className="mt-0.5 size-4 shrink-0" />
          <span>
            Microsoft Entra ID credentials are not configured in this
            environment. Set the required{" "}
            <code className="font-mono text-xs">AUTH_MICROSOFT_ENTRA_ID_*</code>{" "}
            variables to enable sign-in.
          </span>
        </div>
      ) : null}

      {errorMessage ? (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-lg border border-destructive/30 bg-destructive/10 px-3.5 py-3 text-sm text-destructive"
        >
          <AlertCircle className="mt-0.5 size-4 shrink-0" />
          <span>{errorMessage}</span>
        </div>
      ) : null}

      <Button
        type="submit"
        size="lg"
        disabled={pending || !configured}
        className="h-12 w-full gap-3 rounded-lg border border-border bg-white text-[15px] font-semibold text-slate-900 shadow-sm transition-all hover:bg-slate-50 hover:shadow dark:border-slate-700 dark:bg-slate-900 dark:text-white dark:hover:bg-slate-800"
      >
        {pending ? (
          <>
            <Loader2 className="size-4 animate-spin text-[#0078D4]" />
            <span>Redirecting to Microsoft…</span>
          </>
        ) : (
          <>
            <MicrosoftLogo className="size-5 shrink-0" />
            <span>{copy.buttonLabel}</span>
          </>
        )}
      </Button>

      <div className="flex items-center justify-center gap-2 text-center text-xs text-muted-foreground">
        <ShieldCheck className="size-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
        <span>{copy.securityBadge}</span>
      </div>
    </form>
  );
}

/**
 * Unified login view keeping brand panel copy, sign-in heading/description,
 * restricted notice, hidden form inputs, and URL query state synchronized
 * when toggling portals on trusted shared hosts (localhost / exact Preview).
 */
export function LoginPortalView({
  callbackUrl = "/dashboard",
  portal: initialPortal = "management",
  showPortalToggle = false,
  initialError,
  configured = true,
}: {
  callbackUrl?: string;
  portal?: LoginPortal;
  showPortalToggle?: boolean;
  initialError?: string | null;
  configured?: boolean;
}) {
  const router = useRouter();
  const [selectedPortal, setSelectedPortal] = useState<LoginPortal>(initialPortal);

  const activePortal = showPortalToggle ? selectedPortal : initialPortal;
  const activeCallback = sanitizePortalCallbackUrl(callbackUrl, activePortal);
  const copy = getPortalCopy(activePortal);

  function handlePortalChange(next: LoginPortal) {
    if (!showPortalToggle || next === selectedPortal) return;
    setSelectedPortal(next);
    router.replace(buildPortalSwitchHref(next, callbackUrl), { scroll: false });
  }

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
          {activePortal === "student" ? (
            <span className="grid size-14 place-items-center rounded-xl bg-white p-1.5 shadow-md">
              <CollegeLogo size={48} priority />
            </span>
          ) : (
            <span className="grid size-14 place-items-center rounded-xl shadow-md ring-1 ring-white/15">
              <ControlUnitMark size={56} />
            </span>
          )}
          <div className="leading-tight text-white">
            <p className="text-lg font-bold tracking-tight">
              {copy.brandEyebrow}
            </p>
            <p className="text-xs text-white/65">
              {activePortal === "student" ? "Student Intelligence Portal" : APP_TAGLINE}
            </p>
          </div>
        </div>

        <div className="relative max-w-lg text-white">
          <h1 className="text-4xl font-bold leading-[1.15] tracking-tight">
            {copy.heroTitleLine1}
            <span className="block text-sky-300">{copy.heroTitleHighlight}</span>
          </h1>
          <p className="mt-5 text-[15px] leading-relaxed text-white/75">
            {copy.heroDescription}
          </p>

          <dl className="mt-10 grid grid-cols-3 gap-6 border-t border-white/15 pt-7">
            {[
              ["OIDC", "Entra ID SSO"],
              [copy.metricValue, copy.metricLabel],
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
            {activePortal === "student" ? (
              <div className="mb-4 grid size-14 place-items-center rounded-xl bg-secondary/70 p-1.5 ring-1 ring-border lg:hidden">
                <CollegeLogo size={46} priority />
              </div>
            ) : (
              <div className="mb-4 grid size-12 place-items-center rounded-xl shadow-sm lg:hidden">
                <ControlUnitMark size={48} />
              </div>
            )}
            <span className="mb-3 hidden size-11 place-items-center rounded-lg bg-primary/10 text-primary lg:grid">
              <Lock className="size-5" />
            </span>
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-primary">
              {copy.cardEyebrow}
            </p>
            <h2 className="mt-2 text-2xl font-bold tracking-tight text-foreground">
              {copy.cardHeading}
            </h2>
            <p className="mt-2 text-sm text-muted-foreground">
              {copy.cardDescription}
            </p>
          </div>

          <LoginForm
            callbackUrl={activeCallback}
            portal={activePortal}
            showPortalToggle={showPortalToggle}
            onPortalChange={showPortalToggle ? handlePortalChange : undefined}
            initialError={initialError}
            configured={configured}
          />

          <div className="mt-8 rounded-lg border border-border/70 bg-secondary/40 px-4 py-3 text-center text-xs leading-relaxed text-muted-foreground">
            <p className="font-medium text-foreground/80">
              {copy.noticeTitle}
            </p>
            <p className="mt-1">{copy.noticeBody}</p>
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
