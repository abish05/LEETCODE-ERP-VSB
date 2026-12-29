import type { AdminRole } from "@/lib/roles";

/**
 * Centralized Custom RBAC Permission Catalog & Strict Data Scope Definitions.
 * Pure module (zero DB imports) so both client UI, server guards, and unit
 * tests share the exact same single source of truth.
 */

export type PermissionScope = "OWN" | "ASSIGNED" | "DEPARTMENT" | "INSTITUTION";

export const PERMISSION_SCOPES: readonly PermissionScope[] = [
  "OWN",
  "ASSIGNED",
  "DEPARTMENT",
  "INSTITUTION",
] as const;

export const SCOPE_RANK: Readonly<Record<PermissionScope, number>> = {
  OWN: 1,
  ASSIGNED: 2,
  DEPARTMENT: 3,
  INSTITUTION: 4,
};

export const SCOPE_META: Record<
  PermissionScope,
  { label: string; shortLabel: string; description: string; badgeVariant: "muted" | "warning" | "navy" | "gold" }
> = {
  OWN: {
    label: "Own Records",
    shortLabel: "Own",
    description: "Strictly limited to the actor's own profile and submitted items.",
    badgeVariant: "muted",
  },
  ASSIGNED: {
    label: "Assigned Classes",
    shortLabel: "Assigned",
    description: "Only active classes/students explicitly assigned in the database.",
    badgeVariant: "warning",
  },
  DEPARTMENT: {
    label: "Assigned Department",
    shortLabel: "Department",
    description: "Only records belonging to the HOD's active assigned department.",
    badgeVariant: "navy",
  },
  INSTITUTION: {
    label: "Institution-wide",
    shortLabel: "Institution",
    description: "Visibility or authority across all 7 official departments.",
    badgeVariant: "gold",
  },
};

export interface PermissionDefinition {
  key: string;
  module: string;
  action: string;
  label: string;
  description: string;
  defaultScope: PermissionScope;
  isSensitive: boolean;
  /** Cannot be revoked from SUPER_ADMIN to prevent total RBAC lockout. */
  isSystemLocked?: boolean;
}

