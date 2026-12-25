/**
 * Secure one-time initial SUPER_ADMIN bootstrap script.
 *
 * Requires explicit environment variables — NEVER grants SUPER_ADMIN
 * automatically during login.
 *
 * Usage:
 *   SUPER_ADMIN_EMAIL="you@org.edu" \
 *   SUPER_ADMIN_NAME="Your Name" \
 *   SUPER_ADMIN_TENANT_ID="<directory-tenant-guid>" \
 *   SUPER_ADMIN_ENTRA_OID="<user-object-guid>" \   # optional; binds on first login if omitted
 *   npm run bootstrap:admin
 */
import "dotenv/config";
import { PrismaClient } from "@prisma/client";

import { isValidGuid, normalizeGuid } from "../lib/entra-config";

const prisma = new PrismaClient();

async function main() {
  const email = (process.env.SUPER_ADMIN_EMAIL ?? "").trim().toLowerCase();
  const name = (process.env.SUPER_ADMIN_NAME ?? "Super Administrator").trim();
  const rawTenantId = (process.env.SUPER_ADMIN_TENANT_ID ?? "").trim();
  const rawOid = (process.env.SUPER_ADMIN_ENTRA_OID ?? "").trim();

  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error("SUPER_ADMIN_EMAIL must be set to a valid email address.");
  }

  if (!rawTenantId || !isValidGuid(rawTenantId)) {
    throw new Error(
      "SUPER_ADMIN_TENANT_ID must be set to your Microsoft Entra Directory (tenant) GUID.",
    );
  }

  const entraTenantId = normalizeGuid(rawTenantId);

  let entraOid: string | null = null;
  if (rawOid) {
    if (!isValidGuid(rawOid)) {
      throw new Error(
        "SUPER_ADMIN_ENTRA_OID must be a valid Microsoft Entra Object ID GUID.",
      );
    }
    entraOid = normalizeGuid(rawOid);
  }

  const existing = await prisma.admin.findUnique({ where: { email } });

  if (existing?.entraOid && entraOid && existing.entraOid !== entraOid) {
    throw new Error(
      `Refusing to overwrite existing Entra OID (${existing.entraOid}) for ${email}.`,
    );
  }

  const admin = await prisma.admin.upsert({
    where: { email },
    create: {
      email,
      name: name || "Super Administrator",
      role: "SUPER_ADMIN",
      isActive: true,
      entraTenantId,
      entraOid,
    },
    update: {
      name: name || existing?.name || "Super Administrator",
      role: "SUPER_ADMIN",
      isActive: true,
      entraTenantId,
      ...(entraOid ? { entraOid } : {}),
    },
    select: {
      id: true,
      email: true,
      name: true,
      role: true,
      isActive: true,
      entraTenantId: true,
      entraOid: true,
    },
  });

  await prisma.auditLog.create({
    data: {
      action: existing ? "ADMIN_ROLE_CHANGED" : "ADMIN_CREATED",
      actorEmail: "system:bootstrap-script",
      targetAdminId: admin.id,
      targetEmail: admin.email,
      metadata: {
        source: "scripts/bootstrap-super-admin.ts",
        previousRole: existing?.role ?? null,
        newRole: "SUPER_ADMIN",
        entraTenantId: admin.entraTenantId,
        hasEntraOid: Boolean(admin.entraOid),
      },
    },
  });

  console.log("✓ SUPER_ADMIN bootstrapped:");
  console.log(`  Email:     ${admin.email}`);
  console.log(`  Name:      ${admin.name}`);
  console.log(`  Role:      ${admin.role}`);
  console.log(`  Active:    ${admin.isActive}`);
  console.log(`  Tenant ID: ${admin.entraTenantId}`);
  console.log(
    `  Object ID: ${admin.entraOid ?? "(not set — will bind atomically on first Entra ID sign-in)"}`,
  );
}

main()
  .catch((error) => {
    console.error(
      "\n✗ Bootstrap failed:",
      error instanceof Error ? error.message : error,
    );
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
