import {
  isStudentPath,
  sanitizePortalCallbackUrl,
  type PortalKind,
} from "./hosts";

export type LoginPortal = "student" | "management";

/**
 * Resolves the active login portal safely:
 * - On Production custom domains (`!isSharedPortalHost`), hostname strictly
 *   dictates the portal and query parameters (`?portal=...`, `?callbackUrl=...`)
 *   can NEVER switch portals.
 * - On trusted shared hosts (localhost dev or exact Vercel Preview hostname),
 *   explicit `?portal=student|management` takes precedence, followed by a
 *   student-scoped `callbackUrl`, defaulting to `"management"`.
 */
export function resolveLoginPortal(params: {
  hostPortal: PortalKind;
  isSharedPortalHost: boolean;
  searchPortal?: string | null;
  callbackUrl?: string | null;
}): LoginPortal {
  if (params.hostPortal === "student") {
    return "student";
  }

  if (!params.isSharedPortalHost) {
    return "management";
  }

  const requested = params.searchPortal?.trim().toLowerCase();
  if (requested === "student") return "student";
  if (requested === "management") return "management";

  if (isStudentPath(params.callbackUrl ?? "")) {
    return "student";
  }

  return "management";
}

/**
 * Builds the `/login` URL when switching tabs on a shared host (Preview / localhost).
 * Sanitizes any existing callbackUrl strictly for the target portal.
 */
export function buildPortalSwitchHref(
  targetPortal: LoginPortal,
  currentCallbackUrl?: string | null,
): string {
  const safeCallback = sanitizePortalCallbackUrl(currentCallbackUrl, targetPortal);
  const query = new URLSearchParams({
    portal: targetPortal,
    callbackUrl: safeCallback,
  });
  return `/login?${query.toString()}`;
}

export interface LoginPortalCopy {
  brandEyebrow: string;
  heroTitleLine1: string;
  heroTitleHighlight: string;
  heroDescription: string;
  metricValue: string;
  metricLabel: string;
  cardEyebrow: string;
  cardHeading: string;
  cardDescription: string;
  buttonLabel: string;
  securityBadge: string;
  noticeTitle: string;
  noticeBody: string;
}

export function getPortalCopy(portal: LoginPortal): LoginPortalCopy {
  if (portal === "student") {
    return {
      brandEyebrow: "Student Portal",
      heroTitleLine1: "Your coding progress,",
      heroTitleHighlight: "all in one portfolio.",
      heroDescription:
        "Track your LeetCode growth, manage your profile, prepare projects, and follow institutional approvals — secured with Microsoft 365 single sign-on.",
      metricValue: "1:1",
      metricLabel: "Verified Link",
      cardEyebrow: "Student Portal",
      cardHeading: "Student sign-in",
      cardDescription:
        "Sign in with your college Microsoft 365 student account to view your LeetCode progress, profile, and institutional approvals.",
      buttonLabel: "Continue with Microsoft (Student)",
      securityBadge: "Protected by Microsoft Entra ID & Verified Student Linking",
      noticeTitle: "Restricted student portal",
      noticeBody:
        "First-time access requires an administrator-issued one-time activation code (or a verified college email mapping when enabled).",
    };
  }

  return {
    brandEyebrow: "CONTROL UNIT",
    heroTitleLine1: "Institutional control,",
    heroTitleHighlight: "unified in one workspace.",
    heroDescription:
      "CONTROL UNIT streamlines academic operations, LeetCode monitoring, 4-stage OD approvals, department analytics, and RBAC governance — secured with Microsoft 365 single sign-on.",
    metricValue: "RBAC",
    metricLabel: "5 Access Roles",
    cardEyebrow: "CONTROL UNIT",
    cardHeading: "Faculty & Admin sign-in",
    cardDescription:
      "Sign in with your authorized Microsoft 365 organizational account to access CONTROL UNIT.",
    buttonLabel: "Continue with Microsoft",
    securityBadge: "Protected by Microsoft Entra ID & Role-Based Access Control",
    noticeTitle: "Restricted organizational portal",
    noticeBody:
      "Public registration is disabled. Only pre-authorized accounts approved by a Super Administrator can sign in.",
  };
}
