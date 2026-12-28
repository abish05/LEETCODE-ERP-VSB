-- Conducted academic sessions, subject attendance and examinations.
--
-- Additive only: four enums and six tables.
--
-- AcademicSession records what was actually conducted, as distinct from
-- TimetableEntry which records what was planned. Subject attendance derives
-- from these sessions and never from campus entry/exit punches: a student
-- inside the gate is not thereby present in a lecture.
--
-- ExamMark keeps marksObtained nullable and isAbsent separate, so an absence
-- is never stored as a score of zero.

-- CreateEnum
CREATE TYPE "SessionStatus" AS ENUM ('SCHEDULED', 'HELD', 'CANCELLED', 'SUBSTITUTED', 'RESCHEDULED');

-- CreateEnum
CREATE TYPE "SubjectAttendanceStatus" AS ENUM ('PRESENT', 'ABSENT', 'ON_DUTY', 'MEDICAL_LEAVE', 'EXCUSED');

-- CreateEnum
CREATE TYPE "ExamKind" AS ENUM ('INTERNAL_1', 'INTERNAL_2', 'INTERNAL_3', 'MODEL', 'ASSIGNMENT', 'SEMINAR', 'LAB');

-- CreateEnum
CREATE TYPE "MarkStatus" AS ENUM ('DRAFT', 'SUBMITTED', 'VERIFIED', 'PUBLISHED', 'REJECTED');

