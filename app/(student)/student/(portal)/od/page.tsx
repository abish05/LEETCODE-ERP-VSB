"use client";

import { useState } from "react";
import { Loader2, Plane, Plus, Send, XCircle } from "lucide-react";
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
import { Skeleton } from "@/components/ui/misc";
import { mutateJson, useApi } from "@/lib/hooks";
import { formatDateTime } from "@/lib/utils";

interface ODRoutingPreview {
  ready: boolean;
  code?: string;
  message?: string;
  classLabel: string | null;
  department: string;
  academicYearLabel?: string;
  primaryStaffName: string | null;
  primaryStaffIsSuperAdminFallback?: boolean;
  hodName: string | null;
  hodIsActing?: boolean;
  hodIsSuperAdminFallback?: boolean;
  superAdminFallbackAvailable?: boolean;
}

interface ODRequestRow {
  id: string;
  classLabel?: string | null;
  eventName: string;
  organizer: string;
  category: string;
  purpose: string;
  venue: string;
  startAt: string;
  endAt: string;
  status: string;
  approvals: Array<{
    id: string;
    stage: string;
    decision: string;
    actorEmail: string | null;
    actorRole?: string | null;
    comment: string | null;
    createdAt: string;
  }>;
}

const OD_STAGES = [
  { key: "SUBMIT", label: "Submitted" },
  { key: "PENDING_STAFF", label: "Class Staff" },
  { key: "PENDING_HOD", label: "Dept HOD" },
  { key: "PENDING_PRINCIPAL", label: "Principal" },
] as const;

function activeStageIndex(status: string): number {
  switch (status) {
    case "PENDING_STAFF":
      return 1;
    case "PENDING_HOD":
      return 2;
    case "PENDING_PRINCIPAL":
      return 3;
    case "APPROVED":
      return 4;
    default:
      return 0;
  }
}

function formatOdIst(value: string): string {
  try {
    return (
      new Intl.DateTimeFormat("en-IN", {
        timeZone: "Asia/Kolkata",
        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        hour12: true,
      }).format(new Date(value)) + " IST"
    );
  } catch {
    return formatDateTime(value);
  }
}

function formatApprovalEntry(a: ODRequestRow["approvals"][number]): {
  heading: string;
  note: string | null;
} {
  const raw = a.comment ?? "";
  const actingMatch = raw.match(/^\[Acting as (Class Staff|Department HOD|Principal)\]\s*(.*)$/);
  const stageLabel =
    a.stage === "SUBMIT"
      ? "Submitted"
      : a.stage === "STAFF"
        ? "Class Staff"
        : a.stage === "HOD"
          ? "Dept HOD"
          : a.stage === "PRINCIPAL"
            ? "Principal"
            : a.stage;
  if (actingMatch) {
    return {
      heading: `${a.decision.replaceAll("_", " ")} by ${a.actorEmail ?? "Super Admin"} — Acting as ${actingMatch[1]}`,
      note: actingMatch[2] || null,
    };
  }
  return {
    heading: `${stageLabel} · ${a.decision.replaceAll("_", " ")}${a.actorEmail ? ` by ${a.actorEmail}` : ""}`,
    note: raw || null,
  };
}

