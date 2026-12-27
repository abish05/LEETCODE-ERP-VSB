"use client";

import { useEffect, useState } from "react";
import { Loader2, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { getAllOfficialDepartmentCodes } from "@/lib/departments";
import { mutateJson } from "@/lib/hooks";

import {
  fromDateTimeLocal,
  toDateTimeLocal,
  type AcademicEventRow,
  type AnnouncementRow,
  type CampusEventRow,
  type CompanyRow,
  type DeleteTarget,
  type OpportunityRow,
  type SubjectRow,
} from "./campus-types";

const depts = getAllOfficialDepartmentCodes();
const ALL_YEARS = [1, 2, 3, 4];

const labelClass = "text-xs font-medium text-muted-foreground";
const textareaClass =
  "flex w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40";

function ErrorBox({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <div className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
      {message}
    </div>
  );
}

/* ── Delete Confirmation ────────────────────────────────────────────────── */

export function DeleteConfirmDialog({
  target,
  onClose,
}: {
  target: DeleteTarget | null;
  onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setError(null);
  }, [target]);

  async function confirm() {
    if (!target) return;
    setBusy(true);
    setError(null);
    try {
      await mutateJson(target.url, "DELETE", { kind: target.kind, id: target.id });
      toast.success(`${target.typeLabel} deleted.`);
      await target.onSuccess();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Delete failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={Boolean(target)} onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-destructive">
            <Trash2 className="size-4" /> Delete {target?.typeLabel}
          </DialogTitle>
          <DialogDescription>
            Are you sure you want to permanently delete{" "}
            <strong className="text-foreground">{target?.name}</strong>? This action cannot be
            undone.
          </DialogDescription>
        </DialogHeader>
        <ErrorBox message={error} />
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button variant="destructive" onClick={confirm} disabled={busy}>
            {busy ? <Loader2 className="mr-1.5 size-4 animate-spin" /> : null}
            Delete
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/* ── Subject Edit Dialog ────────────────────────────────────────────────── */

export function SubjectEditDialog({
  subject,
  onClose,
  onSaved,
}: {
  subject: SubjectRow | null;
  onClose: () => void;
  onSaved: () => Promise<unknown>;
}) {
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [department, setDepartment] = useState<string>(depts[0] ?? "CSE");
  const [credits, setCredits] = useState("");
  const [isActive, setIsActive] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!subject) return;
    setCode(subject.code);
    setName(subject.name);
    setDepartment(subject.department);
    setCredits(subject.credits != null ? String(subject.credits) : "");
    setIsActive(subject.isActive);
    setError(null);
  }, [subject]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!subject) return;
    setBusy(true);
    setError(null);
    try {
      await mutateJson("/api/management/academics", "PATCH", {
        kind: "SUBJECT",
        id: subject.id,
        code: code.trim().toUpperCase(),
        name: name.trim(),
        department,
        credits: credits.trim() ? Number(credits) : null,
        isActive,
      });
      toast.success("Subject updated.");
      await onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update subject.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={Boolean(subject)} onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Edit Subject</DialogTitle>
          <DialogDescription>Update subject details, credits, or active status.</DialogDescription>
        </DialogHeader>
        <form onSubmit={save} className="space-y-3">
          <ErrorBox message={error} />
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label className={labelClass}>Code</label>
              <Input required minLength={2} maxLength={20} value={code} onChange={(e) => setCode(e.target.value)} />
            </div>
            <div className="space-y-1">
              <label className={labelClass}>Department</label>
              <Select value={department} onValueChange={setDepartment}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {depts.map((d) => <SelectItem key={d} value={d}>{d}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="space-y-1">
            <label className={labelClass}>Subject Name</label>
            <Input required minLength={3} maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label className={labelClass}>Credits (optional)</label>
              <Input
                type="number"
                min={1}
                max={10}
                value={credits}
                onChange={(e) => setCredits(e.target.value)}
                placeholder="e.g. 3"
              />
            </div>
            <div className="space-y-1">
              <label className={labelClass}>Status</label>
              <Select value={isActive ? "ACTIVE" : "INACTIVE"} onValueChange={(v) => setIsActive(v === "ACTIVE")}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="ACTIVE">Active</SelectItem>
                  <SelectItem value="INACTIVE">Inactive</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter className="pt-2">
            <Button type="button" variant="outline" onClick={onClose} disabled={busy}>Cancel</Button>
            <Button type="submit" disabled={busy}>
              {busy ? <Loader2 className="mr-1.5 size-4 animate-spin" /> : null}
              Save Changes
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/* ── Academic Event Create / Edit Dialog ────────────────────────────────── */

export function AcademicEventDialog({
  open,
  editing,
  onClose,
  onSaved,
}: {
  open: boolean;
  editing: AcademicEventRow | null;
  onClose: () => void;
  onSaved: () => Promise<unknown>;
}) {
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState<AcademicEventRow["category"]>("ACADEMIC");
  const [department, setDepartment] = useState("ALL");
  const [startsAt, setStartsAt] = useState("");
  const [endsAt, setEndsAt] = useState("");
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    if (editing) {
      setTitle(editing.title);
      setCategory(editing.category);
      setDepartment(editing.department ?? "ALL");
      setStartsAt(toDateTimeLocal(editing.startsAt));
      setEndsAt(toDateTimeLocal(editing.endsAt));
      setDescription(editing.description ?? "");
    } else {
      setTitle("");
      setCategory("ACADEMIC");
      setDepartment("ALL");
      setStartsAt("");
      setEndsAt("");
      setDescription("");
    }
    setError(null);
  }, [open, editing]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const payload = {
        kind: "EVENT" as const,
        ...(editing ? { id: editing.id } : {}),
        title: title.trim(),
        category,
        department: department === "ALL" ? null : department,
        startsAt: fromDateTimeLocal(startsAt),
        endsAt: fromDateTimeLocal(endsAt),
        description: description.trim() || null,
      };
      await mutateJson("/api/management/academics", editing ? "PATCH" : "POST", payload);
      toast.success(editing ? "Academic event updated." : "Academic event added.");
      await onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save academic event.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(isOpen) => !isOpen && !busy && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{editing ? "Edit Academic Event" : "Add Academic Event"}</DialogTitle>
          <DialogDescription>Schedule exams, holidays, deadlines, or academic milestones.</DialogDescription>
        </DialogHeader>
        <form onSubmit={save} className="space-y-3">
          <ErrorBox message={error} />
          <div className="space-y-1">
            <label className={labelClass}>Title</label>
            <Input required minLength={3} maxLength={160} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Semester IV Model Exam" />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label className={labelClass}>Category</label>
              <Select value={category} onValueChange={(v) => setCategory(v as AcademicEventRow["category"])}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="ACADEMIC">Academic</SelectItem>
                  <SelectItem value="EXAM">Exam</SelectItem>
                  <SelectItem value="HOLIDAY">Holiday</SelectItem>
                  <SelectItem value="DEADLINE">Deadline</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <label className={labelClass}>Department Scope</label>
              <Select value={department} onValueChange={setDepartment}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">All Departments</SelectItem>
                  {depts.map((d) => <SelectItem key={d} value={d}>{d}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label className={labelClass}>Starts At</label>
              <Input required type="datetime-local" value={startsAt} onChange={(e) => setStartsAt(e.target.value)} />
            </div>
            <div className="space-y-1">
              <label className={labelClass}>Ends At</label>
              <Input required type="datetime-local" value={endsAt} onChange={(e) => setEndsAt(e.target.value)} />
            </div>
          </div>
          <div className="space-y-1">
            <label className={labelClass}>Description (optional)</label>
            <textarea rows={3} maxLength={800} value={description} onChange={(e) => setDescription(e.target.value)} className={textareaClass} placeholder="Optional notes…" />
          </div>
          <DialogFooter className="pt-2">
            <Button type="button" variant="outline" onClick={onClose} disabled={busy}>Cancel</Button>
            <Button type="submit" disabled={busy}>
              {busy ? <Loader2 className="mr-1.5 size-4 animate-spin" /> : null}
              {editing ? "Save Changes" : "Create Event"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/* ── Company Edit Dialog ────────────────────────────────────────────────── */

export function CompanyEditDialog({
  company,
  onClose,
  onSaved,
}: {
  company: CompanyRow | null;
  onClose: () => void;
  onSaved: () => Promise<unknown>;
}) {
  const [name, setName] = useState("");
  const [industry, setIndustry] = useState("");
  const [location, setLocation] = useState("");
  const [websiteUrl, setWebsiteUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!company) return;
    setName(company.name);
    setIndustry(company.industry ?? "");
    setLocation(company.location ?? "");
    setWebsiteUrl(company.websiteUrl ?? "");
    setError(null);
  }, [company]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!company) return;
    setBusy(true);
    setError(null);
    try {
      await mutateJson("/api/management/placements", "PATCH", {
        kind: "COMPANY",
        id: company.id,
        name: name.trim(),
        industry: industry.trim() || null,
        location: location.trim() || null,
        websiteUrl: websiteUrl.trim() || "",
      });
      toast.success("Company updated.");
      await onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update company.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={Boolean(company)} onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Edit Company</DialogTitle>
          <DialogDescription>Update recruiting partner details.</DialogDescription>
        </DialogHeader>
        <form onSubmit={save} className="space-y-3">
          <ErrorBox message={error} />
          <div className="space-y-1">
            <label className={labelClass}>Company Name</label>
            <Input required minLength={2} maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label className={labelClass}>Industry</label>
              <Input maxLength={80} value={industry} onChange={(e) => setIndustry(e.target.value)} placeholder="e.g. SaaS" />
            </div>
            <div className="space-y-1">
              <label className={labelClass}>Location</label>
              <Input maxLength={120} value={location} onChange={(e) => setLocation(e.target.value)} placeholder="e.g. Chennai" />
            </div>
          </div>
          <div className="space-y-1">
            <label className={labelClass}>Website URL</label>
            <Input maxLength={300} value={websiteUrl} onChange={(e) => setWebsiteUrl(e.target.value)} placeholder="https://company.com" />
          </div>
          <DialogFooter className="pt-2">
            <Button type="button" variant="outline" onClick={onClose} disabled={busy}>Cancel</Button>
            <Button type="submit" disabled={busy}>
              {busy ? <Loader2 className="mr-1.5 size-4 animate-spin" /> : null}
              Save Changes
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/* ── Placement Opportunity Create / Edit Dialog ─────────────────────────── */

export function OpportunityDialog({
  open,
  editing,
  companies,
  onClose,
  onSaved,
}: {
  open: boolean;
  editing: OpportunityRow | null;
  companies: CompanyRow[];
  onClose: () => void;
  onSaved: () => Promise<unknown>;
}) {
  const [companyId, setCompanyId] = useState("");
  const [title, setTitle] = useState("");
  const [opportunityKind, setOpportunityKind] = useState<OpportunityRow["kind"]>("PLACEMENT");
  const [description, setDescription] = useState("");
  const [ctcOrStipend, setCtcOrStipend] = useState("");
  const [location, setLocation] = useState("");
  const [externalUrl, setExternalUrl] = useState("");
  const [applyDeadline, setApplyDeadline] = useState("");
  const [status, setStatus] = useState<OpportunityRow["status"]>("PUBLISHED");
  const [selectedDepts, setSelectedDepts] = useState<string[]>([]);
  const [selectedYears, setSelectedYears] = useState<number[]>([]);
  const [minLeetCode, setMinLeetCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    if (editing) {
      setCompanyId(editing.companyId);
      setTitle(editing.title);
      setOpportunityKind(editing.kind);
      setDescription(editing.description);
      setCtcOrStipend(editing.ctcOrStipend ?? "");
      setLocation(editing.location ?? "");
      setExternalUrl(editing.externalUrl ?? "");
      setApplyDeadline(toDateTimeLocal(editing.applyDeadline));
      setStatus(editing.status);
      setSelectedDepts(editing.eligibility?.departments ?? []);
      setSelectedYears(editing.eligibility?.years ?? []);
      setMinLeetCode(
        editing.eligibility?.minLeetCodeSolved != null
          ? String(editing.eligibility.minLeetCodeSolved)
          : "",
      );
    } else {
      setCompanyId(companies[0]?.id ?? "");
      setTitle("");
      setOpportunityKind("PLACEMENT");
      setDescription("");
      setCtcOrStipend("");
      setLocation("");
      setExternalUrl("");
      setApplyDeadline("");
      setStatus("PUBLISHED");
      setSelectedDepts([]);
      setSelectedYears([]);
      setMinLeetCode("");
    }
    setError(null);
  }, [open, editing, companies]);

  function toggleDept(d: string) {
    setSelectedDepts((prev) => (prev.includes(d) ? prev.filter((x) => x !== d) : [...prev, d]));
  }

  function toggleYear(y: number) {
    setSelectedYears((prev) => (prev.includes(y) ? prev.filter((x) => x !== y) : [...prev, y]));
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await mutateJson("/api/management/placements", editing ? "PATCH" : "POST", {
        kind: "OPPORTUNITY",
        ...(editing ? { id: editing.id } : {}),
        companyId,
        title: title.trim(),
        opportunityKind,
        description: description.trim(),
        ctcOrStipend: ctcOrStipend.trim() || null,
        location: location.trim() || null,
        externalUrl: externalUrl.trim() || "",
        applyDeadline: fromDateTimeLocal(applyDeadline),
        status,
        departments: selectedDepts,
        years: selectedYears,
        minLeetCodeSolved: minLeetCode.trim() ? Number(minLeetCode) : null,
      });
      toast.success(editing ? "Opportunity updated." : "Opportunity published.");
      await onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save opportunity.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(isOpen) => !isOpen && !busy && onClose()}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>{editing ? "Edit Placement Drive" : "Publish Placement Drive"}</DialogTitle>
          <DialogDescription>Configure role details, deadline, and eligibility rules.</DialogDescription>
        </DialogHeader>
        <form onSubmit={save} className="space-y-3">
          <ErrorBox message={error} />
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label className={labelClass}>Company</label>
              <Select value={companyId} onValueChange={setCompanyId}>
                <SelectTrigger><SelectValue placeholder="Select company" /></SelectTrigger>
                <SelectContent>
                  {companies.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <label className={labelClass}>Opportunity Type</label>
              <Select value={opportunityKind} onValueChange={(v) => setOpportunityKind(v as OpportunityRow["kind"])}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="PLACEMENT">Placement</SelectItem>
                  <SelectItem value="INTERNSHIP">Internship</SelectItem>
                  <SelectItem value="APPRENTICESHIP">Apprenticeship</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="space-y-1">
            <label className={labelClass}>Role Title</label>
            <Input required minLength={3} maxLength={160} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Software Engineer Intern" />
          </div>
          <div className="space-y-1">
            <label className={labelClass}>Description (min 10 characters)</label>
            <textarea required minLength={10} maxLength={2000} rows={3} value={description} onChange={(e) => setDescription(e.target.value)} className={textareaClass} placeholder="Role overview, hiring rounds, and requirements…" />
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1">
              <label className={labelClass}>CTC / Stipend</label>
              <Input maxLength={80} value={ctcOrStipend} onChange={(e) => setCtcOrStipend(e.target.value)} placeholder="e.g. 6 LPA" />
            </div>
            <div className="space-y-1">
              <label className={labelClass}>Location</label>
              <Input maxLength={120} value={location} onChange={(e) => setLocation(e.target.value)} placeholder="e.g. Bengaluru" />
            </div>
            <div className="space-y-1">
              <label className={labelClass}>Status</label>
              <Select value={status} onValueChange={(v) => setStatus(v as OpportunityRow["status"])}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="DRAFT">Draft</SelectItem>
                  <SelectItem value="PUBLISHED">Published</SelectItem>
                  <SelectItem value="CLOSED">Closed</SelectItem>
                  <SelectItem value="ARCHIVED">Archived</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label className={labelClass}>Apply Deadline</label>
              <Input required type="datetime-local" value={applyDeadline} onChange={(e) => setApplyDeadline(e.target.value)} />
            </div>
            <div className="space-y-1">
              <label className={labelClass}>Min LeetCode Solved (optional)</label>
              <Input type="number" min={0} max={5000} value={minLeetCode} onChange={(e) => setMinLeetCode(e.target.value)} placeholder="e.g. 150" />
            </div>
          </div>
          <div className="space-y-1">
            <label className={labelClass}>External Apply URL (optional)</label>
            <Input maxLength={300} value={externalUrl} onChange={(e) => setExternalUrl(e.target.value)} placeholder="https://careers.company.com/..." />
          </div>
          <div className="space-y-1.5">
            <label className={labelClass}>Eligible Departments (leave empty for all)</label>
            <div className="flex flex-wrap gap-1.5">
              {depts.map((d) => {
                const active = selectedDepts.includes(d);
                return (
                  <button
                    key={d}
                    type="button"
                    onClick={() => toggleDept(d)}
                    className={`rounded-md border px-2 py-1 text-xs font-medium transition ${
                      active
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border bg-background text-muted-foreground hover:bg-muted"
                    }`}
                  >
                    {d}
                  </button>
                );
              })}
            </div>
          </div>
          <div className="space-y-1.5">
            <label className={labelClass}>Eligible Years (leave empty for all)</label>
            <div className="flex flex-wrap gap-1.5">
              {ALL_YEARS.map((y) => {
                const active = selectedYears.includes(y);
                return (
                  <button
                    key={y}
                    type="button"
                    onClick={() => toggleYear(y)}
                    className={`rounded-md border px-2.5 py-1 text-xs font-medium transition ${
                      active
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border bg-background text-muted-foreground hover:bg-muted"
                    }`}
                  >
                    Year {y}
                  </button>
                );
              })}
            </div>
          </div>
          <DialogFooter className="pt-2">
            <Button type="button" variant="outline" onClick={onClose} disabled={busy}>Cancel</Button>
            <Button type="submit" disabled={busy || !companyId}>
              {busy ? <Loader2 className="mr-1.5 size-4 animate-spin" /> : null}
              {editing ? "Save Changes" : "Publish Drive"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/* ── Announcement Edit Dialog ───────────────────────────────────────────── */

export function AnnouncementEditDialog({
  announcement,
  onClose,
  onSaved,
}: {
  announcement: AnnouncementRow | null;
  onClose: () => void;
  onSaved: () => Promise<unknown>;
}) {
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [scopeType, setScopeType] = useState<AnnouncementRow["scopeType"]>("INSTITUTION");
  const [department, setDepartment] = useState<string>(depts[0] ?? "CSE");
  const [priority, setPriority] = useState<AnnouncementRow["priority"]>("NORMAL");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!announcement) return;
    setTitle(announcement.title);
    setBody(announcement.body);
    setScopeType(announcement.scopeType);
    setDepartment(announcement.department ?? depts[0] ?? "CSE");
    setPriority(announcement.priority);
    setError(null);
  }, [announcement]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!announcement) return;
    setBusy(true);
    setError(null);
    try {
      await mutateJson("/api/management/events", "PATCH", {
        kind: "ANNOUNCEMENT",
        id: announcement.id,
        title: title.trim(),
        body: body.trim(),
        scopeType,
        department: scopeType === "INSTITUTION" ? null : department,
        priority,
      });
      toast.success("Announcement updated.");
      await onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update announcement.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={Boolean(announcement)} onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Edit Announcement</DialogTitle>
          <DialogDescription>Update notice title, content, scope, or priority.</DialogDescription>
        </DialogHeader>
        <form onSubmit={save} className="space-y-3">
          <ErrorBox message={error} />
          <div className="space-y-1">
            <label className={labelClass}>Title</label>
            <Input required minLength={3} maxLength={160} value={title} onChange={(e) => setTitle(e.target.value)} />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label className={labelClass}>Scope</label>
              <Select value={scopeType} onValueChange={(v) => setScopeType(v as AnnouncementRow["scopeType"])}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="INSTITUTION">Institution-wide</SelectItem>
                  <SelectItem value="DEPARTMENT">Department</SelectItem>
                  <SelectItem value="CLASS">Class</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <label className={labelClass}>Priority</label>
              <Select value={priority} onValueChange={(v) => setPriority(v as AnnouncementRow["priority"])}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="NORMAL">Normal</SelectItem>
                  <SelectItem value="IMPORTANT">Important</SelectItem>
                  <SelectItem value="URGENT">Urgent</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          {scopeType !== "INSTITUTION" ? (
            <div className="space-y-1">
              <label className={labelClass}>Department</label>
              <Select value={department} onValueChange={setDepartment}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {depts.map((d) => <SelectItem key={d} value={d}>{d}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          ) : null}
          <div className="space-y-1">
            <label className={labelClass}>Notice Content (min 5 characters)</label>
            <textarea required minLength={5} maxLength={2000} rows={4} value={body} onChange={(e) => setBody(e.target.value)} className={textareaClass} />
          </div>
          <DialogFooter className="pt-2">
            <Button type="button" variant="outline" onClick={onClose} disabled={busy}>Cancel</Button>
            <Button type="submit" disabled={busy}>
              {busy ? <Loader2 className="mr-1.5 size-4 animate-spin" /> : null}
              Save Changes
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/* ── Campus Event Create / Edit Dialog ──────────────────────────────────── */

export function CampusEventDialog({
  open,
  editing,
  onClose,
  onSaved,
}: {
  open: boolean;
  editing: CampusEventRow | null;
  onClose: () => void;
  onSaved: () => Promise<unknown>;
}) {
  const [title, setTitle] = useState("");
  const [organizer, setOrganizer] = useState("");
  const [category, setCategory] = useState<CampusEventRow["category"]>("WORKSHOP");
  const [scopeType, setScopeType] = useState<CampusEventRow["scopeType"]>("INSTITUTION");
  const [department, setDepartment] = useState<string>(depts[0] ?? "CSE");
  const [venue, setVenue] = useState("");
  const [startsAt, setStartsAt] = useState("");
  const [endsAt, setEndsAt] = useState("");
  const [maxCapacity, setMaxCapacity] = useState("");
  const [status, setStatus] = useState<CampusEventRow["status"]>("PUBLISHED");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    if (editing) {
      setTitle(editing.title);
      setOrganizer(editing.organizer);
      setCategory(editing.category);
      setScopeType(editing.scopeType);
      setDepartment(editing.department ?? depts[0] ?? "CSE");
      setVenue(editing.venue);
      setStartsAt(toDateTimeLocal(editing.startsAt));
      setEndsAt(toDateTimeLocal(editing.endsAt));
      setMaxCapacity(editing.maxCapacity != null ? String(editing.maxCapacity) : "");
      setStatus(editing.status);
    } else {
      setTitle("");
      setOrganizer("");
      setCategory("WORKSHOP");
      setScopeType("INSTITUTION");
      setDepartment(depts[0] ?? "CSE");
      setVenue("");
      setStartsAt("");
      setEndsAt("");
      setMaxCapacity("");
      setStatus("PUBLISHED");
    }
    setError(null);
  }, [open, editing]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await mutateJson("/api/management/events", editing ? "PATCH" : "POST", {
        kind: "EVENT",
        ...(editing ? { id: editing.id } : {}),
        title: title.trim(),
        organizer: organizer.trim(),
        category,
        scopeType,
        department: scopeType === "INSTITUTION" ? null : department,
        venue: venue.trim(),
        startsAt: fromDateTimeLocal(startsAt),
        endsAt: fromDateTimeLocal(endsAt),
        maxCapacity: maxCapacity.trim() ? Number(maxCapacity) : null,
        status,
      });
      toast.success(editing ? "Campus event updated." : "Campus event created.");
      await onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save campus event.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(isOpen) => !isOpen && !busy && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{editing ? "Edit Campus Event" : "Create Campus Event"}</DialogTitle>
          <DialogDescription>Publish workshops, hackathons, seminars, and club events.</DialogDescription>
        </DialogHeader>
        <form onSubmit={save} className="space-y-3">
          <ErrorBox message={error} />
          <div className="space-y-1">
            <label className={labelClass}>Event Title</label>
            <Input required minLength={3} maxLength={160} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. National Coding Hackathon" />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label className={labelClass}>Organizer</label>
              <Input required minLength={2} maxLength={120} value={organizer} onChange={(e) => setOrganizer(e.target.value)} placeholder="e.g. CSE Association" />
            </div>
            <div className="space-y-1">
              <label className={labelClass}>Category</label>
              <Select value={category} onValueChange={(v) => setCategory(v as CampusEventRow["category"])}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="WORKSHOP">Workshop</SelectItem>
                  <SelectItem value="SYMPOSIUM">Symposium</SelectItem>
                  <SelectItem value="HACKATHON">Hackathon</SelectItem>
                  <SelectItem value="SEMINAR">Seminar</SelectItem>
                  <SelectItem value="CLUB">Club</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label className={labelClass}>Venue</label>
              <Input required minLength={2} maxLength={160} value={venue} onChange={(e) => setVenue(e.target.value)} placeholder="e.g. Auditorium" />
            </div>
            <div className="space-y-1">
              <label className={labelClass}>Status</label>
              <Select value={status} onValueChange={(v) => setStatus(v as CampusEventRow["status"])}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="DRAFT">Draft</SelectItem>
                  <SelectItem value="PUBLISHED">Published</SelectItem>
                  <SelectItem value="CANCELLED">Cancelled</SelectItem>
                  <SelectItem value="COMPLETED">Completed</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label className={labelClass}>Scope</label>
              <Select value={scopeType} onValueChange={(v) => setScopeType(v as CampusEventRow["scopeType"])}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="INSTITUTION">Institution-wide</SelectItem>
                  <SelectItem value="DEPARTMENT">Department</SelectItem>
                  <SelectItem value="CLASS">Class</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <label className={labelClass}>Max Capacity (optional)</label>
              <Input type="number" min={1} max={5000} value={maxCapacity} onChange={(e) => setMaxCapacity(e.target.value)} placeholder="e.g. 200" />
            </div>
          </div>
          {scopeType !== "INSTITUTION" ? (
            <div className="space-y-1">
              <label className={labelClass}>Department</label>
              <Select value={department} onValueChange={setDepartment}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {depts.map((d) => <SelectItem key={d} value={d}>{d}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          ) : null}
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label className={labelClass}>Starts At</label>
              <Input required type="datetime-local" value={startsAt} onChange={(e) => setStartsAt(e.target.value)} />
            </div>
            <div className="space-y-1">
              <label className={labelClass}>Ends At</label>
              <Input required type="datetime-local" value={endsAt} onChange={(e) => setEndsAt(e.target.value)} />
            </div>
          </div>
          <DialogFooter className="pt-2">
            <Button type="button" variant="outline" onClick={onClose} disabled={busy}>Cancel</Button>
            <Button type="submit" disabled={busy}>
              {busy ? <Loader2 className="mr-1.5 size-4 animate-spin" /> : null}
              {editing ? "Save Changes" : "Create Event"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
