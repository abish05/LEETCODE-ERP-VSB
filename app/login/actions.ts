"use server";

import { AuthError } from "next-auth";

import { signIn } from "@/auth";
import { getEntraConfig } from "@/lib/entra-config";
import { sanitizeCallbackUrl } from "@/lib/roles";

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

  const redirectTo = sanitizeCallbackUrl(
    String(formData.get("callbackUrl") ?? "/dashboard"),
  );

  try {
    await signIn("microsoft-entra-id", { redirectTo });
    return {};
  } catch (error) {
    // Auth.js signals OAuth redirects by throwing NEXT_REDIRECT — let it bubble.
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
            "Access was denied. Ensure your Microsoft 365 account is authorized for LeetCode Monitor.",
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
