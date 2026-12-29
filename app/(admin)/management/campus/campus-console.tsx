"use client";

import { useState } from "react";
import {
  BookOpen,
  Briefcase,
  CalendarDays,
  Loader2,
  Megaphone,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";

import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { getAllOfficialDepartmentCodes } from "@/lib/departments";
import { mutateJson, useApi } from "@/lib/hooks";
import type { AdminRole } from "@/lib/roles";

import {
  AcademicEventDialog,
  AnnouncementEditDialog,
  CampusEventDialog,
  CompanyEditDialog,
  DeleteConfirmDialog,
  OpportunityDialog,
  SubjectEditDialog,
} from "./campus-dialogs";
import {
  formatShortDate,
  formatShortDateTime,
  type AcademicEventRow,
  type AnnouncementRow,
  type CampusEventRow,
  type CompanyRow,
  type DeleteTarget,
  type OpportunityRow,
  type SubjectRow,
} from "./campus-types";
import { isDepartmentHead } from "@/lib/roles";

function priorityBadge(priority: AnnouncementRow["priority"]) {
  if (priority === "URGENT") return "destructive" as const;
  if (priority === "IMPORTANT") return "warning" as const;
  return "muted" as const;
}

function statusBadge(status: string) {
  if (status === "PUBLISHED") return "success" as const;
  if (status === "CANCELLED" || status === "CLOSED") return "warning" as const;
  if (status === "ARCHIVED") return "muted" as const;
  return "navy" as const;
}

export function CampusConsole({ role }: { role: AdminRole }) {
  const canWrite = role === "SUPER_ADMIN" || role === "ADMIN";
  const isSuperAdmin = role === "SUPER_ADMIN";
  const depts = getAllOfficialDepartmentCodes();

  const { data: dirData, mutate: mutateDir } = useApi<{
    configured: boolean;
    runs: Array<{ id: string; status: string; usersFetched: number; matchedCount: number; startedAt: string }>;
    candidates: Array<{
      id: string;
      upn: string | null;
      mail: string | null;
      displayName: string | null;
      matchStatus: string;
      matchReason: string | null;
    }>;
  }>(isDepartmentHead(role) ? null : "/api/management/directory-sync");

  const { data: acadData, mutate: mutateAcad } = useApi<{
    subjects: SubjectRow[];
    events: AcademicEventRow[];
  }>("/api/management/academics");

  const { data: placeData, mutate: mutatePlace } = useApi<{
    companies: CompanyRow[];
    opportunities: OpportunityRow[];
  }>(isDepartmentHead(role) ? null : "/api/management/placements");

  const { data: eventData, mutate: mutateEvents } = useApi<{
    events: CampusEventRow[];
    announcements: AnnouncementRow[];
  }>("/api/management/events");

  // Quick-create state
  const [subCode, setSubCode] = useState("");
  const [subName, setSubName] = useState("");
  const [subDept, setSubDept] = useState<string>(depts[0] ?? "CSE");
  const [subCredits, setSubCredits] = useState("");

  const [compName, setCompName] = useState("");
  const [compInd, setCompInd] = useState("");
  const [compLoc, setCompLoc] = useState("");

  const [annTitle, setAnnTitle] = useState("");
  const [annBody, setAnnBody] = useState("");
  const [annScope, setAnnScope] = useState<AnnouncementRow["scopeType"]>("INSTITUTION");
  const [annDept, setAnnDept] = useState<string>(depts[0] ?? "CSE");
  const [annPriority, setAnnPriority] = useState<AnnouncementRow["priority"]>("NORMAL");
  const [busy, setBusy] = useState(false);

  // Dialog states
  const [editingSubject, setEditingSubject] = useState<SubjectRow | null>(null);
  const [acadEventOpen, setAcadEventOpen] = useState(false);
  const [editingAcadEvent, setEditingAcadEvent] = useState<AcademicEventRow | null>(null);

  const [editingCompany, setEditingCompany] = useState<CompanyRow | null>(null);
  const [oppDialogOpen, setOppDialogOpen] = useState(false);
  const [editingOpp, setEditingOpp] = useState<OpportunityRow | null>(null);

  const [editingAnn, setEditingAnn] = useState<AnnouncementRow | null>(null);
  const [campusEventOpen, setCampusEventOpen] = useState(false);
  const [editingCampusEvent, setEditingCampusEvent] = useState<CampusEventRow | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget | null>(null);

  async function addSubject(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await mutateJson("/api/management/academics", "POST", {
        kind: "SUBJECT",
        code: subCode.trim().toUpperCase(),
        name: subName.trim(),
        department: subDept,
        credits: subCredits.trim() ? Number(subCredits) : undefined,
      });
      toast.success("Subject saved.");
      setSubCode("");
      setSubName("");
      setSubCredits("");
      await mutateAcad();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed.");
    } finally {
      setBusy(false);
    }
  }

  async function addCompany(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await mutateJson("/api/management/placements", "POST", {
        kind: "COMPANY",
        name: compName.trim(),
        industry: compInd.trim() || undefined,
        location: compLoc.trim() || undefined,
      });
      toast.success("Company added.");
      setCompName("");
      setCompInd("");
      setCompLoc("");
      await mutatePlace();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed.");
    } finally {
      setBusy(false);
    }
  }

  async function publishAnnouncement(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await mutateJson("/api/management/events", "POST", {
        kind: "ANNOUNCEMENT",
        title: annTitle.trim(),
        body: annBody.trim(),
        scopeType: annScope,
        department: annScope === "INSTITUTION" ? null : annDept,
        priority: annPriority,
      });
      toast.success("Announcement published.");
      setAnnTitle("");
      setAnnBody("");
      setAnnPriority("NORMAL");
      await mutateEvents();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed.");
    } finally {
      setBusy(false);
    }
  }

  async function resolveCandidate(candidateId: string, resolution: "APPROVED" | "REJECTED") {
    try {
      await mutateJson("/api/management/directory-sync", "POST", { candidateId, resolution });
      toast.success(`Candidate marked ${resolution}.`);
      await mutateDir();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed.");
    }
  }

  const subjects = acadData?.subjects ?? [];
  const acadEvents = acadData?.events ?? [];
  const companies = placeData?.companies ?? [];
  const opportunities = placeData?.opportunities ?? [];
  const announcements = eventData?.announcements ?? [];
  const campusEvents = eventData?.events ?? [];

  return (
    <div className="animate-in-up space-y-6">
      <PageHeader
        title="Campus & Career"
        description="Manage Microsoft 365 directory sync review, subjects, placements, campus events, and announcements."
      />

      <Tabs defaultValue="academics" className="space-y-4">
        <TabsList className="flex h-auto flex-wrap gap-1">
          <TabsTrigger value="academics"><BookOpen className="mr-1.5 size-3.5" /> Academics</TabsTrigger>
          {!isDepartmentHead(role) ? (
            <TabsTrigger value="placements"><Briefcase className="mr-1.5 size-3.5" /> Placements</TabsTrigger>
          ) : null}
          <TabsTrigger value="events"><CalendarDays className="mr-1.5 size-3.5" /> Events &amp; Notices</TabsTrigger>
          {!isDepartmentHead(role) ? (
            <TabsTrigger value="directory"><RefreshCw className="mr-1.5 size-3.5" /> M365 Directory</TabsTrigger>
          ) : null}
        </TabsList>

        {/* ── ACADEMICS TAB ─────────────────────────────────────────────── */}
        <TabsContent value="academics" className="space-y-4">
          {canWrite ? (
            <Card>
              <CardHeader><CardTitle className="text-base">Add Subject</CardTitle></CardHeader>
              <CardContent>
                <form onSubmit={addSubject} className="grid gap-3 sm:grid-cols-5">
                  <Input required value={subCode} onChange={(e) => setSubCode(e.target.value)} placeholder="Code (e.g. CS3401)" />
                  <Input required value={subName} onChange={(e) => setSubName(e.target.value)} placeholder="Subject name" className="sm:col-span-2" />
                  <div className="grid grid-cols-2 gap-2">
                    <Select value={subDept} onValueChange={setSubDept}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {depts.map((d) => <SelectItem key={d} value={d}>{d}</SelectItem>)}
                      </SelectContent>
                    </Select>
                    <Input type="number" min={1} max={10} value={subCredits} onChange={(e) => setSubCredits(e.target.value)} placeholder="Credits" />
                  </div>
                  <Button type="submit" disabled={busy}>
                    {busy ? <Loader2 className="mr-1.5 size-4 animate-spin" /> : null}
                    Save Subject
                  </Button>
                </form>
              </CardContent>
            </Card>
          ) : null}

          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">Subjects ({subjects.length})</CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              {subjects.length === 0 ? (
                <p className="px-6 pb-6 text-sm text-muted-foreground">No subjects created yet.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-y border-border bg-muted/40 text-left text-xs font-medium uppercase tracking-wide text-muted-foreground">
                        <th className="px-4 py-2.5">Code</th>
                        <th className="px-4 py-2.5">Name</th>
                        <th className="px-4 py-2.5">Department</th>
                        <th className="px-4 py-2.5">Credits</th>
                        <th className="px-4 py-2.5">Status</th>
                        {canWrite ? <th className="px-4 py-2.5 text-right">Actions</th> : null}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {subjects.map((s) => (
                        <tr key={s.id} className="hover:bg-muted/20">
                          <td className="px-4 py-2.5 font-mono text-xs font-semibold">{s.code}</td>
                          <td className="px-4 py-2.5 font-medium">{s.name}</td>
                          <td className="px-4 py-2.5"><Badge variant="muted">{s.department}</Badge></td>
                          <td className="px-4 py-2.5 text-muted-foreground">{s.credits ?? "—"}</td>
                          <td className="px-4 py-2.5">
                            <Badge variant={s.isActive ? "success" : "muted"}>
                              {s.isActive ? "Active" : "Inactive"}
                            </Badge>
                          </td>
                          {canWrite ? (
                            <td className="px-4 py-2.5">
                              <div className="flex justify-end gap-1">
                                <Button size="sm" variant="ghost" onClick={() => setEditingSubject(s)} aria-label={`Edit ${s.code}`}>
                                  <Pencil className="mr-1 size-3.5" /> Edit
                                </Button>
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                                  onClick={() =>
                                    setDeleteTarget({
                                      url: "/api/management/academics",
                                      kind: "SUBJECT",
                                      id: s.id,
                                      typeLabel: "Subject",
                                      name: `${s.code} · ${s.name}`,
                                      onSuccess: mutateAcad,
                                    })
                                  }
                                  aria-label={`Delete ${s.code}`}
                                >
                                  <Trash2 className="size-3.5" />
                                </Button>
                              </div>
                            </td>
                          ) : null}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between gap-2 pb-3">
              <div>
                <CardTitle className="text-base">Academic Events ({acadEvents.length})</CardTitle>
                <CardDescription>Exams, holidays, deadlines, and calendar milestones.</CardDescription>
              </div>
              {canWrite ? (
                <Button size="sm" onClick={() => { setEditingAcadEvent(null); setAcadEventOpen(true); }}>
                  <Plus className="mr-1.5 size-3.5" /> Add Event
                </Button>
              ) : null}
            </CardHeader>
            <CardContent className="p-0">
              {acadEvents.length === 0 ? (
                <p className="px-6 pb-6 text-sm text-muted-foreground">No academic events scheduled.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-y border-border bg-muted/40 text-left text-xs font-medium uppercase tracking-wide text-muted-foreground">
                        <th className="px-4 py-2.5">Title</th>
                        <th className="px-4 py-2.5">Category</th>
                        <th className="px-4 py-2.5">Scope</th>
                        <th className="px-4 py-2.5">Dates</th>
                        {canWrite ? <th className="px-4 py-2.5 text-right">Actions</th> : null}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {acadEvents.map((ev) => (
                        <tr key={ev.id} className="hover:bg-muted/20">
                          <td className="px-4 py-2.5">
                            <p className="font-medium">{ev.title}</p>
                            {ev.description ? (
                              <p className="line-clamp-1 text-xs text-muted-foreground">{ev.description}</p>
                            ) : null}
                          </td>
                          <td className="px-4 py-2.5"><Badge variant="navy">{ev.category}</Badge></td>
                          <td className="px-4 py-2.5"><Badge variant="muted">{ev.department ?? "All Depts"}</Badge></td>
                          <td className="px-4 py-2.5 text-xs text-muted-foreground whitespace-nowrap">
                            {formatShortDate(ev.startsAt)} – {formatShortDate(ev.endsAt)}
                          </td>
                          {canWrite ? (
                            <td className="px-4 py-2.5">
                              <div className="flex justify-end gap-1">
                                <Button size="sm" variant="ghost" onClick={() => { setEditingAcadEvent(ev); setAcadEventOpen(true); }}>
                                  <Pencil className="mr-1 size-3.5" /> Edit
                                </Button>
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                                  onClick={() =>
                                    setDeleteTarget({
                                      url: "/api/management/academics",
                                      kind: "EVENT",
                                      id: ev.id,
                                      typeLabel: "Academic Event",
                                      name: ev.title,
                                      onSuccess: mutateAcad,
                                    })
                                  }
                                >
                                  <Trash2 className="size-3.5" />
                                </Button>
                              </div>
                            </td>
                          ) : null}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* ── PLACEMENTS TAB ────────────────────────────────────────────── */}
        {!isDepartmentHead(role) ? (
          <TabsContent value="placements" className="space-y-4">
            {canWrite ? (
              <Card>
                <CardHeader><CardTitle className="text-base">Add Company</CardTitle></CardHeader>
                <CardContent>
                  <form onSubmit={addCompany} className="grid gap-3 sm:grid-cols-4">
                    <Input required value={compName} onChange={(e) => setCompName(e.target.value)} placeholder="Company name" />
                    <Input value={compInd} onChange={(e) => setCompInd(e.target.value)} placeholder="Industry (optional)" />
                    <Input value={compLoc} onChange={(e) => setCompLoc(e.target.value)} placeholder="Location (optional)" />
                    <Button type="submit" disabled={busy}>
                      {busy ? <Loader2 className="mr-1.5 size-4 animate-spin" /> : null}
                      Add Company
                    </Button>
                  </form>
                </CardContent>
              </Card>
            ) : null}

            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base">Companies ({companies.length})</CardTitle>
              </CardHeader>
              <CardContent className="p-0">
                {companies.length === 0 ? (
                  <p className="px-6 pb-6 text-sm text-muted-foreground">No recruiting companies added yet.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-y border-border bg-muted/40 text-left text-xs font-medium uppercase tracking-wide text-muted-foreground">
                          <th className="px-4 py-2.5">Name</th>
                          <th className="px-4 py-2.5">Industry</th>
                          <th className="px-4 py-2.5">Location</th>
                          <th className="px-4 py-2.5">Drives</th>
                          {canWrite ? <th className="px-4 py-2.5 text-right">Actions</th> : null}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {companies.map((c) => (
                          <tr key={c.id} className="hover:bg-muted/20">
                            <td className="px-4 py-2.5">
                              <p className="font-medium">{c.name}</p>
                              {c.websiteUrl ? (
                                <a href={c.websiteUrl} target="_blank" rel="noreferrer" className="text-xs text-primary hover:underline">
                                  {c.websiteUrl}
                                </a>
                              ) : null}
                            </td>
                            <td className="px-4 py-2.5 text-muted-foreground">{c.industry ?? "—"}</td>
                            <td className="px-4 py-2.5 text-muted-foreground">{c.location ?? "—"}</td>
                            <td className="px-4 py-2.5"><Badge variant="navy">{c.opportunityCount ?? 0}</Badge></td>
                            {canWrite ? (
                              <td className="px-4 py-2.5">
                                <div className="flex justify-end gap-1">
                                  <Button size="sm" variant="ghost" onClick={() => setEditingCompany(c)}>
                                    <Pencil className="mr-1 size-3.5" /> Edit
                                  </Button>
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                                    onClick={() =>
                                      setDeleteTarget({
                                        url: "/api/management/placements",
                                        kind: "COMPANY",
                                        id: c.id,
                                        typeLabel: "Company",
                                        name: c.name,
                                        onSuccess: mutatePlace,
                                      })
                                    }
                                  >
                                    <Trash2 className="size-3.5" />
                                  </Button>
                                </div>
                              </td>
                            ) : null}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between gap-2 pb-3">
                <div>
                  <CardTitle className="text-base">Placement Drives &amp; Opportunities ({opportunities.length})</CardTitle>
                  <CardDescription>Manage published drives, internships, deadlines, and eligibility.</CardDescription>
                </div>
                {canWrite ? (
                  <Button
                    size="sm"
                    disabled={companies.length === 0}
                    onClick={() => { setEditingOpp(null); setOppDialogOpen(true); }}
                  >
                    <Plus className="mr-1.5 size-3.5" /> Publish Drive
                  </Button>
                ) : null}
              </CardHeader>
              <CardContent className="p-0">
                {opportunities.length === 0 ? (
                  <p className="px-6 pb-6 text-sm text-muted-foreground">
                    {companies.length === 0
                      ? "Add a company first to publish placement drives."
                      : "No placement drives published yet."}
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-y border-border bg-muted/40 text-left text-xs font-medium uppercase tracking-wide text-muted-foreground">
                          <th className="px-4 py-2.5">Role / Company</th>
                          <th className="px-4 py-2.5">Type</th>
                          <th className="px-4 py-2.5">Deadline</th>
                          <th className="px-4 py-2.5">Apps</th>
                          <th className="px-4 py-2.5">Status</th>
                          {canWrite ? <th className="px-4 py-2.5 text-right">Actions</th> : null}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {opportunities.map((o) => (
                          <tr key={o.id} className="hover:bg-muted/20">
                            <td className="px-4 py-2.5">
                              <p className="font-medium">{o.title}</p>
                              <p className="text-xs text-muted-foreground">
                                {o.company.name}{o.ctcOrStipend ? ` · ${o.ctcOrStipend}` : ""}
                              </p>
                            </td>
                            <td className="px-4 py-2.5"><Badge variant="muted">{o.kind}</Badge></td>
                            <td className="px-4 py-2.5 text-xs text-muted-foreground whitespace-nowrap">
                              {formatShortDate(o.applyDeadline)}
                            </td>
                            <td className="px-4 py-2.5 text-muted-foreground">{o.applicationCount}</td>
                            <td className="px-4 py-2.5"><Badge variant={statusBadge(o.status)}>{o.status}</Badge></td>
                            {canWrite ? (
                              <td className="px-4 py-2.5">
                                <div className="flex justify-end gap-1">
                                  <Button size="sm" variant="ghost" onClick={() => { setEditingOpp(o); setOppDialogOpen(true); }}>
                                    <Pencil className="mr-1 size-3.5" /> Edit
                                  </Button>
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                                    onClick={() =>
                                      setDeleteTarget({
                                        url: "/api/management/placements",
                                        kind: "OPPORTUNITY",
                                        id: o.id,
                                        typeLabel: "Placement Drive",
                                        name: `${o.title} (${o.company.name})`,
                                        onSuccess: mutatePlace,
                                      })
                                    }
                                  >
                                    <Trash2 className="size-3.5" />
                                  </Button>
                                </div>
                              </td>
                            ) : null}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </CardContent>
            </Card>
          </TabsContent>
        ) : null}

        {/* ── EVENTS & NOTICES TAB ──────────────────────────────────────── */}
        <TabsContent value="events" className="space-y-4">
          {canWrite ? (
            <Card>
              <CardHeader><CardTitle className="flex items-center gap-2 text-base"><Megaphone className="size-4" /> Publish Announcement</CardTitle></CardHeader>
              <CardContent>
                <form onSubmit={publishAnnouncement} className="space-y-3">
                  <div className="grid gap-3 sm:grid-cols-4">
                    <Input required value={annTitle} onChange={(e) => setAnnTitle(e.target.value)} placeholder="Announcement title" className="sm:col-span-2" />
                    <Select value={annScope} onValueChange={(v) => setAnnScope(v as AnnouncementRow["scopeType"])}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="INSTITUTION">Institution-wide</SelectItem>
                        <SelectItem value="DEPARTMENT">Department</SelectItem>
                        <SelectItem value="CLASS">Class</SelectItem>
                      </SelectContent>
                    </Select>
                    <Select value={annPriority} onValueChange={(v) => setAnnPriority(v as AnnouncementRow["priority"])}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="NORMAL">Normal</SelectItem>
                        <SelectItem value="IMPORTANT">Important</SelectItem>
                        <SelectItem value="URGENT">Urgent</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  {annScope !== "INSTITUTION" ? (
                    <div className="max-w-xs">
                      <Select value={annDept} onValueChange={setAnnDept}>
                        <SelectTrigger><SelectValue placeholder="Department" /></SelectTrigger>
                        <SelectContent>
                          {depts.map((d) => <SelectItem key={d} value={d}>{d}</SelectItem>)}
                        </SelectContent>
                      </Select>
                    </div>
                  ) : null}
                  <textarea
                    required
                    minLength={5}
                    rows={3}
                    value={annBody}
                    onChange={(e) => setAnnBody(e.target.value)}
                    placeholder="Write notice content…"
                    className="flex w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                  />
                  <Button type="submit" disabled={busy}>
                    {busy ? <Loader2 className="mr-1.5 size-4 animate-spin" /> : null}
                    Publish Notice
                  </Button>
                </form>
              </CardContent>
            </Card>
          ) : null}

          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">Announcements ({announcements.length})</CardTitle>
              <CardDescription>Active notices visible to students on the portal.</CardDescription>
            </CardHeader>
            <CardContent className="p-0">
              {announcements.length === 0 ? (
                <p className="px-6 pb-6 text-sm text-muted-foreground">No announcements published yet.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-y border-border bg-muted/40 text-left text-xs font-medium uppercase tracking-wide text-muted-foreground">
                        <th className="px-4 py-2.5">Notice</th>
                        <th className="px-4 py-2.5">Scope</th>
                        <th className="px-4 py-2.5">Priority</th>
                        <th className="px-4 py-2.5">Published</th>
                        {canWrite ? <th className="px-4 py-2.5 text-right">Actions</th> : null}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {announcements.map((a) => (
                        <tr key={a.id} className="hover:bg-muted/20">
                          <td className="max-w-md px-4 py-2.5">
                            <p className="font-medium">{a.title}</p>
                            <p className="line-clamp-2 text-xs text-muted-foreground">{a.body}</p>
                          </td>
                          <td className="px-4 py-2.5">
                            <Badge variant="muted">
                              {a.scopeType === "INSTITUTION" ? "Institution" : a.department ? `${a.scopeType} · ${a.department}` : a.scopeType}
                            </Badge>
                          </td>
                          <td className="px-4 py-2.5">
                            <Badge variant={priorityBadge(a.priority)}>{a.priority}</Badge>
                          </td>
                          <td className="px-4 py-2.5 text-xs text-muted-foreground whitespace-nowrap">
                            {formatShortDate(a.publishAt)}
                          </td>
                          {canWrite ? (
                            <td className="px-4 py-2.5">
                              <div className="flex justify-end gap-1">
                                <Button size="sm" variant="ghost" onClick={() => setEditingAnn(a)}>
                                  <Pencil className="mr-1 size-3.5" /> Edit
                                </Button>
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                                  onClick={() =>
                                    setDeleteTarget({
                                      url: "/api/management/events",
                                      kind: "ANNOUNCEMENT",
                                      id: a.id,
                                      typeLabel: "Announcement",
                                      name: a.title,
                                      onSuccess: mutateEvents,
                                    })
                                  }
                                >
                                  <Trash2 className="size-3.5" />
                                </Button>
                              </div>
                            </td>
                          ) : null}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between gap-2 pb-3">
              <div>
                <CardTitle className="text-base">Campus Events ({campusEvents.length})</CardTitle>
                <CardDescription>Workshops, symposiums, hackathons, seminars, and club events.</CardDescription>
              </div>
              {canWrite ? (
                <Button size="sm" onClick={() => { setEditingCampusEvent(null); setCampusEventOpen(true); }}>
                  <Plus className="mr-1.5 size-3.5" /> Add Event
                </Button>
              ) : null}
            </CardHeader>
            <CardContent className="p-0">
              {campusEvents.length === 0 ? (
                <p className="px-6 pb-6 text-sm text-muted-foreground">No campus events created yet.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-y border-border bg-muted/40 text-left text-xs font-medium uppercase tracking-wide text-muted-foreground">
                        <th className="px-4 py-2.5">Event / Organizer</th>
                        <th className="px-4 py-2.5">Category</th>
                        <th className="px-4 py-2.5">Venue &amp; Schedule</th>
                        <th className="px-4 py-2.5">Regs</th>
                        <th className="px-4 py-2.5">Status</th>
                        {canWrite ? <th className="px-4 py-2.5 text-right">Actions</th> : null}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {campusEvents.map((ev) => (
                        <tr key={ev.id} className="hover:bg-muted/20">
                          <td className="px-4 py-2.5">
                            <p className="font-medium">{ev.title}</p>
                            <p className="text-xs text-muted-foreground">
                              {ev.organizer}{ev.department ? ` · ${ev.department}` : ""}
                            </p>
                          </td>
                          <td className="px-4 py-2.5"><Badge variant="navy">{ev.category}</Badge></td>
                          <td className="px-4 py-2.5 text-xs text-muted-foreground">
                            <p>{ev.venue}</p>
                            <p className="whitespace-nowrap">{formatShortDateTime(ev.startsAt)}</p>
                          </td>
                          <td className="px-4 py-2.5 text-muted-foreground">
                            {ev.registrationCount}{ev.maxCapacity ? ` / ${ev.maxCapacity}` : ""}
                          </td>
                          <td className="px-4 py-2.5"><Badge variant={statusBadge(ev.status)}>{ev.status}</Badge></td>
                          {canWrite ? (
                            <td className="px-4 py-2.5">
                              <div className="flex justify-end gap-1">
                                <Button size="sm" variant="ghost" onClick={() => { setEditingCampusEvent(ev); setCampusEventOpen(true); }}>
                                  <Pencil className="mr-1 size-3.5" /> Edit
                                </Button>
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                                  onClick={() =>
                                    setDeleteTarget({
                                      url: "/api/management/events",
                                      kind: "EVENT",
                                      id: ev.id,
                                      typeLabel: "Campus Event",
                                      name: ev.title,
                                      onSuccess: mutateEvents,
                                    })
                                  }
                                >
                                  <Trash2 className="size-3.5" />
                                </Button>
                              </div>
                            </td>
                          ) : null}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* ── M365 DIRECTORY TAB ────────────────────────────────────────── */}
        {!isDepartmentHead(role) ? (
          <TabsContent value="directory">
            <Card>
              <CardHeader>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <CardTitle className="text-base">Microsoft 365 Directory Sync</CardTitle>
                    <CardDescription>
                      Requires <code>GRAPH_TENANT_ID</code> and tenant-approved <code>User.Read.All</code> consent. Never auto-creates users or grants roles.
                    </CardDescription>
                  </div>
                  <Badge variant={dirData?.configured ? "success" : "warning"}>
                    {dirData?.configured ? "Graph Configured" : "Awaiting Tenant Consent"}
                  </Badge>
                </div>
              </CardHeader>
              <CardContent className="space-y-2 text-xs">
                {(dirData?.candidates ?? []).length === 0 ? (
                  <p className="text-muted-foreground">No staged directory candidates pending review.</p>
                ) : (
                  dirData!.candidates.map((c) => (
                    <div key={c.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border p-2.5">
                      <div>
                        <p className="font-medium">{c.displayName ?? c.mail ?? c.upn}</p>
                        <p className="text-muted-foreground">{c.matchStatus} · {c.matchReason}</p>
                      </div>
                      {isSuperAdmin ? (
                        <div className="flex gap-1.5">
                          <Button size="sm" variant="outline" onClick={() => resolveCandidate(c.id, "APPROVED")}>Approve</Button>
                          <Button size="sm" variant="ghost" onClick={() => resolveCandidate(c.id, "REJECTED")}>Reject</Button>
                        </div>
                      ) : null}
                    </div>
                  ))
                )}
              </CardContent>
            </Card>
          </TabsContent>
        ) : null}
      </Tabs>

      {/* ── Edit / Create / Delete Dialogs ──────────────────────────────── */}
      <SubjectEditDialog subject={editingSubject} onClose={() => setEditingSubject(null)} onSaved={mutateAcad} />
      <AcademicEventDialog
        open={acadEventOpen}
        editing={editingAcadEvent}
        onClose={() => { setAcadEventOpen(false); setEditingAcadEvent(null); }}
        onSaved={mutateAcad}
      />
      <CompanyEditDialog company={editingCompany} onClose={() => setEditingCompany(null)} onSaved={mutatePlace} />
      <OpportunityDialog
        open={oppDialogOpen}
        editing={editingOpp}
        companies={companies}
        onClose={() => { setOppDialogOpen(false); setEditingOpp(null); }}
        onSaved={mutatePlace}
      />
      <AnnouncementEditDialog announcement={editingAnn} onClose={() => setEditingAnn(null)} onSaved={mutateEvents} />
      <CampusEventDialog
        open={campusEventOpen}
        editing={editingCampusEvent}
        onClose={() => { setCampusEventOpen(false); setEditingCampusEvent(null); }}
        onSaved={mutateEvents}
      />
      <DeleteConfirmDialog target={deleteTarget} onClose={() => setDeleteTarget(null)} />
    </div>
  );
}
