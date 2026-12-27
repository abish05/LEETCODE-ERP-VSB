"use client";

import { useMemo, useState } from "react";
import {
  AlertTriangle,
  Download,
  FileJson,
  FileSpreadsheet,
  FileText,
  Loader2,
  Table2,
} from "lucide-react";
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
import { exportCSV, exportExcel, exportJSON, exportPDF, type ExportRow } from "@/lib/export";
import type { TrackedUserDTO } from "@/lib/types";
import { formatNumber } from "@/lib/utils";

export type UserExportFormat = "xlsx" | "csv" | "pdf" | "json";
export type UserExportScope = "all" | "filtered" | "page";

export interface UserExportColumn {
  key: string;
  label: string;
  group: "Identity & Contact" | "LeetCode Stats" | "Sync & Status";
  getValue: (u: TrackedUserDTO) => string | number | null;
}

export const USER_EXPORT_COLUMNS: readonly UserExportColumn[] = [
  // Identity & Contact
  { key: "registerNo", label: "Register No", group: "Identity & Contact", getValue: (u) => u.registerNo },
  { key: "name", label: "Name", group: "Identity & Contact", getValue: (u) => u.name },
  { key: "department", label: "Department", group: "Identity & Contact", getValue: (u) => u.department },
  { key: "year", label: "Year", group: "Identity & Contact", getValue: (u) => u.year ?? "" },
  { key: "section", label: "Section", group: "Identity & Contact", getValue: (u) => u.section ?? "" },
  { key: "role", label: "Role", group: "Identity & Contact", getValue: (u) => (u.role === "STAFF" ? "Staff" : "Student") },
  { key: "email", label: "Email", group: "Identity & Contact", getValue: (u) => u.email ?? "" },
  { key: "leetcodeUsername", label: "LeetCode ID", group: "Identity & Contact", getValue: (u) => u.leetcodeUsername },
  { key: "githubUrl", label: "GitHub URL", group: "Identity & Contact", getValue: (u) => u.githubUrl ?? "" },
  { key: "linkedinUrl", label: "LinkedIn URL", group: "Identity & Contact", getValue: (u) => u.linkedinUrl ?? "" },

  // LeetCode Stats
  { key: "totalSolved", label: "Total", group: "LeetCode Stats", getValue: (u) => u.totalSolved },
  { key: "todaySolved", label: "Today", group: "LeetCode Stats", getValue: (u) => u.todaySolved },
  { key: "easySolved", label: "Easy", group: "LeetCode Stats", getValue: (u) => u.easySolved },
  { key: "mediumSolved", label: "Medium", group: "LeetCode Stats", getValue: (u) => u.mediumSolved },
  { key: "hardSolved", label: "Hard", group: "LeetCode Stats", getValue: (u) => u.hardSolved },
  { key: "currentStreak", label: "Streak", group: "LeetCode Stats", getValue: (u) => u.currentStreak },
  { key: "maxStreak", label: "Max Streak", group: "LeetCode Stats", getValue: (u) => u.maxStreak },
  { key: "ranking", label: "Ranking", group: "LeetCode Stats", getValue: (u) => u.ranking ?? "" },
  { key: "contestRating", label: "Contest Rating", group: "LeetCode Stats", getValue: (u) => (u.contestRating != null ? Math.round(u.contestRating) : "") },
  { key: "contestsCount", label: "Contests", group: "LeetCode Stats", getValue: (u) => u.contestsCount },
  { key: "totalActiveDays", label: "Active Days", group: "LeetCode Stats", getValue: (u) => u.totalActiveDays },
  { key: "acceptanceRate", label: "Acceptance Rate (%)", group: "LeetCode Stats", getValue: (u) => (u.acceptanceRate != null ? Number(u.acceptanceRate.toFixed(1)) : "") },

  // Sync & Status
  { key: "status", label: "Status", group: "Sync & Status", getValue: (u) => u.status },
  {
    key: "lastSyncedAt",
    label: "Last Synced",
    group: "Sync & Status",
    getValue: (u) => (u.lastSyncedAt ? new Date(u.lastSyncedAt).toLocaleString("en-IN") : "Never"),
  },
  { key: "syncError", label: "Sync Error", group: "Sync & Status", getValue: (u) => u.syncError ?? "" },
];

export const DEFAULT_USER_EXPORT_KEYS: readonly string[] = [
  "registerNo",
  "name",
  "department",
  "year",
  "section",
  "role",
  "email",
  "leetcodeUsername",
  "totalSolved",
  "todaySolved",
  "easySolved",
  "mediumSolved",
  "hardSolved",
  "currentStreak",
  "maxStreak",
  "ranking",
  "contestRating",
  "status",
  "lastSyncedAt",
];

