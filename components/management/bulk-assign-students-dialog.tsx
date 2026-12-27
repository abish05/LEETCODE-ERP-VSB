"use client";

import { useEffect, useMemo, useState } from "react";
import { Loader2, Search, UserPlus, Users } from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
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
import { getAllOfficialDepartmentCodes } from "@/lib/departments";
import { mutateJson, useApi } from "@/lib/hooks";
import { buildQuery } from "@/lib/utils";

interface ClassOption {
  id: string;
  label: string;
  department: string;
  year: number;
  section: string;
}

interface CandidateStudent {
  id: string;
  registerNo: string;
  name: string;
  department: string;
  year: string | null;
  section: string | null;
  activeClassId: string | null;
  activeClassLabel: string | null;
}

export function BulkAssignStudentsDialog({
  open,
  onOpenChange,
  classes,
  initialClassId,
  onAssigned,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  classes: ClassOption[];
  initialClassId?: string;
  onAssigned: () => Promise<void> | void;
}) {
  const officialDepts = getAllOfficialDepartmentCodes();
  const [targetClassId, setTargetClassId] = useState("");
  const [department, setDepartment] = useState("all");
  const [year, setYear] = useState("all");
  const [section, setSection] = useState("all");
  const [search, setSearch] = useState("");
  const [regFrom, setRegFrom] = useState("");
  const [regTo, setRegTo] = useState("");
  const [onlyUnassigned, setOnlyUnassigned] = useState(true);
  const [reason, setReason] = useState<
    "INITIAL_RECONCILIATION" | "TRANSFER" | "PROMOTION" | "CORRECTION"
  >("INITIAL_RECONCILIATION");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [submitting, setSubmitting] = useState(false);

  // Pre-fill target class and matching dept/year/section filters when opened.
  useEffect(() => {
    if (!open) return;
    const chosenId = initialClassId || classes[0]?.id || "";
    setTargetClassId(chosenId);
    const cls = classes.find((c) => c.id === chosenId);
    if (cls) {
      setDepartment(cls.department);
      setYear(String(cls.year));
      setSection(cls.section);
    } else {
      setDepartment("all");
      setYear("all");
      setSection("all");
    }
    setSearch("");
    setRegFrom("");
    setRegTo("");
    setSelected(new Set());
    setOnlyUnassigned(true);
  }, [open, initialClassId, classes]);

  const query = useMemo(
    () =>
      buildQuery({
        department: department !== "all" ? department : undefined,
        year,
        section,
        search: search.trim() || undefined,
        regFrom: regFrom.trim().toUpperCase() || undefined,
        regTo: regTo.trim().toUpperCase() || undefined,
        onlyUnassigned: onlyUnassigned ? "true" : "false",
        limit: 250,
      }),
    [department, year, section, search, regFrom, regTo, onlyUnassigned],
  );

  const { data, isLoading, mutate } = useApi<{
    total: number;
    truncated: boolean;
    students: CandidateStudent[];
  }>(open ? `/api/management/classes/candidates${query}` : null);

  const students = useMemo(() => data?.students ?? [], [data]);
  const allVisibleSelected =
    students.length > 0 && students.every((s) => selected.has(s.registerNo));

  function toggleOne(regNo: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(regNo)) next.delete(regNo);
      else next.add(regNo);
      return next;
    });
  }

  function toggleAllVisible() {
    setSelected((prev) => {
      const next = new Set(prev);
      if (allVisibleSelected) {
        for (const s of students) next.delete(s.registerNo);
      } else {
        for (const s of students) next.add(s.registerNo);
      }
      return next;
    });
  }

  function selectRange() {
    const a = regFrom.trim().toUpperCase();
    const b = regTo.trim().toUpperCase();
    if (!a && !b) {
      toast.error("Enter a From and/or To register number first.");
      return;
    }
    const low = a && b && a > b ? b : a;
    const high = a && b && a > b ? a : b;
    const matches = students.filter((s) => {
      const r = s.registerNo.toUpperCase();
      return (!low || r >= low) && (!high || r <= high);
    });
    if (matches.length === 0) {
      toast.error("No visible students match that register number range.");
      return;
    }
    setSelected((prev) => {
      const next = new Set(prev);
      for (const s of matches) next.add(s.registerNo);
      return next;
    });
    toast.success(`Selected ${matches.length} student${matches.length === 1 ? "" : "s"} in range.`);
  }

  async function handleAssign() {
    if (!targetClassId) {
      toast.error("Please choose a target class.");
      return;
    }
    const registerNos = [...selected];
    if (registerNos.length === 0) {
      toast.error("Select at least one student.");
      return;
    }
    if (registerNos.length > 250) {
      toast.error("Please assign at most 250 students per batch.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await mutateJson<{
        classLabel: string;
        added: number;
        transferred: number;
        skipped: number;
      }>(`/api/management/classes/${targetClassId}/members`, "POST", {
        registerNos,
        reason,
      });
      const parts: string[] = [];
      if (res.added > 0) parts.push(`${res.added} added`);
      if (res.transferred > 0) parts.push(`${res.transferred} transferred`);
      if (res.skipped > 0) parts.push(`${res.skipped} already in class`);
      toast.success(`${res.classLabel}: ${parts.join(", ") || "Updated"}.`);
      setSelected(new Set());
      await mutate();
      await onAssigned();
      onOpenChange(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Bulk assignment failed.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[90dvh] flex-col sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Users className="size-4 text-primary" />
            Bulk Add / Transfer Students to Class
          </DialogTitle>
          <DialogDescription>
            Filter by department, year, section, or search — then select students (up to 250 per batch) to add in one transaction.
          </DialogDescription>
        </DialogHeader>

        {/* Target Class & Reason */}
        <div className="grid gap-3 rounded-lg border border-border bg-secondary/20 p-3 sm:grid-cols-3">
          <div className="space-y-1 sm:col-span-2">
            <Label>Target Class</Label>
            <Select
              value={targetClassId}
              onValueChange={(val) => {
                setTargetClassId(val);
                const cls = classes.find((c) => c.id === val);
                if (cls) {
                  setDepartment(cls.department);
                  setYear(String(cls.year));
                  setSection(cls.section);
                  setSelected(new Set());
                }
              }}
            >
              <SelectTrigger>
                <SelectValue placeholder="Choose class…" />
              </SelectTrigger>
              <SelectContent>
                {classes.map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    {c.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label>Reason</Label>
            <Select
              value={reason}
              onValueChange={(v) =>
                setReason(
                  v as
                    | "INITIAL_RECONCILIATION"
                    | "TRANSFER"
                    | "PROMOTION"
                    | "CORRECTION",
                )
              }
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="INITIAL_RECONCILIATION">Initial Assignment</SelectItem>
                <SelectItem value="TRANSFER">Transfer</SelectItem>
                <SelectItem value="PROMOTION">Promotion</SelectItem>
                <SelectItem value="CORRECTION">Correction</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>

        {/* Filters */}
        <div className="grid gap-2 sm:grid-cols-5">
          <Select
            value={department}
            onValueChange={(v) => {
              setDepartment(v);
              setSelected(new Set());
            }}
          >
            <SelectTrigger>
              <SelectValue placeholder="Department" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All depts</SelectItem>
              {officialDepts.map((d) => (
                <SelectItem key={d} value={d}>
                  {d}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select
            value={year}
            onValueChange={(v) => {
              setYear(v);
              setSelected(new Set());
            }}
          >
            <SelectTrigger>
              <SelectValue placeholder="Year" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All years</SelectItem>
              <SelectItem value="1">Year 1</SelectItem>
              <SelectItem value="2">Year 2</SelectItem>
              <SelectItem value="3">Year 3</SelectItem>
              <SelectItem value="4">Year 4</SelectItem>
              <SelectItem value="5">Year 5</SelectItem>
              <SelectItem value="6">Year 6</SelectItem>
              <SelectItem value="missing">Missing year</SelectItem>
            </SelectContent>
          </Select>

          <Select
            value={section}
            onValueChange={(v) => {
              setSection(v);
              setSelected(new Set());
            }}
          >
            <SelectTrigger>
              <SelectValue placeholder="Section" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All sections</SelectItem>
              {["A", "B", "C", "D", "E", "F"].map((sec) => (
                <SelectItem key={sec} value={sec}>
                  Section {sec}
                </SelectItem>
              ))}
              <SelectItem value="missing">Missing section</SelectItem>
            </SelectContent>
          </Select>

          <div className="relative sm:col-span-2">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name or register no…"
              className="pl-8"
            />
          </div>
        </div>

        {/* Register Number Range Selection */}
        <div className="grid gap-2 rounded-md border border-dashed border-border bg-secondary/15 p-2.5 sm:grid-cols-4">
          <Input
            value={regFrom}
            onChange={(e) => setRegFrom(e.target.value)}
            placeholder="From Reg No (e.g. 723723104001)"
            className="font-mono text-xs"
          />
          <Input
            value={regTo}
            onChange={(e) => setRegTo(e.target.value)}
            placeholder="To Reg No (e.g. 723723104060)"
            className="font-mono text-xs"
          />
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="h-9"
            onClick={selectRange}
            disabled={isLoading || (!regFrom.trim() && !regTo.trim())}
          >
            Select Range
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-9 text-xs text-muted-foreground"
            onClick={() => {
              setRegFrom("");
              setRegTo("");
            }}
            disabled={!regFrom && !regTo}
          >
            Reset Range
          </Button>
        </div>

        {/* Select-all bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-4">
            <label className="inline-flex cursor-pointer items-center gap-2 font-medium">
              <input
                type="checkbox"
                checked={allVisibleSelected}
                onChange={toggleAllVisible}
                className="size-4 accent-primary"
              />
              Select all visible ({students.length})
            </label>
            <label className="inline-flex cursor-pointer items-center gap-2 text-muted-foreground">
              <input
                type="checkbox"
                checked={onlyUnassigned}
                onChange={(e) => {
                  setOnlyUnassigned(e.target.checked);
                  setSelected(new Set());
                }}
                className="size-3.5 accent-primary"
              />
              Only unassigned students
            </label>
          </div>
          <div className="flex items-center gap-2">
            <Badge variant={selected.size > 0 ? "navy" : "muted"}>
              {selected.size} selected
            </Badge>
            {data?.truncated ? (
              <span className="text-[11px] text-muted-foreground">
                Showing {students.length} of {data.total} — narrow filters
              </span>
            ) : null}
          </div>
        </div>

        {/* Student Checklist */}
        <div className="min-h-[220px] flex-1 overflow-y-auto rounded-md border border-border">
          {isLoading ? (
            <div className="flex h-40 items-center justify-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" /> Loading students…
            </div>
          ) : students.length === 0 ? (
            <div className="flex h-40 items-center justify-center px-4 text-center text-sm text-muted-foreground">
              No students match these filters. Try unchecking &ldquo;Only unassigned students&rdquo; or widening Year/Section.
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-10" />
                  <TableHead>Register No</TableHead>
                  <TableHead>Student Name</TableHead>
                  <TableHead>Dept / Year / Sec</TableHead>
                  <TableHead>Current Class</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {students.map((s) => {
                  const checked = selected.has(s.registerNo);
                  return (
                    <TableRow
                      key={s.id}
                      onClick={() => toggleOne(s.registerNo)}
                      className={checked ? "cursor-pointer bg-primary/5" : "cursor-pointer"}
                    >
                      <TableCell onClick={(e) => e.stopPropagation()}>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleOne(s.registerNo)}
                          className="size-4 accent-primary"
                        />
                      </TableCell>
                      <TableCell className="font-mono text-xs">{s.registerNo}</TableCell>
                      <TableCell className="font-medium">{s.name}</TableCell>
                      <TableCell className="text-xs">
                        {s.department} · Y{s.year ?? "—"} · Sec {s.section ?? "—"}
                      </TableCell>
                      <TableCell>
                        {s.activeClassLabel ? (
                          <Badge variant="muted" className="text-[10px]">
                            {s.activeClassLabel}
                          </Badge>
                        ) : (
                          <span className="text-xs text-muted-foreground">Unassigned</span>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </div>

        <DialogFooter className="gap-2 pt-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => setSelected(new Set())}
            disabled={selected.size === 0 || submitting}
          >
            Clear selection
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={submitting}
          >
            Cancel
          </Button>
          <Button
            type="button"
            onClick={handleAssign}
            disabled={submitting || selected.size === 0 || !targetClassId}
          >
            {submitting ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <UserPlus className="size-4" />
            )}
            Add {selected.size > 0 ? selected.size : ""} Student{selected.size === 1 ? "" : "s"} to Class
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
