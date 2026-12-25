import type { NextAuthConfig } from "next-auth";

const SESSION_MAX_AGE = Math.max(
  300,
  Number(process.env.AUTH_SESSION_MAX_AGE) || 60 * 60 * 8, // 8 hours
);

export const SESSION_COOKIE_NAME =
  process.env.NODE_ENV === "production"
    ? "__Secure-authjs.session-token"
    : "authjs.session-token";

/**
 * Shared cookie and page configuration for Auth.js v5.
 * Note: `auth.ts` attaches the Prisma database adapter and Microsoft Entra ID
 * provider; this file stays free of DB imports so it can be reused safely.
 */
export const authConfig = {
  pages: {
    signIn: "/login",
    error: "/login",
  },
  session: {
    strategy: "database",
    maxAge: SESSION_MAX_AGE,
    updateAge: 60 * 15, // Slide expiry every 15 minutes of active use
  },
  useSecureCookies: process.env.NODE_ENV === "production",
  cookies: {
    sessionToken: {
      name: SESSION_COOKIE_NAME,
      options: {
        httpOnly: true,
        sameSite: "lax",
        path: "/",
        secure: process.env.NODE_ENV === "production",
      },
    },
  },
  trustHost: true,
  providers: [],
} satisfies NextAuthConfig;

export default authConfig;
