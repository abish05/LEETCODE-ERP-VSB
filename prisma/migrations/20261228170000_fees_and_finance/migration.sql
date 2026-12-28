-- Fees, payments and scholarships.
--
-- Additive only: three enums, four AuditAction values, five tables.
--
-- This system RECORDS payments; it does not take them. No gateway credential
-- exists anywhere in it and nothing here can move money. A payment is never
-- deleted either: reversal sets reversedAt and writes a contra entry, so a
-- collection report built from payment rows balances on its own.
--
-- amountDue, concession and payments are stored separately rather than as a
-- running balance, so any figure can be explained by the rows behind it.

-- CreateEnum
CREATE TYPE "FeeCategory" AS ENUM ('TUITION', 'HOSTEL', 'TRANSPORT', 'EXAMINATION', 'LIBRARY', 'CAUTION_DEPOSIT', 'MISCELLANEOUS');

-- CreateEnum
CREATE TYPE "PaymentMode" AS ENUM ('CASH', 'CHEQUE', 'DD', 'NEFT', 'UPI', 'CARD', 'ONLINE_GATEWAY', 'ADJUSTMENT');

-- CreateEnum
CREATE TYPE "FeeAccountStatus" AS ENUM ('OPEN', 'SETTLED', 'WAIVED', 'WRITTEN_OFF');


ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'FEE_PAYMENT_RECORDED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'FEE_PAYMENT_REVERSED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'FEE_STRUCTURE_PUBLISHED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'SCHOLARSHIP_AWARDED';

-- CreateTable
CREATE TABLE "fee_structures" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "academicYear" TEXT NOT NULL,
    "department" TEXT,
    "yearOfStudy" TEXT,
    "category" "FeeCategory" NOT NULL,
    "amount" DOUBLE PRECISION NOT NULL,
    "dueDate" TIMESTAMP(3),
    "lateFeePerDay" DOUBLE PRECISION,
    "lateFeeCap" DOUBLE PRECISION,
    "version" INTEGER NOT NULL DEFAULT 1,
    "status" "PolicyStatus" NOT NULL DEFAULT 'DRAFT',
    "effectiveFrom" TIMESTAMP(3) NOT NULL,
    "effectiveTo" TIMESTAMP(3),
    "approvedById" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "fee_structures_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fee_accounts" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "structureId" TEXT NOT NULL,
    "amountDue" DOUBLE PRECISION NOT NULL,
    "concession" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "lateFee" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "status" "FeeAccountStatus" NOT NULL DEFAULT 'OPEN',
    "dueDate" TIMESTAMP(3),
    "settledAt" TIMESTAMP(3),
    "remarks" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "fee_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fee_payments" (
    "id" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "amount" DOUBLE PRECISION NOT NULL,
    "mode" "PaymentMode" NOT NULL,
    "paidOn" TIMESTAMP(3) NOT NULL,
    "instrumentRef" TEXT,
    "receiptNo" TEXT NOT NULL,
    "bankName" TEXT,
    "reversedAt" TIMESTAMP(3),
    "reversalReason" TEXT,
    "reversesId" TEXT,
    "recordedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fee_payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "scholarships" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "academicYear" TEXT NOT NULL,
    "amount" DOUBLE PRECISION,
    "percentage" DOUBLE PRECISION,
    "category" "FeeCategory",
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "scholarships_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "scholarship_awards" (
    "id" TEXT NOT NULL,
    "scholarshipId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "academicYear" TEXT NOT NULL,
    "awardedAmount" DOUBLE PRECISION NOT NULL,
    "sanctionedOn" TIMESTAMP(3),
    "disbursedOn" TIMESTAMP(3),
    "remarks" TEXT,
    "awardedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "scholarship_awards_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "fee_structures_status_effectiveFrom_idx" ON "fee_structures"("status", "effectiveFrom");

-- CreateIndex
CREATE UNIQUE INDEX "fee_structures_academicYear_department_yearOfStudy_category_key" ON "fee_structures"("academicYear", "department", "yearOfStudy", "category", "version");

-- CreateIndex
CREATE INDEX "fee_accounts_status_dueDate_idx" ON "fee_accounts"("status", "dueDate");

-- CreateIndex
CREATE INDEX "fee_accounts_userId_status_idx" ON "fee_accounts"("userId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "fee_accounts_userId_structureId_key" ON "fee_accounts"("userId", "structureId");

-- CreateIndex
CREATE UNIQUE INDEX "fee_payments_receiptNo_key" ON "fee_payments"("receiptNo");

-- CreateIndex
CREATE UNIQUE INDEX "fee_payments_reversesId_key" ON "fee_payments"("reversesId");

-- CreateIndex
CREATE INDEX "fee_payments_accountId_paidOn_idx" ON "fee_payments"("accountId", "paidOn");

-- CreateIndex
CREATE INDEX "fee_payments_paidOn_idx" ON "fee_payments"("paidOn");

-- CreateIndex
CREATE INDEX "scholarships_academicYear_idx" ON "scholarships"("academicYear");

-- CreateIndex
CREATE INDEX "scholarship_awards_userId_academicYear_idx" ON "scholarship_awards"("userId", "academicYear");

-- CreateIndex
CREATE UNIQUE INDEX "scholarship_awards_scholarshipId_userId_academicYear_key" ON "scholarship_awards"("scholarshipId", "userId", "academicYear");

-- AddForeignKey
ALTER TABLE "fee_accounts" ADD CONSTRAINT "fee_accounts_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fee_accounts" ADD CONSTRAINT "fee_accounts_structureId_fkey" FOREIGN KEY ("structureId") REFERENCES "fee_structures"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fee_payments" ADD CONSTRAINT "fee_payments_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "fee_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fee_payments" ADD CONSTRAINT "fee_payments_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "admins"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "scholarship_awards" ADD CONSTRAINT "scholarship_awards_scholarshipId_fkey" FOREIGN KEY ("scholarshipId") REFERENCES "scholarships"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "scholarship_awards" ADD CONSTRAINT "scholarship_awards_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