-- CreateTable
CREATE TABLE "academic_sessions" (
    "id" TEXT NOT NULL,
    "classSubjectId" TEXT NOT NULL,
    "timetableEntryId" TEXT,
    "sessionDate" DATE NOT NULL,
    "periodNumber" INTEGER NOT NULL,
    "status" "SessionStatus" NOT NULL DEFAULT 'SCHEDULED',
    "topic" TEXT,
    "conductedById" TEXT,
    "substituteForId" TEXT,
    "statusReason" TEXT,
    "isLocked" BOOLEAN NOT NULL DEFAULT false,
    "lockedAt" TIMESTAMP(3),
    "lockedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "academic_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subject_attendance" (
    "id" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "status" "SubjectAttendanceStatus" NOT NULL DEFAULT 'ABSENT',
    "odRequestId" TEXT,
    "remarks" TEXT,
    "markedById" TEXT,
    "markedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "subject_attendance_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "internal_exams" (
    "id" TEXT NOT NULL,
    "classSubjectId" TEXT NOT NULL,
    "kind" "ExamKind" NOT NULL,
    "title" TEXT NOT NULL,
    "maxMarks" DOUBLE PRECISION NOT NULL,
    "weightage" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "examDate" DATE,
    "status" "MarkStatus" NOT NULL DEFAULT 'DRAFT',
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "internal_exams_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "exam_marks" (
    "id" TEXT NOT NULL,
    "examId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "marksObtained" DOUBLE PRECISION,
    "isAbsent" BOOLEAN NOT NULL DEFAULT false,
    "status" "MarkStatus" NOT NULL DEFAULT 'DRAFT',
    "enteredById" TEXT,
    "enteredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "verifiedById" TEXT,
    "verifiedAt" TIMESTAMP(3),
    "rejectionReason" TEXT,

    CONSTRAINT "exam_marks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "semester_results" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "termId" TEXT NOT NULL,
    "totalCredits" DOUBLE PRECISION,
    "creditsEarned" DOUBLE PRECISION,
    "gpa" DOUBLE PRECISION,
    "cgpa" DOUBLE PRECISION,
    "status" "MarkStatus" NOT NULL DEFAULT 'DRAFT',
    "publishedAt" TIMESTAMP(3),
    "publishedById" TEXT,

    CONSTRAINT "semester_results_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "arrear_records" (
    "id" TEXT NOT NULL,
    "resultId" TEXT NOT NULL,
    "subjectId" TEXT NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 1,
    "isCleared" BOOLEAN NOT NULL DEFAULT false,
    "clearedAt" TIMESTAMP(3),

    CONSTRAINT "arrear_records_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "academic_sessions_sessionDate_status_idx" ON "academic_sessions"("sessionDate", "status");

-- CreateIndex
CREATE INDEX "academic_sessions_classSubjectId_status_idx" ON "academic_sessions"("classSubjectId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "academic_sessions_classSubjectId_sessionDate_periodNumber_key" ON "academic_sessions"("classSubjectId", "sessionDate", "periodNumber");

-- CreateIndex
CREATE INDEX "subject_attendance_userId_status_idx" ON "subject_attendance"("userId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "subject_attendance_sessionId_userId_key" ON "subject_attendance"("sessionId", "userId");

-- CreateIndex
CREATE INDEX "internal_exams_status_examDate_idx" ON "internal_exams"("status", "examDate");

-- CreateIndex
CREATE UNIQUE INDEX "internal_exams_classSubjectId_kind_title_key" ON "internal_exams"("classSubjectId", "kind", "title");

-- CreateIndex
CREATE INDEX "exam_marks_userId_status_idx" ON "exam_marks"("userId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "exam_marks_examId_userId_key" ON "exam_marks"("examId", "userId");

-- CreateIndex
CREATE INDEX "semester_results_termId_status_idx" ON "semester_results"("termId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "semester_results_userId_termId_key" ON "semester_results"("userId", "termId");

-- CreateIndex
CREATE INDEX "arrear_records_isCleared_idx" ON "arrear_records"("isCleared");

-- CreateIndex
CREATE UNIQUE INDEX "arrear_records_resultId_subjectId_key" ON "arrear_records"("resultId", "subjectId");

-- AddForeignKey
ALTER TABLE "academic_sessions" ADD CONSTRAINT "academic_sessions_classSubjectId_fkey" FOREIGN KEY ("classSubjectId") REFERENCES "class_subjects"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "academic_sessions" ADD CONSTRAINT "academic_sessions_timetableEntryId_fkey" FOREIGN KEY ("timetableEntryId") REFERENCES "timetable_entries"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "academic_sessions" ADD CONSTRAINT "academic_sessions_conductedById_fkey" FOREIGN KEY ("conductedById") REFERENCES "admins"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subject_attendance" ADD CONSTRAINT "subject_attendance_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "academic_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subject_attendance" ADD CONSTRAINT "subject_attendance_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subject_attendance" ADD CONSTRAINT "subject_attendance_odRequestId_fkey" FOREIGN KEY ("odRequestId") REFERENCES "od_requests"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subject_attendance" ADD CONSTRAINT "subject_attendance_markedById_fkey" FOREIGN KEY ("markedById") REFERENCES "admins"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "internal_exams" ADD CONSTRAINT "internal_exams_classSubjectId_fkey" FOREIGN KEY ("classSubjectId") REFERENCES "class_subjects"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "internal_exams" ADD CONSTRAINT "internal_exams_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "admins"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "exam_marks" ADD CONSTRAINT "exam_marks_examId_fkey" FOREIGN KEY ("examId") REFERENCES "internal_exams"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "exam_marks" ADD CONSTRAINT "exam_marks_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "exam_marks" ADD CONSTRAINT "exam_marks_enteredById_fkey" FOREIGN KEY ("enteredById") REFERENCES "admins"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "exam_marks" ADD CONSTRAINT "exam_marks_verifiedById_fkey" FOREIGN KEY ("verifiedById") REFERENCES "admins"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "semester_results" ADD CONSTRAINT "semester_results_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "semester_results" ADD CONSTRAINT "semester_results_termId_fkey" FOREIGN KEY ("termId") REFERENCES "academic_terms"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "semester_results" ADD CONSTRAINT "semester_results_publishedById_fkey" FOREIGN KEY ("publishedById") REFERENCES "admins"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "arrear_records" ADD CONSTRAINT "arrear_records_resultId_fkey" FOREIGN KEY ("resultId") REFERENCES "semester_results"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "arrear_records" ADD CONSTRAINT "arrear_records_subjectId_fkey" FOREIGN KEY ("subjectId") REFERENCES "subjects"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
