"use client";

import { useActionState, useState } from "react";
import { AlertCircle, Loader2, ShieldCheck } from "lucide-react";

import { Button } from "@/components/ui/button";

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
  portal: initialPortal = "management",
  showPortalToggle = false,
  initialError,
  configured = true,
}: {
  callbackUrl?: string;
  portal?: "student" | "management";
  showPortalToggle?: boolean;
  initialError?: string | null;
  configured?: boolean;
}) {
  const [state, formAction, pending] = useActionState<LoginState, FormData>(
    signInWithMicrosoft,
    {},
  );
  const [selectedPortal, setSelectedPortal] = useState<"student" | "management">(
    initialPortal,
  );

  const errorMessage = state.error ?? initialError ?? null;

  return (
    <form action={formAction} className="space-y-5">
      <input type="hidden" name="callbackUrl" value={callbackUrl} />
      <input type="hidden" name="portal" value={selectedPortal} />

      {showPortalToggle ? (
        <div
          className="grid grid-cols-2 gap-1 rounded-lg border border-border bg-secondary/40 p-1"
          role="group"
          aria-label="Local portal selection"
        >
          <button
            type="button"
            onClick={() => setSelectedPortal("management")}
            className={`rounded-md py-1.5 text-xs font-semibold transition-colors ${
              selectedPortal === "management"
                ? "bg-card text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            Faculty / Admin
          </button>
          <button
            type="button"
            onClick={() => setSelectedPortal("student")}
            className={`rounded-md py-1.5 text-xs font-semibold transition-colors ${
              selectedPortal === "student"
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
            <span>Continue with Microsoft</span>
          </>
        )}
      </Button>

      <div className="flex items-center justify-center gap-2 text-xs text-muted-foreground">
        <ShieldCheck className="size-3.5 text-emerald-600 dark:text-emerald-400" />
        <span>Protected by Microsoft Entra ID &amp; Role-Based Access Control</span>
      </div>
    </form>
  );
}
