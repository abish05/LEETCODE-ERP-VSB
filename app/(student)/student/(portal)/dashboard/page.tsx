"use client";

import Link from "next/link";
import {
  ArrowRight,
  Bell,
  Briefcase,
  Code2,
  Flame,
  FolderGit2,
  Globe,
  Linkedin,
  Plane,
  Trophy,
  User,
} from "lucide-react";

import { ErrorState } from "@/components/shared/states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress, Skeleton } from "@/components/ui/misc";
import { useApi } from "@/lib/hooks";
import { formatNumber, timeAgo } from "@/lib/utils";

interface StudentMeResponse {
  student: {
    registerNo: string;
    name: string;
    department: string;
    departmentName: string;
    year: string | null;
    section: string | null;
    leetcodeUsername: string;
    githubUrl: string | null;
    linkedinUrl: string | null;
  };
  leetcode: {
    totalSolved: number;
    easySolved: number;
    mediumSolved: number;
    hardSolved: number;
    todaySolved: number;
    currentStreak: number;
    maxStreak: number;
    ranking: number | null;
    lastSyncedAt: string | null;
  };
  status: {
    profileCompleteness: number;
    github: string;
    linkedin: string;
    projectsCount: number | null;
    deploymentsCount: number | null;
    odPendingCount: number | null;
    unreadNotificationsCount: number;
    portfolioVisibility: string;
  };
}

export default function StudentDashboardPage() {
  const { data, error, isLoading, mutate } =
    useApi<StudentMeResponse>("/api/student/me");

  if (error) {
    return (
      <Card>
        <ErrorState message={error.message} onRetry={() => mutate()} />
      </Card>
    );
  }

  if (isLoading || !data) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-28 w-full" />
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-24 w-full" />
          ))}
        </div>
      </div>
    );
  }

  const { student, leetcode, status } = data;

  return (
    <div className="animate-in-up space-y-6">
      {/* ── Identity Banner ─────────────────────────────────────────── */}
      <Card className="overflow-hidden">
        <div className="brand-gradient px-6 py-6 text-white">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="text-xs font-medium uppercase tracking-wider text-sky-300">
                Welcome back
              </p>
              <h1 className="mt-1 text-2xl font-bold">{student.name}</h1>
              <p className="mt-1 text-sm text-white/75">
                <span className="font-mono">{student.registerNo}</span> ·{" "}
                {student.department} ({student.departmentName})
                {student.year ? ` · Year ${student.year}` : ""}
                {student.section ? ` · Sec ${student.section}` : ""}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="navy" className="bg-white/15 text-white">
                Portfolio: {status.portfolioVisibility.replace("_", " ")}
              </Badge>
              <Button asChild size="sm" variant="secondary">
                <Link href="/student/profile">
                  <User className="size-3.5" />
                  Edit profile
                </Link>
              </Button>
            </div>
          </div>
        </div>
      </Card>

      {/* ── LeetCode Summary ────────────────────────────────────────── */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="Total Solved" value={formatNumber(leetcode.totalSolved)} icon={Code2} />
        <StatTile label="Solved Today" value={formatNumber(leetcode.todaySolved)} icon={Trophy} />
        <StatTile label="Current Streak" value={`${leetcode.currentStreak}d`} icon={Flame} />
        <StatTile
          label="Last Synced"
          value={leetcode.lastSyncedAt ? timeAgo(leetcode.lastSyncedAt) : "Not synced"}
          icon={Code2}
        />
      </div>

      {/* ── Platform Completeness & Status Cards ────────────────────── */}
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-sm">
              <User className="size-4 text-primary" />
              Profile Completeness
            </CardTitle>
            <CardDescription>{status.profileCompleteness}% complete</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <Progress value={status.profileCompleteness} />
            <Button asChild variant="outline" size="sm" className="w-full">
              <Link href="/student/profile">
                Update profile <ArrowRight className="ml-auto size-4" />
              </Link>
            </Button>
          </CardContent>
        </Card>

        <StatusModuleCard
          icon={FolderGit2}
          title="GitHub"
          status={
            status.github === "OAUTH_CONNECTED"
              ? "OAuth connected (API synced)"
              : status.github === "URL_SUBMITTED"
                ? "URL submitted (public sync)"
                : "Not connected"
          }
          href="/student/github"
          note="Sync public repository metadata or link read-only OAuth."
        />
        <StatusModuleCard
          icon={Linkedin}
          title="LinkedIn"
          status={
            status.linkedin === "FACULTY_VERIFIED"
              ? "Faculty verified"
              : status.linkedin === "URL_SUBMITTED"
                ? "Student-entered profile"
                : "Not provided"
          }
          href="/student/linkedin"
          note="Student-entered profile with optional faculty verification."
        />
        <StatusModuleCard
          icon={Briefcase}
          title="Projects"
          status={`${status.projectsCount ?? 0} active project${(status.projectsCount ?? 0) === 1 ? "" : "s"}`}
          href="/student/projects"
          note="Individual & team submissions with mentor review."
        />
        <StatusModuleCard
          icon={Globe}
          title="Deployments"
          status={`${status.deploymentsCount ?? 0} monitored`}
          href="/student/deployments"
          note="SSRF-safe reachability & verification states."
        />
        <StatusModuleCard
          icon={Plane}
          title="OD Applications"
          status={`${status.odPendingCount ?? 0} in progress`}
          href="/student/od"
          note="Sequential approval: Staff → HOD → Principal."
        />
      </div>

      <Card>
        <CardHeader className="flex-row items-center justify-between gap-2">
          <div>
            <CardTitle className="flex items-center gap-2 text-sm">
              <Bell className="size-4" />
              Notifications &amp; pending actions
            </CardTitle>
            <CardDescription>
              Updates for syncs, reviews, deployments, and OD decisions.
            </CardDescription>
          </div>
          <Button asChild variant="ghost" size="sm">
            <Link href="/student/notifications">View all</Link>
          </Button>
        </CardHeader>
        <CardContent className="text-sm text-muted-foreground">
          {status.unreadNotificationsCount > 0 ? (
            <span>
              You have{" "}
              <strong className="text-foreground">{status.unreadNotificationsCount}</strong>{" "}
              unread notification{status.unreadNotificationsCount === 1 ? "" : "s"}.
            </span>
          ) : (
            "You have no unread notifications right now."
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function StatTile({
  label,
  value,
  icon: Icon,
}: {
  label: string;
  value: string;
  icon: typeof Code2;
}) {
  return (
    <Card className="p-4">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
            {label}
          </p>
          <p className="tabular mt-1 truncate text-xl font-bold">{value}</p>
        </div>
        <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
          <Icon className="size-4" />
        </span>
      </div>
    </Card>
  );
}

function StatusModuleCard({
  icon: Icon,
  title,
  status,
  note,
  href,
}: {
  icon: typeof Code2;
  title: string;
  status: string;
  note: string;
  href: string;
}) {
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="flex items-center gap-2 text-sm">
          <Icon className="size-4 text-primary" />
          {title}
        </CardTitle>
        <CardDescription>{status}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-xs text-muted-foreground">{note}</p>
        <Button asChild variant="outline" size="sm" className="w-full">
          <Link href={href}>
            Open <ArrowRight className="ml-auto size-4" />
          </Link>
        </Button>
      </CardContent>
    </Card>
  );
}
