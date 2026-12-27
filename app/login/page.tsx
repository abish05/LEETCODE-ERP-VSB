import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { getCurrentAdmin } from "@/lib/auth-guard";
import { getEntraConfig } from "@/lib/entra-config";
import {
  classifyHost,
  sanitizePortalCallbackUrl,
} from "@/lib/hosts";
import { resolveLoginPortal } from "@/lib/login-portal";
import { getCurrentStudent } from "@/lib/student-auth";

import { LoginPortalView } from "./login-form";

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
  searchParams: Promise<{ error?: string; callbackUrl?: string; portal?: string }>;
}) {
  const params = await searchParams;
  const h = await headers();
  const hostInfo = classifyHost(h.get("host") || h.get("x-forwarded-host"));

  const isSharedPortalHost = hostInfo.isLocalDev || hostInfo.isPreviewHost;
  const portal = resolveLoginPortal({
    hostPortal: hostInfo.portal,
    isSharedPortalHost,
    searchPortal: params.portal,
    callbackUrl: params.callbackUrl,
  });
  const callbackUrl = sanitizePortalCallbackUrl(params.callbackUrl, portal);

  // Check authoritative server-side session for the active portal only.
  if (portal === "student") {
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
    <LoginPortalView
      callbackUrl={callbackUrl}
      portal={portal}
      showPortalToggle={isSharedPortalHost}
      initialError={initialError}
      configured={entraConfig.configured}
    />
  );
}
