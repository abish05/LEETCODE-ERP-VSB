import NextAuth, { customFetch } from "next-auth";
import MicrosoftEntraID from "next-auth/providers/microsoft-entra-id";
import { cookies, headers } from "next/headers";

import { authConfig } from "./auth.config";
import { recordAuditLog } from "./lib/audit";
import { createEntraPrismaAdapter } from "./lib/auth-adapter";
import { checkLoginAllowed, recordLoginAttempt } from "./lib/login-throttle";
import {
  extractTenantSegmentFromIssuer,
  formatEntraAccountKey,
  getEntraConfig,
  validateEntraClaims,
} from "./lib/entra-config";
import { classifyHost } from "./lib/hosts";
import { prisma } from "./lib/prisma";
import { createStudentHandoff, PORTAL_INTENT_COOKIE } from "./lib/student-auth";
import {
  evaluateAutoEmailBind,
  evaluateDirectoryCandidateConflicts,
  hasEntraBindingMismatch,
  isVerifiedEmailAutoBindEnabled,
} from "./lib/student-binding-policy";

const entraConfig = getEntraConfig();

function buildEntraProvider() {
  const provider = MicrosoftEntraID({
    clientId: entraConfig.clientId || "unconfigured-client-id",
    clientSecret: entraConfig.clientSecret || "unconfigured-client-secret",
    issuer:
      entraConfig.issuer ||
      "https://login.microsoftonline.com/organizations/v2.0",
    authorization: {
      params: {
        scope: "openid profile email",
        prompt: "select_account",
      },
    },
    checks: ["pkce", "state", "nonce"],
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

/**
 * Resolves the target portal safely:
 * - Production hosts ALWAYS strictly determine portal from the allowlist.
 * - On local dev (localhost/127.0.0.1), honor `lt.portal-intent` cookie so both
 *   portals can be tested locally without DNS changes.
 */
async function resolveSignInPortal(): Promise<"student" | "management" | "unknown"> {
  const h = await headers();
  const rawHost = h.get("host") || h.get("x-forwarded-host");
  const info = classifyHost(rawHost);

  if (info.portal === "unknown") return "unknown";
  if (info.portal === "student") return "student";

  if (info.isLocalDev || info.isPreviewHost) {
    const store = await cookies();
    if (store.get(PORTAL_INTENT_COOKIE)?.value === "student") {
      return "student";
    }
  }
  return "management";
}

async function handleStudentSignIn(claims: {
  oid: string;
  tid: string;
  email: string | null;
  name: string;
  emailDomainVerified: boolean;
}): Promise<string> {
  const { oid, tid, email, name, emailDomainVerified } = claims;

  // 1. Primary lookup: immutable Entra (tenantId, objectId) on StudentAccount.
  const bound = await prisma.studentAccount.findUnique({
    where: { entraTenantId_entraOid: { entraTenantId: tid, entraOid: oid } },
    include: { user: { select: { id: true, name: true, role: true } } },
  });

  if (bound) {
    if (
      hasEntraBindingMismatch(bound, tid, oid) ||
      bound.status !== "ACTIVE"
    ) {
      await recordAuditLog({
        action: "LOGIN_DENIED_INACTIVE",
        targetEmail: bound.verifiedEmail ?? email,
        metadata: {
          portal: "student",
          studentAccountId: bound.id,
          userId: bound.userId,
          status: bound.status,
          tid,
          oid,
        },
      });
      return "/unauthorized?reason=inactive";
    }

    const now = new Date();
    await prisma.studentAccount.update({
      where: { id: bound.id },
      data: { lastLoginAt: now, lastActive: now },
    });

    await recordAuditLog({
      action: "STUDENT_LOGIN_SUCCESS",
      targetEmail: bound.verifiedEmail ?? email,
      metadata: {
        studentAccountId: bound.id,
        userId: bound.userId,
        matchedBy: "entra_oid",
        tid,
        oid,
      },
    });

    const ticket = await createStudentHandoff({
      kind: "SESSION",
      studentAccountId: bound.id,
    });
    return `/api/student/auth/complete?ticket=${encodeURIComponent(ticket)}`;
  }

  // 2. First-time automatic bind via `VERIFIED_EMAIL` is DISABLED by default
  //    (feature-gated behind `ENABLE_STUDENT_VERIFIED_EMAIL_AUTO_BIND === "true"`).
  //    When disabled or unresolved, students must use a fresh admin-issued activation code.
  const autoBindEnabled = isVerifiedEmailAutoBindEnabled();
  if (autoBindEnabled && email && emailDomainVerified) {
    const matchedUsers = await prisma.user.findMany({
      where: { email: { equals: email, mode: "insensitive" }, role: "STUDENT" },
      include: { studentAccount: true },
      take: 2,
    });

    const targetUser = matchedUsers.length === 1 ? matchedUsers[0] : null;
    const existingAcc = targetUser?.studentAccount ?? null;

    const decision = evaluateAutoEmailBind({
      autoBindEnabled,
      email,
      emailDomainVerified,
      matchedUserCount: matchedUsers.length,
      existingAccount: existingAcc
        ? {
            id: existingAcc.id,
            userId: existingAcc.userId,
            entraTenantId: existingAcc.entraTenantId,
            entraOid: existingAcc.entraOid,
            status: existingAcc.status,
          }
        : null,
      tid,
      oid,
    });

    if (!decision.allowed) {
      if (decision.outcome === "deny_identity_mismatch") {
        await recordAuditLog({
          action: "LOGIN_DENIED_INVALID_CLAIMS",
          targetEmail: email,
          metadata: {
            portal: "student",
            reason: "student_entra_binding_mismatch",
            userId: targetUser?.id ?? null,
            tid,
            attemptedOid: oid,
          },
        });
        return "/access-denied?reason=identity_mismatch";
      }
      if (decision.outcome === "deny_inactive") {
        await recordAuditLog({
          action: "LOGIN_DENIED_INACTIVE",
          targetEmail: email,
          metadata: {
            portal: "student",
            userId: targetUser?.id ?? null,
            status: existingAcc?.status ?? null,
          },
        });
        return "/unauthorized?reason=inactive";
      }
      // Fall through to PENDING_ACTIVATION (e.g., PENDING_REVERIFICATION, ambiguous/unmatched).
    } else if (targetUser) {
      // Check staged DirectoryMatchCandidate conflicts & duplicate Entra identities.
      const candidates = await prisma.directoryMatchCandidate.findMany({
        where: {
          OR: [
            { entraTenantId: tid, entraOid: oid },
            { suggestedUserId: targetUser.id },
            { mail: { equals: email, mode: "insensitive" } },
            { upn: { equals: email, mode: "insensitive" } },
          ],
        },
        select: {
          entraTenantId: true,
          entraOid: true,
          upn: true,
          mail: true,
          accountEnabled: true,
          matchStatus: true,
          suggestedUserId: true,
          suggestedAdminId: true,
          resolution: true,
        },
      });

      const conflictCheck = evaluateDirectoryCandidateConflicts({
        mode: "auto_email",
        tid,
        oid,
        targetUserId: targetUser.id,
        email,
        candidates,
      });

      if (conflictCheck.blocked) {
        await recordAuditLog({
          action: "LOGIN_DENIED_INVALID_CLAIMS",
          targetEmail: email,
          metadata: {
            portal: "student",
            reason: conflictCheck.reason,
            userId: targetUser.id,
            tid,
            attemptedOid: oid,
          },
        });
        // Fail closed to activation-code flow (never auto-bind a conflicted/duplicate identity).
      } else {
        const now = new Date();
        let boundAccountId: string | null = null;

        try {
          if (existingAcc) {
            const updated = await prisma.studentAccount.updateMany({
              where: {
                id: existingAcc.id,
                entraOid: null,
                status: "PENDING_ACTIVATION",
                OR: [{ entraTenantId: null }, { entraTenantId: tid }],
              },
              data: {
                entraTenantId: tid,
                entraOid: oid,
                verifiedEmail: email,
                status: "ACTIVE",
                activationMethod: "VERIFIED_EMAIL",
                activatedAt: existingAcc.activatedAt ?? now,
                lastLoginAt: now,
                lastActive: now,
              },
            });
            if (updated.count !== 1) {
              await recordAuditLog({
                action: "LOGIN_DENIED_INVALID_CLAIMS",
                targetEmail: email,
                metadata: {
                  portal: "student",
                  reason: "student_bind_race_or_state_changed",
                  userId: targetUser.id,
                  tid,
                  attemptedOid: oid,
                },
              });
              return "/access-denied?reason=identity_mismatch";
            }
            boundAccountId = existingAcc.id;
          } else {
            const created = await prisma.studentAccount.create({
              data: {
                userId: targetUser.id,
                entraTenantId: tid,
                entraOid: oid,
                verifiedEmail: email,
                status: "ACTIVE",
                activationMethod: "VERIFIED_EMAIL",
                activatedAt: now,
                lastLoginAt: now,
                lastActive: now,
              },
            });
            boundAccountId = created.id;
          }
        } catch (err) {
          if (
            typeof err === "object" &&
            err !== null &&
            "code" in err &&
            (err as { code?: string }).code === "P2002"
          ) {
            await recordAuditLog({
              action: "LOGIN_DENIED_INVALID_CLAIMS",
              targetEmail: email,
              metadata: {
                portal: "student",
                reason: "student_bind_unique_conflict",
                userId: targetUser.id,
                tid,
                attemptedOid: oid,
              },
            });
            return "/access-denied?reason=identity_mismatch";
          }
          throw err;
        }

        await recordAuditLog({
          action: "STUDENT_IDENTITY_BOUND",
          targetEmail: email,
          metadata: {
            userId: targetUser.id,
            studentAccountId: boundAccountId,
            method: "VERIFIED_EMAIL",
            tid,
            oid,
          },
        });

        const ticket = await createStudentHandoff({
          kind: "SESSION",
          studentAccountId: boundAccountId,
        });
        return `/api/student/auth/complete?ticket=${encodeURIComponent(ticket)}`;
      }
    }
  }

  // 3. No pre-verified email match -> redirect to institution-issued activation
  //    code flow (ZERO access to any student or admin data until verified).
  const ticket = await createStudentHandoff({
    kind: "PENDING_ACTIVATION",
    pendingPayload: { tid, oid, email, name },
  });
  return `/api/student/auth/complete?ticket=${encodeURIComponent(ticket)}`;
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
          metadata: {
            reason: "unsupported_provider",
            provider: account?.provider ?? null,
          },
        });
        return "/access-denied?reason=invalid_provider";
      }

      const portal = await resolveSignInPortal();
      if (portal === "unknown") {
        return "/access-denied?reason=invalid_host";
      }

      const validation = validateEntraClaims(
        profile as Record<string, unknown> | undefined,
        getEntraConfig(),
      );

      // Throttle repeated rejected sign-ins.
      //
      // This is NOT password protection: there is no password in this
      // application, and Entra owns credential verification, lockout and MFA.
      // What it limits is the cost of a rejected callback — each one runs
      // several queries and writes an audit row — and it blunts account
      // enumeration through the portal.
      const attemptEmail = validation.ok
        ? validation.claims.email
        : (validation.email ?? null);
      if (attemptEmail) {
        const requestHeaders = await headers();
        const attemptIp =
          requestHeaders.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null;
        const throttlePortal = portal === "student" ? "STUDENT" : "ADMIN";

        let throttle: Awaited<ReturnType<typeof checkLoginAllowed>> | null = null;
        try {
          throttle = await checkLoginAllowed({
            email: attemptEmail,
            ipAddress: attemptIp,
            portal: throttlePortal,
          });
        } catch {
          // Throttling must never be the reason a legitimate sign-in fails. If
          // the counter cannot be read, the attempt proceeds and Entra's own
          // protections still apply.
          throttle = null;
        }

        if (throttle && !throttle.allowed) {
          await recordAuditLog({
            action: "LOGIN_DENIED_INVALID_CLAIMS",
            targetEmail: attemptEmail,
            metadata: {
              reason: "throttled",
              lockedForSeconds: throttle.lockedForSeconds,
              portal: throttlePortal,
            },
          });
          return "/access-denied?reason=too_many_attempts";
        }

        void recordLoginAttempt({
          email: attemptEmail,
          ipAddress: attemptIp,
          userAgent: requestHeaders.get("user-agent"),
          portal: throttlePortal,
          succeeded: validation.ok,
        }).catch(() => {
          // Recording is best-effort; losing one row must not deny access.
        });
      }

      if (!validation.ok) {
        await recordAuditLog({
          action:
            validation.reason === "invalid_tenant"
              ? "LOGIN_DENIED_WRONG_TENANT"
              : "LOGIN_DENIED_INVALID_CLAIMS",
          targetEmail: validation.email ?? null,
          metadata: {
            portal,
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

      // Route student host authentications strictly through StudentAccount.
      // Never touches `admins` or creates an `AdminSession`.
      if (portal === "student") {
        try {
          return await handleStudentSignIn(validation.claims);
        } catch (error) {
          console.error("[auth] Error during student Entra sign-in:", error);
          return "/unauthorized?reason=auth_error";
        }
      }

      // ── Existing management / faculty flow (preserved intact) ──────
      const { oid, tid, email, name, emailDomainVerified } = validation.claims;

      try {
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

        if (email && emailDomainVerified) {
          const preprovisioned = await prisma.admin.findUnique({
            where: { email },
          });

          if (preprovisioned) {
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
