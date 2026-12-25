import NextAuth, { customFetch } from "next-auth";
import MicrosoftEntraID from "next-auth/providers/microsoft-entra-id";

import { authConfig } from "./auth.config";
import { recordAuditLog } from "./lib/audit";
import { createEntraPrismaAdapter } from "./lib/auth-adapter";
import {
  extractTenantSegmentFromIssuer,
  formatEntraAccountKey,
  getEntraConfig,
  validateEntraClaims,
} from "./lib/entra-config";
import { prisma } from "./lib/prisma";

const entraConfig = getEntraConfig();

function buildEntraProvider() {
  const provider = MicrosoftEntraID({
    clientId: entraConfig.clientId || "unconfigured-client-id",
    clientSecret: entraConfig.clientSecret || "unconfigured-client-secret",
    issuer:
      entraConfig.issuer ||
      "https://login.microsoftonline.com/organizations/v2.0",
    // OpenID Connect only — no unnecessary Microsoft Graph permissions or photo fetches.
    authorization: {
      params: {
        scope: "openid profile email",
        prompt: "select_account",
      },
    },
    checks: ["pkce", "state", "nonce"],
    // Never allow Auth.js automatic email-based linking.
    allowDangerousEmailAccountLinking: false,
    profile(profile) {
      const hasValidIds =
        typeof profile.tid === "string" &&
        typeof profile.oid === "string" &&
        profile.tid.length > 0 &&
        profile.oid.length > 0;

      const email =
        (typeof profile.email === "string" && profile.email.trim()) ||
        (typeof profile.preferred_username === "string" &&
          profile.preferred_username.trim()) ||
        "";

      return {
        // Passed to `account.providerAccountId` by Auth.js as `${tid}:${oid}`.
        // If missing, pass empty string so `signIn` explicitly rejects it.
        id: hasValidIds ? formatEntraAccountKey(profile.tid, profile.oid) : "",
        name:
          (typeof profile.name === "string" && profile.name.trim()) ||
          email ||
          "Administrator",
        email: email ? email.toLowerCase() : null,
        image: null,
      };
    },
  });

  // Override Auth.js's built-in discovery fetch to handle hyphenated tenant GUIDs
  // (Auth.js v5 beta uses `(\w+)` which truncates UUIDs at the first hyphen).
  return {
    ...provider,
    async [customFetch](...args: Parameters<typeof fetch>) {
      const target = args[0] instanceof Request ? args[0].url : String(args[0]);
      const url = new URL(target);
      if (url.pathname.endsWith(".well-known/openid-configuration")) {
        const response = await fetch(...args);
        const json = await response.clone().json();
        const segment =
          extractTenantSegmentFromIssuer(entraConfig.issuer) ?? "organizations";
        if (typeof json?.issuer === "string" && json.issuer.includes("{tenantid}")) {
          return Response.json({
            ...json,
            issuer: json.issuer.replace("{tenantid}", segment),
          });
        }
        return response;
      }
      return fetch(...args);
    },
  };
}

