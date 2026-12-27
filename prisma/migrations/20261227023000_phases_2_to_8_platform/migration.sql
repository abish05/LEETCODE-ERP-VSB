-- Phases 2–7 additive migration:
-- GitHub connections/repos/logs, LinkedIn profiles, Projects/members/revisions/
-- evidence/verifications, Deployments/health checks, OD requests/participants/
-- approvals/documents, Notification preferences & targeting.
--
-- Strictly additive & idempotent. Preserves all existing tables and rows.

ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'GITHUB_CONNECTED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'GITHUB_DISCONNECTED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'GITHUB_SYNC_COMPLETED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'LINKEDIN_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'LINKEDIN_VERIFIED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'PROJECT_CREATED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'PROJECT_SUBMITTED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'PROJECT_REVIEWED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'DEPLOYMENT_REGISTERED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'DEPLOYMENT_CHECKED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'OD_SUBMITTED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'OD_DECISION_RECORDED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'OD_WITHDRAWN';

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'VerificationSource') THEN
    CREATE TYPE "VerificationSource" AS ENUM ('STUDENT_SUBMITTED', 'API_SOURCED', 'SYSTEM_CHECKED', 'FACULTY_VERIFIED');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'ProjectStatus') THEN
    CREATE TYPE "ProjectStatus" AS ENUM ('DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'CHANGES_REQUESTED', 'RESUBMITTED', 'FACULTY_APPROVED', 'REJECTED', 'ARCHIVED');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'PortfolioVisibility') THEN
    CREATE TYPE "PortfolioVisibility" AS ENUM ('PRIVATE', 'INSTITUTION_ONLY', 'PUBLIC_APPROVED');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'HostingProvider') THEN
    CREATE TYPE "HostingProvider" AS ENUM ('VERCEL', 'RENDER', 'NETLIFY', 'AWS', 'OTHER');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'DeploymentState') THEN
    CREATE TYPE "DeploymentState" AS ENUM ('URL_SUBMITTED', 'URL_REACHABLE', 'REPOSITORY_VERIFIED', 'DEPLOYMENT_VERIFIED', 'FACULTY_APPROVED', 'DEPLOYMENT_DOWN');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'ODStatus') THEN
    CREATE TYPE "ODStatus" AS ENUM ('DRAFT', 'SUBMITTED', 'PENDING_STAFF', 'PENDING_HOD', 'PENDING_PRINCIPAL', 'CHANGES_REQUESTED', 'APPROVED', 'REJECTED', 'WITHDRAWN');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'ODDecision') THEN
    CREATE TYPE "ODDecision" AS ENUM ('APPROVED', 'CHANGES_REQUESTED', 'REJECTED', 'WITHDRAWN');
  END IF;
END $$;

-- Extend notifications safely
ALTER TABLE "notifications"
  ADD COLUMN IF NOT EXISTS "adminRecipientId" TEXT,
  ADD COLUMN IF NOT EXISTS "category" TEXT NOT NULL DEFAULT 'SYSTEM';

CREATE INDEX IF NOT EXISTS "notifications_userId_read_idx" ON "notifications"("userId", "read");
CREATE INDEX IF NOT EXISTS "notifications_adminRecipientId_read_idx" ON "notifications"("adminRecipientId", "read");

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'notifications_adminRecipientId_fkey') THEN
    ALTER TABLE "notifications"
      ADD CONSTRAINT "notifications_adminRecipientId_fkey"
      FOREIGN KEY ("adminRecipientId") REFERENCES "admins"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

-- Phase 2: GitHub
CREATE TABLE IF NOT EXISTS "student_github_connections" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "profileUrl" TEXT NOT NULL,
  "username" TEXT NOT NULL,
  "githubUserId" TEXT,
  "accessTokenEncrypted" TEXT,
  "tokenKeyVersion" TEXT,
  "scopes" TEXT,
  "isOAuthConnected" BOOLEAN NOT NULL DEFAULT false,
  "publicReposCount" INTEGER,
  "followersCount" INTEGER,
  "lastSyncedAt" TIMESTAMP(3),
  "lastSyncError" TEXT,
  "revokedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "student_github_connections_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "student_github_connections_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "student_github_connections_userId_key" ON "student_github_connections"("userId");