const PRESETS: Record<string, string[]> = {
  Default: [...DEFAULT_USER_EXPORT_KEYS],
  "Identity & Contact": [
    "registerNo",
    "name",
    "department",
    "year",
    "section",
    "role",
    "email",
    "leetcodeUsername",
    "githubUrl",
    "linkedinUrl",
  ],
  "LeetCode Stats": [
    "registerNo",
    "name",
    "department",
    "leetcodeUsername",
    "totalSolved",
    "todaySolved",
    "easySolved",
    "mediumSolved",
    "hardSolved",
    "currentStreak",
    "maxStreak",
    "ranking",
    "contestRating",
    "contestsCount",
    "totalActiveDays",
    "acceptanceRate",
  ],
  Minimal: ["registerNo", "name", "department", "leetcodeUsername", "totalSolved"],
  All: USER_EXPORT_COLUMNS.map((c) => c.key),
};

export function mapUsersToExportRows(
  users: TrackedUserDTO[],
  selectedKeys: readonly string[],
): ExportRow[] {
  const cols = USER_EXPORT_COLUMNS.filter((c) => selectedKeys.includes(c.key));
  return users.map((u) => {
    const row: ExportRow = {};
    for (const col of cols) {
      row[col.label] = col.getValue(u);
    }
    return row;
  });
}

function sanitizeFileName(raw: string): string {
  const cleaned = raw.trim().replace(/[^a-zA-Z0-9_-]+/g, "-").replace(/^-+|-+$/g, "");
  return cleaned || "control-unit-users";
}