export const PERMISSION_CATALOG = [
  // Profile & Directory
  {
    key: "profile.read_own",
    module: "Profile",
    action: "View",
    label: "Read own profile",
    description: "View own authenticated account details.",
    defaultScope: "OWN",
    isSensitive: false,
  },
  {
    key: "profile.update_own",
    module: "Profile",
    action: "Update",
    label: "Update own profile",
    description: "Update permitted personal profile attributes.",
    defaultScope: "OWN",
    isSensitive: false,
  },
  {
    key: "students.read",
    module: "Students",
    action: "View",
    label: "View student directory",
    description: "Read tracked student records within assigned scope.",
    defaultScope: "ASSIGNED",
    isSensitive: false,
  },
  {
    key: "students.create",
    module: "Students",
    action: "Create",
    label: "Create student records",
    description: "Manually add new canonical student or staff records.",
    defaultScope: "INSTITUTION",
    isSensitive: true,
  },
  {
    key: "students.update",
    module: "Students",
    action: "Update",
    label: "Update student records",
    description: "Edit tracked student or staff academic fields.",
    defaultScope: "INSTITUTION",
    isSensitive: true,
  },
  {
    key: "students.delete",
    module: "Students",
    action: "Delete",
    label: "Deactivate or delete students",
    description: "Remove or deactivate canonical user records.",
    defaultScope: "INSTITUTION",
    isSensitive: true,
  },
  {
    key: "students.export",
    module: "Students",
    action: "Export",
    label: "Export student data",
    description: "Export student lists and profile attributes to CSV/Excel.",
    defaultScope: "DEPARTMENT",
    isSensitive: true,
  },

  // Organization & Assignments
  {
    key: "departments.read",
    module: "Departments & Classes",
    action: "View",
    label: "View departments",
    description: "Inspect the 7 official departments and overview counts.",
    defaultScope: "DEPARTMENT",
    isSensitive: false,
  },
  {
    key: "departments.manage",
    module: "Departments & Classes",
    action: "Manage",
    label: "Manage academic years & departments",
    description: "Configure active academic years and department settings.",
    defaultScope: "INSTITUTION",
    isSensitive: true,
  },
  {
    key: "departments.assign_hod",
    module: "Departments & Classes",
    action: "Assign",
    label: "Assign department HODs",
    description: "Assign or replace the active HOD for each department.",
    defaultScope: "INSTITUTION",
    isSensitive: true,
  },
  {
    key: "classes.read",
    module: "Departments & Classes",
    action: "View",
    label: "View classes & memberships",
    description: "Inspect active classes and enrolled student lists.",
    defaultScope: "ASSIGNED",
    isSensitive: false,
  },
  {
    key: "classes.create",
    module: "Departments & Classes",
    action: "Create",
    label: "Create & edit classes",
    description: "Create classes and manage student class memberships.",
    defaultScope: "INSTITUTION",
    isSensitive: true,
  },
  {
    key: "classes.assign_staff",
    module: "Departments & Classes",
    action: "Assign",
    label: "Assign staff to classes",
    description: "Assign primary OD reviewer and co-staff to classes.",
    defaultScope: "INSTITUTION",
    isSensitive: true,
  },

  // LeetCode & Analytics
  {
    key: "leetcode.read",
    module: "LeetCode & Analytics",
    action: "View",
    label: "View LeetCode analytics",
    description: "Inspect problem counts, streaks, and daily snapshot history.",
    defaultScope: "ASSIGNED",
    isSensitive: false,
  },
  {
    key: "goals.manage",
    module: "LeetCode & Analytics",
    action: "Manage",
    label: "Manage coding goals & challenges",
    description: "Oversee coding goals and publish institutional challenges.",
    defaultScope: "DEPARTMENT",
    isSensitive: false,
  },
  {
    key: "leaderboard.read",
    module: "LeetCode & Analytics",
    action: "View",
    label: "View leaderboard",
    description: "View LeetCode rankings within permitted scope.",
    defaultScope: "ASSIGNED",
    isSensitive: false,
  },

  // Four-Stage OD Workflow (Student -> Class Staff -> Department HOD -> Principal)
  {
    key: "od_requests.read",
    module: "OD Workflow",
    action: "View",
    label: "Track OD requests",
    description: "View OD requests and approval trail inside scope.",
    defaultScope: "ASSIGNED",
    isSensitive: false,
  },
  {
    key: "od_requests.review_staff",
    module: "OD Workflow",
    action: "Approve",
    label: "Stage 2 Staff OD review",
    description: "Approve, reject, or request changes for assigned classes.",
    defaultScope: "ASSIGNED",
    isSensitive: true,
  },
  {
    key: "od_requests.review_hod",
    module: "OD Workflow",
    action: "Approve",
    label: "Stage 3 HOD OD review",
    description: "Approve, reject, or request changes for assigned department.",
    defaultScope: "DEPARTMENT",
    isSensitive: true,
  },
  {
    key: "od_requests.review_principal",
    module: "OD Workflow",
    action: "Approve",
    label: "Stage 4 Principal OD review",
    description: "Perform institution-wide Stage 4 OD approval.",
    defaultScope: "INSTITUTION",
    isSensitive: true,
  },
  {
    key: "od_requests.final_approve",
    module: "OD Workflow",
    action: "Approve",
    label: "Super Admin cross-role OD acting authority",
    description: "Act sequentially as Class Staff, Department HOD, or Principal with full audit trail.",
    defaultScope: "INSTITUTION",
    isSensitive: true,
    isSystemLocked: true,
  },
  {
    key: "od_requests.reassign",
    module: "OD Workflow",
    action: "Assign",
    label: "Reassign pending OD requests",
    description: "Explicitly reassign stuck OD requests with audit trail.",
    defaultScope: "INSTITUTION",
    isSensitive: true,
  },

  // Academics
  {
    key: "academics.read",
    module: "Academics",
    action: "View",
    label: "View academic calendar & subjects",
    description: "View subjects, terms, timetables, and academic events.",
    defaultScope: "ASSIGNED",
    isSensitive: false,
  },
  {
    key: "academics.manage",
    module: "Academics",
    action: "Manage",
    label: "Manage subjects & academic events",
    description: "Create, edit, and delete subjects and academic milestones.",
    defaultScope: "INSTITUTION",
    isSensitive: true,
  },

  // Projects & GitHub
  {
    key: "projects.read",
    module: "Projects & GitHub",
    action: "View",
    label: "View student projects",
    description: "Inspect submitted projects, deployments, and GitHub stats.",
    defaultScope: "ASSIGNED",
    isSensitive: false,
  },
  {
    key: "projects.verify",
    module: "Projects & GitHub",
    action: "Verify",
    label: "Verify student projects & LinkedIn",
    description: "Review, request changes, approve, or verify student work.",
    defaultScope: "ASSIGNED",
    isSensitive: true,
  },

  // Placements & Resumes
  {
    key: "placements.read",
    module: "Placements",
    action: "View",
    label: "View placement drives",
    description: "View companies, drives, and aggregate application counts.",
    defaultScope: "INSTITUTION",
    isSensitive: false,
  },
  {
    key: "placements.manage_opportunities",
    module: "Placements",
    action: "Manage",
    label: "Manage companies & placement drives",
    description: "Create, edit, and delete recruiting partners and job drives.",
    defaultScope: "INSTITUTION",
    isSensitive: true,
  },
  {
    key: "placements.resumes_read",
    module: "Placements",
    action: "View",
    label: "Access student resumes",
    description: "Download private student resume documents via signed URL.",
    defaultScope: "INSTITUTION",
    isSensitive: true,
  },

  // Certificates & Achievements
  {
    key: "certificates.read",
    module: "Certificates",
    action: "View",
    label: "View student certificates",
    description: "Inspect uploaded certificates and achievements in scope.",
    defaultScope: "ASSIGNED",
    isSensitive: false,
  },
  {
    key: "certificates.verify",
    module: "Certificates",
    action: "Verify",
    label: "Verify certificates & achievements",
    description: "Approve or reject submitted student certificates.",
    defaultScope: "ASSIGNED",
    isSensitive: true,
  },

  // Events & Announcements
  {
    key: "events.read",
    module: "Events & Notices",
    action: "View",
    label: "View events & announcements",
    description: "View campus events and published notices.",
    defaultScope: "INSTITUTION",
    isSensitive: false,
  },
  {
    key: "events.publish",
    module: "Events & Notices",
    action: "Manage",
    label: "Publish & manage events/notices",
    description: "Create, edit, and delete campus events and announcements.",
    defaultScope: "INSTITUTION",
    isSensitive: true,
  },

  // Reports, Imports & Sync
  {
    key: "reports.read",
    module: "Reports & Operations",
    action: "View",
    label: "View reports",
    description: "Access Daily, Split, and Department analytics reports.",
    defaultScope: "ASSIGNED",
    isSensitive: false,
  },
  {
    key: "reports.export",
    module: "Reports & Operations",
    action: "Export",
    label: "Export reports",
    description: "Download CSV/Excel institutional or department reports.",
    defaultScope: "DEPARTMENT",
    isSensitive: true,
  },
  {
    key: "imports.execute",
    module: "Reports & Operations",
    action: "Create",
    label: "Execute bulk import",
    description: "Upload spreadsheets to create or enrich canonical users.",
    defaultScope: "INSTITUTION",
    isSensitive: true,
  },
  {
    key: "sync.execute",
    module: "Reports & Operations",
    action: "Manage",
    label: "Trigger LeetCode sync",
    description: "Start manual LeetCode synchronization jobs.",
    defaultScope: "INSTITUTION",
    isSensitive: true,
  },
  {
    key: "directory.sync",
    module: "Reports & Operations",
    action: "Manage",
    label: "Manage M365 directory sync",
    description: "Review and approve staged Microsoft 365 identity matches.",
    defaultScope: "INSTITUTION",
    isSensitive: true,
  },
  {
    key: "notifications.manage",
    module: "Reports & Operations",
    action: "Manage",
    label: "Manage notifications",
    description: "Create and broadcast administrative notifications.",
    defaultScope: "INSTITUTION",
    isSensitive: true,
  },

  // Administration & Security
  {
    key: "audit_logs.read",
    module: "Administration & Security",
    action: "View",
    label: "Read audit logs",
    description: "Inspect security, login, RBAC, and workflow audit trails.",
    defaultScope: "INSTITUTION",
    isSensitive: true,
  },
  {
    key: "audit_logs.archive_clear",
    module: "Administration & Security",
    action: "Delete",
    label: "Archive & clear audit history",
    description: "Archive and purge audit records to durable backup storage.",
    defaultScope: "INSTITUTION",
    isSensitive: true,
    isSystemLocked: true,
  },
  {
    key: "roles.manage",
    module: "Administration & Security",
    action: "Manage",
    label: "Manage administrator accounts & roles",
    description: "Create, edit, deactivate admins and change assigned roles.",
    defaultScope: "INSTITUTION",
    isSensitive: true,
    isSystemLocked: true,
  },
  {
    key: "permissions.manage",
    module: "Administration & Security",
    action: "Manage",
    label: "Configure role permissions",
    description: "Modify custom role permissions and strict data scopes.",
    defaultScope: "INSTITUTION",
    isSensitive: true,
    isSystemLocked: true,
  },
  {
    key: "departments.correct",
    module: "Administration & Security",
    action: "Manage",
    label: "Execute department correction",
    description: "Run register-number branch-code correction transactions.",
    defaultScope: "INSTITUTION",
    isSensitive: true,
  },
  {
    key: "system_settings.read",
    module: "Administration & Security",
    action: "View",
    label: "View system settings",
    description: "Read institutional configuration and sync settings.",
    defaultScope: "INSTITUTION",
    isSensitive: false,
  },
  {
    key: "system_settings.manage",
    module: "Administration & Security",
    action: "Manage",
    label: "Manage system settings",
    description: "Modify global application and backup/restore settings.",
    defaultScope: "INSTITUTION",
    isSensitive: true,
    isSystemLocked: true,
  },
  // Attendance (centralized eSSL / eTimeTrackLite ingestion & publication)
  {
    key: "attendance.read",
    module: "Attendance",
    action: "View",
    label: "View attendance",
    description:
      "Read published daily and monthly attendance within assigned scope.",
    defaultScope: "ASSIGNED",
    isSensitive: false,
  },
  {
    key: "attendance.export",
    module: "Attendance",
    action: "Export",
    label: "Export attendance",
    description:
      "Download attendance reports for records already visible in scope.",
    defaultScope: "ASSIGNED",
    isSensitive: false,
  },
  {
    key: "attendance.sync_execute",
    module: "Attendance",
    action: "Execute",
    label: "Synchronize entire college attendance",
    description:
      "Queue a synchronization job that collects biometric attendance from the central eTimeTrackLite source for a date range.",
    defaultScope: "INSTITUTION",
    isSensitive: true,
  },
  {
    key: "attendance.publish",
    module: "Attendance",
    action: "Publish",
    label: "Publish validated attendance",
    description:
      "Atomically publish a validated attendance batch so it becomes visible to staff, management and students.",
    defaultScope: "INSTITUTION",
    isSensitive: true,
  },
  {
    key: "attendance.mapping_manage",
    module: "Attendance",
    action: "Configure",
    label: "Manage source status mapping",
    description:
      "Define how original eSSL status codes map to normalized attendance statuses.",
    defaultScope: "INSTITUTION",
    isSensitive: true,
  },
  {
    key: "attendance.errors_resolve",
    module: "Attendance",
    action: "Resolve",
    label: "Resolve sync and mapping errors",
    description:
      "Review biometric synchronization failures and resolve unmapped student records.",
    defaultScope: "INSTITUTION",
    isSensitive: true,
  },
  {
    key: "attendance.correct",
    module: "Attendance",
    action: "Correct",
    label: "Authorized attendance corrections",
    description:
      "Record an audited correction to published attendance. Never alters raw biometric source records.",
    defaultScope: "DEPARTMENT",
    isSensitive: true,
  },
  // Academic sessions, subject attendance & examinations
  {
    key: "sessions.manage",
    module: "Academics",
    action: "Manage",
    label: "Record conducted sessions",
    description:
      "Mark a timetabled class as held, cancelled, substituted or rescheduled.",
    defaultScope: "ASSIGNED",
    isSensitive: false,
  },
  {
    key: "sessions.attendance_mark",
    module: "Academics",
    action: "Mark",
    label: "Mark subject attendance",
    description:
      "Record per-student attendance for a conducted session.",
    defaultScope: "ASSIGNED",
    isSensitive: false,
  },
  {
    key: "exams.manage",
    module: "Examinations",
    action: "Manage",
    label: "Create internal assessments",
    description: "Define internal exams, their maximum marks and weightage.",
    defaultScope: "DEPARTMENT",
    isSensitive: false,
  },
  {
    key: "exams.marks_enter",
    module: "Examinations",
    action: "Enter",
    label: "Enter marks",
    description: "Record student marks for an internal assessment.",
    defaultScope: "ASSIGNED",
    isSensitive: false,
  },
  {
    key: "exams.marks_verify",
    module: "Examinations",
    action: "Verify",
    label: "Verify marks",
    description:
      "Approve entered marks. Cannot be performed by the person who entered them.",
    defaultScope: "DEPARTMENT",
    isSensitive: true,
  },
  {
    key: "results.publish",
    module: "Examinations",
    action: "Publish",
    label: "Publish results",
    description:
      "Release verified semester results to students. Requires approved regulation grade bands.",
    defaultScope: "INSTITUTION",
    isSensitive: true,
  },
  {
    key: "results.read",
    module: "Examinations",
    action: "View",
    label: "View results",
    description: "Read published semester results within scope.",
    defaultScope: "ASSIGNED",
    isSensitive: false,
  },
  {
    key: "staff.read",
    module: "Staff",
    action: "View",
    label: "View staff directory",
    description: "Read staff profiles within scope.",
    defaultScope: "DEPARTMENT",
    isSensitive: false,
  },
  {
    key: "staff.manage",
    module: "Staff",
    action: "Manage",
    label: "Manage staff records",
    description: "Create and update staff profiles and designations.",
    defaultScope: "INSTITUTION",
    isSensitive: true,
  },
  {
    key: "regulations.manage",
    module: "Governance",
    action: "Manage",
    label: "Manage regulations and attendance policy",
    description:
      "Define and approve academic regulations and versioned attendance policies.",
    defaultScope: "INSTITUTION",
    isSensitive: true,
  },
  // Student services (library, hostel, transport, support)
  {
    key: "library.read",
    module: "Library",
    action: "View",
    label: "View library catalogue",
    description: "Read books, copies and issue status.",
    defaultScope: "DEPARTMENT",
    isSensitive: false,
  },
  {
    key: "library.manage",
    module: "Library",
    action: "Manage",
    label: "Manage library",
    description: "Add books and copies, issue and return, apply or waive fines.",
    defaultScope: "INSTITUTION",
    isSensitive: false,
  },
  {
    key: "hostel.read",
    module: "Hostel",
    action: "View",
    label: "View hostel records",
    description: "Read hostels, rooms and allocations within scope.",
    defaultScope: "INSTITUTION",
    isSensitive: false,
  },
  {
    key: "hostel.manage",
    module: "Hostel",
    action: "Manage",
    label: "Manage hostel",
    description: "Allocate rooms, record vacating and handle complaints.",
    defaultScope: "INSTITUTION",
    isSensitive: false,
  },
  {
    key: "transport.read",
    module: "Transport",
    action: "View",
    label: "View transport records",
    description: "Read routes, stops, vehicles and allocations.",
    defaultScope: "INSTITUTION",
    isSensitive: false,
  },
  {
    key: "transport.manage",
    module: "Transport",
    action: "Manage",
    label: "Manage transport",
    description: "Manage routes, vehicles, drivers and student allocations.",
    defaultScope: "INSTITUTION",
    isSensitive: false,
  },
  {
    key: "grievances.read",
    module: "Support",
    action: "View",
    label: "View grievances",
    description: "Read grievances within scope. Excludes sensitive categories.",
    defaultScope: "DEPARTMENT",
    isSensitive: false,
  },
  {
    key: "grievances.manage",
    module: "Support",
    action: "Manage",
    label: "Handle grievances",
    description: "Assign, update and resolve grievances.",
    defaultScope: "DEPARTMENT",
    isSensitive: false,
  },
  {
    key: "grievances.sensitive",
    module: "Support",
    action: "View",
    label: "View sensitive grievances",
    description: "Read harassment and other restricted categories. Granted individually.",
    defaultScope: "INSTITUTION",
    isSensitive: true,
  },
  {
    key: "documents.request_manage",
    module: "Support",
    action: "Manage",
    label: "Handle document requests",
    description: "Issue or reject student document requests.",
    defaultScope: "INSTITUTION",
    isSensitive: false,
  },
  // Document storage
  {
    key: "documents.read",
    module: "Documents",
    action: "View",
    label: "View documents",
    description: "Read document metadata and download within scope.",
    defaultScope: "DEPARTMENT",
    isSensitive: false,
  },
  {
    key: "documents.upload",
    module: "Documents",
    action: "Upload",
    label: "Upload documents",
    description: "Upload documents on behalf of students or the institution.",
    defaultScope: "DEPARTMENT",
    isSensitive: false,
  },
  {
    key: "documents.verify",
    module: "Documents",
    action: "Verify",
    label: "Verify documents",
    description: "Approve or reject an uploaded document.",
    defaultScope: "DEPARTMENT",
    isSensitive: false,
  },
  {
    key: "documents.sensitive",
    module: "Documents",
    action: "View",
    label: "View sensitive documents",
    description: "Read medical records, identity proofs and answer scripts. Granted individually.",
    defaultScope: "INSTITUTION",
    isSensitive: true,
  },
  {
    key: "documents.reconcile",
    module: "Documents",
    action: "Manage",
    label: "Reconcile document storage",
    description: "Compare stored metadata against Drive and report discrepancies.",
    defaultScope: "INSTITUTION",
    isSensitive: true,
  },
  // Fees and finance
  {
    key: "fees.read",
    module: "Finance",
    action: "View",
    label: "View fee records",
    description: "Read fee structures, accounts and payment status within scope.",
    defaultScope: "DEPARTMENT",
    isSensitive: false,
  },
  {
    key: "fees.manage",
    module: "Finance",
    action: "Manage",
    label: "Manage fee structures",
    description: "Define fee structures and assign liabilities.",
    defaultScope: "INSTITUTION",
    isSensitive: true,
  },
  {
    key: "fees.payment_record",
    module: "Finance",
    action: "Record",
    label: "Record payments",
    description: "Record a payment already received and issue a receipt number.",
    defaultScope: "INSTITUTION",
    isSensitive: true,
  },
  {
    key: "fees.payment_reverse",
    module: "Finance",
    action: "Reverse",
    label: "Reverse a payment",
    description: "Reverse a recorded payment. Leaves both rows in place.",
    defaultScope: "INSTITUTION",
    isSensitive: true,
  },
  {
    key: "fees.concession_manage",
    module: "Finance",
    action: "Manage",
    label: "Manage concessions and scholarships",
    description: "Award scholarships and apply management concessions.",
    defaultScope: "INSTITUTION",
    isSensitive: true,
  },
  {
    key: "fees.export",
    module: "Finance",
    action: "Export",
    label: "Export finance reports",
    description: "Export dues, collections and scholarship reports.",
    defaultScope: "DEPARTMENT",
    isSensitive: false,
  },
] as const satisfies readonly PermissionDefinition[];