CREATE UNIQUE INDEX IF NOT EXISTS "student_github_connections_githubUserId_key" ON "student_github_connections"("githubUserId");
CREATE INDEX IF NOT EXISTS "student_github_connections_username_idx" ON "student_github_connections"("username");
CREATE INDEX IF NOT EXISTS "student_github_connections_isOAuthConnected_idx" ON "student_github_connections"("isOAuthConnected");

CREATE TABLE IF NOT EXISTS "github_repositories" (
  "id" TEXT NOT NULL,
  "connectionId" TEXT NOT NULL,
  "githubRepoId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "fullName" TEXT NOT NULL,
  "htmlUrl" TEXT NOT NULL,
  "description" TEXT,
  "language" TEXT,
  "stars" INTEGER NOT NULL DEFAULT 0,
  "forks" INTEGER NOT NULL DEFAULT 0,
  "defaultBranch" TEXT NOT NULL DEFAULT 'main',
  "isPrivate" BOOLEAN NOT NULL DEFAULT false,
  "isArchived" BOOLEAN NOT NULL DEFAULT false,
  "pushedAt" TIMESTAMP(3),
  "syncedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "github_repositories_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "github_repositories_connectionId_fkey" FOREIGN KEY ("connectionId") REFERENCES "student_github_connections"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "github_repositories_githubRepoId_key" ON "github_repositories"("githubRepoId");
CREATE INDEX IF NOT EXISTS "github_repositories_connectionId_idx" ON "github_repositories"("connectionId");
CREATE INDEX IF NOT EXISTS "github_repositories_language_idx" ON "github_repositories"("language");

CREATE TABLE IF NOT EXISTS "github_sync_logs" (
  "id" TEXT NOT NULL,
  "connectionId" TEXT NOT NULL,
  "status" "SyncStatus" NOT NULL,
  "reposFetched" INTEGER NOT NULL DEFAULT 0,
  "errorMessage" TEXT,
  "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "finishedAt" TIMESTAMP(3),
  CONSTRAINT "github_sync_logs_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "github_sync_logs_connectionId_fkey" FOREIGN KEY ("connectionId") REFERENCES "student_github_connections"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "github_sync_logs_connectionId_startedAt_idx" ON "github_sync_logs"("connectionId", "startedAt");

-- Phase 3: LinkedIn
CREATE TABLE IF NOT EXISTS "student_linkedin_profiles" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "profileUrl" TEXT,
  "headline" TEXT,
  "summary" TEXT,
  "skills" JSONB,
  "education" JSONB,
  "experience" JSONB,
  "certifications" JSONB,
  "achievements" JSONB,
  "fieldProvenance" JSONB,
  "consentGivenAt" TIMESTAMP(3),
  "verifiedById" TEXT,
  "verifiedAt" TIMESTAMP(3),
  "verificationNote" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "student_linkedin_profiles_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "student_linkedin_profiles_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "student_linkedin_profiles_verifiedById_fkey" FOREIGN KEY ("verifiedById") REFERENCES "admins"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "student_linkedin_profiles_userId_key" ON "student_linkedin_profiles"("userId");
CREATE INDEX IF NOT EXISTS "student_linkedin_profiles_verifiedAt_idx" ON "student_linkedin_profiles"("verifiedAt");

-- Phase 4: Projects & Verification
CREATE TABLE IF NOT EXISTS "student_projects" (
  "id" TEXT NOT NULL,
  "ownerId" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "category" TEXT NOT NULL,
  "problemStatement" TEXT,
  "useCase" TEXT,
  "targetUsers" TEXT,
  "summary" TEXT NOT NULL,
  "techStack" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "repoUrl" TEXT,
  "deploymentUrl" TEXT,
  "hostingProvider" "HostingProvider",
  "isTeam" BOOLEAN NOT NULL DEFAULT false,
  "mentorId" TEXT,
  "status" "ProjectStatus" NOT NULL DEFAULT 'DRAFT',
  "visibility" "PortfolioVisibility" NOT NULL DEFAULT 'INSTITUTION_ONLY',
  "startedAt" TIMESTAMP(3),
  "completedAt" TIMESTAMP(3),
  "submittedAt" TIMESTAMP(3),
  "reviewComment" TEXT,
  "version" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "student_projects_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "student_projects_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "student_projects_mentorId_fkey" FOREIGN KEY ("mentorId") REFERENCES "admins"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "student_projects_ownerId_idx" ON "student_projects"("ownerId");
CREATE INDEX IF NOT EXISTS "student_projects_mentorId_status_idx" ON "student_projects"("mentorId", "status");
CREATE INDEX IF NOT EXISTS "student_projects_status_idx" ON "student_projects"("status");
CREATE INDEX IF NOT EXISTS "student_projects_category_idx" ON "student_projects"("category");

CREATE TABLE IF NOT EXISTS "project_members" (
  "id" TEXT NOT NULL,
  "projectId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "memberRole" TEXT NOT NULL DEFAULT 'Contributor',
  "contribution" TEXT,
  "addedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "project_members_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "project_members_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "student_projects"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "project_members_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "project_members_projectId_userId_key" ON "project_members"("projectId", "userId");
CREATE INDEX IF NOT EXISTS "project_members_userId_idx" ON "project_members"("userId");

CREATE TABLE IF NOT EXISTS "project_revisions" (
  "id" TEXT NOT NULL,
  "projectId" TEXT NOT NULL,
  "version" INTEGER NOT NULL,
  "event" TEXT NOT NULL,
  "comment" TEXT,
  "snapshot" JSONB NOT NULL,
  "actorUserId" TEXT,
  "actorAdminId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "project_revisions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "project_revisions_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "student_projects"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "project_revisions_projectId_version_idx" ON "project_revisions"("projectId", "version");

CREATE TABLE IF NOT EXISTS "project_evidence" (
  "id" TEXT NOT NULL,
  "projectId" TEXT NOT NULL,
  "objectKey" TEXT NOT NULL,
  "originalFileName" TEXT NOT NULL,
  "mimeType" TEXT NOT NULL,
  "sizeBytes" INTEGER NOT NULL,
  "uploadedByUserId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "project_evidence_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "project_evidence_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "student_projects"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "project_evidence_objectKey_key" ON "project_evidence"("objectKey");
CREATE INDEX IF NOT EXISTS "project_evidence_projectId_idx" ON "project_evidence"("projectId");

CREATE TABLE IF NOT EXISTS "project_verifications" (
  "id" TEXT NOT NULL,
  "projectId" TEXT NOT NULL,
  "dimension" TEXT NOT NULL,
  "source" "VerificationSource" NOT NULL,
  "verified" BOOLEAN NOT NULL DEFAULT false,
  "verifiedById" TEXT,
  "note" TEXT,
  "verifiedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "project_verifications_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "project_verifications_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "student_projects"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "project_verifications_verifiedById_fkey" FOREIGN KEY ("verifiedById") REFERENCES "admins"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "project_verifications_projectId_dimension_key" ON "project_verifications"("projectId", "dimension");
CREATE INDEX IF NOT EXISTS "project_verifications_projectId_idx" ON "project_verifications"("projectId");

-- Phase 5: Deployments
CREATE TABLE IF NOT EXISTS "project_deployments" (
  "id" TEXT NOT NULL,
  "projectId" TEXT NOT NULL,
  "url" TEXT NOT NULL,
  "provider" "HostingProvider" NOT NULL DEFAULT 'OTHER',
  "state" "DeploymentState" NOT NULL DEFAULT 'URL_SUBMITTED',
  "lastCheckedAt" TIMESTAMP(3),
  "lastStatusCode" INTEGER,
  "lastLatencyMs" INTEGER,
  "safeErrorCategory" TEXT,
  "consecutiveFailures" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "project_deployments_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "project_deployments_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "student_projects"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "project_deployments_projectId_idx" ON "project_deployments"("projectId");
CREATE INDEX IF NOT EXISTS "project_deployments_state_idx" ON "project_deployments"("state");
CREATE INDEX IF NOT EXISTS "project_deployments_lastCheckedAt_idx" ON "project_deployments"("lastCheckedAt");

CREATE TABLE IF NOT EXISTS "deployment_health_checks" (
  "id" TEXT NOT NULL,
  "deploymentId" TEXT NOT NULL,
  "checkedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "reachable" BOOLEAN NOT NULL,
  "statusCode" INTEGER,
  "latencyMs" INTEGER,
  "safeErrorCategory" TEXT,
  CONSTRAINT "deployment_health_checks_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "deployment_health_checks_deploymentId_fkey" FOREIGN KEY ("deploymentId") REFERENCES "project_deployments"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "deployment_health_checks_deploymentId_checkedAt_idx" ON "deployment_health_checks"("deploymentId", "checkedAt");

-- Phase 6: OD Workflow
CREATE TABLE IF NOT EXISTS "od_requests" (
  "id" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "department" TEXT NOT NULL,
  "eventName" TEXT NOT NULL,
  "organizer" TEXT NOT NULL,
  "category" TEXT NOT NULL,
  "purpose" TEXT NOT NULL,
  "startAt" TIMESTAMP(3) NOT NULL,
  "endAt" TIMESTAMP(3) NOT NULL,
  "venue" TEXT NOT NULL,
  "assignedStaffId" TEXT,
  "status" "ODStatus" NOT NULL DEFAULT 'DRAFT',
  "studentRemarks" TEXT,
  "version" INTEGER NOT NULL DEFAULT 1,
  "submittedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "od_requests_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "od_requests_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "od_requests_assignedStaffId_fkey" FOREIGN KEY ("assignedStaffId") REFERENCES "admins"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "od_requests_studentId_status_idx" ON "od_requests"("studentId", "status");
CREATE INDEX IF NOT EXISTS "od_requests_department_status_idx" ON "od_requests"("department", "status");
CREATE INDEX IF NOT EXISTS "od_requests_assignedStaffId_status_idx" ON "od_requests"("assignedStaffId", "status");
CREATE INDEX IF NOT EXISTS "od_requests_status_idx" ON "od_requests"("status");

CREATE TABLE IF NOT EXISTS "od_participants" (
  "id" TEXT NOT NULL,
  "odRequestId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  CONSTRAINT "od_participants_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "od_participants_odRequestId_fkey" FOREIGN KEY ("odRequestId") REFERENCES "od_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "od_participants_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "od_participants_odRequestId_userId_key" ON "od_participants"("odRequestId", "userId");

CREATE TABLE IF NOT EXISTS "od_approvals" (
  "id" TEXT NOT NULL,
  "odRequestId" TEXT NOT NULL,
  "stage" TEXT NOT NULL,
  "decision" "ODDecision" NOT NULL,
  "actorAdminId" TEXT,
  "actorEmail" TEXT,
  "actorRole" "AdminRole",
  "comment" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "od_approvals_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "od_approvals_odRequestId_fkey" FOREIGN KEY ("odRequestId") REFERENCES "od_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "od_approvals_actorAdminId_fkey" FOREIGN KEY ("actorAdminId") REFERENCES "admins"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "od_approvals_odRequestId_createdAt_idx" ON "od_approvals"("odRequestId", "createdAt");

CREATE TABLE IF NOT EXISTS "od_documents" (
  "id" TEXT NOT NULL,
  "odRequestId" TEXT NOT NULL,
  "objectKey" TEXT NOT NULL,
  "originalFileName" TEXT NOT NULL,
  "mimeType" TEXT NOT NULL,
  "sizeBytes" INTEGER NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "od_documents_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "od_documents_odRequestId_fkey" FOREIGN KEY ("odRequestId") REFERENCES "od_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "od_documents_objectKey_key" ON "od_documents"("objectKey");
CREATE INDEX IF NOT EXISTS "od_documents_odRequestId_idx" ON "od_documents"("odRequestId");

-- Phase 7: Notification preferences
CREATE TABLE IF NOT EXISTS "notification_preferences" (
  "id" TEXT NOT NULL,
  "userId" TEXT,
  "category" TEXT NOT NULL,
  "enabled" BOOLEAN NOT NULL DEFAULT true,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "notification_preferences_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "notification_preferences_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "notification_preferences_userId_category_key" ON "notification_preferences"("userId", "category");
