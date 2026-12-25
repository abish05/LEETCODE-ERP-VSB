/**
 * Seeds default application settings.
 *
 * Safe to run repeatedly — never overwrites customised settings and never
 * creates password-based administrator accounts. To bootstrap your initial
 * Microsoft Entra ID SUPER_ADMIN, run:
 *
 *   npm run bootstrap:admin
 */
import "dotenv/config";
import { PrismaClient } from "@prisma/client";

import { DEFAULT_SETTINGS } from "../lib/constants";

const prisma = new PrismaClient();

async function main() {
  for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
    await prisma.setting.upsert({
      where: { key },
      create: { key, value },
      update: {},
    });
  }
  console.log(`✓ ${Object.keys(DEFAULT_SETTINGS).length} default settings ready`);

  const superAdmins = await prisma.admin.count({
    where: { role: "SUPER_ADMIN", isActive: true },
  });
  console.log(`ℹ Active SUPER_ADMIN account(s): ${superAdmins}`);
  if (superAdmins === 0) {
    console.log(
      "  Next: set SUPER_ADMIN_EMAIL and SUPER_ADMIN_TENANT_ID, then run `npm run bootstrap:admin`.",
    );
  }

  const users = await prisma.user.count();
  console.log(`\nDatabase currently tracks ${users} user(s).`);
}

main()
  .catch((error) => {
    console.error("\n✗ Seed failed:", error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