export function UsersExportDialog({
  open,
  onOpenChange,
  totalAll,
  totalFiltered,
  currentPageCount,
  hasActiveFilters,
  filterSummary,
  fetchUsers,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  totalAll: number | null;
  totalFiltered: number;
  currentPageCount: number;
  hasActiveFilters: boolean;
  filterSummary?: string;
  fetchUsers: (scope: UserExportScope) => Promise<TrackedUserDTO[]>;
}) {
  const [format, setFormat] = useState<UserExportFormat>("xlsx");
  const [scope, setScope] = useState<UserExportScope>("filtered");
  const [fileName, setFileName] = useState("control-unit-users");
  const [selectedKeys, setSelectedKeys] = useState<string[]>([...DEFAULT_USER_EXPORT_KEYS]);
  const [busy, setBusy] = useState(false);

  const grouped = useMemo(() => {
    const map = new Map<UserExportColumn["group"], UserExportColumn[]>();
    for (const col of USER_EXPORT_COLUMNS) {
      const list = map.get(col.group) ?? [];
      list.push(col);
      map.set(col.group, list);
    }
    return Array.from(map.entries());
  }, []);

  function toggleKey(key: string) {
    setSelectedKeys((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key],
    );
  }

  async function runExport() {
    if (selectedKeys.length === 0) {
      toast.error("Select at least one column to export.");
      return;
    }

    setBusy(true);
    const toastId = toast.loading(`Preparing ${format.toUpperCase()} export…`);
    try {
      const users = await fetchUsers(scope);
      if (users.length === 0) {
        toast.error("There are no users to export with the current selection.", { id: toastId });
        return;
      }

      const rows = mapUsersToExportRows(users, selectedKeys);
      const baseName = sanitizeFileName(fileName);
      const subtitle = [
        `${formatNumber(rows.length)} record${rows.length === 1 ? "" : "s"}`,
        filterSummary || null,
      ]
        .filter(Boolean)
        .join(" · ");

      if (format === "xlsx") await exportExcel(rows, baseName, "Tracked Users");
      else if (format === "csv") exportCSV(rows, baseName);
      else if (format === "json") exportJSON(rows, baseName);
      else await exportPDF(rows, baseName, "Tracked Users", subtitle);

      toast.success(
        `Exported ${formatNumber(rows.length)} user${rows.length === 1 ? "" : "s"} (${selectedKeys.length} columns) as ${format.toUpperCase()}.`,
        { id: toastId },
      );
      onOpenChange(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Export failed.", { id: toastId });
    } finally {
      setBusy(false);
    }
  }

  const targetCount =
    scope === "all"
      ? (totalAll ?? totalFiltered)
      : scope === "filtered"
        ? totalFiltered
        : currentPageCount;

  return (
    <Dialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Download className="size-4" /> Export Users
          </DialogTitle>
          <DialogDescription>
            Choose file format, scope, and exact columns to include in your export.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {/* Format selector */}
          <div className="space-y-1.5">
            <p className="text-xs font-medium text-muted-foreground">Format</p>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {(
                [
                  { id: "xlsx", label: "Excel (.xlsx)", icon: FileSpreadsheet },
                  { id: "csv", label: "CSV (.csv)", icon: Table2 },
                  { id: "pdf", label: "PDF (.pdf)", icon: FileText },
                  { id: "json", label: "JSON (.json)", icon: FileJson },
                ] as const
              ).map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setFormat(id)}
                  className={`flex items-center justify-center gap-1.5 rounded-md border px-2.5 py-2 text-xs font-medium transition ${
                    format === id
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-background text-foreground hover:bg-muted"
                  }`}
                >
                  <Icon className="size-3.5" />
                  {label}
                </button>
              ))}
            </div>
          </div>

          {/* Scope & filename */}
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <p className="text-xs font-medium text-muted-foreground">Scope</p>
              <div className="grid grid-cols-3 gap-1.5">
                <button
                  type="button"
                  onClick={() => setScope("all")}
                  className={`rounded-md border px-2 py-2 text-left text-xs transition ${
                    scope === "all"
                      ? "border-primary bg-primary/10 text-foreground"
                      : "border-border bg-background text-muted-foreground hover:bg-muted"
                  }`}
                >
                  <p className="font-medium">All users</p>
                  <p className="text-[10px] text-muted-foreground">
                    {totalAll != null ? `${formatNumber(totalAll)} total` : "Ignore filters"}
                  </p>
                </button>
                <button
                  type="button"
                  onClick={() => setScope("filtered")}
                  className={`rounded-md border px-2 py-2 text-left text-xs transition ${
                    scope === "filtered"
                      ? "border-primary bg-primary/10 text-foreground"
                      : "border-border bg-background text-muted-foreground hover:bg-muted"
                  }`}
                >
                  <p className="font-medium">{hasActiveFilters ? "Filtered" : "Matching"}</p>
                  <p className="text-[10px] text-muted-foreground">{formatNumber(totalFiltered)} users</p>
                </button>
                <button
                  type="button"
                  onClick={() => setScope("page")}
                  className={`rounded-md border px-2 py-2 text-left text-xs transition ${
                    scope === "page"
                      ? "border-primary bg-primary/10 text-foreground"
                      : "border-border bg-background text-muted-foreground hover:bg-muted"
                  }`}
                >
                  <p className="font-medium">This page</p>
                  <p className="text-[10px] text-muted-foreground">{formatNumber(currentPageCount)} users</p>
                </button>
              </div>
            </div>

            <div className="space-y-1.5">
              <p className="text-xs font-medium text-muted-foreground">File name</p>
              <Input
                value={fileName}
                onChange={(e) => setFileName(e.target.value)}
                placeholder="control-unit-users"
              />
              <p className="text-[11px] text-muted-foreground">
                Saved as <code>{sanitizeFileName(fileName)}-YYYY-MM-DD.{format}</code>
              </p>
            </div>
          </div>

          {/* Column presets */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-medium text-muted-foreground">
                Columns <Badge variant="muted" className="ml-1">{selectedKeys.length}/{USER_EXPORT_COLUMNS.length}</Badge>
              </p>
              <div className="flex flex-wrap gap-1">
                {Object.entries(PRESETS).map(([presetName, keys]) => (
                  <Button
                    key={presetName}
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-6 px-2 text-[11px]"
                    onClick={() => setSelectedKeys(keys)}
                  >
                    {presetName}
                  </Button>
                ))}
              </div>
            </div>

            <div className="space-y-3 rounded-md border border-border p-3">
              {grouped.map(([groupName, cols]) => (
                <div key={groupName} className="space-y-1.5">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                    {groupName}
                  </p>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                    {cols.map((col) => {
                      const checked = selectedKeys.includes(col.key);
                      return (
                        <label
                          key={col.key}
                          className="flex cursor-pointer items-center gap-2 text-xs hover:text-foreground"
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleKey(col.key)}
                            className="size-3.5 rounded border-input accent-primary"
                          />
                          <span className="truncate">{col.label}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {format === "pdf" && selectedKeys.length > 12 ? (
            <div className="flex items-start gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-300">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" />
              <span>
                You selected <strong>{selectedKeys.length} columns</strong> for PDF. Wide tables may look cramped even in landscape — consider Excel (<code>.xlsx</code>) or CSV (<code>.csv</code>), or choose the <strong>Minimal</strong> / <strong>Default</strong> preset.
              </span>
            </div>
          ) : null}
        </div>

        <DialogFooter className="pt-2">
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={runExport} disabled={busy || selectedKeys.length === 0 || targetCount === 0}>
            {busy ? <Loader2 className="mr-1.5 size-4 animate-spin" /> : <Download className="mr-1.5 size-4" />}
            Export {formatNumber(targetCount)} user{targetCount === 1 ? "" : "s"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
