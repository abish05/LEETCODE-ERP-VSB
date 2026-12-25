import { NextResponse, type NextRequest } from "next/server";
import { sanitizeCallbackUrl } from "@/lib/roles";

const PUBLIC_PATHS = ["/login", "/unauthorized", "/access-denied"];

function hasSessionCookie(request: NextRequest): boolean {
  // Check both secure (production HTTPS) and standard (localhost HTTP) names.
  return Boolean(
    request.cookies.get("__Secure-authjs.session-token")?.value ||
      request.cookies.get("authjs.session-token")?.value,
  );
}

/**
 * Next.js 16 Proxy — optimistic gate in front of pages and API routes.
 *
 * Because Auth.js uses opaque database-backed sessions (not JWTs), full
 * session validity, expiry, `isActive`, and RBAC role checks are performed
 * authoritatively against PostgreSQL inside `requireAuth()`, `requireRole()`,
 * and protected server layouts.
 */
export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;

  // Always allow public authentication and error pages.
  // (`/login` checks the real DB session server-side before redirecting to `/dashboard`.)
  if (PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`))) {
    return NextResponse.next();
  }

  const hasCookie = hasSessionCookie(request);

  if (!hasCookie) {
    if (pathname.startsWith("/api/")) {
      return NextResponse.json(
        { error: "Authentication required. Please sign in again." },
        { status: 401 },
      );
    }

    const loginUrl = new URL("/login", request.url);
    const callbackUrl = sanitizeCallbackUrl(`${pathname}${search}`);
    if (callbackUrl !== "/dashboard") {
      loginUrl.searchParams.set("callbackUrl", callbackUrl);
    }
    return NextResponse.redirect(loginUrl);
  }

  return NextResponse.next();
}

export default proxy;

export const config = {
  /**
   * Guard every page and API route except:
   *  - /api/auth/*  → the Auth.js OIDC endpoints
   *  - /api/sync    → called by GitHub Actions with CRON_SECRET or a session
   *  - /api/health  → uptime probe
   *  - Next.js internals and static assets
   */
  matcher: [
    "/((?!api/auth|api/sync|api/health|_next/static|_next/image|favicon.ico|logo.png|logo.svg|.*\\.(?:png|jpg|jpeg|svg|gif|webp|ico|woff|woff2|ttf)$).*)",
  ],
};
