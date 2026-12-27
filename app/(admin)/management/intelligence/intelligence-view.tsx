"use client";

import { useMemo, useState } from "react";
import {
  Briefcase,
  Download,
  GitBranch,
  Globe,
  Linkedin,
  Plane,
  ShieldCheck,
  Users,
} from "lucide-react";

import { PageHeader } from "@/components/shared/page-header";
import { ErrorState } from "@/components/shared/states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/misc";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useApi } from "@/lib/hooks";
import { buildQuery, formatNumber } from "@/lib/utils";

interface IntelligencePayload {
  generatedAt: string;
  scopeDepartment: string;
  availableDepartments: string[];
  adoption: {
    totalStudents: number;
    activatedStudents: number;
    githubConnected: number;
    githubOAuth: number;
    linkedinSubmitted: number;
    linkedinVerified: number;
    studentsWithProjects: number;
    studentsWithoutProjects: number;
  };
  projects: { total: number; byStatus: Record<string, number> };
  deployments: { total: number; byState: Record<string, number> };
  od: { total: number; byStatus: Record<string, number> };
}

function pct(num: number, denom: number): string {
  if (!denom || denom <= 0) return "0%";
  return `${Math.round((num / denom) * 100)}%`;
}

export function IntelligenceView({
  initialDepartment,
  isScoped,
}: {
  initialDepartment: string;
  isScoped: boolean;
}) {
  const [department, setDepartment] = useState(initialDepartment);

  const query = useMemo(
    () => buildQuery(department !== "ALL" ? { department } : {}),
    [department],
  );
  const csvHref = `/api/management/intelligence${buildQuery({
    ...(department !== "ALL" ? { department } : {}),
    format: "csv",
  })}`;

  const { data, error, isLoading, mutate } = useApi<IntelligencePayload>(
    `/api/management/intelligence${query}`,
  );

  const kpis = data
    ? [
        {
          label: "Total Students",
          value: formatNumber(data.adoption.totalStudents),
          sub: `${formatNumber(data.adoption.activatedStudents)} portal activated (${pct(data.adoption.activatedStudents, data.adoption.totalStudents)})`,
          icon: Users,
        },
        {
          label: "GitHub Connected",
          value: formatNumber(data.adoption.githubConnected),
          sub: `${formatNumber(data.adoption.githubOAuth)} OAuth verified · URL vs OAuth tracked separately`,
          icon: GitBranch,
        },
        {
          label: "LinkedIn Profiles",
          value: formatNumber(data.adoption.linkedinSubmitted),
          sub: `${formatNumber(data.adoption.linkedinVerified)} faculty verified`,
          icon: Linkedin,
        },
        {
          label: "Projects Coverage",
          value: formatNumber(data.adoption.studentsWithProjects),
          sub: `${formatNumber(data.adoption.studentsWithoutProjects)} students without active projects`,
          icon: Briefcase,
        },
        {
          label: "Deployments Tracked",
          value: formatNumber(data.deployments.total),
          sub: `${formatNumber(data.deployments.byState.DEPLOYMENT_DOWN ?? 0)} currently down`,
          icon: Globe,
        },
        {
          label: "OD Applications",
          value: formatNumber(data.od.total),
          sub: `${formatNumber(data.od.byStatus.APPROVED ?? 0)} approved`,
          icon: Plane,
        },
      ]
    : [];

  return (
    <div className="animate-in-up space-y-6">
      <PageHeader
        title="Platform Intelligence"
        description="Unified student adoption, GitHub, LinkedIn, project verification, live deployment, and OD metrics."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Select
              value={department}
              onValueChange={setDepartment}
              disabled={isScoped}
            >
              <SelectTrigger className="w-40">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {!isScoped ? <SelectItem value="ALL">All departments</SelectItem> : null}
                {(data?.availableDepartments ?? (isScoped ? [initialDepartment] : [])).map(
                  (dept) => (
                    <SelectItem key={dept} value={dept}>
                      {dept}
                    </SelectItem>
                  ),
                )}
              </SelectContent>
            </Select>
            <Button asChild variant="outline">
              <a href={csvHref}>
                <Download className="size-4" /> Export CSV
              </a>
            </Button>
          </div>
        }
      />

      {error ? (
        <Card>
          <ErrorState message={error.message} onRetry={() => mutate()} />
        </Card>
      ) : isLoading && !data ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-28 w-full" />
          ))}
        </div>
      ) : data ? (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {kpis.map((item) => {
              const Icon = item.icon;
              return (
                <Card key={item.label}>
                  <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                    <CardTitle className="text-sm font-medium text-muted-foreground">
                      {item.label}
                    </CardTitle>
                    <Icon className="size-4 text-muted-foreground" />
                  </CardHeader>
                  <CardContent>
                    <div className="tabular text-2xl font-bold">{item.value}</div>
                    <p className="mt-1 text-xs text-muted-foreground">{item.sub}</p>
                  </CardContent>
                </Card>
              );
            })}
          </div>

          <div className="grid gap-4 lg:grid-cols-3">
            <BreakdownCard
              title="Projects by Status"
              total={data.projects.total}
              entries={Object.entries(data.projects.byStatus)}
            />
            <BreakdownCard
              title="Deployments by State"
              total={data.deployments.total}
              entries={Object.entries(data.deployments.byState)}
            />
            <BreakdownCard
              title="OD Requests by Status"
              total={data.od.total}
              entries={Object.entries(data.od.byStatus)}
            />
          </div>

          <Card className="border-dashed">
            <CardContent className="flex flex-wrap items-center justify-between gap-3 py-4 text-xs text-muted-foreground">
              <div className="flex items-center gap-2">
                <ShieldCheck className="size-4 text-primary" />
                <span>
                  Provenance policy: GitHub URL submissions, OAuth-verified connections, LinkedIn
                  self-reports, automated reachability checks, and faculty approvals are tracked as
                  distinct signals.
                </span>
              </div>
              <Badge variant="muted">
                Scope: {data.scopeDepartment} · Updated{" "}
                {new Date(data.generatedAt).toLocaleString("en-IN", {
                  dateStyle: "medium",
                  timeStyle: "short",
                })}
              </Badge>
            </CardContent>
          </Card>
        </>
      ) : null}
    </div>
  );
}

function BreakdownCard({
  title,
  total,
  entries,
}: {
  title: string;
  total: number;
  entries: Array<[string, number]>;
}) {
  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-base">{title}</CardTitle>
        <CardDescription>{formatNumber(total)} total records</CardDescription>
      </CardHeader>
      <CardContent>
        {entries.length === 0 ? (
          <p className="text-xs text-muted-foreground">No records in this scope yet.</p>
        ) : (
          <div className="space-y-2">
            {entries
              .sort((a, b) => b[1] - a[1])
              .map(([key, count]) => (
                <div key={key} className="flex items-center justify-between text-sm">
                  <span className="text-muted-foreground">{key.replaceAll("_", " ")}</span>
                  <span className="tabular font-semibold">{formatNumber(count)}</span>
                </div>
              ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
