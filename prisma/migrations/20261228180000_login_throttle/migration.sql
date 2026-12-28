-- Sign-in throttling columns on the existing login_attempts table.
--
-- Additive only. Every new column is nullable or defaulted, so existing rows
-- and the student-activation throttle that already writes this table keep
-- working untouched.
--
-- succeeded defaults to false because every row written so far has recorded a
-- failure: the activation route creates a row on failure and clears them on
-- success.
--
-- This is not password protection. There is no password in this application —
-- both portals authenticate through Microsoft Entra ID, which owns credential
-- verification, lockout and MFA. The counter limits the cost of repeated
-- rejected sign-in callbacks and blunts account enumeration.
--
-- It lives in the database rather than in memory because each Vercel
-- serverless instance has its own memory, so an in-memory counter would limit
-- per instance rather than per application.

-- AlterTable
ALTER TABLE "login_attempts" ADD COLUMN     "ipAddress" TEXT,
ADD COLUMN     "portal" TEXT,
ADD COLUMN     "succeeded" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "userAgent" TEXT;

-- CreateIndex
CREATE INDEX "login_attempts_key_portal_createdAt_idx" ON "login_attempts"("key", "portal", "createdAt");