export type PermissionKey = (typeof PERMISSION_CATALOG)[number]["key"];

export const PERMISSION_BY_KEY: ReadonlyMap<string, PermissionDefinition> = new Map(
  PERMISSION_CATALOG.map((p) => [p.key, p]),
);

export interface RolePermissionEntry {
  granted: boolean;
  scope: PermissionScope;
}

const g = (scope: PermissionScope): RolePermissionEntry => ({ granted: true, scope });
const d = (scope: PermissionScope = "OWN"): RolePermissionEntry => ({ granted: false, scope });

/**
 * The Head of Department grants, named so the Assistant HOD can share them
 * rather than carry an eighty-line copy that drifts the first time one is
 * edited and the other is not.
 *
 * "Same as HOD" is the decision the institution made, so it is expressed as
 * identity here, not as duplication.
 */
const HOD_PERMISSIONS: Readonly<Record<PermissionKey, RolePermissionEntry>> = {
  "profile.read_own": g("OWN"),
  "profile.update_own": g("OWN"),
  "students.read": g("DEPARTMENT"),
  "students.create": d("DEPARTMENT"),
  "students.update": d("DEPARTMENT"),
  "students.delete": d("DEPARTMENT"),
  "students.export": g("DEPARTMENT"),
  "departments.read": g("DEPARTMENT"),
  "departments.manage": d("DEPARTMENT"),
  "departments.assign_hod": d("DEPARTMENT"),
  "classes.read": g("DEPARTMENT"),
  "classes.create": d("DEPARTMENT"),
  "classes.assign_staff": d("DEPARTMENT"),
  "leetcode.read": g("DEPARTMENT"),
  "goals.manage": g("DEPARTMENT"),
  "leaderboard.read": g("DEPARTMENT"),
  "od_requests.read": g("DEPARTMENT"),
  "od_requests.review_staff": d("ASSIGNED"),
  "od_requests.review_hod": g("DEPARTMENT"),
  "od_requests.review_principal": d("INSTITUTION"),
  "od_requests.final_approve": d("INSTITUTION"),
  "od_requests.reassign": d("DEPARTMENT"),
  "academics.read": g("DEPARTMENT"),
  "academics.manage": d("DEPARTMENT"),
  "projects.read": g("DEPARTMENT"),
  "projects.verify": g("DEPARTMENT"),
  "placements.read": d("INSTITUTION"),
  "placements.manage_opportunities": d("INSTITUTION"),
  "placements.resumes_read": d("DEPARTMENT"),
  "certificates.read": g("DEPARTMENT"),
  "certificates.verify": g("DEPARTMENT"),
  "events.read": g("INSTITUTION"),
  "events.publish": d("DEPARTMENT"),
  "reports.read": g("DEPARTMENT"),
  "reports.export": g("DEPARTMENT"),
  "imports.execute": d("INSTITUTION"),
  "sync.execute": d("INSTITUTION"),
  "directory.sync": d("INSTITUTION"),
  "notifications.manage": d("DEPARTMENT"),
  "audit_logs.read": d("INSTITUTION"),
  "audit_logs.archive_clear": d("INSTITUTION"),
  "roles.manage": d("INSTITUTION"),
  "permissions.manage": d("INSTITUTION"),
  "departments.correct": d("INSTITUTION"),
  "system_settings.read": d("INSTITUTION"),
  "system_settings.manage": d("INSTITUTION"),
  "attendance.read": g("DEPARTMENT"),
  "attendance.export": g("DEPARTMENT"),
  "attendance.sync_execute": d(),
  "attendance.publish": d(),
  "attendance.mapping_manage": d(),
  "attendance.errors_resolve": d(),
  "attendance.correct": d(),
  "sessions.manage": g("DEPARTMENT"),
  "sessions.attendance_mark": d(),
  "exams.manage": g("DEPARTMENT"),
  "exams.marks_enter": d(),
  "exams.marks_verify": g("DEPARTMENT"),
  "results.publish": d(),
  "results.read": g("DEPARTMENT"),
  "staff.read": g("DEPARTMENT"),
  "staff.manage": d(),
  "regulations.manage": d(),
  "library.read": g("DEPARTMENT"),
  "library.manage": d(),
  "hostel.read": d(),
  "hostel.manage": d(),
  "transport.read": d(),
  "transport.manage": d(),
  "grievances.read": g("DEPARTMENT"),
  "grievances.manage": g("DEPARTMENT"),
  "grievances.sensitive": d(),
  "documents.request_manage": d(),
  "documents.read": g("DEPARTMENT"),
  "documents.upload": g("DEPARTMENT"),
  "documents.verify": g("DEPARTMENT"),
  "documents.sensitive": d(),
  "documents.reconcile": d(),
  "fees.read": g("DEPARTMENT"),
  "fees.manage": d(),
  "fees.payment_record": d(),
  "fees.payment_reverse": d(),
  "fees.concession_manage": d(),
  "fees.export": g("DEPARTMENT"),
};


