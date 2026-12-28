-- Centralized attendance ingestion, publication and device registry.
-- Purely additive: new enums, new tables, new nullable columns only.
-- Pre-existing array-default drift on opportunity_eligibility/student_projects
-- is deliberately excluded so it can be handled as its own change.

-- CreateEnum
CREATE TYPE "AttendanceSyncStatus" AS ENUM ('PENDING', 'CLAIMED', 'FETCHING', 'VALIDATING', 'PUBLISHING', 'SUCCESS', 'PARTIAL', 'FAILED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "AttendanceSyncType" AS ENUM ('TODAY', 'YESTERDAY', 'CUSTOM', 'MONTHLY', 'HISTORICAL', 'INCREMENTAL');

-- CreateEnum
CREATE TYPE "NormalizedAttendanceStatus" AS ENUM ('PRESENT', 'ABSENT', 'LEAVE', 'HOLIDAY', 'WEEKLY_OFF', 'ON_DUTY', 'UNMAPPED');

-- CreateTable
CREATE TABLE "attendance_sync_jobs" (
    "id" TEXT NOT NULL,
    "status" "AttendanceSyncStatus" NOT NULL DEFAULT 'PENDING',
    "syncType" "AttendanceSyncType" NOT NULL,
    "sourceKey" TEXT NOT NULL DEFAULT 'ETIMETRACKLITE',
    "dateFrom" DATE NOT NULL,
    "dateTo" DATE NOT NULL,
    "requestedById" TEXT,
    "requestedByEmail" TEXT,
    "claimToken" TEXT,
    "claimedAt" TIMESTAMP(3),
    "lastHeartbeat" TIMESTAMP(3),
    "agentHostname" TEXT,
    "totalFetched" INTEGER NOT NULL DEFAULT 0,
    "totalProcessed" INTEGER NOT NULL DEFAULT 0,
    "totalPublished" INTEGER NOT NULL DEFAULT 0,
    "duplicatesSkipped" INTEGER NOT NULL DEFAULT 0,
    "unmappedRecords" INTEGER NOT NULL DEFAULT 0,
    "failedRecords" INTEGER NOT NULL DEFAULT 0,
    "deviceErrors" INTEGER NOT NULL DEFAULT 0,
    "expectedBatches" INTEGER NOT NULL DEFAULT 0,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),
    "durationMs" INTEGER NOT NULL DEFAULT 0,
    "errorSummary" TEXT,
    "message" TEXT,

    CONSTRAINT "attendance_sync_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "attendance_batches" (
    "id" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "sequence" INTEGER NOT NULL,
    "rowCount" INTEGER NOT NULL DEFAULT 0,
    "checksum" TEXT,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "attendance_batches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "attendance_staging_rows" (
    "id" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "sourceEmployeeCode" TEXT NOT NULL,
    "sourceName" TEXT,
    "sourceDepartment" TEXT,
    "attendanceDate" DATE NOT NULL,
    "originalStatus" TEXT NOT NULL,
    "firstPunch" TEXT,
    "lastPunch" TEXT,
    "deviceId" TEXT,
    "workedHours" TEXT,
    "sourceRowHash" TEXT NOT NULL,
    "userId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "attendance_staging_rows_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "attendance_daily" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "originalStatus" TEXT NOT NULL,
    "normalizedStatus" "NormalizedAttendanceStatus" NOT NULL,
    "firstPunch" TEXT,
    "lastPunch" TEXT,
    "deviceId" TEXT,
    "odRequestId" TEXT,
    "department" TEXT NOT NULL,
    "publishedByJobId" TEXT,
    "publishedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "attendance_daily_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "attendance_status_mappings" (
    "id" TEXT NOT NULL,
    "sourceCode" TEXT NOT NULL,
    "normalizedStatus" "NormalizedAttendanceStatus" NOT NULL DEFAULT 'UNMAPPED',
    "isUnmapped" BOOLEAN NOT NULL DEFAULT true,
    "countsAsPresent" BOOLEAN NOT NULL DEFAULT false,
    "countsTowardTotal" BOOLEAN NOT NULL DEFAULT false,
    "label" TEXT,
    "notes" TEXT,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "attendance_status_mappings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "attendance_monthly_source" (
    "id" TEXT NOT NULL,
    "sourceEmployeeCode" TEXT NOT NULL,
    "sourceName" TEXT,
    "sourceDepartment" TEXT,
    "year" INTEGER NOT NULL,
    "month" INTEGER NOT NULL,
    "statusTotals" JSONB NOT NULL,
    "reportFrom" DATE,
    "reportTo" DATE,
    "importedByJobId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "attendance_monthly_source_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "attendance_devices" (
    "id" TEXT NOT NULL,
    "deviceId" TEXT NOT NULL,
    "label" TEXT,
    "location" TEXT,
    "model" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "firstSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastRowCount" INTEGER NOT NULL DEFAULT 0,
    "totalRows" INTEGER NOT NULL DEFAULT 0,
    "notes" TEXT,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "attendance_devices_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "attendance_sync_jobs_status_startedAt_idx" ON "attendance_sync_jobs"("status", "startedAt");

-- CreateIndex
CREATE INDEX "attendance_sync_jobs_sourceKey_dateFrom_dateTo_idx" ON "attendance_sync_jobs"("sourceKey", "dateFrom", "dateTo");

-- CreateIndex
CREATE INDEX "attendance_sync_jobs_claimedAt_idx" ON "attendance_sync_jobs"("claimedAt");

-- CreateIndex
CREATE INDEX "attendance_batches_jobId_idx" ON "attendance_batches"("jobId");

-- CreateIndex
CREATE UNIQUE INDEX "attendance_batches_jobId_sequence_key" ON "attendance_batches"("jobId", "sequence");

-- CreateIndex
CREATE INDEX "attendance_staging_rows_jobId_attendanceDate_idx" ON "attendance_staging_rows"("jobId", "attendanceDate");

-- CreateIndex
CREATE INDEX "attendance_staging_rows_sourceEmployeeCode_idx" ON "attendance_staging_rows"("sourceEmployeeCode");

-- CreateIndex
CREATE UNIQUE INDEX "attendance_staging_rows_jobId_sourceRowHash_key" ON "attendance_staging_rows"("jobId", "sourceRowHash");

-- CreateIndex
CREATE INDEX "attendance_daily_date_normalizedStatus_idx" ON "attendance_daily"("date", "normalizedStatus");

-- CreateIndex
CREATE INDEX "attendance_daily_department_date_idx" ON "attendance_daily"("department", "date");

-- CreateIndex
CREATE UNIQUE INDEX "attendance_daily_userId_date_key" ON "attendance_daily"("userId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "attendance_status_mappings_sourceCode_key" ON "attendance_status_mappings"("sourceCode");

-- CreateIndex
CREATE INDEX "attendance_monthly_source_year_month_idx" ON "attendance_monthly_source"("year", "month");

-- CreateIndex
CREATE UNIQUE INDEX "attendance_monthly_source_sourceEmployeeCode_year_month_key" ON "attendance_monthly_source"("sourceEmployeeCode", "year", "month");

-- CreateIndex
CREATE UNIQUE INDEX "attendance_devices_deviceId_key" ON "attendance_devices"("deviceId");

-- CreateIndex
CREATE INDEX "attendance_devices_isActive_lastSeenAt_idx" ON "attendance_devices"("isActive", "lastSeenAt");

-- AddForeignKey
ALTER TABLE "attendance_sync_jobs" ADD CONSTRAINT "attendance_sync_jobs_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "admins"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_batches" ADD CONSTRAINT "attendance_batches_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "attendance_sync_jobs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_staging_rows" ADD CONSTRAINT "attendance_staging_rows_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "attendance_sync_jobs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_staging_rows" ADD CONSTRAINT "attendance_staging_rows_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_daily" ADD CONSTRAINT "attendance_daily_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_daily" ADD CONSTRAINT "attendance_daily_odRequestId_fkey" FOREIGN KEY ("odRequestId") REFERENCES "od_requests"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_status_mappings" ADD CONSTRAINT "attendance_status_mappings_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "admins"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_devices" ADD CONSTRAINT "attendance_devices_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "admins"("id") ON DELETE SET NULL ON UPDATE CASCADE;

