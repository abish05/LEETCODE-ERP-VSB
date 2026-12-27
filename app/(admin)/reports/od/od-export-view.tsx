"use client";

import { useMemo, useState } from "react";
import {
  CheckCircle2,
  Clock,
  Download,
  FileSpreadsheet,
  FileText,
  Filter,
  Loader2,
  RotateCcw,
  Users,
} from "lucide-react";

import { PageHeader } from "@/components/shared/page-header";
import { EmptyState, ErrorState } from "@/components/shared/states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/misc";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { OFFICIAL_DEPARTMENT_CODES } from "@/lib/departments";
import { useApi } from "@/lib/hooks";
import type { OdExportMeta, OdExportRow } from "@/lib/od-export";

interface OdReportResponse {
  columns: readonly string[];
  meta: OdExportMeta;
  scopedDepartment: string | null;
  rows: OdExportRow[];
}

interface FilterState {
  startDate: string;
  endDate: string;
  department: string;
  year: string;
  section: string;
  registerNo: string;
  studentName: string;
}

export function OdExportView({
  scopedDepartment,
}: {
  scopedDepartment: string | null;
}) {
  const initialFilters: FilterState = {
    startDate: "",
    endDate: "",
    department: scopedDepartment ?? "all",
    year: "all",
    section: "",
    registerNo: "",
    studentName: "",
  };

  const [filters, setFilters] = useState<FilterState>(initialFilters);
  const [applied, setApplied] = useState<FilterState>(initialFilters);
  const [downloading, setDownloading] = useState<"xlsx" | "csv" | "pdf" | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);

  const queryString = useMemo(() => {
    const params = new URLSearchParams();
    params.set("status", "APPROVED");
    if (applied.startDate) params.set("startDate", applied.startDate);
    if (applied.endDate) params.set("endDate", applied.endDate);
    if (applied.department && applied.department !== "all") {
      params.set("department", applied.department);
    }
    if (applied.year && applied.year !== "all") params.set("year", applied.year);
    if (applied.section.trim()) params.set("section", applied.section.trim());
    if (applied.registerNo.trim()) params.set("registerNo", applied.registerNo.trim());
    if (applied.studentName.trim()) params.set("studentName", applied.studentName.trim());
    return params.toString();
  }, [applied]);

  const { data, error, isLoading, mutate } = useApi<OdReportResponse>(
    `/api/reports/od?format=json&${queryString}`,
  );

  const rows = data?.rows ?? [];
  const meta = data?.meta;

  function applyFilters(e: React.FormEvent) {
    e.preventDefault();
    setDownloadError(null);
    setApplied({ ...filters });
  }

  function resetFilters() {
    setDownloadError(null);
    setFilters(initialFilters);
    setApplied(initialFilters);
  }

  async function handleDownload(format: "xlsx" | "csv" | "pdf") {
    setDownloading(format);
    setDownloadError(null);
    try {
      const res = await fetch(`/api/reports/od?format=${format}&${queryString}`, {
        credentials: "same-origin",
      });
      if (!res.ok) {
        const errBody = await res.json().catch(() => null);
        throw new Error(
          (errBody && typeof errBody.error === "string" && errBody.error) ||
            `Export failed (${res.status}).`,
        );
      }
      const blob = await res.blob();
      const disposition = res.headers.get("content-disposition") ?? "";
      const match = disposition.match(/filename="([^"]+)"/);
      const fileName = match?.[1] ?? `approved-od-students.${format}`;
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      setDownloadError(err instanceof Error ? err.message : "Download failed.");
    } finally {
      setDownloading(null);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="OD Reports & Export"
        description="Official approved On-Duty (OD) student lists for college office attendance updates (Asia/Kolkata timezone)."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="navy"
              disabled={downloading !== null || isLoading}
              onClick={() => handleDownload("xlsx")}
            >
              {downloading === "xlsx" ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <FileSpreadsheet className="size-4" />
              )}
              Export Excel (.xlsx)
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={downloading !== null || isLoading}
              onClick={() => handleDownload("csv")}
            >
              {downloading === "csv" ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <Download className="size-4" />
              )}
              CSV
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={downloading !== null || isLoading}
              onClick={() => handleDownload("pdf")}
            >
              {downloading === "pdf" ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <FileText className="size-4" />
              )}
              PDF
            </Button>
          </div>
        }
      />

      {/* Summary KPIs */}
      <div className="grid gap-4 sm:grid-cols-3">
        <Card>
          <CardContent className="flex items-center justify-between pt-6">
            <div>
              <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                Approved OD Records
              </p>
              <p className="mt-1 text-2xl font-bold tabular-nums">
                {meta ? meta.totalRecords : isLoading ? "—" : 0}
              </p>
            </div>
            <span className="grid size-10 place-items-center rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
              <CheckCircle2 className="size-5" />
            </span>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="flex items-center justify-between pt-6">
            <div>
              <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                Unique Students
              </p>
              <p className="mt-1 text-2xl font-bold tabular-nums">
                {meta ? meta.uniqueStudents : isLoading ? "—" : 0}
              </p>
            </div>
            <span className="grid size-10 place-items-center rounded-xl bg-primary/10 text-primary">
              <Users className="size-5" />
            </span>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="flex items-center justify-between pt-6">
            <div>
              <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                Total OD Hours (IST)
              </p>
              <p className="mt-1 text-2xl font-bold tabular-nums">
                {meta ? meta.totalHours.toFixed(2) : isLoading ? "—" : "0.00"}
              </p>
            </div>
            <span className="grid size-10 place-items-center rounded-xl bg-sky-500/10 text-sky-600 dark:text-sky-400">
              <Clock className="size-5" />
            </span>
          </CardContent>
        </Card>
      </div>

      {/* Filters */}
      <Card>
        <CardHeader className="pb-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <Filter className="size-4 text-primary" />
                Report Filters
              </CardTitle>
              <CardDescription>
                Pending, rejected, withdrawn, and draft applications are always excluded server-side.
              </CardDescription>
            </div>
            <div className="flex items-center gap-2">
              <Badge variant="success">Status: APPROVED Only</Badge>
              {scopedDepartment ? (
                <Badge variant="warning">Department: {scopedDepartment}</Badge>
              ) : null}
            </div>
          </div>
        </CardHeader>
        <CardContent>
          <form onSubmit={applyFilters} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-1.5">
              <Label htmlFor="od-start">Start Date (IST)</Label>
              <Input
                id="od-start"
                type="date"
                value={filters.startDate}
                onChange={(e) => setFilters((f) => ({ ...f, startDate: e.target.value }))}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="od-end">End Date (IST)</Label>
              <Input
                id="od-end"
                type="date"
                value={filters.endDate}
                onChange={(e) => setFilters((f) => ({ ...f, endDate: e.target.value }))}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="od-dept">Department</Label>
              <select
                id="od-dept"
                value={scopedDepartment ?? filters.department}
                disabled={Boolean(scopedDepartment)}
                onChange={(e) => setFilters((f) => ({ ...f, department: e.target.value }))}
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:opacity-60"
              >
                {!scopedDepartment ? <option value="all">All departments</option> : null}
                {OFFICIAL_DEPARTMENT_CODES.map((dept) => (
                  <option key={dept} value={dept}>
                    {dept}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="od-year">Year</Label>
              <select
                id="od-year"
                value={filters.year}
                onChange={(e) => setFilters((f) => ({ ...f, year: e.target.value }))}
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
              >
                <option value="all">All years</option>
                {["1", "2", "3", "4", "5", "6"].map((y) => (
                  <option key={y} value={y}>
                    Year {y}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="od-section">Section</Label>
              <Input
                id="od-section"
                placeholder="e.g. A, B, S1"
                value={filters.section}
                onChange={(e) => setFilters((f) => ({ ...f, section: e.target.value }))}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="od-reg">Register Number</Label>
              <Input
                id="od-reg"
                placeholder="Contains register no…"
                value={filters.registerNo}
                onChange={(e) => setFilters((f) => ({ ...f, registerNo: e.target.value }))}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="od-name">Student Name</Label>
              <Input
                id="od-name"
                placeholder="Contains name…"
                value={filters.studentName}
                onChange={(e) => setFilters((f) => ({ ...f, studentName: e.target.value }))}
              />
            </div>
            <div className="flex items-end gap-2">
              <Button type="submit" variant="navy" className="flex-1">
                Apply Filters
              </Button>
              <Button type="button" variant="outline" onClick={resetFilters} title="Reset filters">
                <RotateCcw className="size-4" />
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {downloadError ? (
        <div
          role="alert"
          className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          {downloadError}
        </div>
      ) : null}

      {/* Table preview */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Approved OD Applications Preview</CardTitle>
          <CardDescription>
            {meta
              ? `${meta.dateRangeLabel} · ${meta.filtersLabel} · Generated ${meta.generatedAtIst}`
              : "Loading approved OD applications…"}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <div className="space-y-2">
              <Skeleton className="h-9 w-full" />
              <Skeleton className="h-9 w-full" />
              <Skeleton className="h-9 w-full" />
            </div>
          ) : error ? (
            <ErrorState message={error.message} onRetry={() => mutate()} />
          ) : rows.length === 0 ? (
            <EmptyState
              icon={FileSpreadsheet}
              title="No approved OD records match these filters"
              description="Try widening the date range or clearing optional filters. Only authoritatively APPROVED applications appear here."
            />
          ) : (
            <div className="overflow-x-auto rounded-lg border border-border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>#</TableHead>
                    <TableHead>Register No</TableHead>
                    <TableHead>Student Name</TableHead>
                    <TableHead>Dept</TableHead>
                    <TableHead>Yr / Sec</TableHead>
                    <TableHead>OD Date (IST)</TableHead>
                    <TableHead>Start – End</TableHead>
                    <TableHead className="text-right">Hours</TableHead>
                    <TableHead>Event / Activity</TableHead>
                    <TableHead>Reason</TableHead>
                    <TableHead>Approved By</TableHead>
                    <TableHead>Approval Date</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((r) => (
                    <TableRow key={r["OD Application ID"]}>
                      <TableCell className="tabular-nums text-muted-foreground">
                        {r["Serial Number"]}
                      </TableCell>
                      <TableCell className="font-mono text-xs whitespace-nowrap">
                        {r["Register Number"]}
                      </TableCell>
                      <TableCell className="font-medium whitespace-nowrap">
                        {r["Student Name"]}
                      </TableCell>
                      <TableCell>
                        <Badge variant="outline">{r.Department}</Badge>
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                        {r.Year} / {r.Section}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-xs tabular-nums">
                        {r["OD Date"]}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-xs tabular-nums">
                        {r["OD Start Time"]} – {r["OD End Time"]}
                      </TableCell>
                      <TableCell className="text-right tabular-nums text-xs font-medium">
                        {r["Total OD Hours"].toFixed(2)}
                      </TableCell>
                      <TableCell className="max-w-[180px] truncate text-xs" title={r["Event / Activity Name"]}>
                        {r["Event / Activity Name"]}
                      </TableCell>
                      <TableCell className="max-w-[180px] truncate text-xs text-muted-foreground" title={r["OD Reason"]}>
                        {r["OD Reason"]}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-xs">
                        {r["Approved By"]}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-xs tabular-nums text-muted-foreground">
                        {r["Approval Date"]}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