export default function StudentODPage() {
  const { data, error, isLoading, mutate } = useApi<{
    routing?: ODRoutingPreview;
    requests: ODRequestRow[];
  }>("/api/student/od");
  const [open, setOpen] = useState(false);
  const [eventName, setEventName] = useState("");
  const [organizer, setOrganizer] = useState("");
  const [category, setCategory] = useState("Hackathon");
  const [purpose, setPurpose] = useState("");
  const [venue, setVenue] = useState("");
  const [startAt, setStartAt] = useState("");
  const [endAt, setEndAt] = useState("");
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);

    if (eventName.trim().length < 3) {
      setFormError("Event name must be at least 3 characters.");
      return;
    }
    if (purpose.trim().length < 10) {
      setFormError("Purpose must be at least 10 characters.");
      return;
    }
    const start = new Date(startAt);
    const end = new Date(endAt);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start) {
      setFormError("End date/time must be after start date/time.");
      return;
    }

    setSaving(true);
    try {
      await mutateJson("/api/student/od", "POST", {
        eventName: eventName.trim(),
        organizer: organizer.trim(),
        category: category.trim(),
        purpose: purpose.trim(),
        venue: venue.trim(),
        startAt: start.toISOString(),
        endAt: end.toISOString(),
        submitNow: true,
      });
      toast.success("OD request submitted (Stage 2: Pending Class Staff).");
      setOpen(false);
      setEventName("");
      setOrganizer("");
      setPurpose("");
      setVenue("");
      setStartAt("");
      setEndAt("");
      setFormError(null);
      await mutate();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not submit OD request.";
      setFormError(msg);
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  }

  async function odAction(id: string, action: "WITHDRAW" | "SUBMIT") {
    setBusyId(id);
    try {
      await mutateJson(`/api/student/od/${id}`, "PATCH", { action });
      toast.success(action === "WITHDRAW" ? "OD request withdrawn." : "OD request resubmitted.");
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

  const routing = data.routing;

  return (
    <div className="animate-in-up space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">OD Applications</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            4-stage approval flow: Student → Class Staff → Department HOD → Principal.
          </p>
        </div>
        <Button onClick={() => setOpen(true)} disabled={routing ? !routing.ready : false}>
          <Plus className="size-4" />
          New OD request
        </Button>
      </div>

      {/* ── Server-resolved read-only routing preview ────────────────── */}
      {routing ? (
        <Card className={routing.ready ? "border-emerald-500/30" : "border-amber-500/40"}>
          <CardHeader className="pb-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle className="text-sm">Approval Routing (Auto-Resolved)</CardTitle>
              <Badge variant={routing.ready ? "success" : "warning"}>
                {routing.ready ? "Ready to submit" : "Assignment incomplete"}
              </Badge>
            </div>
            <CardDescription>
              {routing.ready
                ? "Your class, staff reviewer, and department HOD are resolved automatically on the server."
                : routing.message}
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-2 text-xs sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-md bg-secondary/40 px-3 py-2">
              <p className="text-muted-foreground">Stage 1 · Class</p>
              <p className="font-medium">{routing.classLabel ?? "Unassigned"}</p>
            </div>
            <div className="rounded-md bg-secondary/40 px-3 py-2">
              <p className="text-muted-foreground">Stage 2 · Class Staff</p>
              <p className="font-medium">
                {routing.primaryStaffName
                  ? routing.primaryStaffName
                  : routing.primaryStaffIsSuperAdminFallback
                    ? "Super Admin (Fallback)"
                    : "Missing"}
              </p>
            </div>
            <div className="rounded-md bg-secondary/40 px-3 py-2">
              <p className="text-muted-foreground">Stage 3 · Dept HOD</p>
              <p className="font-medium">
                {routing.hodName
                  ? `${routing.hodName}${routing.hodIsActing ? " (Acting)" : ""}`
                  : routing.hodIsSuperAdminFallback
                    ? "Super Admin (Fallback)"
                    : "Missing"}
              </p>
            </div>
            <div className="rounded-md bg-secondary/40 px-3 py-2">
              <p className="text-muted-foreground">Stage 4 · Final</p>
              <p className="font-medium">Institution Principal</p>
            </div>
          </CardContent>
        </Card>
      ) : null}

      {data.requests.length === 0 ? (
        <Card>
          <EmptyState
            icon={Plane}
            title="No OD applications yet"
            description="Submit an On-Duty request for events, hackathons, workshops, or competitions."
          />
        </Card>
      ) : (
        <div className="space-y-4">
          {data.requests.map((r) => (
            <Card key={r.id}>
              <CardHeader>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <CardTitle className="text-base">{r.eventName}</CardTitle>
                    <CardDescription>
                      {r.organizer} · {r.category} · {r.venue}
                    </CardDescription>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge
                      variant={
                        r.status === "APPROVED"
                          ? "success"
                          : r.status === "REJECTED"
                            ? "destructive"
                            : r.status === "WITHDRAWN"
                              ? "muted"
                              : "warning"
                      }
                    >
                      {r.status.replaceAll("_", " ")}
                    </Badge>
                    {["DRAFT", "CHANGES_REQUESTED"].includes(r.status) ? (
                      <Button
                        size="sm"
                        disabled={busyId === r.id}
                        onClick={() => odAction(r.id, "SUBMIT")}
                      >
                        <Send className="size-3.5" /> Resubmit
                      </Button>
                    ) : null}
                    {["DRAFT", "PENDING_STAFF", "PENDING_HOD", "CHANGES_REQUESTED"].includes(r.status) ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={busyId === r.id}
                        onClick={() => odAction(r.id, "WITHDRAW")}
                      >
                        <XCircle className="size-3.5 text-destructive" /> Withdraw
                      </Button>
                    ) : null}
                  </div>
                </div>
              </CardHeader>
              <CardContent className="space-y-3 text-xs">
                <div className="flex flex-wrap items-center gap-1.5">
                  {OD_STAGES.map((st, idx) => {
                    const current = activeStageIndex(r.status);
                    const done = current > idx || r.status === "APPROVED";
                    const active = current === idx && r.status !== "APPROVED" && r.status !== "REJECTED" && r.status !== "WITHDRAWN";
                    return (
                      <Badge
                        key={st.key}
                        variant={done ? "success" : active ? "navy" : "muted"}
                        className="text-[10px]"
                      >
                        {idx + 1}. {st.label}
                      </Badge>
                    );
                  })}
                </div>
                <p className="text-muted-foreground">
                  {formatOdIst(r.startAt)} → {formatOdIst(r.endAt)}
                  {r.classLabel ? ` · ${r.classLabel}` : ""}
                </p>
                <p>{r.purpose}</p>
                {r.approvals.length > 0 ? (
                  <div className="mt-2 space-y-1 border-t border-border pt-2">
                    {r.approvals.map((a) => {
                      const entry = formatApprovalEntry(a);
                      return (
                        <p key={a.id} className="text-muted-foreground">
                          <strong className="text-foreground/90">{entry.heading}</strong>{" "}
                          ({formatOdIst(a.createdAt)})
                          {entry.note ? ` — ${entry.note}` : ""}
                        </p>
                      );
                    })}
                  </div>
                ) : null}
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
            <DialogTitle>New OD request</DialogTitle>
            <DialogDescription>
              Enters Stage 2 (Class Staff) upon submission and ends at Stage 4 (Principal).
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={submit} className="space-y-3">
            {formError ? (
              <div className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                {formError}
              </div>
            ) : null}
            <div className="space-y-1.5">
              <Label htmlFor="od-ev">Event Name * (min 3 chars)</Label>
              <Input id="od-ev" required minLength={3} value={eventName} onChange={(e) => setEventName(e.target.value)} />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="od-org">Organizer * (min 2 chars)</Label>
                <Input id="od-org" required minLength={2} value={organizer} onChange={(e) => setOrganizer(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="od-cat">Category * (min 2 chars)</Label>
                <Input id="od-cat" required minLength={2} value={category} onChange={(e) => setCategory(e.target.value)} />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="od-ven">Venue * (min 2 chars)</Label>
              <Input id="od-ven" required minLength={2} value={venue} onChange={(e) => setVenue(e.target.value)} />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="od-st">Start Date/Time *</Label>
                <Input id="od-st" type="datetime-local" required value={startAt} onChange={(e) => setStartAt(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="od-en">End Date/Time *</Label>
                <Input id="od-en" type="datetime-local" required value={endAt} onChange={(e) => setEndAt(e.target.value)} />
              </div>
            </div>
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label htmlFor="od-pur">Purpose * (min 10 chars)</Label>
                <span className="text-[11px] text-muted-foreground">
                  {purpose.trim().length}/10+
                </span>
              </div>
              <textarea
                id="od-pur"
                required
                minLength={10}
                rows={3}
                value={purpose}
                onChange={(e) => setPurpose(e.target.value)}
                placeholder="Describe the event and how it relates to your academics/project…"
                className="flex w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={saving}>
                {saving ? <Loader2 className="size-4 animate-spin" /> : null}
                Submit OD
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
