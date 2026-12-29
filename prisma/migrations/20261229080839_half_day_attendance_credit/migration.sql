-- eSSL "HP" is a half-day present. Mapping it to PRESENT credited a full day,
-- which inflated percentages and could clear a student from a shortage list.
--
-- Both statements are additive. The new enum value is unused until an admin
-- remaps a source code to it, and the new column carries a default so every
-- existing policy row keeps working unchanged.

-- AlterEnum
ALTER TYPE "NormalizedAttendanceStatus" ADD VALUE 'HALF_DAY';

-- AlterTable
ALTER TABLE "attendance_policies" ADD COLUMN "halfDayCredit" DOUBLE PRECISION NOT NULL DEFAULT 0.5;
