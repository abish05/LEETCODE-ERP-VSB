-- Document storage: Drive-backed assets and their access log.
--
-- Additive only: three enums, six new AuditAction values, two tables.
--
-- No column holds file contents. Neon stores the Drive reference, the SHA-256
-- of the bytes actually stored, and the audit trail; Drive stores the bytes.
--
-- document_access_log records every preview and download, allowed or denied.
-- The denials are the entries that matter: a run of them against one document
-- is what an attempt on another student's records looks like.
--
-- The ALTER TYPE ... ADD VALUE statements run inside this migration's
-- transaction. PostgreSQL 12 and later permit that; what it forbids is *using*
-- a newly added value in the same transaction, and nothing here inserts one.

-- CreateEnum
CREATE TYPE "DocumentOwnerType" AS ENUM ('STUDENT', 'STAFF', 'INSTITUTION');

-- CreateEnum
CREATE TYPE "DocumentUploadStatus" AS ENUM ('PENDING', 'VALIDATING', 'PROCESSING', 'UPLOADING', 'STORED', 'FAILED');

-- CreateEnum
CREATE TYPE "DocumentVerificationStatus" AS ENUM ('UNVERIFIED', 'VERIFIED', 'REJECTED');


ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'DOCUMENT_UPLOADED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'DOCUMENT_UPLOAD_FAILED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'DOCUMENT_DOWNLOADED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'DOCUMENT_VERIFIED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'DOCUMENT_REJECTED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'DOCUMENT_RECONCILED';

-- CreateTable
CREATE TABLE "document_assets" (
    "id" TEXT NOT NULL,
    "ownerType" "DocumentOwnerType" NOT NULL,
    "ownerId" TEXT,
    "department" TEXT,
    "documentType" TEXT NOT NULL,
    "originalFileName" TEXT NOT NULL,
    "storedFileName" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "originalFileSize" INTEGER NOT NULL,
    "finalFileSize" INTEGER NOT NULL,
    "driveFileId" TEXT,
    "driveFolderId" TEXT,
    "uploadStatus" "DocumentUploadStatus" NOT NULL DEFAULT 'PENDING',
    "verificationStatus" "DocumentVerificationStatus" NOT NULL DEFAULT 'UNVERIFIED',
    "checksum" TEXT NOT NULL,
    "compressionOutcome" TEXT,
    "compressionRatio" DOUBLE PRECISION,
    "isSensitive" BOOLEAN NOT NULL DEFAULT false,
    "uploadedById" TEXT,
    "uploadedByUserId" TEXT,
    "uploadedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "verifiedById" TEXT,
    "verifiedAt" TIMESTAMP(3),
    "rejectionReason" TEXT,
    "academicYear" TEXT,
    "metadata" JSONB,
    "failureReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "document_assets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "document_access_log" (
    "id" TEXT NOT NULL,
    "documentId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "allowed" BOOLEAN NOT NULL,
    "actorId" TEXT,
    "actorKind" TEXT NOT NULL,
    "reason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "document_access_log_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "document_assets_driveFileId_key" ON "document_assets"("driveFileId");

-- CreateIndex
CREATE INDEX "document_assets_ownerType_ownerId_idx" ON "document_assets"("ownerType", "ownerId");

-- CreateIndex
CREATE INDEX "document_assets_documentType_academicYear_idx" ON "document_assets"("documentType", "academicYear");

-- CreateIndex
CREATE INDEX "document_assets_uploadStatus_idx" ON "document_assets"("uploadStatus");

-- CreateIndex
CREATE INDEX "document_assets_department_documentType_idx" ON "document_assets"("department", "documentType");

-- CreateIndex
CREATE INDEX "document_access_log_documentId_createdAt_idx" ON "document_access_log"("documentId", "createdAt");

-- CreateIndex
CREATE INDEX "document_access_log_allowed_createdAt_idx" ON "document_access_log"("allowed", "createdAt");

-- AddForeignKey
ALTER TABLE "document_assets" ADD CONSTRAINT "document_assets_uploadedById_fkey" FOREIGN KEY ("uploadedById") REFERENCES "admins"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document_assets" ADD CONSTRAINT "document_assets_verifiedById_fkey" FOREIGN KEY ("verifiedById") REFERENCES "admins"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document_access_log" ADD CONSTRAINT "document_access_log_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "document_assets"("id") ON DELETE CASCADE ON UPDATE CASCADE;
