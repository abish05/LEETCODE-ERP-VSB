import Link from "next/link";
import {
  ArrowRight,
  Bell,
  ClipboardCheck,
  Globe,
  Plane,
  Users,
} from "lucide-react";

import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getCurrentAdmin } from "@/lib/auth-guard";
import { prisma } from "@/lib/prisma";
import { ROLE_META } from "@/lib/roles";

export const dynamic = "force-dynamic";

export default async function FacultyDashboardPage() {
  const admin = await getCurrentAdmin();
  if (!admin) return null;

  const deptWhere = admin.department ? { department: admin.department } : {};
  const [
    studentCount,
    assignmentCount,
    projectReviewsCount,
    odPendingCount,
  ] = await Promise.all([
    prisma.user.count({ where: { ...deptWhere, role: "STUDENT" } }),
    prisma.facultyStudentAssignment.count({
      where: { adminId: admin.id, active: true },
    }),
    prisma.studentProject.count({
      where: {
        status: { in: ["SUBMITTED", "RESUBMITTED", "UNDER_REVIEW"] },
        ...(admin.department ? { owner: { department: admin.department } } : {}),
      },
    }),
    prisma.oDRequest.count({
      where: {
        status: {
          in: ["PENDING_STAFF", "PENDING_HOD", "PENDING_PRINCIPAL", "PENDING_SUPER_ADMIN"],
        },
        ...(admin.department ? { department: admin.department } : {}),
      },
    }),
  ]);

  const roleMeta = ROLE_META[admin.role];

  return (
    <div className="animate-in-up space-y-6">
      <PageHeader
        title="Faculty Dashboard"
        description={`Signed in as ${roleMeta.label}${admin.department ? ` · ${admin.department}` : " · Institution-wide"}.`}
      />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="p-4">
          <p className="text-xs uppercase tracking-wide text-muted-foreground">
            Students in scope
          </p>
          <p className="tabular mt-1 text-2xl font-bold">{studentCount}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs uppercase tracking-wide text-muted-foreground">
            Assigned mentees
          </p>
          <p className="tabular mt-1 text-2xl font-bold">{assignmentCount}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs uppercase tracking-wide text-muted-foreground">
            Project reviews
          </p>
          <p className="tabular mt-1 text-2xl font-bold">{projectReviewsCount}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs uppercase tracking-wide text-muted-foreground">
            OD approvals
          </p>
          <p className="tabular mt-1 text-2xl font-bold">{odPendingCount}</p>
        </Card>
      </div>

      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        <FacultyLinkCard
          icon={Users}
          title="My Students"
          description="Browse students within your authorized department or mentor assignment."
          href="/faculty/students"
          badge="Active"
        />
        <FacultyLinkCard
          icon={ClipboardCheck}
          title="Project Reviews"
          description="Review student project drafts, evidence, and revision history."
          href="/faculty/project-reviews"
          badge="Active"
        />
        <FacultyLinkCard
          icon={Globe}
          title="Deployment Status"
          description="Inspect live deployment reachability and verification status."
          href="/faculty/deployments"
          badge="Active"
        />
        <FacultyLinkCard
          icon={Plane}
          title="OD Approvals"
          description="Approve or request corrections on sequential OD requests."
          href="/faculty/od-approvals"
          badge="Active"
        />
        <FacultyLinkCard
          icon={Bell}
          title="Notifications"
          description="Actionable alerts for submissions and approval queues."
          href="/notifications"
          badge="Active"
        />
      </div>
    </div>
  );
}

function FacultyLinkCard({
  icon: Icon,
  title,
  description,
  href,
  badge,
}: {
  icon: typeof Users;
  title: string;
  description: string;
  href: string;
  badge: string;
}) {
  return (
    <Card>
      <CardHeader className="pb-2">
        <div className="flex items-center justify-between gap-2">
          <CardTitle className="flex items-center gap-2 text-sm">
            <Icon className="size-4 text-primary" />
            {title}
          </CardTitle>
          <Badge variant={badge === "Active" ? "success" : "muted"} className="text-[10px]">
            {badge}
          </Badge>
        </div>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent>
        <Button asChild variant="outline" size="sm" className="w-full">
          <Link href={href}>
            Open <ArrowRight className="ml-auto size-4" />
          </Link>
        </Button>
      </CardContent>
    </Card>
  );
}
