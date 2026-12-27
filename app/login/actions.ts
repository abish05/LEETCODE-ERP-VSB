"use server";

import { AuthError } from "next-auth";
import { cookies, headers } from "next/headers";

import { signIn } from "@/auth";
import { getEntraConfig } from "@/lib/entra-config";
import { classifyHost, sanitizePortalCallbackUrl } from "@/lib/hosts";
import { PORTAL_INTENT_COOKIE } from "@/lib/student-auth";

export interface LoginState {
  error?: string;
}

export async function signInWithMicrosoft(
  _prev: LoginState,
  formData: FormData,
): Promise<LoginState> {
  const entraConfig = getEntraConfig();
  if (!entraConfig.configured) {
    return {
      error:
        "Microsoft Entra ID sign-in is not configured yet. Please contact your system administrator.",
    };
  }

  const h = await headers();
  const hostInfo = classifyHost(h.get("host") || h.get("x-forwarded-host"));
  if (hostInfo.portal === "unknown") {
    return { error: "Unrecognized portal domain." };
  }

  const isSharedPortalHost = hostInfo.isLocalDev || hostInfo.isPreviewHost;
  const requestedPortal =
    String(formData.get("portal") ?? "") === "student" ? "student" : "management";
  const effectivePortal = isSharedPortalHost ? requestedPortal : hostInfo.portal;

  // Store portal hint only on localhost dev or the exact Vercel Preview hostname.
  // On Production custom hosts, `auth.ts` strictly enforces the allowlisted hostname.
  if (isSharedPortalHost) {
    const store = await cookies();
    if (effectivePortal === "student") {
      store.set(PORTAL_INTENT_COOKIE, "student", {
        httpOnly: true,
        sameSite: "lax",
        path: "/",
        maxAge: 60 * 10,
      });
    } else {
      store.delete(PORTAL_INTENT_COOKIE);
    }
  }

  const redirectTo = sanitizePortalCallbackUrl(
    String(formData.get("callbackUrl") ?? ""),
    effectivePortal,
  );

  try {
    await signIn("microsoft-entra-id", { redirectTo });
    return {};
  } catch (error) {
    if (
      typeof error === "object" &&
      error !== null &&
      "digest" in error &&
      String((error as { digest?: string }).digest).startsWith("NEXT_REDIRECT")
    ) {
      throw error;
    }

    if (error instanceof AuthError) {
      if (error.type === "AccessDenied") {
        return {
          error:
            "Access was denied. Ensure your Microsoft 365 account is authorized for this portal.",
        };
      }
      return {
        error: "Could not start Microsoft sign-in. Please try again.",
      };
    }

    console.error("[login] Microsoft Entra ID sign-in error:", error);
    return {
      error:
        "Sign-in is temporarily unavailable. Please try again or contact your administrator.",
    };
  }
}
