"use client";

import { useState } from "react";
import { Archive, Briefcase, ExternalLink, Loader2, Pencil, Plus, Send } from "lucide-react";
import { toast } from "sonner";

import { EmptyState, ErrorState } from "@/components/shared/states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox, Skeleton } from "@/components/ui/misc";
import { mutateJson, useApi } from "@/lib/hooks";

interface ProjectRow {
  id: string;
  title: string;
  category: string;
  summary: string;
  techStack: string[];
  repoUrl: string | null;
  deploymentUrl: string | null;
  status: string;
  reviewComment: string | null;
  version: number;
  deployments: Array<{ id: string; url: string; state: string; provider: string }>;
}

export default function StudentProjectsPage() {
  const { data, error, isLoading, mutate } = useApi<{ projects: ProjectRow[] }>(
    "/api/student/projects",
  );
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState("Web Application");
  const [summary, setSummary] = useState("");
  const [problemStatement, setProblemStatement] = useState("");
  const [useCase, setUseCase] = useState("");
  const [targetUsers, setTargetUsers] = useState("");
  const [tech, setTech] = useState("");
  const [repoUrl, setRepoUrl] = useState("");
  const [deploymentUrl, setDeploymentUrl] = useState("");
  const [isTeam, setIsTeam] = useState(false);
  const [submitNow, setSubmitNow] = useState(false);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const [editing, setEditing] = useState<ProjectRow | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editSummary, setEditSummary] = useState("");
  const [editTech, setEditTech] = useState("");
  const [editRepoUrl, setEditRepoUrl] = useState("");
  const [editDeploymentUrl, setEditDeploymentUrl] = useState("");
  const [editSaving, setEditSaving] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  function openEdit(p: ProjectRow) {
    setEditing(p);
    setEditTitle(p.title);
    setEditSummary(p.summary);
    setEditTech(p.techStack.join(", "));
    setEditRepoUrl(p.repoUrl ?? "");
    setEditDeploymentUrl(p.deploymentUrl ?? "");
    setEditError(null);
  }

  async function saveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editing) return;
    setEditError(null);
    if (editTitle.trim().length < 3) {
      setEditError("Project title must be at least 3 characters.");
      return;
    }
    if (editSummary.trim().length < 10) {
      setEditError("Summary must be at least 10 characters.");
      return;
    }
    setEditSaving(true);
    try {
      await mutateJson(`/api/student/projects/${editing.id}`, "PATCH", {
        action: "SAVE",
        title: editTitle.trim(),
        summary: editSummary.trim(),
        techStack: editTech.split(",").map((t) => t.trim()).filter(Boolean),
        repoUrl: editRepoUrl.trim(),
        deploymentUrl: editDeploymentUrl.trim(),
      });
      toast.success("Project changes saved.");
      setEditing(null);
      await mutate();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not save changes.";
      setEditError(msg);
      toast.error(msg);
    } finally {
      setEditSaving(false);
    }
  }

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);

    if (title.trim().length < 3) {
      setFormError("Project title must be at least 3 characters.");
      return;
    }
    if (category.trim().length < 2) {
      setFormError("Category must be at least 2 characters.");
      return;
    }
    if (summary.trim().length < 10) {
      setFormError("Summary must be at least 10 characters.");
      return;
    }

    setSaving(true);
    try {
      await mutateJson("/api/student/projects", "POST", {
        title: title.trim(),
        category: category.trim(),
        summary: summary.trim(),
        ...(problemStatement.trim() ? { problemStatement: problemStatement.trim() } : {}),
        ...(useCase.trim() ? { useCase: useCase.trim() } : {}),
        ...(targetUsers.trim() ? { targetUsers: targetUsers.trim() } : {}),
        techStack: tech.split(",").map((t) => t.trim()).filter(Boolean),
        repoUrl: repoUrl.trim(),
        deploymentUrl: deploymentUrl.trim(),
        isTeam,
        submitNow,
      });
      toast.success(submitNow ? "Project submitted for review." : "Project draft saved.");
      setOpen(false);
      setTitle("");
      setSummary("");
      setProblemStatement("");
      setUseCase("");
      setTargetUsers("");
      setTech("");
      setRepoUrl("");
      setDeploymentUrl("");
      setFormError(null);
      await mutate();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not create project.";
      setFormError(msg);
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  }

  async function submitAction(id: string, action: "SUBMIT" | "RESUBMIT" | "ARCHIVE") {
    setBusyId(id);
    try {
      await mutateJson(`/api/student/projects/${id}`, "PATCH", { action });
      const labels = {
        SUBMIT: "Project submitted.",
        RESUBMIT: "Project resubmitted.",
        ARCHIVE: "Project archived.",
      };
      toast.success(labels[action]);
      await mutate();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Action failed.");
    } finally {
      setBusyId(null);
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

  const projects = data.projects;

  return (
    <div className="animate-in-up space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">My Projects</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Manage individual and team projects through faculty review and verification.
          </p>
        </div>
        <Button onClick={() => setOpen(true)}>
          <Plus className="size-4" />
          New project
        </Button>
      </div>

      {projects.length === 0 ? (
        <Card>
          <EmptyState
            icon={Briefcase}
            title="No projects yet"
            description="Create a project draft with your repository and live HTTPS deployment URL."
          />
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {projects.map((p) => (
            <Card key={p.id}>
              <CardHeader>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <CardTitle className="text-base">{p.title}</CardTitle>
                    <CardDescription>
                      {p.category} · v{p.version}
                    </CardDescription>
                  </div>
                  <Badge
                    variant={
                      p.status === "FACULTY_APPROVED"
                        ? "success"
                        : p.status === "REJECTED"
                          ? "destructive"
                          : p.status === "CHANGES_REQUESTED"
                            ? "warning"
                            : "navy"
                    }
                  >
                    {p.status.replaceAll("_", " ")}
                  </Badge>
                </div>
              </CardHeader>
              <CardContent className="space-y-3">
                <p className="text-sm text-muted-foreground">{p.summary}</p>
                <div className="flex flex-wrap gap-1.5">
                  {p.techStack.map((t) => (
                    <Badge key={t} variant="muted" className="text-[10px]">
                      {t}
                    </Badge>
                  ))}
                </div>
                {p.reviewComment ? (
                  <p className="rounded-md bg-secondary/50 px-3 py-2 text-xs">
                    <strong>Faculty feedback:</strong> {p.reviewComment}
                  </p>
                ) : null}
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {p.repoUrl ? (
                    <Button asChild variant="outline" size="sm">
                      <a href={p.repoUrl} target="_blank" rel="noopener noreferrer">
                        <ExternalLink className="size-3.5" /> Repo
                      </a>
                    </Button>
                  ) : null}
                  {p.deploymentUrl ? (
                    <Button asChild variant="outline" size="sm">
                      <a href={p.deploymentUrl} target="_blank" rel="noopener noreferrer">
                        <ExternalLink className="size-3.5" /> Live URL
                      </a>
                    </Button>
                  ) : null}
                  {p.status === "DRAFT" || p.status === "CHANGES_REQUESTED" ? (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busyId === p.id}
                      onClick={() => openEdit(p)}
                    >
                      <Pencil className="size-3.5" /> Edit
                    </Button>
                  ) : null}
                  {p.status === "DRAFT" ? (
                    <Button
                      size="sm"
                      disabled={busyId === p.id}
                      onClick={() => submitAction(p.id, "SUBMIT")}
                    >
                      <Send className="size-3.5" /> Submit
                    </Button>
                  ) : null}
                  {p.status === "CHANGES_REQUESTED" ? (
                    <Button
                      size="sm"
                      disabled={busyId === p.id}
                      onClick={() => submitAction(p.id, "RESUBMIT")}
                    >
                      <Send className="size-3.5" /> Resubmit
                    </Button>
                  ) : null}
                  {p.status === "DRAFT" ||
                  p.status === "CHANGES_REQUESTED" ||
                  p.status === "REJECTED" ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={busyId === p.id}
                      className="text-muted-foreground"
                      onClick={() => submitAction(p.id, "ARCHIVE")}
                    >
                      <Archive className="size-3.5" /> Archive
                    </Button>
                  ) : null}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <Dialog
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) setFormError(null);
        }}
      >
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>New project</DialogTitle>
            <DialogDescription>
              Visibility defaults to INSTITUTION_ONLY. Deployment URLs must be public HTTPS.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={create} className="space-y-3.5">
            {formError ? (
              <div className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                {formError}
              </div>
            ) : null}
            <div className="space-y-1.5">
              <Label htmlFor="pr-title">Title * (min 3 chars)</Label>
              <Input
                id="pr-title"
                required
                minLength={3}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pr-cat">Category * (min 2 chars)</Label>
              <Input
                id="pr-cat"
                required
                minLength={2}
                value={category}
                onChange={(e) => setCategory(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label htmlFor="pr-sum">Summary * (min 10 chars)</Label>
                <span className="text-[11px] text-muted-foreground">
                  {summary.trim().length}/10+
                </span>
              </div>
              <textarea
                id="pr-sum"
                required
                minLength={10}
                rows={3}
                value={summary}
                onChange={(e) => setSummary(e.target.value)}
                placeholder="Briefly describe what your project does and the stack you used…"
                className="flex w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pr-problem">Problem statement (optional)</Label>
              <textarea
                id="pr-problem"
                rows={2}
                value={problemStatement}
                onChange={(e) => setProblemStatement(e.target.value)}
                placeholder="What problem does this project solve?"
                className="flex w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="pr-usecase">Real-world use case</Label>
                <Input
                  id="pr-usecase"
                  value={useCase}
                  onChange={(e) => setUseCase(e.target.value)}
                  placeholder="Campus attendance, hospital queue…"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="pr-target">Target users</Label>
                <Input
                  id="pr-target"
                  value={targetUsers}
                  onChange={(e) => setTargetUsers(e.target.value)}
                  placeholder="Students, faculty, clinics…"
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pr-tech">Tech stack (comma-separated)</Label>
              <Input id="pr-tech" value={tech} onChange={(e) => setTech(e.target.value)} placeholder="Next.js, Prisma, PostgreSQL" />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="pr-repo">GitHub URL</Label>
                <Input id="pr-repo" type="url" value={repoUrl} onChange={(e) => setRepoUrl(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="pr-dep">Live HTTPS URL</Label>
                <Input id="pr-dep" type="url" value={deploymentUrl} onChange={(e) => setDeploymentUrl(e.target.value)} />
              </div>
            </div>
            <div className="flex flex-wrap gap-5 pt-1 text-xs">
              <label className="flex items-center gap-2">
                <Checkbox checked={isTeam} onCheckedChange={(v) => setIsTeam(Boolean(v))} /> Team project
              </label>
              <label className="flex items-center gap-2">
                <Checkbox checked={submitNow} onCheckedChange={(v) => setSubmitNow(Boolean(v))} /> Submit immediately for review
              </label>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={saving}>
                {saving ? <Loader2 className="size-4 animate-spin" /> : null}
                Create project
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog
        open={Boolean(editing)}
        onOpenChange={(next) => {
          if (!next) {
            setEditing(null);
            setEditError(null);
          }
        }}
      >
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Edit project</DialogTitle>
            <DialogDescription>
              Update your draft or respond to requested corrections before resubmitting.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={saveEdit} className="space-y-3.5">
            {editError ? (
              <div className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                {editError}
              </div>
            ) : null}
            <div className="space-y-1.5">
              <Label htmlFor="ep-title">Title * (min 3 chars)</Label>
              <Input
                id="ep-title"
                required
                minLength={3}
                value={editTitle}
                onChange={(e) => setEditTitle(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label htmlFor="ep-sum">Summary * (min 10 chars)</Label>
                <span className="text-[11px] text-muted-foreground">
                  {editSummary.trim().length}/10+
                </span>
              </div>
              <textarea
                id="ep-sum"
                required
                minLength={10}
                rows={3}
                value={editSummary}
                onChange={(e) => setEditSummary(e.target.value)}
                className="flex w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ep-tech">Tech stack (comma-separated)</Label>
              <Input id="ep-tech" value={editTech} onChange={(e) => setEditTech(e.target.value)} />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="ep-repo">GitHub URL</Label>
                <Input id="ep-repo" type="url" value={editRepoUrl} onChange={(e) => setEditRepoUrl(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="ep-dep">Live HTTPS URL</Label>
                <Input id="ep-dep" type="url" value={editDeploymentUrl} onChange={(e) => setEditDeploymentUrl(e.target.value)} />
              </div>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setEditing(null)}>Cancel</Button>
              <Button type="submit" disabled={editSaving}>
                {editSaving ? <Loader2 className="size-4 animate-spin" /> : null}
                Save changes
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
