import { createHash } from "node:crypto";
import type { Adapter, AdapterSession, AdapterUser } from "next-auth/adapters";
import type { Admin } from "@prisma/client";

import { parseEntraAccountKey } from "@/lib/entra-config";
import { getRequestMetadata } from "@/lib/audit";
import { prisma } from "@/lib/prisma";

/**
 * Hashes an opaque Auth.js session token using SHA-256 before DB storage/lookup.
 * Even a read-only database compromise cannot hijack active sessions.
 */
export function hashSessionToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function toAdapterUser(admin: Admin): AdapterUser & {
  role: Admin["role"];
  department: string | null;
  isActive: boolean;
  entraOid: string | null;
  entraTenantId: string | null;
} {
  return {
    id: admin.id,
    email: admin.email,
    emailVerified: new Date(),
    name: admin.name,
    image: null,
    role: admin.role,
    department: admin.department,
    isActive: admin.isActive,
    entraOid: admin.entraOid,
    entraTenantId: admin.entraTenantId,
  };
}

/**
 * Custom Auth.js v5 database adapter backed by Prisma `Admin` + `AdminSession`.
 *
 * Security invariants:
 *  - Public registration is impossible (`createUser` always throws).
 *  - Email-based automatic account linking is disabled (`getUserByEmail` returns null).
 *  - OAuth access/ID/refresh tokens are NEVER persisted (`linkAccount` is a no-op).
 *  - Sessions are stored hashed (SHA-256) in PostgreSQL and validated live.
 *  - Inactive accounts have their sessions immediately rejected and deleted.
 */
export function createEntraPrismaAdapter(): Adapter {
  return {
    async createUser() {
      throw new Error(
        "Public registration is disabled. Administrators must be pre-authorized by a Super Admin.",
      );
    },

    async getUser(id) {
      const admin = await prisma.admin.findUnique({ where: { id } });
      return admin ? toAdapterUser(admin) : null;
    },

    async getUserByEmail() {
      // Returning null prevents Auth.js from ever silently linking OAuth logins
      // by mutable email address. Identity binding is handled explicitly via
      // immutable (entraTenantId, entraOid) checks inside the `signIn` callback.
      return null;
    },

    async getUserByAccount({ provider, providerAccountId }) {
      if (provider !== "microsoft-entra-id") return null;
      const parsed = parseEntraAccountKey(providerAccountId);
      if (!parsed) return null;

      const admin = await prisma.admin.findUnique({
        where: {
          entraTenantId_entraOid: {
            entraTenantId: parsed.tid,
            entraOid: parsed.oid,
          },
        },
      });
      return admin ? toAdapterUser(admin) : null;
    },

    async updateUser(user) {
      const admin = await prisma.admin.update({
        where: { id: user.id },
        data: {
          ...(user.name ? { name: user.name } : {}),
          // Never allow adapter updates to change `role`, `isActive`, or Entra IDs.
        },
      });
      return toAdapterUser(admin);
    },

    async deleteUser() {
      throw new Error("Deleting administrators through Auth.js adapter is disabled.");
    },

    async linkAccount() {
      // Intentionally do not store Microsoft access_token, id_token, or refresh_token.
      return undefined;
    },

    async unlinkAccount() {
      return undefined;
    },

    async createSession({ sessionToken, userId, expires }) {
      const { ipAddress, userAgent } = await getRequestMetadata();
      const admin = await prisma.admin.findUnique({
        where: { id: userId },
        select: { id: true, isActive: true },
      });

      if (!admin || !admin.isActive) {
        throw new Error("Cannot create session for an inactive or unknown administrator.");
      }

      await prisma.adminSession.create({
        data: {
          sessionTokenHash: hashSessionToken(sessionToken),
          adminId: userId,
          expires,
          ipAddress,
          userAgent,
        },
      });

      return { sessionToken, userId, expires };
    },

    async getSessionAndUser(sessionToken) {
      const sessionTokenHash = hashSessionToken(sessionToken);
      const record = await prisma.adminSession.findUnique({
        where: { sessionTokenHash },
        include: { admin: true },
      });

      if (!record) return null;

      // Reject & clean up expired sessions or deactivated accounts immediately.
      if (record.expires <= new Date() || !record.admin.isActive) {
        await prisma.adminSession
          .delete({ where: { id: record.id } })
          .catch(() => {});
        return null;
      }

      const session: AdapterSession = {
        sessionToken,
        userId: record.adminId,
        expires: record.expires,
      };

      return {
        session,
        user: toAdapterUser(record.admin),
      };
    },

    async updateSession({ sessionToken, expires }) {
      const sessionTokenHash = hashSessionToken(sessionToken);
      if (!expires) return null;

      try {
        const updated = await prisma.adminSession.update({
          where: { sessionTokenHash },
          data: { expires },
        });
        return {
          sessionToken,
          userId: updated.adminId,
          expires: updated.expires,
        };
      } catch {
        return null;
      }
    },

    async deleteSession(sessionToken) {
      const sessionTokenHash = hashSessionToken(sessionToken);
      try {
        const deleted = await prisma.adminSession.delete({
          where: { sessionTokenHash },
          select: { adminId: true, expires: true },
        });
        return {
          sessionToken,
          userId: deleted.adminId,
          expires: deleted.expires,
        };
      } catch {
        // Session may already be expired, revoked, or removed.
        return null;
      }
    },
  };
}
