"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  CheckCircle2,
  CloudUpload,
  Copy,
  Download,
  Eye,
  FileSpreadsheet,
  History,
  Loader2,
  ShieldAlert,
  X,
} from "lucide-react";
import { toast } from "sonner";

import { SyncButton } from "@/components/layout/sync-button";
import { PageHeader } from "@/components/shared/page-header";
import { EmptyState } from "@/components/shared/states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { IMPORT_TEMPLATE_HEADERS } from "@/lib/constants";
import { getAllOfficialDepartmentCodes } from "@/lib/departments";
import { useApi } from "@/lib/hooks";
import type { ImportMode } from "@/lib/import-merge";
import { cn, formatDateTime, formatNumber } from "@/lib/utils";

interface HistoryRow {
  id: string;
  fileName: string;
  mode?: string;
  totalRows: number;
  successful: number;
  enriched?: number;
  updated: number;
  skipped?: number;
  duplicates: number;
  invalid: number;
  uploadedByEmail?: string | null;
  createdAt: string;
}

interface FieldDiffDTO {
  field: string;
  before: string | null;
  after: string;
  kind: "fill" | "overwrite";
  sensitive: boolean;
}

interface IssueDTO {
  rowNumber: number;
  registerNo: string;
  leetcodeUsername: string;
  reason: string;
  kind: "invalid" | "duplicate";
}

interface EnrolmentSummaryDTO {
  enrol: number;
  move: number;
  alreadyCorrect: number;
  skipped: number;
  classesToCreate: number;
}

interface NotEnrolledDTO {
  rowNumber: number;
  registerNo: string;
  reason: string;
}

interface PreviewResponse {
  action: "preview";
  mode: ImportMode;
  allowSensitiveOverwrite: boolean;
  fileName: string;
  totalRows: number;
  summary: {
    totalParsed: number;
    toCreate: number;
    toEnrich: number;
    toUpdate: number;
    withConflicts: number;
    skipped: number;
    duplicates: number;
    invalid: number;
    changedFieldCounts: Record<string, number>;
  };
  preview: {
    toCreate: Array<{
      rowNumber: number;
      registerNo: string;
      name: string;
      department: string;
      year: string | null;
      section: string | null;
      role: string;
      leetcodeUsername: string;
      email: string | null;
    }>;
    toEnrich: Array<{
      rowNumber: number;
      registerNo: string;
      diffs: FieldDiffDTO[];
      blockedConflicts: FieldDiffDTO[];
    }>;
    toUpdate: Array<{
      rowNumber: number;
      registerNo: string;
      diffs: FieldDiffDTO[];
      blockedConflicts: FieldDiffDTO[];
    }>;
    conflicts: Array<{
      rowNumber: number;
      registerNo: string;
      action: string;
      blockedConflicts: FieldDiffDTO[];
    }>;
  };
  issues: IssueDTO[];
  enrolment: {
    summary: EnrolmentSummaryDTO;
    classesToCreate: string[];
    notEnrolled: NotEnrolledDTO[];
  } | null;
}

interface CommitResponse {
  action: "commit";
  mode: ImportMode;
  fileName: string;
  totalRows: number;
  created: number;
  enriched: number;
  updated: number;
  skipped: number;
  duplicates: number;
  invalid: number;
  failed: number;
  changedFieldCounts: Record<string, number>;
  issues: IssueDTO[];
  enrolment: {
    classesCreated: number;
    enrolled: number;
    moved: number;
    alreadyCorrect: number;
    notEnrolled: number;
    error?: string;
  } | null;
  notEnrolledRows: NotEnrolledDTO[];
}

const MODE_OPTIONS: Array<{
  value: ImportMode;
  title: string;
  description: string;
  badge?: string;
}> = [
  {
    value: "add_only",
    title: "Add new users only",
    description: "Creates brand-new register numbers and skips every existing user untouched.",
  },
  {
    value: "fill_missing",
    title: "Fill missing information",
    description:
      "Creates new users and fills only empty/NULL fields (like missing year, section, email, or GitHub URL). Never overwrites existing populated values.",
    badge: "Recommended",
  },
  {
    value: "update_provided",
    title: "Update provided information",
    description:
      "Fills missing fields and updates non-empty conflicting fields after preview. Blank cells never erase DB data.",
  },
];

