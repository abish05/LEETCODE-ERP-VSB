-- Unified Student Portal additive migration:
-- M365 Directory Sync, Coding Goals & Challenges, Academic Information,
-- Placement & Career, Certificates & Achievements, Campus Events & Announcements.
-- Strictly additive & idempotent. Zero destructive changes; excludes daily_snapshots.

ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'DIRECTORY_SYNC_COMPLETED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'DIRECTORY_MATCH_APPROVED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'CERTIFICATE_VERIFIED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'PLACEMENT_OPPORTUNITY_PUBLISHED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'ANNOUNCEMENT_PUBLISHED';

-- Extend notifications additively
ALTER TABLE "notifications"
  ADD COLUMN IF NOT EXISTS "dedupeKey" TEXT,
  ADD COLUMN IF NOT EXISTS "expiresAt" TIMESTAMP(3);
CREATE UNIQUE INDEX IF NOT EXISTS "notifications_dedupeKey_key" ON "notifications"("dedupeKey");

-- Extend student_accounts additively
ALTER TABLE "student_accounts"
  ADD COLUMN IF NOT EXISTS "entraUpn" TEXT,
  ADD COLUMN IF NOT EXISTS "accountEnabled" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "lastDirectorySyncAt" TIMESTAMP(3);

-- Directory Sync
CREATE TABLE IF NOT EXISTS "directory_sync_runs" (
  "id" TEXT NOT NULL,
  "mode" TEXT NOT NULL DEFAULT 'MANUAL',
  "status" "SyncStatus" NOT NULL DEFAULT 'RUNNING',
  "deltaTokenEncrypted" TEXT,
  "usersFetched" INTEGER NOT NULL DEFAULT 0,
  "matchedCount" INTEGER NOT NULL DEFAULT 0,
  "unmatchedCount" INTEGER NOT NULL DEFAULT 0,
  "disabledCount" INTEGER NOT NULL DEFAULT 0,
  "errorMessage" TEXT,
  "triggeredById" TEXT,
  "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "finishedAt" TIMESTAMP(3),
  CONSTRAINT "directory_sync_runs_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "directory_sync_runs_triggeredById_fkey" FOREIGN KEY ("triggeredById") REFERENCES "admins"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "directory_sync_runs_startedAt_idx" ON "directory_sync_runs"("startedAt");

CREATE TABLE IF NOT EXISTS "directory_match_candidates" (
  "id" TEXT NOT NULL,
  "runId" TEXT NOT NULL,
  "entraTenantId" TEXT NOT NULL,
  "entraOid" TEXT NOT NULL,
  "upn" TEXT,
  "displayName" TEXT,
  "mail" TEXT,
  "departmentAttr" TEXT,
  "accountEnabled" BOOLEAN NOT NULL DEFAULT true,
  "matchStatus" TEXT NOT NULL,
  "suggestedUserId" TEXT,
  "suggestedAdminId" TEXT,
  "matchReason" TEXT,
  "reviewedById" TEXT,
  "reviewedAt" TIMESTAMP(3),
  "resolution" TEXT,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "directory_match_candidates_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "directory_match_candidates_runId_fkey" FOREIGN KEY ("runId") REFERENCES "directory_sync_runs"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "directory_match_candidates_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "admins"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "directory_match_candidates_entraTenantId_entraOid_key" ON "directory_match_candidates"("entraTenantId", "entraOid");
CREATE INDEX IF NOT EXISTS "directory_match_candidates_matchStatus_idx" ON "directory_match_candidates"("matchStatus");

-- Coding Goals & Challenges
CREATE TABLE IF NOT EXISTS "coding_goals" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "targetType" TEXT NOT NULL,
  "targetValue" INTEGER NOT NULL,
  "baselineValue" INTEGER NOT NULL DEFAULT 0,
  "startsOn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "endsOn" TIMESTAMP(3) NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'ACTIVE',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "coding_goals_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "coding_goals_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "coding_goals_userId_status_idx" ON "coding_goals"("userId", "status");

CREATE TABLE IF NOT EXISTS "coding_challenges" (
  "id" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "description" TEXT NOT NULL,
  "scopeType" TEXT NOT NULL DEFAULT 'INSTITUTION',
  "department" TEXT,
  "classId" TEXT,
  "startsAt" TIMESTAMP(3) NOT NULL,
  "endsAt" TIMESTAMP(3) NOT NULL,
  "createdById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "coding_challenges_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "coding_challenges_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "admins"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "coding_challenges_scopeType_department_idx" ON "coding_challenges"("scopeType", "department");

CREATE TABLE IF NOT EXISTS "coding_challenge_participations" (
  "id" TEXT NOT NULL,
  "challengeId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "score" INTEGER NOT NULL DEFAULT 0,
  "joinedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "coding_challenge_participations_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "coding_challenge_participations_challengeId_fkey" FOREIGN KEY ("challengeId") REFERENCES "coding_challenges"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "coding_challenge_participations_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "coding_challenge_participations_challengeId_userId_key" ON "coding_challenge_participations"("challengeId", "userId");
CREATE INDEX IF NOT EXISTS "coding_challenge_participations_userId_idx" ON "coding_challenge_participations"("userId");

-- Academics
CREATE TABLE IF NOT EXISTS "academic_terms" (
  "id" TEXT NOT NULL,
  "academicYearId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "semesterNumber" INTEGER NOT NULL,
  "startsOn" TIMESTAMP(3) NOT NULL,
  "endsOn" TIMESTAMP(3) NOT NULL,
  "isActive" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "academic_terms_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "academic_terms_academicYearId_fkey" FOREIGN KEY ("academicYearId") REFERENCES "academic_years"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "academic_terms_academicYearId_semesterNumber_key" ON "academic_terms"("academicYearId", "semesterNumber");
CREATE INDEX IF NOT EXISTS "academic_terms_isActive_idx" ON "academic_terms"("isActive");

CREATE TABLE IF NOT EXISTS "subjects" (
  "id" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "department" TEXT NOT NULL,
  "credits" INTEGER,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "subjects_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "subjects_code_key" ON "subjects"("code");
CREATE INDEX IF NOT EXISTS "subjects_department_idx" ON "subjects"("department");

CREATE TABLE IF NOT EXISTS "class_subjects" (
  "id" TEXT NOT NULL,
  "classId" TEXT NOT NULL,
  "termId" TEXT NOT NULL,
  "subjectId" TEXT NOT NULL,
  "facultyAdminId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "class_subjects_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "class_subjects_classId_fkey" FOREIGN KEY ("classId") REFERENCES "classes"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "class_subjects_termId_fkey" FOREIGN KEY ("termId") REFERENCES "academic_terms"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "class_subjects_subjectId_fkey" FOREIGN KEY ("subjectId") REFERENCES "subjects"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "class_subjects_classId_termId_subjectId_key" ON "class_subjects"("classId", "termId", "subjectId");
CREATE INDEX IF NOT EXISTS "class_subjects_termId_idx" ON "class_subjects"("termId");

CREATE TABLE IF NOT EXISTS "timetable_entries" (
  "id" TEXT NOT NULL,
  "classSubjectId" TEXT NOT NULL,
  "dayOfWeek" INTEGER NOT NULL,
  "startTime" TEXT NOT NULL,
  "endTime" TEXT NOT NULL,
  "room" TEXT,
  CONSTRAINT "timetable_entries_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "timetable_entries_classSubjectId_fkey" FOREIGN KEY ("classSubjectId") REFERENCES "class_subjects"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "timetable_entries_classSubjectId_dayOfWeek_idx" ON "timetable_entries"("classSubjectId", "dayOfWeek");

CREATE TABLE IF NOT EXISTS "academic_events" (
  "id" TEXT NOT NULL,
  "termId" TEXT,
  "department" TEXT,
  "classId" TEXT,
  "title" TEXT NOT NULL,
  "category" TEXT NOT NULL,
  "startsAt" TIMESTAMP(3) NOT NULL,
  "endsAt" TIMESTAMP(3) NOT NULL,
  "description" TEXT,
  "createdById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "academic_events_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "academic_events_termId_fkey" FOREIGN KEY ("termId") REFERENCES "academic_terms"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "academic_events_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "admins"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "academic_events_startsAt_idx" ON "academic_events"("startsAt");
CREATE INDEX IF NOT EXISTS "academic_events_department_idx" ON "academic_events"("department");

CREATE TABLE IF NOT EXISTS "learning_resources" (
  "id" TEXT NOT NULL,
  "classSubjectId" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "resourceType" TEXT NOT NULL,
  "externalUrl" TEXT,
  "objectKey" TEXT,
  "mimeType" TEXT,
  "sizeBytes" INTEGER,
  "uploadedById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "learning_resources_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "learning_resources_classSubjectId_fkey" FOREIGN KEY ("classSubjectId") REFERENCES "class_subjects"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "learning_resources_uploadedById_fkey" FOREIGN KEY ("uploadedById") REFERENCES "admins"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "learning_resources_classSubjectId_idx" ON "learning_resources"("classSubjectId");

-- Placements & Career
CREATE TABLE IF NOT EXISTS "companies" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "websiteUrl" TEXT,
  "industry" TEXT,
  "description" TEXT,
  "location" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "companies_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "companies_name_idx" ON "companies"("name");

CREATE TABLE IF NOT EXISTS "job_opportunities" (
  "id" TEXT NOT NULL,
  "companyId" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "description" TEXT NOT NULL,
  "ctcOrStipend" TEXT,
  "location" TEXT,
  "applyDeadline" TIMESTAMP(3) NOT NULL,
  "externalUrl" TEXT,
  "status" TEXT NOT NULL DEFAULT 'PUBLISHED',
  "createdById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "job_opportunities_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "job_opportunities_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "job_opportunities_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "admins"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "job_opportunities_status_applyDeadline_idx" ON "job_opportunities"("status", "applyDeadline");

CREATE TABLE IF NOT EXISTS "opportunity_eligibility" (
  "id" TEXT NOT NULL,
  "opportunityId" TEXT NOT NULL,
  "departments" TEXT[] DEFAULT ARRAY[]::TEXT[],
  "years" INTEGER[] DEFAULT ARRAY[]::INTEGER[],
  "minLeetCodeSolved" INTEGER,
  "requireActivePortfolio" BOOLEAN NOT NULL DEFAULT false,
  "notes" TEXT,
  CONSTRAINT "opportunity_eligibility_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "opportunity_eligibility_opportunityId_fkey" FOREIGN KEY ("opportunityId") REFERENCES "job_opportunities"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "opportunity_eligibility_opportunityId_key" ON "opportunity_eligibility"("opportunityId");

CREATE TABLE IF NOT EXISTS "resume_documents" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "label" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "objectKey" TEXT,
  "externalUrl" TEXT,
  "originalFileName" TEXT NOT NULL,
  "mimeType" TEXT NOT NULL DEFAULT 'application/pdf',
  "sizeBytes" INTEGER NOT NULL DEFAULT 0,
  "sha256Checksum" TEXT,
  "isDefault" BOOLEAN NOT NULL DEFAULT false,
  "uploadedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "deletedAt" TIMESTAMP(3),
  CONSTRAINT "resume_documents_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "resume_documents_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "resume_documents_objectKey_key" ON "resume_documents"("objectKey");
CREATE INDEX IF NOT EXISTS "resume_documents_userId_isDefault_idx" ON "resume_documents"("userId", "isDefault");

CREATE TABLE IF NOT EXISTS "job_applications" (
  "id" TEXT NOT NULL,
  "opportunityId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "resumeId" TEXT,
  "status" TEXT NOT NULL DEFAULT 'APPLIED',
  "coverNote" TEXT,
  "appliedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "job_applications_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "job_applications_opportunityId_fkey" FOREIGN KEY ("opportunityId") REFERENCES "job_opportunities"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "job_applications_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "job_applications_resumeId_fkey" FOREIGN KEY ("resumeId") REFERENCES "resume_documents"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "job_applications_opportunityId_userId_key" ON "job_applications"("opportunityId", "userId");
CREATE INDEX IF NOT EXISTS "job_applications_userId_status_idx" ON "job_applications"("userId", "status");
CREATE INDEX IF NOT EXISTS "job_applications_opportunityId_status_idx" ON "job_applications"("opportunityId", "status");

CREATE TABLE IF NOT EXISTS "interview_schedules" (
  "id" TEXT NOT NULL,
  "applicationId" TEXT NOT NULL,
  "roundName" TEXT NOT NULL,
  "scheduledAt" TIMESTAMP(3) NOT NULL,
  "mode" TEXT NOT NULL,
  "locationOrLink" TEXT,
  "outcome" TEXT,
  "notes" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "interview_schedules_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "interview_schedules_applicationId_fkey" FOREIGN KEY ("applicationId") REFERENCES "job_applications"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "interview_schedules_applicationId_scheduledAt_idx" ON "interview_schedules"("applicationId", "scheduledAt");

-- Certificates & Achievements
CREATE TABLE IF NOT EXISTS "student_certificates" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "issuer" TEXT NOT NULL,
  "category" TEXT NOT NULL,
  "issuedOn" TIMESTAMP(3) NOT NULL,
  "credentialUrl" TEXT,
  "objectKey" TEXT,
  "mimeType" TEXT,
  "sizeBytes" INTEGER,
  "sha256Checksum" TEXT,
  "verificationStatus" TEXT NOT NULL DEFAULT 'PENDING',
  "verifiedById" TEXT,
  "verifiedAt" TIMESTAMP(3),
  "verificationNote" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "deletedAt" TIMESTAMP(3),
  CONSTRAINT "student_certificates_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "student_certificates_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "student_certificates_verifiedById_fkey" FOREIGN KEY ("verifiedById") REFERENCES "admins"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "student_certificates_userId_verificationStatus_idx" ON "student_certificates"("userId", "verificationStatus");

CREATE TABLE IF NOT EXISTS "student_achievements" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "eventName" TEXT NOT NULL,
  "position" TEXT,
  "achievedOn" TIMESTAMP(3) NOT NULL,
  "description" TEXT,
  "proofUrl" TEXT,
  "verificationStatus" TEXT NOT NULL DEFAULT 'PENDING',
  "verifiedById" TEXT,
  "verifiedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "student_achievements_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "student_achievements_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "student_achievements_verifiedById_fkey" FOREIGN KEY ("verifiedById") REFERENCES "admins"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "student_achievements_userId_achievedOn_idx" ON "student_achievements"("userId", "achievedOn");

-- Campus Events & Announcements
CREATE TABLE IF NOT EXISTS "campus_events" (
  "id" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "organizer" TEXT NOT NULL,
  "category" TEXT NOT NULL,
  "scopeType" TEXT NOT NULL DEFAULT 'INSTITUTION',
  "department" TEXT,
  "classId" TEXT,
  "venue" TEXT NOT NULL,
  "startsAt" TIMESTAMP(3) NOT NULL,
  "endsAt" TIMESTAMP(3) NOT NULL,
  "registrationDeadline" TIMESTAMP(3),
  "maxCapacity" INTEGER,
  "status" TEXT NOT NULL DEFAULT 'PUBLISHED',
  "createdById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "campus_events_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "campus_events_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "admins"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "campus_events_status_startsAt_idx" ON "campus_events"("status", "startsAt");
CREATE INDEX IF NOT EXISTS "campus_events_scopeType_department_idx" ON "campus_events"("scopeType", "department");

CREATE TABLE IF NOT EXISTS "event_registrations" (
  "id" TEXT NOT NULL,
  "eventId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'REGISTERED',
  "registeredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "event_registrations_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "event_registrations_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "campus_events"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "event_registrations_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "event_registrations_eventId_userId_key" ON "event_registrations"("eventId", "userId");
CREATE INDEX IF NOT EXISTS "event_registrations_userId_idx" ON "event_registrations"("userId");

CREATE TABLE IF NOT EXISTS "announcements" (
  "id" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "body" TEXT NOT NULL,
  "scopeType" TEXT NOT NULL DEFAULT 'INSTITUTION',
  "department" TEXT,
  "classId" TEXT,
  "priority" TEXT NOT NULL DEFAULT 'NORMAL',
  "publishAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expiresAt" TIMESTAMP(3),
  "createdById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "announcements_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "announcements_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "admins"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "announcements_scopeType_department_publishAt_idx" ON "announcements"("scopeType", "department", "publishAt");
