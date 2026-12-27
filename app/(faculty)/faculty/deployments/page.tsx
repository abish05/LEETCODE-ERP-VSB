"use client";

import { ExternalLink, Globe } from "lucide-react";

import { PageHeader } from "@/components/shared/page-header";
import { EmptyState, ErrorState, LoadingRows } from "@/components/shared/states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useApi } from "@/lib/hooks";

interface FacultyDeploymentRow {
  id: string;
  url: string;
  provider: string;
  state: string;
  lastCheckedAt: string | null;
  lastStatusCode: number | null;
  lastLatencyMs: number | null;
  safeErrorCategory: string | null;
  consecutiveFailures: number;
  updatedAt: string;
  project: {
    id: string;
    title: string;
    status: string;
    owner: { name: string; registerNo: string; department: string };
  };
}

function stateVariant(state: string): "success" | "destructive" | "warning" | "navy" | "muted" {
  switch (state) {
    case "FACULTY_APPROVED":
    case "DEPLOYMENT_VERIFIED":
      return "success";
    case "DEPLOYMENT_DOWN":
      return "destructive";
    case "URL_REACHABLE":
    case "REPOSITORY_VERIFIED":
      return "navy";
    case "URL_SUBMITTED":
      return "warning";
    default:
      return "muted";
  }
}

function formatCheckedAt(value: string | null): string {
  if (!value) return "Not checked yet";
  try {
    return new Date(value).toLocaleString("en-IN", {
      dateStyle: "medium",
      timeStyle: "short",
    });
  } catch {
    return "—";
  }
}

export default function FacultyDeploymentsPage() {
  const { data, error, isLoading, mutate } = useApi<{
    deployments: FacultyDeploymentRow[];
  }>("/api/faculty/deployments");

  const deployments = data?.deployments ?? [];

  return (
    <div className="animate-in-up space-y-4">
      <PageHeader
        title="Deployment Status"
        description="Monitor live HTTPS reachability separately from repository verification and faculty approval."
      />

      <Card className="overflow-hidden">
        {error ? (
          <ErrorState message={error.message} onRetry={() => mutate()} />
        ) : isLoading && deployments.length === 0 ? (
          <LoadingRows cols={7} rows={6} />
        ) : deployments.length === 0 ? (
          <EmptyState
            icon={Globe}
            title="No deployments submitted"
            description="No student project deployments exist yet within your authorized scope."
          />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Project & Student</TableHead>
                <TableHead>Provider</TableHead>
                <TableHead>URL</TableHead>
                <TableHead>State</TableHead>
                <TableHead className="text-right">HTTP / Latency</TableHead>
                <TableHead>Last Checked</TableHead>
                <TableHead>Health Note</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {deployments.map((d) => (
                <TableRow key={d.id}>
                  <TableCell>
                    <p className="font-medium">{d.project.title}</p>
                    <p className="font-mono text-xs text-muted-foreground">
                      {d.project.owner.name} · {d.project.owner.registerNo} ·{" "}
                      {d.project.owner.department}
                    </p>
                  </TableCell>
                  <TableCell>
                    <Badge variant="muted" className="text-[10px]">
                      {d.provider}
                    </Badge>
                  </TableCell>
                  <TableCell className="max-w-[220px]">
                    <Button asChild variant="ghost" size="sm" className="h-auto px-1 py-0.5 text-xs">
                      <a
                        href={d.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 truncate"
                      >
                        <span className="truncate">{d.url}</span>
                        <ExternalLink className="size-3 shrink-0" />
                      </a>
                    </Button>
                  </TableCell>
                  <TableCell>
                    <Badge variant={stateVariant(d.state)}>
                      {d.state.replaceAll("_", " ")}
                    </Badge>
                  </TableCell>
                  <TableCell className="tabular text-right text-xs">
                    {d.lastStatusCode ? `${d.lastStatusCode}` : "—"}
                    {d.lastLatencyMs !== null ? ` · ${d.lastLatencyMs} ms` : ""}
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground">
                    {formatCheckedAt(d.lastCheckedAt)}
                  </TableCell>
                  <TableCell className="text-xs">
                    {d.safeErrorCategory ? (
                      <span className="text-destructive">
                        {d.safeErrorCategory.replaceAll("_", " ")}
                        {d.consecutiveFailures > 1 ? ` (${d.consecutiveFailures}×)` : ""}
                      </span>
                    ) : d.lastCheckedAt ? (
                      <span className="text-emerald-700 dark:text-emerald-400">Healthy</span>
                    ) : (
                      <span className="text-muted-foreground">Pending check</span>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Card>
    </div>
  );
}
