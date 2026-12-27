"use client";

import { ExternalLink, ShieldCheck } from "lucide-react";

import { ErrorState } from "@/components/shared/states";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/misc";
import { useApi } from "@/lib/hooks";

interface PortfolioResponse {
  visibility: string;
  identity: {
    name: string;
    registerNo: string;
    department: string;
    departmentName: string;
    year: string | null;
    section: string | null;
    bio: string | null;
  };
  leetcode: {
    username: string;
    totalSolved: number;
    easySolved: number;
    mediumSolved: number;
    hardSolved: number;
    currentStreak: number;
  };
  github: {
    username: string;
    profileUrl: string;
    provenance: string;
    repositories: Array<{ id: string; name: string; htmlUrl: string; language: string | null; stars: number }>;
  } | null;
  linkedin: {
    profileUrl: string | null;
    headline: string | null;
    skills: string[];
    provenance: string;
  } | null;
  projects: Array<{
    id: string;
    title: string;
    category: string;
    summary: string;
    status: string;
    techStack: string[];
    repoUrl: string | null;
    deploymentUrl: string | null;
  }>;
}

export default function StudentPortfolioPage() {
  const { data, error, isLoading, mutate } = useApi<PortfolioResponse>("/api/student/portfolio");

  if (error) {
    return (
      <Card>
        <ErrorState message={error.message} onRetry={() => mutate()} />
      </Card>
    );
  }
  if (isLoading || !data) return <Skeleton className="h-96 w-full" />;

  return (
    <div className="animate-in-up space-y-6">
      <Card className="overflow-hidden">
        <div className="brand-gradient p-6 text-white">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <Badge variant="navy" className="mb-2 bg-white/15 text-white">
                <ShieldCheck className="mr-1 size-3" /> {data.visibility.replaceAll("_", " ")}
              </Badge>
              <h1 className="text-2xl font-bold">{data.identity.name}</h1>
              <p className="text-sm text-white/75">
                {data.identity.registerNo} · {data.identity.department} ({data.identity.departmentName})
              </p>
              {data.identity.bio ? (
                <p className="mt-3 max-w-2xl text-sm text-white/85">{data.identity.bio}</p>
              ) : null}
            </div>
          </div>
        </div>
      </Card>

      <div className="grid gap-4 md:grid-cols-3">
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <CardTitle className="text-sm">LeetCode</CardTitle>
              <Badge variant="success">API Sourced</Badge>
            </div>
            <CardDescription className="font-mono">{data.leetcode.username}</CardDescription>
          </CardHeader>
          <CardContent className="text-sm">
            <p className="text-2xl font-bold">{data.leetcode.totalSolved} solved</p>
            <p className="mt-1 text-xs text-muted-foreground">
              E {data.leetcode.easySolved} · M {data.leetcode.mediumSolved} · H {data.leetcode.hardSolved} · Streak {data.leetcode.currentStreak}d
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <CardTitle className="text-sm">GitHub</CardTitle>
              <Badge variant="muted">{data.github ? data.github.provenance.replaceAll("_", " ") : "Missing"}</Badge>
            </div>
            <CardDescription>{data.github ? `@${data.github.username}` : "Not connected"}</CardDescription>
          </CardHeader>
          <CardContent className="text-xs">
            {data.github ? (
              <a href={data.github.profileUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-primary hover:underline">
                View GitHub <ExternalLink className="size-3" />
              </a>
            ) : (
              <span className="text-muted-foreground">Connect in My GitHub.</span>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <CardTitle className="text-sm">LinkedIn</CardTitle>
              <Badge variant="muted">{data.linkedin ? data.linkedin.provenance.replaceAll("_", " ") : "Missing"}</Badge>
            </div>
            <CardDescription>{data.linkedin?.headline ?? "Not provided"}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-1">
            {(data.linkedin?.skills ?? []).slice(0, 8).map((s) => (
              <Badge key={s} variant="outline" className="text-[10px]">{s}</Badge>
            ))}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Projects ({data.projects.length})</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {data.projects.length === 0 ? (
            <p className="text-sm text-muted-foreground">No projects added yet.</p>
          ) : (
            data.projects.map((p) => (
              <div key={p.id} className="rounded-lg border border-border p-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-semibold">{p.title}</p>
                    <p className="text-xs text-muted-foreground">{p.category}</p>
                  </div>
                  <Badge variant={p.status === "FACULTY_APPROVED" ? "success" : "navy"}>
                    {p.status.replaceAll("_", " ")}
                  </Badge>
                </div>
                <p className="mt-2 text-sm text-muted-foreground">{p.summary}</p>
              </div>
            ))
          )}
        </CardContent>
      </Card>
    </div>
  );
}
