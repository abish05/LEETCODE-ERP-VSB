"use client";

import { useEffect, useState } from "react";
import {
  ExternalLink,
  FolderGit2,
  GitFork,
  Link2,
  Loader2,
  RefreshCw,
  Star,
  Unlink,
} from "lucide-react";
import { toast } from "sonner";

import { EmptyState, ErrorState } from "@/components/shared/states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/misc";
import { mutateJson, useApi } from "@/lib/hooks";
import { timeAgo } from "@/lib/utils";

interface GitHubResponse {
  oauthConfigured: boolean;
  connection: {
    id: string;
    profileUrl: string;
    username: string;
    isOAuthConnected: boolean;
    scopes: string | null;
    publicReposCount: number | null;
    followersCount: number | null;
    lastSyncedAt: string | null;
    lastSyncError: string | null;
    repositories: Array<{
      id: string;
      name: string;
      htmlUrl: string;
      description: string | null;
      language: string | null;
      stars: number;
      forks: number;
      defaultBranch: string;
      pushedAt: string | null;
    }>;
  } | null;
}

export default function StudentGitHubPage() {
  const { data, error, isLoading, mutate } = useApi<GitHubResponse>("/api/student/github");
  const [profileUrl, setProfileUrl] = useState("");
  const [saving, setSaving] = useState(false);
  const [syncing, setSyncing] = useState(false);

  useEffect(() => {
    if (data?.connection?.profileUrl) {
      setProfileUrl(data.connection.profileUrl);
    }
  }, [data]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      await mutateJson("/api/student/github", "PUT", { profileUrl: profileUrl.trim() });
      toast.success("GitHub profile saved.");
      await mutate();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save GitHub profile.");
    } finally {
      setSaving(false);
    }
  }

  async function sync() {
    setSyncing(true);
    try {
      const res = await mutateJson<{ synced: boolean; reposFetched?: number; error?: string }>(
        "/api/student/github/sync",
        "POST",
      );
      if (res.synced) {
        toast.success(`Synced ${res.reposFetched ?? 0} repositories from GitHub.`);
      } else {
        toast.error(res.error ?? "Sync failed.");
      }
      await mutate();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Sync failed.");
    } finally {
      setSyncing(false);
    }
  }

  async function disconnect() {
    try {
      await mutateJson("/api/student/github", "DELETE");
      setProfileUrl("");
      toast.success("GitHub disconnected.");
      await mutate();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Disconnect failed.");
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

  const conn = data.connection;

  return (
    <div className="animate-in-up space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">My GitHub</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Submit your profile URL or connect read-only via GitHub OAuth to sync public repositories.
          API activity does not prove authorship on its own.
        </p>
      </div>

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="text-base">GitHub Connection</CardTitle>
              <CardDescription>
                {conn
                  ? `Connected as @${conn.username} · Last synced ${conn.lastSyncedAt ? timeAgo(conn.lastSyncedAt) : "never"}`
                  : "Not connected yet"}
              </CardDescription>
            </div>
            {conn ? (
              <Badge variant={conn.isOAuthConnected ? "success" : "navy"}>
                {conn.isOAuthConnected ? "OAuth Verified (read:user)" : "URL Submitted"}
              </Badge>
            ) : null}
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <form onSubmit={save} className="flex flex-wrap items-end gap-3">
            <div className="min-w-[240px] flex-1 space-y-1.5">
              <Label htmlFor="gh-url">GitHub Profile URL or username</Label>
              <Input
                id="gh-url"
                required
                value={profileUrl}
                onChange={(e) => setProfileUrl(e.target.value)}
                placeholder="https://github.com/your-username"
              />
            </div>
            <Button type="submit" disabled={saving}>
              {saving ? <Loader2 className="size-4 animate-spin" /> : <Link2 className="size-4" />}
              Save URL
            </Button>
          </form>

          <div className="flex flex-wrap items-center gap-2 border-t border-border pt-4">
            {data.oauthConfigured ? (
              <Button asChild variant="navy" size="sm">
                <a href="/api/student/github/oauth/start">
                  <FolderGit2 className="size-4" />
                  {conn?.isOAuthConnected ? "Reconnect OAuth" : "Connect with GitHub OAuth"}
                </a>
              </Button>
            ) : (
              <Badge variant="muted">OAuth App not configured in this environment</Badge>
            )}
            {conn ? (
              <>
                <Button variant="outline" size="sm" onClick={sync} disabled={syncing}>
                  <RefreshCw className={syncing ? "size-4 animate-spin" : "size-4"} />
                  Sync repositories
                </Button>
                <Button variant="ghost" size="sm" onClick={disconnect} className="text-destructive">
                  <Unlink className="size-4" />
                  Disconnect
                </Button>
              </>
            ) : null}
          </div>

          {conn?.lastSyncError ? (
            <p className="text-xs text-destructive">Last sync error: {conn.lastSyncError}</p>
          ) : null}
        </CardContent>
      </Card>

      {conn ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">
              Public Repositories ({conn.repositories.length})
            </CardTitle>
            <CardDescription>
              Public repos count: {conn.publicReposCount ?? "—"} · Followers: {conn.followersCount ?? "—"}
            </CardDescription>
          </CardHeader>
          <CardContent>
            {conn.repositories.length === 0 ? (
              <EmptyState
                icon={FolderGit2}
                title="No repositories synced yet"
                description="Click 'Sync repositories' to fetch public repository metadata from the official GitHub API."
              />
            ) : (
              <div className="grid gap-3 md:grid-cols-2">
                {conn.repositories.map((repo) => (
                  <div key={repo.id} className="rounded-lg border border-border p-4">
                    <div className="flex items-start justify-between gap-2">
                      <a
                        href={repo.htmlUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-center gap-1.5 font-semibold hover:underline"
                      >
                        {repo.name}
                        <ExternalLink className="size-3.5 text-muted-foreground" />
                      </a>
                      {repo.language ? <Badge variant="muted">{repo.language}</Badge> : null}
                    </div>
                    {repo.description ? (
                      <p className="mt-1.5 line-clamp-2 text-xs text-muted-foreground">
                        {repo.description}
                      </p>
                    ) : null}
                    <div className="mt-3 flex items-center gap-4 text-xs text-muted-foreground">
                      <span className="inline-flex items-center gap-1">
                        <Star className="size-3.5" /> {repo.stars}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <GitFork className="size-3.5" /> {repo.forks}
                      </span>
                      <span>Branch: {repo.defaultBranch}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