export function ImportView() {
  const [file, setFile] = useState<File | null>(null);
  const [mode, setMode] = useState<ImportMode>("fill_missing");
  const [allowSensitiveOverwrite, setAllowSensitiveOverwrite] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [preview, setPreview] = useState<PreviewResponse | null>(null);
  const [result, setResult] = useState<CommitResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const { data: history, mutate: refreshHistory } =
    useApi<{ rows: HistoryRow[] }>("/api/import");

  function pick(next: File | null) {
    if (!next) return;
    const name = next.name.toLowerCase();
    if (![".xlsx", ".xls", ".csv"].some((ext) => name.endsWith(ext))) {
      toast.error("Choose an .xlsx, .xls or .csv file.");
      return;
    }
    setFile(next);
    setPreview(null);
    setResult(null);
    setError(null);
  }

  function changeMode(next: ImportMode) {
    setMode(next);
    setPreview(null);
    setResult(null);
    setError(null);
    if (next !== "update_provided") setAllowSensitiveOverwrite(false);
  }

  async function runPreview(overrideSensitive?: boolean) {
    if (!file) return;
    setPreviewing(true);
    setResult(null);
    setError(null);

    const sensitiveFlag =
      overrideSensitive !== undefined ? overrideSensitive : allowSensitiveOverwrite;

    const body = new FormData();
    body.append("file", file);
    body.append("action", "preview");
    body.append("mode", mode);
    body.append("allowSensitiveOverwrite", String(sensitiveFlag));

    try {
      const response = await fetch("/api/import", { method: "POST", body });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error ?? "Preview failed.");
      setPreview(payload as PreviewResponse);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Preview failed.";
      setError(message);
      toast.error(message);
    } finally {
      setPreviewing(false);
    }
  }

  async function commitImport() {
    if (!file) return;
    setCommitting(true);
    setError(null);

    const body = new FormData();
    body.append("file", file);
    body.append("action", "commit");
    body.append("mode", mode);
    body.append("allowSensitiveOverwrite", String(allowSensitiveOverwrite));

    try {
      const response = await fetch("/api/import", { method: "POST", body });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error ?? "Import failed.");

      const summary = payload as CommitResponse;
      setResult(summary);
      setPreview(null);
      refreshHistory();

      const applied = summary.created + summary.enriched + summary.updated;
      if (applied > 0) {
        toast.success(
          `${summary.created} created, ${summary.enriched} enriched, ${summary.updated} updated.`,
        );
      } else {
        toast.warning("No records changed. Review skipped or failed rows below.");
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : "Import failed.";
      setError(message);
      toast.error(message);
    } finally {
      setCommitting(false);
    }
  }

  function reset() {
    setFile(null);
    setPreview(null);
    setResult(null);
    setError(null);
    if (inputRef.current) inputRef.current.value = "";
  }

  const busy = previewing || committing;
  const actionableCount = preview
    ? preview.summary.toCreate + preview.summary.toEnrich + preview.summary.toUpdate
    : 0;

  return (
    <div className="animate-in-up">
      <PageHeader
        title="Bulk Import"
        description="Intelligent field-level merge for students and staff. Preview new records, missing-field completions, and conflicts before saving."
        actions={
          <Button asChild variant="outline" size="sm">
            <a href="/api/import/template" download>
              <Download />
              Download template
            </a>
          </Button>
        }
      />

      <div className="grid gap-4 lg:grid-cols-3">
        {/* ── Uploader & Preview ───────────────────────────────── */}
        <div className="space-y-4 lg:col-span-2">
          <Card>
            <CardHeader>
              <CardTitle>1. Choose merge mode &amp; upload spreadsheet</CardTitle>
              <CardDescription>
                Matches records by <strong>Register No</strong>. Empty cells never overwrite populated database fields.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {/* Three clear modes */}
              <div className="grid gap-2 sm:grid-cols-3">
                {MODE_OPTIONS.map((opt) => {
                  const active = mode === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      disabled={busy}
                      onClick={() => changeMode(opt.value)}
                      className={cn(
                        "rounded-lg border p-3 text-left transition-colors",
                        active
                          ? "border-primary bg-primary/5 ring-1 ring-primary"
                          : "border-border hover:bg-secondary/40",
                      )}
                    >
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-sm font-semibold">{opt.title}</span>
                        {opt.badge ? (
                          <Badge variant="success" className="text-[10px]">
                            {opt.badge}
                          </Badge>
                        ) : null}
                      </div>
                      <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                        {opt.description}
                      </p>
                    </button>
                  );
                })}
              </div>

              {mode === "update_provided" ? (
                <label className="flex items-start gap-2.5 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs">
                  <input
                    type="checkbox"
                    checked={allowSensitiveOverwrite}
                    onChange={(e) => {
                      const next = e.target.checked;
                      setAllowSensitiveOverwrite(next);
                      if (preview && file) void runPreview(next);
                    }}
                    className="mt-0.5 size-4 accent-amber-600"
                  />
                  <span>
                    <strong className="flex items-center gap-1 text-foreground">
                      <ShieldAlert className="size-3.5 text-amber-600" />
                      Allow overwriting sensitive fields
                    </strong>
                    <span className="text-muted-foreground">
                      Enables updating <code>department</code>, <code>role</code>,{" "}
                      <code>leetcodeUsername</code>, and already-verified M365{" "}
                      <code>email</code> when they conflict.
                    </span>
                  </span>
                </label>
              ) : null}

              {/* Drop zone */}
              <div
                onDragOver={(event) => {
                  event.preventDefault();
                  setDragging(true);
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={(event) => {
                  event.preventDefault();
                  setDragging(false);
                  pick(event.dataTransfer.files?.[0] ?? null);
                }}
                className={cn(
                  "rounded-xl border-2 border-dashed p-7 text-center transition-colors",
                  dragging
                    ? "border-primary bg-primary/5"
                    : "border-border bg-secondary/30",
                )}
              >
                <input
                  ref={inputRef}
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  onChange={(event) => pick(event.target.files?.[0] ?? null)}
                  className="hidden"
                  id="import-file"
                />

                {file ? (
                  <div className="flex flex-col items-center gap-3">
                    <FileSpreadsheet className="size-10 text-primary" />
                    <div>
                      <p className="font-semibold">{file.name}</p>
                      <p className="text-xs text-muted-foreground">
                        {(file.size / 1024).toFixed(1)} KB
                      </p>
                    </div>
                    <div className="flex gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => inputRef.current?.click()}
                        disabled={busy}
                      >
                        Choose another file
                      </Button>
                      <Button variant="ghost" size="sm" onClick={reset} disabled={busy}>
                        <X /> Clear
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-col items-center gap-3">
                    <CloudUpload className="size-10 text-muted-foreground" />
                    <div>
                      <p className="font-semibold">Drop your spreadsheet here</p>
                      <p className="text-sm text-muted-foreground">
                        .xlsx, .xls, or .csv up to 8 MB
                      </p>
                    </div>
                    <Button variant="navy" size="sm" onClick={() => inputRef.current?.click()}>
                      Select file
                    </Button>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap gap-2">
                <Button
                  onClick={() => runPreview()}
                  disabled={!file || busy}
                  className="flex-1"
                  size="lg"
                >
                  {previewing ? (
                    <>
                      <Loader2 className="animate-spin" />
                      Analyzing spreadsheet…
                    </>
                  ) : (
                    <>
                      <Eye />
                      Preview Import Changes
                    </>
                  )}
                </Button>
              </div>
            </CardContent>
          </Card>

          {error ? (
            <Card className="border-destructive/30 bg-destructive/5 text-foreground">
              <CardContent className="flex items-start gap-3 p-4">
                <AlertTriangle className="mt-0.5 size-5 shrink-0 text-destructive" />
                <div>
                  <p className="font-semibold text-destructive">Import Error</p>
                  <p className="mt-1 text-sm text-muted-foreground">{error}</p>
                </div>
              </CardContent>
            </Card>
          ) : null}

          {preview ? (
            <PreviewPanel
              preview={preview}
              committing={committing}
              actionableCount={actionableCount}
              onConfirm={commitImport}
              onCancel={() => setPreview(null)}
            />
          ) : null}

          {result ? <ImportResult result={result} /> : null}
        </div>

        {/* ── Guidance + History ───────────────────────────────── */}
        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Expected columns</CardTitle>
              <CardDescription>
                In <strong>Fill missing</strong> / <strong>Update provided</strong> modes, only{" "}
                <strong>Register No</strong> is required for existing users (e.g. upload just{" "}
                <em>Register No + Email</em>). A student needs{" "}
                <strong>Department + Year + Section</strong> to be placed in a class — without all
                three they are imported but left unenrolled.{" "}
                <strong>ID Card Roll No</strong> is the number on the college ID card, not the
                register number — keep both columns.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2">
              {IMPORT_TEMPLATE_HEADERS.map((header) => {
                const required =
                  header === "Register No" ||
                  header === "Name" ||
                  header === "Department" ||
                  header === "LeetCode Username";
                return (
                  <div
                    key={header}
                    className="flex items-center justify-between rounded-md bg-secondary/60 px-3 py-1.5 text-sm"
                  >
                    <span className="font-medium">{header}</span>
                    {header === "Register No" ? (
                      <Badge variant="destructive">required</Badge>
                    ) : required ? (
                      <Badge variant="warning">new users</Badge>
                    ) : header === "Year" || header === "Section" ? (
                      <Badge variant="navy">needed for class</Badge>
                    ) : header === "ID Card Roll No" ? (
                      <Badge variant="outline">unique</Badge>
                    ) : (
                      <Badge variant="muted">optional</Badge>
                    )}
                  </div>
                );
              })}

              <div className="pt-2">
                <p className="mb-1.5 text-xs font-medium text-foreground">
                  Official departments
                </p>
                <div className="flex flex-wrap gap-1">
                  {getAllOfficialDepartmentCodes().map((dept) => (
                    <Badge key={dept} variant="navy" className="text-[10px]">
                      {dept}
                    </Badge>
                  ))}
                </div>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <History className="size-4" />
                Recent imports
              </CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              {(history?.rows.length ?? 0) === 0 ? (
                <p className="px-5 pb-5 text-sm text-muted-foreground">No imports yet.</p>
              ) : (
                <ul className="divide-y divide-border">
                  {history!.rows.map((row) => (
                    <li key={row.id} className="px-5 py-3">
                      <p className="truncate text-sm font-medium">{row.fileName}</p>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {formatDateTime(row.createdAt)}
                        {row.mode && row.mode !== "legacy" ? ` · ${row.mode}` : ""}
                        {row.uploadedByEmail ? ` · ${row.uploadedByEmail}` : ""}
                      </p>
                      <div className="mt-1.5 flex flex-wrap gap-1">
                        <Badge variant="success">
                          {formatNumber(row.successful)} created
                        </Badge>
                        {(row.enriched ?? 0) > 0 ? (
                          <Badge variant="navy">
                            {formatNumber(row.enriched!)} enriched
                          </Badge>
                        ) : null}
                        {row.updated > 0 ? (
                          <Badge variant="navy">
                            {formatNumber(row.updated)} updated
                          </Badge>
                        ) : null}
                        {(row.skipped ?? 0) > 0 ? (
                          <Badge variant="muted">
                            {formatNumber(row.skipped!)} skipped
                          </Badge>
                        ) : null}
                        {row.duplicates + row.invalid > 0 ? (
                          <Badge variant="destructive">
                            {formatNumber(row.duplicates + row.invalid)} issues
                          </Badge>
                        ) : null}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}

function PreviewPanel({
  preview,
  committing,
  actionableCount,
  onConfirm,
  onCancel,
}: {
  preview: PreviewResponse;
  committing: boolean;
  actionableCount: number;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const s = preview.summary;
  return (
    <Card className="border-primary/30">
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Eye className="size-4 text-primary" />
              2. Import Preview (Nothing saved yet)
            </CardTitle>
            <CardDescription>
              {preview.fileName} · Mode: <strong>{preview.mode}</strong>
            </CardDescription>
          </div>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={onCancel} disabled={committing}>
              Cancel
            </Button>
            <Button
              size="sm"
              onClick={onConfirm}
              disabled={committing || actionableCount === 0}
            >
              {committing ? <Loader2 className="size-4 animate-spin" /> : <CloudUpload className="size-4" />}
              Confirm &amp; Apply ({actionableCount})
            </Button>
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-6">
          <Tally label="Create" value={s.toCreate} tone="success" />
          <Tally label="Fill Missing" value={s.toEnrich} tone="navy" />
          <Tally label="Overwrite" value={s.toUpdate} tone="warning" />
          <Tally label="Conflicts" value={s.withConflicts} tone="warning" />
          <Tally label="Skipped" value={s.skipped} tone="muted" />
          <Tally label="Issues" value={s.duplicates + s.invalid} tone="destructive" />
        </div>

        {preview.enrolment ? (
          <div className="rounded-md border border-border bg-secondary/40 p-3">
            <p className="mb-2 text-xs font-medium text-foreground">Class enrolment</p>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
              <Tally label="New classes" value={preview.enrolment.summary.classesToCreate} tone="navy" />
              <Tally label="Enrol" value={preview.enrolment.summary.enrol} tone="success" />
              <Tally label="Move section" value={preview.enrolment.summary.move} tone="warning" />
              <Tally label="Already correct" value={preview.enrolment.summary.alreadyCorrect} tone="muted" />
              <Tally label="Not placed" value={preview.enrolment.summary.skipped} tone="destructive" />
            </div>

            {preview.enrolment.classesToCreate.length > 0 ? (
              <div className="mt-2 flex flex-wrap gap-1">
                {preview.enrolment.classesToCreate.slice(0, 24).map((label) => (
                  <Badge key={label} variant="navy" className="text-[10px]">
                    {label}
                  </Badge>
                ))}
              </div>
            ) : null}

            {preview.enrolment.notEnrolled.length > 0 ? (
              <div className="mt-2 max-h-40 overflow-y-auto rounded border border-border bg-background">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Row</TableHead>
                      <TableHead>Reg No</TableHead>
                      <TableHead>Why not placed in a class</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {preview.enrolment.notEnrolled.map((row) => (
                      <TableRow key={`${row.rowNumber}-${row.registerNo}`}>
                        <TableCell className="tabular">{row.rowNumber}</TableCell>
                        <TableCell className="font-mono text-xs">{row.registerNo}</TableCell>
                        <TableCell className="text-xs text-muted-foreground">{row.reason}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            ) : null}
          </div>
        ) : null}

        <Tabs defaultValue={s.toEnrich > 0 ? "enrich" : s.toCreate > 0 ? "create" : s.withConflicts > 0 ? "conflicts" : "issues"}>
          <TabsList className="flex h-auto flex-wrap gap-1">
            <TabsTrigger value="create">New ({s.toCreate})</TabsTrigger>
            <TabsTrigger value="enrich">Fill Missing ({s.toEnrich})</TabsTrigger>
            <TabsTrigger value="update">Updates ({s.toUpdate})</TabsTrigger>
            <TabsTrigger value="conflicts">Conflicts ({s.withConflicts})</TabsTrigger>
            <TabsTrigger value="issues">Issues ({s.duplicates + s.invalid})</TabsTrigger>
          </TabsList>

          <TabsContent value="create">
            {preview.preview.toCreate.length === 0 ? (
              <p className="py-4 text-center text-xs text-muted-foreground">No new users.</p>
            ) : (
              <div className="max-h-72 overflow-y-auto rounded-md border border-border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Reg No</TableHead>
                      <TableHead>Name</TableHead>
                      <TableHead>Dept / Yr / Sec</TableHead>
                      <TableHead>LeetCode</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {preview.preview.toCreate.map((r) => (
                      <TableRow key={r.registerNo}>
                        <TableCell className="font-mono text-xs">{r.registerNo}</TableCell>
                        <TableCell className="font-medium">{r.name}</TableCell>
                        <TableCell className="text-xs">
                          {r.department}
                          {r.year ? ` · Y${r.year}` : ""}
                          {r.section ? `-${r.section}` : ""}
                        </TableCell>
                        <TableCell className="font-mono text-xs">{r.leetcodeUsername}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </TabsContent>

          <TabsContent value="enrich">
            <DiffList rows={preview.preview.toEnrich} emptyText="No missing-field completions." />
          </TabsContent>

          <TabsContent value="update">
            <DiffList rows={preview.preview.toUpdate} emptyText="No overwriting updates." />
          </TabsContent>

          <TabsContent value="conflicts">
            <DiffList
              rows={preview.preview.conflicts.map((c) => ({
                rowNumber: c.rowNumber,
                registerNo: c.registerNo,
                diffs: c.blockedConflicts,
                blockedConflicts: [],
              }))}
              emptyText="No preserved/blocked conflicts."
              conflictMode
            />
          </TabsContent>

          <TabsContent value="issues">
            <IssueTable issues={preview.issues} />
          </TabsContent>
        </Tabs>
      </CardContent>
    </Card>
  );
}

function DiffList({
  rows,
  emptyText,
  conflictMode = false,
}: {
  rows: Array<{ rowNumber: number; registerNo: string; diffs: FieldDiffDTO[] }>;
  emptyText: string;
  conflictMode?: boolean;
}) {
  if (rows.length === 0) {
    return <p className="py-4 text-center text-xs text-muted-foreground">{emptyText}</p>;
  }
  return (
    <div className="max-h-72 overflow-y-auto rounded-md border border-border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="w-14">Row</TableHead>
            <TableHead>Register No</TableHead>
            <TableHead>{conflictMode ? "Blocked / Preserved Conflicts" : "Field Changes"}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((r) => (
            <TableRow key={`${r.rowNumber}-${r.registerNo}`}>
              <TableCell className="tabular text-xs text-muted-foreground">{r.rowNumber}</TableCell>
              <TableCell className="font-mono text-xs font-medium">{r.registerNo}</TableCell>
              <TableCell className="space-y-1">
                {r.diffs.map((d) => (
                  <div key={d.field} className="flex flex-wrap items-center gap-1.5 text-xs">
                    <Badge variant={d.sensitive ? "warning" : d.kind === "fill" ? "success" : "navy"} className="text-[10px]">
                      {d.field}
                    </Badge>
                    <span className="text-muted-foreground">{d.before ?? "(empty)"}</span>
                    <span>→</span>
                    <span className="font-medium">{d.after}</span>
                    {d.sensitive ? (
                      <span className="text-[10px] text-amber-700 dark:text-amber-400">
                        sensitive
                      </span>
                    ) : null}
                  </div>
                ))}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

function IssueTable({ issues }: { issues: IssueDTO[] }) {
  if (issues.length === 0) {
    return (
      <EmptyState
        icon={CheckCircle2}
        title="No issues detected"
        description="Every row passed validation with no duplicates or invalid fields."
        className="py-6"
      />
    );
  }
  return (
    <div className="max-h-72 overflow-y-auto rounded-md border border-border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="w-14">Row</TableHead>
            <TableHead>Register No</TableHead>
            <TableHead>Reason</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {issues.map((issue, idx) => (
            <TableRow key={`${issue.rowNumber}-${idx}`}>
              <TableCell className="tabular text-xs text-muted-foreground">{issue.rowNumber}</TableCell>
              <TableCell className="font-mono text-xs">{issue.registerNo || "—"}</TableCell>
              <TableCell className="text-xs">
                <Badge variant={issue.kind === "duplicate" ? "warning" : "destructive"} className="mr-2 text-[10px]">
                  {issue.kind}
                </Badge>
                {issue.reason}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

function ImportResult({ result }: { result: CommitResponse }) {
  const succeeded = result.created + result.enriched + result.updated;

  function copyIssues() {
    const text = result.issues
      .map(
        (issue) =>
          `Row ${issue.rowNumber}\t${issue.registerNo}\t${issue.leetcodeUsername}\t${issue.reason}`,
      )
      .join("\n");
    navigator.clipboard.writeText(text);
    toast.success("Issue list copied to clipboard.");
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          {succeeded > 0 ? (
            <CheckCircle2 className="size-5 text-emerald-600" />
          ) : (
            <AlertTriangle className="size-5 text-amber-600" />
          )}
          Import completed
        </CardTitle>
        <CardDescription>
          {result.fileName} · Mode: <strong>{result.mode}</strong>
        </CardDescription>
      </CardHeader>

      <CardContent className="space-y-4">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
          <Tally label="Created" value={result.created} tone="success" />
          <Tally label="Enriched" value={result.enriched} tone="navy" />
          <Tally label="Updated" value={result.updated} tone="warning" />
          <Tally label="Skipped" value={result.skipped} tone="muted" />
          <Tally label="Failed" value={result.failed} tone="destructive" />
        </div>

        {result.enrolment ? (
          <div className="rounded-md border border-border bg-secondary/40 p-3">
            <p className="mb-2 text-xs font-medium text-foreground">Class enrolment</p>
            {result.enrolment.error ? (
              <p className="mb-2 text-xs text-destructive">
                Users imported, but class enrolment failed: {result.enrolment.error}. Re-run the
                import to retry — no user data was lost.
              </p>
            ) : null}
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
              <Tally label="Classes created" value={result.enrolment.classesCreated} tone="navy" />
              <Tally label="Enrolled" value={result.enrolment.enrolled} tone="success" />
              <Tally label="Moved section" value={result.enrolment.moved} tone="warning" />
              <Tally label="Already correct" value={result.enrolment.alreadyCorrect} tone="muted" />
              <Tally label="Not placed" value={result.enrolment.notEnrolled} tone="destructive" />
            </div>
            {result.notEnrolledRows.length > 0 ? (
              <details className="mt-2">
                <summary className="cursor-pointer text-xs text-muted-foreground">
                  Show {result.notEnrolledRows.length} row
                  {result.notEnrolledRows.length === 1 ? "" : "s"} not placed in a class
                </summary>
                <div className="mt-2 max-h-48 overflow-y-auto rounded border border-border bg-background">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Row</TableHead>
                        <TableHead>Reg No</TableHead>
                        <TableHead>Reason</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {result.notEnrolledRows.map((row) => (
                        <TableRow key={`${row.rowNumber}-${row.registerNo}`}>
                          <TableCell className="tabular">{row.rowNumber}</TableCell>
                          <TableCell className="font-mono text-xs">{row.registerNo}</TableCell>
                          <TableCell className="text-xs text-muted-foreground">{row.reason}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </details>
            ) : null}
          </div>
        ) : null}

        {succeeded > 0 ? (
          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-emerald-500/25 bg-emerald-500/8 px-4 py-3 text-sm">
            <CheckCircle2 className="size-4 shrink-0 text-emerald-600" />
            <span className="flex-1">
              {formatNumber(succeeded)} record{succeeded === 1 ? "" : "s"} applied cleanly. Canonical user IDs and LeetCode snapshots were preserved.
            </span>
            <SyncButton label="Sync now" variant="default" />
            <Button asChild variant="outline" size="sm">
              <Link href="/users">View users</Link>
            </Button>
          </div>
        ) : null}

        {result.issues.length > 0 ? (
          <div>
            <div className="mb-2 flex items-center justify-between">
              <p className="text-sm font-semibold">
                {formatNumber(result.issues.length)} row{result.issues.length === 1 ? "" : "s"} with issues
              </p>
              <Button variant="ghost" size="sm" onClick={copyIssues}>
                <Copy /> Copy list
              </Button>
            </div>
            <IssueTable issues={result.issues} />
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}

function Tally({
  label,
  value,
  tone,
}: {
  label: string;
  value: number;
  tone: "muted" | "success" | "navy" | "warning" | "destructive";
}) {
  const tones: Record<string, string> = {
    muted: "text-foreground",
    success: "text-emerald-600 dark:text-emerald-400",
    navy: "text-navy dark:text-sky-300",
    warning: "text-amber-600 dark:text-amber-400",
    destructive: "text-destructive",
  };

  return (
    <div className="rounded-lg border border-border p-3 text-center">
      <p className={cn("tabular text-2xl font-bold", tones[tone])}>{formatNumber(value)}</p>
      <p className="text-[11px] uppercase tracking-wide text-muted-foreground">{label}</p>
    </div>
  );
}