/**
 * Default permission matrix for the 6 admin/faculty roles.
 * Matches current production RBAC behavior while explicitly denying sensitive
 * cross-role escalation by default.
 */
export const DEFAULT_ROLE_PERMISSIONS: Readonly<
  Record<AdminRole, Readonly<Record<PermissionKey, RolePermissionEntry>>>
> = {
  SUPER_ADMIN: {
    "profile.read_own": g("INSTITUTION"),
    "profile.update_own": g("OWN"),
    "students.read": g("INSTITUTION"),
    "students.create": g("INSTITUTION"),
    "students.update": g("INSTITUTION"),
    "students.delete": g("INSTITUTION"),
    "students.export": g("INSTITUTION"),
    "departments.read": g("INSTITUTION"),
    "departments.manage": g("INSTITUTION"),
    "departments.assign_hod": g("INSTITUTION"),
    "classes.read": g("INSTITUTION"),
    "classes.create": g("INSTITUTION"),
    "classes.assign_staff": g("INSTITUTION"),
    "leetcode.read": g("INSTITUTION"),
    "goals.manage": g("INSTITUTION"),
    "leaderboard.read": g("INSTITUTION"),
    "od_requests.read": g("INSTITUTION"),
    "od_requests.review_staff": g("INSTITUTION"),
    "od_requests.review_hod": g("INSTITUTION"),
    "od_requests.review_principal": g("INSTITUTION"),
    "od_requests.final_approve": g("INSTITUTION"),
    "od_requests.reassign": g("INSTITUTION"),
    "academics.read": g("INSTITUTION"),
    "academics.manage": g("INSTITUTION"),
    "projects.read": g("INSTITUTION"),
    "projects.verify": g("INSTITUTION"),
    "placements.read": g("INSTITUTION"),
    "placements.manage_opportunities": g("INSTITUTION"),
    "placements.resumes_read": g("INSTITUTION"),
    "certificates.read": g("INSTITUTION"),
    "certificates.verify": g("INSTITUTION"),
    "events.read": g("INSTITUTION"),
    "events.publish": g("INSTITUTION"),
    "reports.read": g("INSTITUTION"),
    "reports.export": g("INSTITUTION"),
    "imports.execute": g("INSTITUTION"),
    "sync.execute": g("INSTITUTION"),
    "directory.sync": g("INSTITUTION"),
    "notifications.manage": g("INSTITUTION"),
    "audit_logs.read": g("INSTITUTION"),
    "audit_logs.archive_clear": g("INSTITUTION"),
    "roles.manage": g("INSTITUTION"),
    "permissions.manage": g("INSTITUTION"),
    "departments.correct": g("INSTITUTION"),
    "system_settings.read": g("INSTITUTION"),
    "system_settings.manage": g("INSTITUTION"),
    "attendance.read": g("INSTITUTION"),
    "attendance.export": g("INSTITUTION"),
    "attendance.sync_execute": g("INSTITUTION"),
    "attendance.publish": g("INSTITUTION"),
    "attendance.mapping_manage": g("INSTITUTION"),
    "attendance.errors_resolve": g("INSTITUTION"),
    "attendance.correct": g("INSTITUTION"),
    "sessions.manage": g("INSTITUTION"),
    "sessions.attendance_mark": g("INSTITUTION"),
    "exams.manage": g("INSTITUTION"),
    "exams.marks_enter": g("INSTITUTION"),
    "exams.marks_verify": g("INSTITUTION"),
    "results.publish": g("INSTITUTION"),
    "results.read": g("INSTITUTION"),
    "staff.read": g("INSTITUTION"),
    "staff.manage": g("INSTITUTION"),
    "regulations.manage": g("INSTITUTION"),
    "library.read": g("INSTITUTION"),
    "library.manage": g("INSTITUTION"),
    "hostel.read": g("INSTITUTION"),
    "hostel.manage": g("INSTITUTION"),
    "transport.read": g("INSTITUTION"),
    "transport.manage": g("INSTITUTION"),
    "grievances.read": g("INSTITUTION"),
    "grievances.manage": g("INSTITUTION"),
    "grievances.sensitive": g("INSTITUTION"),
    "documents.request_manage": g("INSTITUTION"),
    "documents.read": g("INSTITUTION"),
    "documents.upload": g("INSTITUTION"),
    "documents.verify": g("INSTITUTION"),
    "documents.sensitive": d(),
    "documents.reconcile": g("INSTITUTION"),
    "fees.read": g("INSTITUTION"),
    "fees.manage": g("INSTITUTION"),
    "fees.payment_record": g("INSTITUTION"),
    "fees.payment_reverse": g("INSTITUTION"),
    "fees.concession_manage": g("INSTITUTION"),
    "fees.export": g("INSTITUTION"),
  },
  ADMIN: {
    "profile.read_own": g("INSTITUTION"),
    "profile.update_own": g("OWN"),
    "students.read": g("INSTITUTION"),
    "students.create": g("INSTITUTION"),
    "students.update": g("INSTITUTION"),
    "students.delete": g("INSTITUTION"),
    "students.export": g("INSTITUTION"),
    "departments.read": g("INSTITUTION"),
    "departments.manage": d("INSTITUTION"),
    "departments.assign_hod": d("INSTITUTION"),
    "classes.read": g("INSTITUTION"),
    "classes.create": g("INSTITUTION"),
    "classes.assign_staff": g("INSTITUTION"),
    "leetcode.read": g("INSTITUTION"),
    "goals.manage": g("INSTITUTION"),
    "leaderboard.read": g("INSTITUTION"),
    "od_requests.read": g("INSTITUTION"),
    "od_requests.review_staff": d("ASSIGNED"),
    "od_requests.review_hod": d("DEPARTMENT"),
    "od_requests.review_principal": d("INSTITUTION"),
    "od_requests.final_approve": d("INSTITUTION"),
    "od_requests.reassign": g("INSTITUTION"),
    "academics.read": g("INSTITUTION"),
    "academics.manage": g("INSTITUTION"),
    "projects.read": g("INSTITUTION"),
    "projects.verify": d("INSTITUTION"),
    "placements.read": g("INSTITUTION"),
    "placements.manage_opportunities": g("INSTITUTION"),
    "placements.resumes_read": d("INSTITUTION"),
    "certificates.read": g("INSTITUTION"),
    "certificates.verify": d("INSTITUTION"),
    "events.read": g("INSTITUTION"),
    "events.publish": g("INSTITUTION"),
    "reports.read": g("INSTITUTION"),
    "reports.export": g("INSTITUTION"),
    "imports.execute": g("INSTITUTION"),
    "sync.execute": g("INSTITUTION"),
    "directory.sync": d("INSTITUTION"),
    "notifications.manage": g("INSTITUTION"),
    "audit_logs.read": g("INSTITUTION"),
    "audit_logs.archive_clear": d("INSTITUTION"),
    "roles.manage": d("INSTITUTION"),
    "permissions.manage": d("INSTITUTION"),
    "departments.correct": d("INSTITUTION"),
    "system_settings.read": g("INSTITUTION"),
    "system_settings.manage": d("INSTITUTION"),
    "attendance.read": g("INSTITUTION"),
    "attendance.export": g("INSTITUTION"),
    "attendance.sync_execute": g("INSTITUTION"),
    "attendance.publish": g("INSTITUTION"),
    "attendance.mapping_manage": g("INSTITUTION"),
    "attendance.errors_resolve": g("INSTITUTION"),
    "attendance.correct": g("INSTITUTION"),
    "sessions.manage": g("INSTITUTION"),
    "sessions.attendance_mark": g("INSTITUTION"),
    "exams.manage": g("INSTITUTION"),
    "exams.marks_enter": g("INSTITUTION"),
    "exams.marks_verify": g("INSTITUTION"),
    "results.publish": g("INSTITUTION"),
    "results.read": g("INSTITUTION"),
    "staff.read": g("INSTITUTION"),
    "staff.manage": g("INSTITUTION"),
    "regulations.manage": g("INSTITUTION"),
    "library.read": g("INSTITUTION"),
    "library.manage": g("INSTITUTION"),
    "hostel.read": g("INSTITUTION"),
    "hostel.manage": g("INSTITUTION"),
    "transport.read": g("INSTITUTION"),
    "transport.manage": g("INSTITUTION"),
    "grievances.read": g("INSTITUTION"),
    "grievances.manage": g("INSTITUTION"),
    "grievances.sensitive": g("INSTITUTION"),
    "documents.request_manage": g("INSTITUTION"),
    "documents.read": g("INSTITUTION"),
    "documents.upload": g("INSTITUTION"),
    "documents.verify": g("INSTITUTION"),
    "documents.sensitive": d(),
    "documents.reconcile": g("INSTITUTION"),
    "fees.read": g("INSTITUTION"),
    "fees.manage": g("INSTITUTION"),
    "fees.payment_record": g("INSTITUTION"),
    "fees.payment_reverse": g("INSTITUTION"),
    "fees.concession_manage": g("INSTITUTION"),
    "fees.export": g("INSTITUTION"),
  },
  PRINCIPAL: {
    "profile.read_own": g("OWN"),
    "profile.update_own": g("OWN"),
    "students.read": g("INSTITUTION"),
    "students.create": d("INSTITUTION"),
    "students.update": d("INSTITUTION"),
    "students.delete": d("INSTITUTION"),
    "students.export": d("INSTITUTION"),
    "departments.read": g("INSTITUTION"),
    "departments.manage": d("INSTITUTION"),
    "departments.assign_hod": d("INSTITUTION"),
    "classes.read": g("INSTITUTION"),
    "classes.create": d("INSTITUTION"),
    "classes.assign_staff": d("INSTITUTION"),
    "leetcode.read": g("INSTITUTION"),
    "goals.manage": d("INSTITUTION"),
    "leaderboard.read": g("INSTITUTION"),
    "od_requests.read": g("INSTITUTION"),
    "od_requests.review_staff": d("ASSIGNED"),
    "od_requests.review_hod": d("DEPARTMENT"),
    "od_requests.review_principal": g("INSTITUTION"),
    "od_requests.final_approve": d("INSTITUTION"),
    "od_requests.reassign": d("INSTITUTION"),
    "academics.read": g("INSTITUTION"),
    "academics.manage": d("INSTITUTION"),
    "projects.read": g("INSTITUTION"),
    "projects.verify": d("INSTITUTION"),
    "placements.read": g("INSTITUTION"),
    "placements.manage_opportunities": d("INSTITUTION"),
    "placements.resumes_read": d("INSTITUTION"),
    "certificates.read": g("INSTITUTION"),
    "certificates.verify": d("INSTITUTION"),
    "events.read": g("INSTITUTION"),
    "events.publish": d("INSTITUTION"),
    "reports.read": g("INSTITUTION"),
    "reports.export": d("INSTITUTION"),
    "imports.execute": d("INSTITUTION"),
    "sync.execute": d("INSTITUTION"),
    "directory.sync": d("INSTITUTION"),
    "notifications.manage": d("INSTITUTION"),
    "audit_logs.read": d("INSTITUTION"),
    "audit_logs.archive_clear": d("INSTITUTION"),
    "roles.manage": d("INSTITUTION"),
    "permissions.manage": d("INSTITUTION"),
    "departments.correct": d("INSTITUTION"),
    "system_settings.read": d("INSTITUTION"),
    "system_settings.manage": d("INSTITUTION"),
    "attendance.read": g("INSTITUTION"),
    "attendance.export": g("INSTITUTION"),
    "attendance.sync_execute": d(),
    "attendance.publish": d(),
    "attendance.mapping_manage": d(),
    "attendance.errors_resolve": d(),
    "attendance.correct": d(),
    "sessions.manage": d(),
    "sessions.attendance_mark": d(),
    "exams.manage": d(),
    "exams.marks_enter": d(),
    "exams.marks_verify": g("INSTITUTION"),
    "results.publish": g("INSTITUTION"),
    "results.read": g("INSTITUTION"),
    "staff.read": g("INSTITUTION"),
    "staff.manage": d(),
    "regulations.manage": g("INSTITUTION"),
    "library.read": g("INSTITUTION"),
    "library.manage": d(),
    "hostel.read": g("INSTITUTION"),
    "hostel.manage": d(),
    "transport.read": g("INSTITUTION"),
    "transport.manage": d(),
    "grievances.read": g("INSTITUTION"),
    "grievances.manage": g("INSTITUTION"),
    "grievances.sensitive": d(),
    "documents.request_manage": d(),
    "documents.read": g("INSTITUTION"),
    "documents.upload": d(),
    "documents.verify": g("INSTITUTION"),
    "documents.sensitive": d(),
    "documents.reconcile": d(),
    "fees.read": g("INSTITUTION"),
    "fees.manage": d(),
    "fees.payment_record": d(),
    "fees.payment_reverse": d(),
    "fees.concession_manage": g("INSTITUTION"),
    "fees.export": g("INSTITUTION"),
  },
  HOD: HOD_PERMISSIONS,
  AHOD: HOD_PERMISSIONS,
  STAFF: {
    "profile.read_own": g("OWN"),
    "profile.update_own": g("OWN"),
    "students.read": g("ASSIGNED"),
    "students.create": d("ASSIGNED"),
    "students.update": d("ASSIGNED"),
    "students.delete": d("ASSIGNED"),
    "students.export": g("ASSIGNED"),
    "departments.read": d("DEPARTMENT"),
    "departments.manage": d("DEPARTMENT"),
    "departments.assign_hod": d("INSTITUTION"),
    "classes.read": g("ASSIGNED"),
    "classes.create": d("ASSIGNED"),
    "classes.assign_staff": d("INSTITUTION"),
    "leetcode.read": g("ASSIGNED"),
    "goals.manage": d("ASSIGNED"),
    "leaderboard.read": g("ASSIGNED"),
    "od_requests.read": g("ASSIGNED"),
    "od_requests.review_staff": g("ASSIGNED"),
    "od_requests.review_hod": d("DEPARTMENT"),
    "od_requests.review_principal": d("INSTITUTION"),
    "od_requests.final_approve": d("INSTITUTION"),
    "od_requests.reassign": d("ASSIGNED"),
    "academics.read": g("ASSIGNED"),
    "academics.manage": d("ASSIGNED"),
    "projects.read": g("ASSIGNED"),
    "projects.verify": g("ASSIGNED"),
    "placements.read": d("INSTITUTION"),
    "placements.manage_opportunities": d("INSTITUTION"),
    "placements.resumes_read": d("ASSIGNED"),
    "certificates.read": g("ASSIGNED"),
    "certificates.verify": g("ASSIGNED"),
    "events.read": g("INSTITUTION"),
    "events.publish": d("ASSIGNED"),
    "reports.read": g("ASSIGNED"),
    "reports.export": g("ASSIGNED"),
    "imports.execute": d("INSTITUTION"),
    "sync.execute": d("INSTITUTION"),
    "directory.sync": d("INSTITUTION"),
    "notifications.manage": d("ASSIGNED"),
    "audit_logs.read": d("INSTITUTION"),
    "audit_logs.archive_clear": d("INSTITUTION"),
    "roles.manage": d("INSTITUTION"),
    "permissions.manage": d("INSTITUTION"),
    "departments.correct": d("INSTITUTION"),
    "system_settings.read": d("INSTITUTION"),
    "system_settings.manage": d("INSTITUTION"),
    "attendance.read": g("ASSIGNED"),
    "attendance.export": g("ASSIGNED"),
    "attendance.sync_execute": d(),
    "attendance.publish": d(),
    "attendance.mapping_manage": d(),
    "attendance.errors_resolve": d(),
    "attendance.correct": d(),
    "sessions.manage": g("ASSIGNED"),
    "sessions.attendance_mark": g("ASSIGNED"),
    "exams.manage": d(),
    "exams.marks_enter": g("ASSIGNED"),
    "exams.marks_verify": d(),
    "results.publish": d(),
    "results.read": g("ASSIGNED"),
    "staff.read": d(),
    "staff.manage": d(),
    "regulations.manage": d(),
    "library.read": d(),
    "library.manage": d(),
    "hostel.read": d(),
    "hostel.manage": d(),
    "transport.read": d(),
    "transport.manage": d(),
    "grievances.read": d(),
    "grievances.manage": d(),
    "grievances.sensitive": d(),
    "documents.request_manage": d(),
    "documents.read": g("ASSIGNED"),
    "documents.upload": g("ASSIGNED"),
    "documents.verify": d(),
    "documents.sensitive": d(),
    "documents.reconcile": d(),
    "fees.read": d(),
    "fees.manage": d(),
    "fees.payment_record": d(),
    "fees.payment_reverse": d(),
    "fees.concession_manage": d(),
    "fees.export": d(),
  },
};

