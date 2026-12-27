"use client";

import { useState } from "react";
import { Globe, Loader2, RefreshCw } from "lucide-react";
import { toast } from "sonner";

import { EmptyState, ErrorState } from "@/components/shared/states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/misc";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { mutateJson, useApi } from "@/lib/hooks";
import { timeAgo } from "@/lib/utils";

interface DeploymentRow {
  id: string;
  url: string;
  provider: string;
  state: string;
  lastCheckedAt: string | null;
  lastStatusCode: number | null;
  lastLatencyMs: number | null;
  safeErrorCategory: string | null;
  project: { id: string; title: string };
}

export default function StudentDeploymentsPage() {
  const { data, error, isLoading, mutate } = useApi<{ deployments: DeploymentRow[] }>(
    "/api/student/deployments",
  );
  const [checkingId, setCheckingId] = useState<string | null>(null);

  async function runCheck(id: string) {
    setCheckingId(id);
    try {
      const res = await mutateJson<{ reachable: boolean; state: string; safeErrorCategory?: string }>(
        `/api/student/deployments/${id}/check`,
        "POST",
      );
      if (res.reachable) {
        toast.success(`Deployment reachable (${res.state}).`);
      } else {
        toast.warning(`Unreachable (${res.safeErrorCategory ?? "ERROR"}).`);
      }
      await mutate();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Health check failed.");
    } finally {
      setCheckingId(null);
    }
  }

  if (error) {
    return (
      <Card>
        <ErrorState message={error.message} onRetry={() => mutate()} />
      </Card>
    );
  }
  if (isLoading || !data) return <Skeleton className="h-72 w-full" />;

  return (
    <div className="animate-in-up space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Deployments</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          SSRF-safe HTTPS health checks. Reachability does not equal authorship or faculty approval.
        </p>
      </div>

      <Card className="overflow-hidden">
        <CardHeader>
          <CardTitle className="text-base">Monitored URLs</CardTitle>
          <CardDescription>
            Register deployment URLs via your Projects page.
          </CardDescription>
        </CardHeader>
        {data.deployments.length === 0 ? (
          <CardContent>
            <EmptyState
              icon={Globe}
              title="No deployments registered"
              description="Add a live HTTPS deployment URL when creating or editing a project."
            />
          </CardContent>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Project</TableHead>
                <TableHead>URL</TableHead>
                <TableHead>Provider</TableHead>
                <TableHead>State</TableHead>
                <TableHead>Last Check</TableHead>
                <TableHead className="text-right">Action</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.deployments.map((d) => (
                <TableRow key={d.id}>
                  <TableCell className="font-medium text-xs">{d.project.title}</TableCell>
                  <TableCell className="max-w-[240px] truncate font-mono text-xs">
                    <a href={d.url} target="_blank" rel="noopener noreferrer" className="hover:underline">
                      {d.url}
                    </a>
                  </TableCell>
                  <TableCell><Badge variant="muted">{d.provider}</Badge></TableCell>
                  <TableCell>
                    <Badge
                      variant={
                        d.state === "FACULTY_APPROVED" || d.state === "URL_REACHABLE"
                          ? "success"
                          : d.state === "DEPLOYMENT_DOWN"
                            ? "destructive"
                            : "outline"
                      }
                    >
                      {d.state.replaceAll("_", " ")}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground">
                    {d.lastCheckedAt
                      ? `${timeAgo(d.lastCheckedAt)}${d.lastStatusCode ? ` (${d.lastStatusCode})` : ""}`
                      : "Never checked"}
                  </TableCell>
                  <TableCell className="text-right">
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={checkingId === d.id}
                      onClick={() => runCheck(d.id)}
                    >
                      {checkingId === d.id ? (
                        <Loader2 className="size-3.5 animate-spin" />
                      ) : (
                        <RefreshCw className="size-3.5" />
                      )}
                      Check now
                    </Button>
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
