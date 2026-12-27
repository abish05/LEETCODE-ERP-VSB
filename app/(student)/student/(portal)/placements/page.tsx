"use client";

import { useState } from "react";
import { Briefcase, ExternalLink, FileText, Loader2, Plus } from "lucide-react";
import { toast } from "sonner";

import { EmptyState, ErrorState } from "@/components/shared/states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/misc";
import { mutateJson, useApi } from "@/lib/hooks";

interface PlacementsPayload {
  opportunities: Array<{
    id: string;
    title: string;
    kind: string;
    description: string;
    ctcOrStipend: string | null;
    location: string | null;
    applyDeadline: string;
    externalUrl: string | null;
    company: { name: string };
    eligible: boolean;
    ineligibilityReasons: string[];
    alreadyApplied: boolean;
  }>;
  applications: Array<{
    id: string;
    status: string;
    appliedAt: string;
    opportunity: { title: string; company: { name: string } };
  }>;
  resumes: Array<{
    id: string;
    label: string;
    version: number;
    externalUrl: string | null;
    isDefault: boolean;
  }>;
}

export default function StudentPlacementsPage() {
  const { data, error, isLoading, mutate } = useApi<PlacementsPayload>("/api/student/placements");
  const [resumeLabel, setResumeLabel] = useState("");
  const [resumeUrl, setResumeUrl] = useState("");
  const [saving, setSaving] = useState(false);

  async function addResume(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      await mutateJson("/api/student/placements", "POST", {
        action: "ADD_RESUME",
        label: resumeLabel.trim(),
        externalUrl: resumeUrl.trim(),
        isDefault: true,
      });
      toast.success("Resume link saved.");
      setResumeLabel("");
      setResumeUrl("");
      await mutate();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save resume.");
    } finally {
      setSaving(false);
    }
  }

  async function apply(opportunityId: string) {
    const defaultResume = data?.resumes.find((r) => r.isDefault)?.id;
    try {
      await mutateJson("/api/student/placements", "POST", {
        action: "APPLY",
        opportunityId,
        ...(defaultResume ? { resumeId: defaultResume } : {}),
      });
      toast.success("Application submitted.");
      await mutate();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not apply.");
    }
  }

  if (error) return <Card><ErrorState message={error.message} onRetry={() => mutate()} /></Card>;
  if (isLoading || !data) return <Skeleton className="h-64 w-full" />;

  return (
    <div className="animate-in-up space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Placements &amp; Career</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Discover eligible campus opportunities, manage your private resume versions, and track applications.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <FileText className="size-4 text-primary" /> My Resumes (Private)
          </CardTitle>
          <CardDescription>Only you and authorized placement staff can access your resumes.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <form onSubmit={addResume} className="grid gap-2 sm:grid-cols-4">
            <Input required value={resumeLabel} onChange={(e) => setResumeLabel(e.target.value)} placeholder="Label (e.g. SDE Resume v2)" />
            <Input required type="url" value={resumeUrl} onChange={(e) => setResumeUrl(e.target.value)} placeholder="https://drive.google.com/…" className="sm:col-span-2" />
            <Button type="submit" disabled={saving}>
              {saving ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />}
              Save Resume
            </Button>
          </form>
          {data.resumes.length > 0 ? (
            <div className="flex flex-wrap gap-2">
              {data.resumes.map((r) => (
                <Badge key={r.id} variant={r.isDefault ? "success" : "muted"}>
                  {r.label} (v{r.version})
                  {r.externalUrl ? (
                    <a href={r.externalUrl} target="_blank" rel="noopener noreferrer" className="ml-1.5 inline-flex">
                      <ExternalLink className="size-3" />
                    </a>
                  ) : null}
                </Badge>
              ))}
            </div>
          ) : null}
        </CardContent>
      </Card>

      {data.opportunities.length === 0 ? (
        <Card>
          <EmptyState icon={Briefcase} title="No open opportunities yet" description="Published placement and internship drives will appear here." />
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {data.opportunities.map((o) => (
            <Card key={o.id}>
              <CardHeader>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <CardTitle className="text-base">{o.title}</CardTitle>
                    <CardDescription>{o.company.name} · {o.kind}{o.ctcOrStipend ? ` · ${o.ctcOrStipend}` : ""}</CardDescription>
                  </div>
                  <Badge variant={o.alreadyApplied ? "success" : o.eligible ? "navy" : "muted"}>
                    {o.alreadyApplied ? "Applied" : o.eligible ? "Eligible" : "Ineligible"}
                  </Badge>
                </div>
              </CardHeader>
              <CardContent className="space-y-3 text-sm">
                <p className="text-muted-foreground">{o.description}</p>
                {!o.eligible && o.ineligibilityReasons.length > 0 ? (
                  <p className="text-xs text-amber-700 dark:text-amber-400">
                    {o.ineligibilityReasons.join(" ")}
                  </p>
                ) : null}
                <div className="flex items-center justify-between pt-1">
                  <span className="text-xs text-muted-foreground">
                    Deadline: {new Date(o.applyDeadline).toLocaleDateString("en-IN", { dateStyle: "medium" })}
                  </span>
                  {!o.alreadyApplied && o.eligible ? (
                    <Button size="sm" onClick={() => apply(o.id)}>Apply</Button>
                  ) : null}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