export const { handlers, auth, signIn, signOut } = NextAuth({
  ...authConfig,
  adapter: createEntraPrismaAdapter(),
  providers: [buildEntraProvider()],
  callbacks: {
    async signIn({ account, profile }) {
      if (account?.provider !== "microsoft-entra-id") {
        await recordAuditLog({
          action: "LOGIN_DENIED_INVALID_CLAIMS",
          metadata: { reason: "unsupported_provider", provider: account?.provider ?? null },
        });
        return "/access-denied?reason=invalid_provider";
      }

      const validation = validateEntraClaims(
        profile as Record<string, unknown> | undefined,
        getEntraConfig(),
      );

      if (!validation.ok) {
        await recordAuditLog({
          action:
            validation.reason === "invalid_tenant"
              ? "LOGIN_DENIED_WRONG_TENANT"
              : "LOGIN_DENIED_INVALID_CLAIMS",
          targetEmail: validation.email ?? null,
          metadata: {
            reason: validation.reason,
            detail: validation.detail,
            tid: validation.tid ?? null,
            oid: validation.oid ?? null,
          },
        });
        return validation.reason === "invalid_tenant"
          ? "/access-denied?reason=invalid_tenant"
          : "/access-denied?reason=invalid_claims";
      }

      const { oid, tid, email, name, emailDomainVerified } = validation.claims;

      try {
        // 1. Primary lookup: immutable Entra (tenantId, objectId) pair.
        const boundAdmin = await prisma.admin.findUnique({
          where: {
            entraTenantId_entraOid: { entraTenantId: tid, entraOid: oid },
          },
        });

        if (boundAdmin) {
          if (!boundAdmin.isActive) {
            await recordAuditLog({
              action: "LOGIN_DENIED_INACTIVE",
              actorId: boundAdmin.id,
              actorEmail: boundAdmin.email,
              actorRole: boundAdmin.role,
              targetAdminId: boundAdmin.id,
              targetEmail: boundAdmin.email,
              metadata: { tid, oid },
            });
            return "/unauthorized?reason=inactive";
          }

          const now = new Date();
          await prisma.admin.update({
            where: { id: boundAdmin.id },
            data: {
              lastLoginAt: now,
              lastActive: now,
              // Keep display name fresh without ever touching `role` or `isActive`.
              name: name || boundAdmin.name,
            },
          });

          await recordAuditLog({
            action: "LOGIN_SUCCESS",
            actorId: boundAdmin.id,
            actorEmail: boundAdmin.email,
            actorRole: boundAdmin.role,
            targetAdminId: boundAdmin.id,
            targetEmail: boundAdmin.email,
            metadata: { tid, oid, matchedBy: "entra_oid" },
          });

          return true;
        }

        // 2. First-time identity binding ONLY for explicitly pre-provisioned,
        //    unbound accounts (`entraOid IS NULL`) pinned to the exact same tenant
        //    with a verified domain email. NEVER creates a new admin row.
        if (email && emailDomainVerified) {
          const preprovisioned = await prisma.admin.findUnique({
            where: { email },
          });

          if (preprovisioned) {
            // Never overwrite an already-bound Entra object ID!
            if (preprovisioned.entraOid && preprovisioned.entraOid !== oid) {
              await recordAuditLog({
                action: "LOGIN_DENIED_INVALID_CLAIMS",
                targetAdminId: preprovisioned.id,
                targetEmail: preprovisioned.email,
                metadata: {
                  reason: "oid_mismatch_for_email",
                  tid,
                  attemptedOid: oid,
                },
              });
              return "/access-denied?reason=identity_mismatch";
            }

            // Reject if pre-provisioned for a different tenant.
            if (
              preprovisioned.entraTenantId &&
              preprovisioned.entraTenantId.toLowerCase() !== tid
            ) {
              await recordAuditLog({
                action: "LOGIN_DENIED_WRONG_TENANT",
                targetAdminId: preprovisioned.id,
                targetEmail: preprovisioned.email,
                metadata: {
                  reason: "tenant_mismatch_for_preprovisioned_admin",
                  attemptedTid: tid,
                },
              });
              return "/access-denied?reason=invalid_tenant";
            }

            if (!preprovisioned.isActive) {
              await recordAuditLog({
                action: "LOGIN_DENIED_INACTIVE",
                actorId: preprovisioned.id,
                actorEmail: preprovisioned.email,
                actorRole: preprovisioned.role,
                targetAdminId: preprovisioned.id,
                targetEmail: preprovisioned.email,
                metadata: { tid, oid },
              });
              return "/unauthorized?reason=inactive";
            }

            // Atomic conditional bind prevents TOCTOU race conditions.
            const now = new Date();
            const bound = await prisma.admin.updateMany({
              where: {
                id: preprovisioned.id,
                entraOid: null,
                isActive: true,
                OR: [{ entraTenantId: null }, { entraTenantId: tid }],
              },
              data: {
                entraTenantId: tid,
                entraOid: oid,
                name: name || preprovisioned.name,
                lastLoginAt: now,
                lastActive: now,
              },
            });

            if (bound.count === 1) {
              await recordAuditLog({
                action: "IDENTITY_BOUND",
                actorId: preprovisioned.id,
                actorEmail: preprovisioned.email,
                actorRole: preprovisioned.role,
                targetAdminId: preprovisioned.id,
                targetEmail: preprovisioned.email,
                metadata: { tid, oid },
              });

              await recordAuditLog({
                action: "LOGIN_SUCCESS",
                actorId: preprovisioned.id,
                actorEmail: preprovisioned.email,
                actorRole: preprovisioned.role,
                targetAdminId: preprovisioned.id,
                targetEmail: preprovisioned.email,
                metadata: { tid, oid, matchedBy: "first_login_bind" },
              });

              return true;
            }
          }
        }

        // 3. Unknown account — reject unconditionally (no auto-provisioning).
        await recordAuditLog({
          action: "LOGIN_DENIED_UNKNOWN",
          targetEmail: email,
          metadata: { tid, oid },
        });
        return "/unauthorized?reason=not_registered";
      } catch (error) {
        console.error("[auth] Error during Entra ID sign-in validation:", error);
        return "/unauthorized?reason=auth_error";
      }
    },

    async session({ session, user }) {
      if (session.user && user) {
        session.user.id = user.id;
        session.user.email = user.email;
        session.user.name = user.name;
        session.user.role = user.role ?? "STAFF";
        session.user.department = user.department ?? null;
        session.user.isActive = user.isActive ?? false;
        session.user.entraOid = user.entraOid ?? null;
        session.user.entraTenantId = user.entraTenantId ?? null;
      }
      return session;
    },
  },
  events: {
    async signOut(message) {
      try {
        if ("session" in message && message.session?.userId) {
          const admin = await prisma.admin.findUnique({
            where: { id: message.session.userId },
            select: { id: true, email: true, role: true },
          });
          await recordAuditLog({
            action: "LOGOUT",
            actorId: admin?.id ?? message.session.userId,
            actorEmail: admin?.email ?? null,
            actorRole: admin?.role ?? null,
          });
        }
      } catch {
        // Do not block sign-out on audit logging failure.
      }
    },
  },
});
