"use client";

import { useState } from "react";
import {
  CheckCircle2,
  Loader2,
  MessageSquareWarning,
  Plane,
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

type ODDecisionAction = "APPROVED" | "CHANGES_REQUESTED" | "REJECTED";

interface ODApprovalRecord {
  id: string;
  stage: string;
  decision: string;
  actorEmail: string;
  actorRole: string;
  comment: string | null;
  createdAt: string;
}

interface FacultyODRow {
  id: string;
  eventName: string;
  category: string;
  organizer: string;
  venue: string;
  startAt: string;
  endAt: string;
  department: string;
  status: string;
  version: number;
  purpose: string;
  studentRemarks: string | null;
  submittedAt: string | null;
  student: {
    id: string;
    registerNo: string;
    name: string;
    department: string;
    year: string | null;
    section: string | null;
  };
  classLabel?: string | null;
  assignedStaff: { id: string; name: string; email: string } | null;
  assignedHod?: { id: string; name: string; email: string } | null;
  approvals: ODApprovalRecord[];
}

function odStatusVariant(status: string): "success" | "destructive" | "warning" | "navy" | "muted" {
  switch (status) {
    case "APPROVED":
      return "success";
    case "REJECTED":
      return "destructive";
    case "CHANGES_REQUESTED":
      return "warning";
    case "PENDING_STAFF":
    case "PENDING_HOD":
    case "PENDING_PRINCIPAL":
    case "PENDING_SUPER_ADMIN":
      return "navy";
    default:
      return "muted";
  }
}

function isPendingStage(status: string): boolean {
  return (
    status === "PENDING_STAFF" ||
    status === "PENDING_HOD" ||
    status === "PENDING_PRINCIPAL" ||
    status === "PENDING_SUPER_ADMIN"
  );
}

function formatDateRange(start: string, end: string): string {
  try {
    const s = new Date(start).toLocaleDateString("en-IN", { dateStyle: "medium" });
    const e = new Date(end).toLocaleDateString("en-IN", { dateStyle: "medium" });
    return s === e ? s : `${s} – ${e}`;
  } catch {
    return "—";
  }
}

export default function FacultyODApprovalsPage() {
  const [selected, setSelected] = useState<FacultyODRow | null>(null);
  const [decision, setDecision] = useState<ODDecisionAction>("APPROVED");
  const [comment, setComment] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const { data, error, isLoading, mutate } = useApi<{
    requests: FacultyODRow[];
  }>("/api/faculty/od-approvals");

  const requests = data?.requests ?? [];

  function openDecision(req: FacultyODRow, action: ODDecisionAction) {
    setSelected(req);
    setDecision(action);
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
      toast.error("Please provide a reason of at least 5 characters.");
      return;
    }

    setSubmitting(true);
    try {
      await mutateJson(`/api/faculty/od-approvals/${selected.id}/decision`, "POST", {
        decision,
        expectedVersion: selected.version,
        ...(trimmed ? { comment: trimmed } : {}),
      });
      toast.success("OD approval decision recorded.");
      setSelected(null);
      setComment("");
      await mutate();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not record OD decision.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="animate-in-up space-y-4">
      <PageHeader
        title="OD Approvals"
        description="Strict 5-stage sequential OD workflow: Student → Class Staff → Dept HOD → Principal → Super Admin."
      />

      <Card className="overflow-hidden">
        {error ? (
          <ErrorState message={error.message} onRetry={() => mutate()} />
        ) : isLoading && requests.length === 0 ? (
          <LoadingRows cols={6} rows={6} />
        ) : requests.length === 0 ? (
          <EmptyState
            icon={Plane}
            title="No OD requests in your queue"
            description="No On-Duty applications are currently assigned to your role or department."
          />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Student</TableHead>
                <TableHead>Event</TableHead>
                <TableHead>Dates</TableHead>
                <TableHead>Stage & Status</TableHead>
                <TableHead>Approval Timeline</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {requests.map((r) => (
                <TableRow key={r.id}>
                  <TableCell>
                    <p className="font-medium">{r.student.name}</p>
                    <p className="font-mono text-xs text-muted-foreground">
                      {r.student.registerNo} · {r.department}
                      {r.student.year ? ` Y${r.student.year}` : ""}
                      {r.student.section ? `-${r.student.section}` : ""}
                    </p>
                  </TableCell>
                  <TableCell className="max-w-xs">
                    <p className="font-medium">{r.eventName}</p>
                    <p className="text-xs text-muted-foreground">
                      {r.category} · {r.organizer}
                      {r.venue ? ` (${r.venue})` : ""}
                    </p>
                    <p className="mt-1 line-clamp-2 text-[11px] text-muted-foreground">
                      {r.purpose}
                    </p>
                    {r.studentRemarks ? (
                      <p className="mt-0.5 line-clamp-1 text-[11px] italic text-muted-foreground">
                        Remarks: {r.studentRemarks}
                      </p>
                    ) : null}
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-xs">
                    {formatDateRange(r.startAt, r.endAt)}
                  </TableCell>
                  <TableCell>
                    <Badge variant={odStatusVariant(r.status)}>
                      {r.status.replaceAll("_", " ")}
                    </Badge>
                    <p className="mt-1 text-[11px] text-muted-foreground">
                      v{r.version}
                      {r.assignedStaff ? ` · Mentor: ${r.assignedStaff.name}` : ""}
                    </p>
                  </TableCell>
                  <TableCell>
                    {r.approvals.length === 0 ? (
                      <span className="text-xs text-muted-foreground">Awaiting Stage 1</span>
                    ) : (
                      <div className="space-y-1">
                        {r.approvals.map((a) => (
                          <div key={a.id} className="text-[11px]">
                            <span className="font-semibold">{a.stage}:</span>{" "}
                            <span className="text-muted-foreground">
                              {a.decision.replaceAll("_", " ")} by {a.actorEmail}
                            </span>
                            {a.comment ? (
                              <p className="text-muted-foreground">&ldquo;{a.comment}&rdquo;</p>
                            ) : null}
                          </div>
                        ))}
                      </div>
                    )}
                  </TableCell>
                  <TableCell className="text-right">
                    {isPendingStage(r.status) ? (
                      <div className="inline-flex flex-wrap justify-end gap-1.5">
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 px-2 text-xs text-emerald-700 hover:text-emerald-800 dark:text-emerald-400"
                          onClick={() => openDecision(r, "APPROVED")}
                        >
                          <CheckCircle2 className="size-3.5" /> Approve
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 px-2 text-xs text-amber-700 hover:text-amber-800 dark:text-amber-400"
                          onClick={() => openDecision(r, "CHANGES_REQUESTED")}
                        >
                          <MessageSquareWarning className="size-3.5" /> Changes
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 px-2 text-xs text-destructive"
                          onClick={() => openDecision(r, "REJECTED")}
                        >
                          <XCircle className="size-3.5" /> Reject
                        </Button>
                      </div>
                    ) : (
                      <span className="text-xs text-muted-foreground">Closed</span>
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
            <DialogTitle>Record OD Decision</DialogTitle>
            <DialogDescription>
              {selected
                ? `${selected.eventName} — ${selected.student.name} (${selected.status.replaceAll("_", " ")})`
                : ""}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={submitDecision} className="space-y-4">
            <div className="space-y-1.5">
              <Label>Decision</Label>
              <Select value={decision} onValueChange={(v) => setDecision(v as ODDecisionAction)}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="APPROVED">Approve Stage</SelectItem>
                  <SelectItem value="CHANGES_REQUESTED">Request Changes</SelectItem>
                  <SelectItem value="REJECTED">Reject</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="od-decision-comment">
                Reason / Comment{" "}
                {decision === "CHANGES_REQUESTED" || decision === "REJECTED"
                  ? "(required, min 5 chars)"
                  : "(optional)"}
              </Label>
              <textarea
                id="od-decision-comment"
                rows={4}
                required={decision === "CHANGES_REQUESTED" || decision === "REJECTED"}
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                placeholder="Add approval note or reason for returning/rejecting this application…"
                className="flex w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setSelected(null)}>
                Cancel
              </Button>
              <Button type="submit" disabled={submitting}>
                {submitting ? <Loader2 className="size-4 animate-spin" /> : null}
                Confirm decision
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
