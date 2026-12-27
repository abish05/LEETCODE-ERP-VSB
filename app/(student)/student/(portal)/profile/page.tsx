"use client";

import { useEffect, useState } from "react";
import { Loader2, Lock, Save } from "lucide-react";
import { toast } from "sonner";

import { ErrorState } from "@/components/shared/states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/misc";
import { mutateJson, useApi } from "@/lib/hooks";

interface MeResponse {
  student: {
    registerNo: string;
    name: string;
    department: string;
    departmentName: string;
    year: string | null;
    section: string | null;
    leetcodeUsername: string;
    verifiedEmail: string | null;
    bio: string | null;
    githubUrl: string | null;
    linkedinUrl: string | null;
  };
}

export default function StudentProfilePage() {
  const { data, error, isLoading, mutate } = useApi<MeResponse>("/api/student/me");
  const [bio, setBio] = useState("");
  const [githubUrl, setGithubUrl] = useState("");
  const [linkedinUrl, setLinkedinUrl] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!data) return;
    setBio(data.student.bio ?? "");
    setGithubUrl(data.student.githubUrl ?? "");
    setLinkedinUrl(data.student.linkedinUrl ?? "");
  }, [data]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      await mutateJson("/api/student/profile", "PATCH", {
        bio: bio.trim(),
        githubUrl: githubUrl.trim(),
        linkedinUrl: linkedinUrl.trim(),
      });
      await mutate();
      toast.success("Profile updated.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save profile.");
    } finally {
      setSaving(false);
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

  const s = data.student;

  return (
    <div className="animate-in-up space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">My Profile</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Institutional identity fields are managed by college administrators.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Lock className="size-4 text-muted-foreground" />
            Verified Institutional Identity
          </CardTitle>
          <CardDescription>Read-only fields sourced from the canonical record.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <ReadOnlyField label="Full Name" value={s.name} />
          <ReadOnlyField label="Register Number" value={s.registerNo} mono />
          <ReadOnlyField label="Department" value={`${s.department} — ${s.departmentName}`} />
          <ReadOnlyField label="Year / Section" value={`${s.year ? `Year ${s.year}` : "—"} / ${s.section ? `Sec ${s.section}` : "—"}`} />
          <ReadOnlyField label="LeetCode Handle" value={s.leetcodeUsername} mono />
          <ReadOnlyField label="Verified M365 Email" value={s.verifiedEmail ?? "Linked via activation code"} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Student-Submitted Profile Details</CardTitle>
          <CardDescription>
            Fields below are clearly labelled <Badge variant="muted">Student-submitted</Badge> until verified.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={save} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="st-bio">Short bio (max 500 characters)</Label>
              <textarea
                id="st-bio"
                rows={3}
                maxLength={500}
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                placeholder="Tell faculty about your interests, strengths, and goals…"
                className="flex w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="st-gh">GitHub Profile URL</Label>
                <Input
                  id="st-gh"
                  type="url"
                  value={githubUrl}
                  onChange={(e) => setGithubUrl(e.target.value)}
                  placeholder="https://github.com/your-username"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="st-li">LinkedIn Profile URL</Label>
                <Input
                  id="st-li"
                  type="url"
                  value={linkedinUrl}
                  onChange={(e) => setLinkedinUrl(e.target.value)}
                  placeholder="https://www.linkedin.com/in/your-handle"
                />
              </div>
            </div>

            <Button type="submit" disabled={saving}>
              {saving ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}
              Save profile
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}

function ReadOnlyField({
  label,
  value,
  mono,
}: {
  label: string;
  value: string;
  mono?: boolean;
}) {
  return (
    <div className="rounded-lg border border-border bg-secondary/35 p-3">
      <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
        {label}
      </p>
      <p className={`mt-1 text-sm font-medium ${mono ? "font-mono" : ""}`}>{value}</p>
    </div>
  );
}