/** Read-only reference matrix for STUDENT (enforced via StudentAccount portal guards). */
export const STUDENT_REFERENCE_PERMISSIONS: Readonly<Partial<Record<PermissionKey, RolePermissionEntry>>> = {
  "profile.read_own": g("OWN"),
  "profile.update_own": g("OWN"),
  "students.read": g("OWN"),
  "students.export": g("OWN"),
  "classes.read": g("OWN"),
  "leetcode.read": g("OWN"),
  "goals.manage": g("OWN"),
  "leaderboard.read": g("INSTITUTION"),
  "od_requests.read": g("OWN"),
  "academics.read": g("OWN"),
  "projects.read": g("OWN"),
  "placements.read": g("OWN"),
  "placements.resumes_read": g("OWN"),
  "certificates.read": g("OWN"),
  "events.read": g("INSTITUTION"),
  "reports.read": g("OWN"),
};

/**
 * Prevents accidental lockout of SUPER_ADMIN from core recovery/security permissions
 * and blocks non-SUPER_ADMIN actors from modifying any role permission.
 */
export function validateRolePermissionChange(params: {
  actorRole: AdminRole;
  targetRole: AdminRole;
  permissionKey: string;
  granted: boolean;
  scope: PermissionScope;
}): { ok: true; def: PermissionDefinition } | { ok: false; status: 400 | 403; error: string } {
  if (params.actorRole !== "SUPER_ADMIN") {
    return {
      ok: false,
      status: 403,
      error: "Only SUPER_ADMIN can configure role permissions.",
    };
  }

  const def = PERMISSION_BY_KEY.get(params.permissionKey);
  if (!def) {
    return {
      ok: false,
      status: 400,
      error: `Unknown permission key "${params.permissionKey}".`,
    };
  }

  if (
    params.targetRole === "SUPER_ADMIN" &&
    def.isSystemLocked &&
    (!params.granted || params.scope !== "INSTITUTION")
  ) {
    return {
      ok: false,
      status: 400,
      error: `Permission "${def.key}" is system-locked for SUPER_ADMIN at INSTITUTION scope to prevent lockout.`,
    };
  }

  return { ok: true, def };
}

