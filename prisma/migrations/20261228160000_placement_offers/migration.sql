-- Placement offers.
--
-- Additive only: one enum, two AuditAction values, one table.
--
-- An offer is its own record rather than a JobApplication status, because a
-- student may hold several at once, each with its own package and joining
-- date, and because an accreditation return needs the offer as evidence.
--
-- ctcAnnual is nullable on purpose. An undisclosed package is excluded from
-- statistics; stored as zero it would drag every average down.

-- CreateEnum
CREATE TYPE "OfferStatus" AS ENUM ('OFFERED', 'ACCEPTED', 'DECLINED', 'WITHDRAWN_BY_COMPANY', 'JOINED');


ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'PLACEMENT_OFFER_RECORDED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'ACCREDITATION_REPORT_GENERATED';

-- CreateTable
CREATE TABLE "placement_offers" (
    "id" TEXT NOT NULL,
    "applicationId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "ctcAnnual" DOUBLE PRECISION,
    "stipendMonthly" DOUBLE PRECISION,
    "role" TEXT,
    "location" TEXT,
    "status" "OfferStatus" NOT NULL DEFAULT 'OFFERED',
    "offeredOn" TIMESTAMP(3) NOT NULL,
    "respondByOn" TIMESTAMP(3),
    "respondedAt" TIMESTAMP(3),
    "joiningDate" TIMESTAMP(3),
    "placementYear" TEXT,
    "offerLetterId" TEXT,
    "recordedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "placement_offers_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "placement_offers_userId_status_idx" ON "placement_offers"("userId", "status");

-- CreateIndex
CREATE INDEX "placement_offers_placementYear_status_idx" ON "placement_offers"("placementYear", "status");

-- CreateIndex
CREATE INDEX "placement_offers_companyId_idx" ON "placement_offers"("companyId");

-- CreateIndex
CREATE UNIQUE INDEX "placement_offers_applicationId_key" ON "placement_offers"("applicationId");

-- AddForeignKey
ALTER TABLE "placement_offers" ADD CONSTRAINT "placement_offers_applicationId_fkey" FOREIGN KEY ("applicationId") REFERENCES "job_applications"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "placement_offers" ADD CONSTRAINT "placement_offers_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "placement_offers" ADD CONSTRAINT "placement_offers_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "placement_offers" ADD CONSTRAINT "placement_offers_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "admins"("id") ON DELETE SET NULL ON UPDATE CASCADE;
