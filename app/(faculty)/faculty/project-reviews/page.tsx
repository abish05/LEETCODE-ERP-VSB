"use client";

import { useMemo, useState } from "react";
import {
  CheckCircle2,
  ClipboardCheck,
  ExternalLink,
  Loader2,
  MessageSquareWarning,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";

import { PageHeader } from "@/components/shared/page-header";
import { EmptyState, ErrorState, LoadingRows } from "@/components/shared/states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { mutateJson, useApi } from "@/lib/hooks";
import { buildQuery } from "@/lib/utils";

type ReviewDecision =
  | "UNDER_REVIEW"
  | "CHANGES_REQUESTED"
  | "FACULTY_APPROVED"
  | "REJECTED";

interface ProjectReviewRow {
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
  submittedAt: string | null;
  updatedAt: string;
  owner: { id: string; registerNo: string; name: string; department: string };
  verifications: Array<{ dimension: string; source: string; verified: boolean }>;
  deployments: Array<{
    id: string;
    url: string;
    state: string;
    provider: string;
    lastCheckedAt: string | null;
  }>;
}

const STATUS_OPTIONS = [
  { value: "all", label: "All submitted" },
  { value: "SUBMITTED", label: "Submitted" },
  { value: "RESUBMITTED", label: "Resubmitted" },
  { value: "UNDER_REVIEW", label: "Under review" },
  { value: "CHANGES_REQUESTED", label: "Changes requested" },
  { value: "FACULTY_APPROVED", label: "Faculty approved" },
  { value: "REJECTED", label: "Rejected" },
];

function statusVariant(status: string): "success" | "destructive" | "warning" | "navy" | "muted" {
  switch (status) {
    case "FACULTY_APPROVED":
      return "success";
    case "REJECTED":
      return "destructive";
    case "CHANGES_REQUESTED":
      return "warning";
    case "SUBMITTED":
    case "RESUBMITTED":
    case "UNDER_REVIEW":
      return "navy";
    default:
      return "muted";
  }
}

function canReview(status: string): boolean {
  return status === "SUBMITTED" || status === "RESUBMITTED" || status === "UNDER_REVIEW";
}

function formatDateTime(value: string | null): string {
  if (!value) return "—";
  try {
    return new Date(value).toLocaleString("en-IN", {
      dateStyle: "medium",
      timeStyle: "short",
    });
  } catch {
    return "—";
  }
}

export default function FacultyProjectReviewsPage() {
  const [statusFilter, setStatusFilter] = useState("all");
  const [selected, setSelected] = useState<ProjectReviewRow | null>(null);
  const [decision, setDecision] = useState<ReviewDecision>("FACULTY_APPROVED");
  const [comment, setComment] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const query = useMemo(
    () => buildQuery({ status: statusFilter }),
    [statusFilter],
  );

  const { data, error, isLoading, mutate } = useApi<{
    projects: ProjectReviewRow[];
  }>(`/api/faculty/project-reviews${query}`);

  const projects = data?.projects ?? [];

  function openReview(project: ProjectReviewRow, nextDecision: ReviewDecision) {
    setSelected(project);
    setDecision(nextDecision);
    setComment("");
  }

  async function submitDecision(e: React.FormEvent) {
    e.preventDefault();
    if (!selected) return;

    const trimmed = comment.trim();
    if (
      (decision === "CHANGES_REQUESTED" || decision === "REJECTED") &&
      trimmed.length < 5
    ) {
      toast.error("Please provide a comment of at least 5 characters.");
      return;
    }

    setSubmitting(true);
    try {
      await mutateJson(`/api/faculty/project-reviews/${selected.id}/decision`, "POST", {
        decision,
        ...(trimmed ? { comment: trimmed } : {}),
      });
      toast.success(`Project updated to ${decision.replaceAll("_", " ").toLowerCase()}.`);
      setSelected(null);
      setComment("");
      await mutate();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not record review decision.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="animate-in-up space-y-4">
      <PageHeader
        title="Project Reviews"
        description="Review student projects within your authorized scope, verify links, and record formal decisions."
      />

      <Card className="flex flex-wrap items-center justify-between gap-3 p-3">
        <div className="flex items-center gap-2">
          <span className="text-xs font-medium text-muted-foreground">Status</span>
          <Select value={statusFilter} onValueChange={setStatusFilter}>
            <SelectTrigger className="w-48">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {STATUS_OPTIONS.map((opt) => (
                <SelectItem key={opt.value} value={opt.value}>
                  {opt.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <p className="text-xs text-muted-foreground">
          {projects.length} project{projects.length === 1 ? "" : "s"} in queue
        </p>
      </Card>

      <Card className="overflow-hidden">
        {error ? (
          <ErrorState message={error.message} onRetry={() => mutate()} />
        ) : isLoading && projects.length === 0 ? (
          <LoadingRows cols={6} rows={6} />
        ) : projects.length === 0 ? (
          <EmptyState
            icon={ClipboardCheck}
            title="No projects awaiting review"
            description="No student projects match the selected status within your authorized scope."
          />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Project</TableHead>
                <TableHead>Student</TableHead>
                <TableHead>Links & Verification</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Submitted</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {projects.map((p) => (
                <TableRow key={p.id}>
                  <TableCell className="max-w-xs">
                    <p className="font-medium">{p.title}</p>
                    <p className="line-clamp-2 text-xs text-muted-foreground">{p.summary}</p>
                    <div className="mt-1 flex flex-wrap gap-1">
                      <Badge variant="muted" className="text-[10px]">
                        {p.category}
                      </Badge>
                      <Badge variant="muted" className="text-[10px]">
                        v{p.version}
                      </Badge>
                    </div>
                  </TableCell>
                  <TableCell>
                    <p className="font-medium">{p.owner.name}</p>
                    <p className="font-mono text-xs text-muted-foreground">
                      {p.owner.registerNo} · {p.owner.department}
                    </p>
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-wrap gap-1.5">
                      {p.repoUrl ? (
                        <Button asChild variant="outline" size="sm" className="h-7 px-2 text-xs">
                          <a href={p.repoUrl} target="_blank" rel="noopener noreferrer">
                            <ExternalLink className="size-3" /> GitHub
                          </a>
                        </Button>
                      ) : null}
                      {p.deploymentUrl ? (
                        <Button asChild variant="outline" size="sm" className="h-7 px-2 text-xs">
                          <a href={p.deploymentUrl} target="_blank" rel="noopener noreferrer">
                            <ExternalLink className="size-3" /> Live URL
                          </a>
                        </Button>
                      ) : null}
                    </div>
                    {p.verifications.length > 0 ? (
                      <div className="mt-1.5 flex flex-wrap gap-1">
                        {p.verifications.map((v) => (
                          <Badge
                            key={v.dimension}
                            variant={v.verified ? "success" : "muted"}
                            className="text-[10px]"
                          >
                            {v.dimension.replaceAll("_", " ")} ({v.source.replaceAll("_", " ")})
                          </Badge>
                        ))}
                      </div>
                    ) : (
                      <p className="mt-1 text-[11px] text-muted-foreground">STUDENT SUBMITTED</p>
                    )}
                  </TableCell>
                  <TableCell>
                    <Badge variant={statusVariant(p.status)}>
                      {p.status.replaceAll("_", " ")}
                    </Badge>
                    {p.reviewComment ? (
                      <p className="mt-1 line-clamp-2 max-w-[180px] text-[11px] text-muted-foreground">
                        {p.reviewComment}
                      </p>
                    ) : null}
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground">
                    {formatDateTime(p.submittedAt ?? p.updatedAt)}
                  </TableCell>
                  <TableCell className="text-right">
                    {canReview(p.status) ? (
                      <div className="inline-flex flex-wrap justify-end gap-1.5">
                        {p.status !== "UNDER_REVIEW" ? (
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-7 px-2 text-xs"
                            onClick={() => openReview(p, "UNDER_REVIEW")}
                          >
                            Start review
                          </Button>
                        ) : null}
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 px-2 text-xs text-emerald-700 hover:text-emerald-800 dark:text-emerald-400"
                          onClick={() => openReview(p, "FACULTY_APPROVED")}
                        >
                          <CheckCircle2 className="size-3.5" /> Approve
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 px-2 text-xs text-amber-700 hover:text-amber-800 dark:text-amber-400"
                          onClick={() => openReview(p, "CHANGES_REQUESTED")}
                        >
                          <MessageSquareWarning className="size-3.5" /> Changes
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 px-2 text-xs text-destructive"
                          onClick={() => openReview(p, "REJECTED")}
                        >
                          <XCircle className="size-3.5" /> Reject
                        </Button>
                      </div>
                    ) : (
                      <span className="text-xs text-muted-foreground">Reviewed</span>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Card>

      <Dialog open={Boolean(selected)} onOpenChange={(open) => !open && setSelected(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Record Project Decision</DialogTitle>
            <DialogDescription>
              {selected ? `${selected.title} — ${selected.owner.name} (${selected.owner.registerNo})` : ""}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={submitDecision} className="space-y-4">
            <div className="space-y-1.5">
              <Label>Decision</Label>
              <Select value={decision} onValueChange={(v) => setDecision(v as ReviewDecision)}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {selected?.status !== "UNDER_REVIEW" ? (
                    <SelectItem value="UNDER_REVIEW">Mark Under Review</SelectItem>
                  ) : null}
                  <SelectItem value="FACULTY_APPROVED">Faculty Approved</SelectItem>
                  <SelectItem value="CHANGES_REQUESTED">Request Changes</SelectItem>
                  <SelectItem value="REJECTED">Reject</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pr-review-comment">
                Comment{" "}
                {decision === "CHANGES_REQUESTED" || decision === "REJECTED"
                  ? "(required, min 5 chars)"
                  : "(optional)"}
              </Label>
              <textarea
                id="pr-review-comment"
                rows={4}
                required={decision === "CHANGES_REQUESTED" || decision === "REJECTED"}
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                placeholder="Document specific observations, evidence checks, or required corrections…"
                className="flex w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setSelected(null)}>
                Cancel
              </Button>
              <Button type="submit" disabled={submitting}>
                {submitting ? <Loader2 className="size-4 animate-spin" /> : null}
                Save decision
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