/** True when `grantedScope` satisfies or exceeds `requiredScope`. */
export function scopeCovers(
  grantedScope: PermissionScope,
  requiredScope: PermissionScope,
): boolean {
  return SCOPE_RANK[grantedScope] >= SCOPE_RANK[requiredScope];
}

/** True when `env.ENABLE_PERMISSION_OVERRIDES === "true"` (disabled by default). */
export function arePermissionOverridesEnabled(): boolean {
  return process.env.ENABLE_PERMISSION_OVERRIDES === "true";
}

/** Group catalog entries by module preserving declaration order. */
export function groupCatalogByModule(): Array<{ module: string; permissions: PermissionDefinition[] }> {
  const map = new Map<string, PermissionDefinition[]>();
  for (const item of PERMISSION_CATALOG) {
    const list = map.get(item.module) ?? [];
    list.push(item);
    map.set(item.module, list);
  }
  return Array.from(map.entries()).map(([module, permissions]) => ({ module, permissions }));
}

/**
 * The OS Office attendance administrator capability set.
 *
 * Deliberately a bundle of existing permission keys rather than a sixth
 * AdminRole: Super Admin grants it to a designated account via
 * AdminPermissionOverride, so OS Office staff get institution-wide attendance
 * authority while Entra configuration, administrator management, database
 * credentials and audit clearing stay gated behind their own roles.
 */
export const OS_OFFICE_ATTENDANCE_BUNDLE: readonly PermissionKey[] = [
  "attendance.read",
  "attendance.export",
  "attendance.sync_execute",
  "attendance.publish",
  "attendance.mapping_manage",
  "attendance.errors_resolve",
  "attendance.correct",
] as const;

export interface PermissionOverrideRow {
  key: string;
  granted: boolean;
  scope: PermissionScope;
  revokedAt?: Date | null;
  expiresAt?: Date | null;
}

/**
 * Lays active per-account overrides on top of a role's grants.
 *
 * Revoked and expired rows are ignored here as well as in SQL, so a stale or
 * over-broad query can never silently widen someone's access.
 */
export function applyPermissionOverrides(
  roleMap: ReadonlyMap<string, RolePermissionEntry>,
  overrides: readonly PermissionOverrideRow[],
  now: Date = new Date(),
): Map<string, RolePermissionEntry> {
  const merged = new Map(roleMap);
  for (const row of overrides) {
    if (row.revokedAt) continue;
    if (row.expiresAt && row.expiresAt.getTime() <= now.getTime()) continue;
    merged.set(row.key, { granted: row.granted, scope: row.scope });
  }
  return merged;
}
