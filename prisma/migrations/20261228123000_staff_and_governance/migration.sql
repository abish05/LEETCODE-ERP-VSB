-- Staff master record and academic governance.
--
-- Additive only: two enums and three tables.
--
-- AttendancePolicy exists so that an attendance threshold is an approved
-- institutional decision with an effective date and an approver, rather than a
-- constant in application code. Until a policy row is approved, every report is
-- served marked provisional.

-- CreateEnum
CREATE TYPE "StaffCategory" AS ENUM ('TEACHING', 'NON_TEACHING', 'ADMINISTRATIVE', 'TECHNICAL', 'SUPPORT');

-- CreateEnum
CREATE TYPE "PolicyStatus" AS ENUM ('DRAFT', 'ACTIVE', 'SUPERSEDED', 'ARCHIVED');

-- CreateTable
CREATE TABLE "staff_profiles" (
    "id" TEXT NOT NULL,
    "employeeCode" TEXT NOT NULL,
    "fullName" TEXT NOT NULL,
    "department" TEXT NOT NULL,
    "category" "StaffCategory" NOT NULL DEFAULT 'TEACHING',
    "designation" TEXT,
    "qualification" TEXT,
    "specialization" TEXT,
    "email" TEXT,
    "phone" TEXT,
    "dateOfJoining" TIMESTAMP(3),
    "dateOfLeaving" TIMESTAMP(3),
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "adminId" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "staff_profiles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "academic_regulations" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "fromYear" INTEGER NOT NULL,
    "toYear" INTEGER,
    "status" "PolicyStatus" NOT NULL DEFAULT 'DRAFT',
    "gradeBands" JSONB,
    "minCredits" INTEGER,
    "approvedById" TEXT,
    "approvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "academic_regulations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "attendance_policies" (
    "id" TEXT NOT NULL,
    "regulationId" TEXT,
    "name" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "status" "PolicyStatus" NOT NULL DEFAULT 'DRAFT',
    "department" TEXT,
    "year" TEXT,
    "minimumPercent" DOUBLE PRECISION NOT NULL DEFAULT 75,
    "presentStatuses" TEXT[],
    "countableStatuses" TEXT[],
    "approvedOdCountsPresent" BOOLEAN NOT NULL DEFAULT true,
    "medicalLeaveCountsPresent" BOOLEAN NOT NULL DEFAULT false,
    "excludeHolidays" BOOLEAN NOT NULL DEFAULT true,
    "excludeCancelledSessions" BOOLEAN NOT NULL DEFAULT true,
    "rounding" TEXT NOT NULL DEFAULT 'NONE',
    "effectiveFrom" TIMESTAMP(3) NOT NULL,
    "effectiveTo" TIMESTAMP(3),
    "approvedById" TEXT,
    "approvedAt" TIMESTAMP(3),
    "supersededById" TEXT,
    "notes" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "attendance_policies_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "staff_profiles_employeeCode_key" ON "staff_profiles"("employeeCode");

-- CreateIndex
CREATE UNIQUE INDEX "staff_profiles_adminId_key" ON "staff_profiles"("adminId");

-- CreateIndex
CREATE INDEX "staff_profiles_department_isActive_idx" ON "staff_profiles"("department", "isActive");

-- CreateIndex
CREATE INDEX "staff_profiles_category_isActive_idx" ON "staff_profiles"("category", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "academic_regulations_code_key" ON "academic_regulations"("code");

-- CreateIndex
CREATE INDEX "academic_regulations_status_fromYear_idx" ON "academic_regulations"("status", "fromYear");

-- CreateIndex
CREATE INDEX "attendance_policies_status_effectiveFrom_idx" ON "attendance_policies"("status", "effectiveFrom");

-- CreateIndex
CREATE INDEX "attendance_policies_department_year_status_idx" ON "attendance_policies"("department", "year", "status");

-- AddForeignKey
ALTER TABLE "staff_profiles" ADD CONSTRAINT "staff_profiles_adminId_fkey" FOREIGN KEY ("adminId") REFERENCES "admins"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "staff_profiles" ADD CONSTRAINT "staff_profiles_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "admins"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "academic_regulations" ADD CONSTRAINT "academic_regulations_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "admins"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_policies" ADD CONSTRAINT "attendance_policies_regulationId_fkey" FOREIGN KEY ("regulationId") REFERENCES "academic_regulations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_policies" ADD CONSTRAINT "attendance_policies_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "admins"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_policies" ADD CONSTRAINT "attendance_policies_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "admins"("id") ON DELETE SET NULL ON UPDATE CASCADE;
