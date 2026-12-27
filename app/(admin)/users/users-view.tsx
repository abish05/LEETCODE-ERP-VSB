"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowDown,
  ArrowUp,
  ChevronsUpDown,
  Download,
  Eye,
  FileJson,
  FileSpreadsheet,
  FileText,
  Loader2,
  MoreHorizontal,
  Pencil,
  Plus,
  RefreshCw,
  SlidersHorizontal,
  Table2,
  Trash2,
  Upload,
  Users,
} from "lucide-react";
import { toast } from "sonner";

import { useCurrentAdmin } from "@/components/layout/admin-role-context";
import {
  EMPTY_FILTERS,
  FilterBar,
  type FilterState,
} from "@/components/shared/filter-bar";
import { PageHeader } from "@/components/shared/page-header";
import { Pagination } from "@/components/shared/pagination";
import { EmptyState, ErrorState, LoadingRows } from "@/components/shared/states";
import {
  LeetCodeLink,
  RoleBadge,
  StatusBadge,
  StreakBadge,
  TodayCell,
  UserCell,
} from "@/components/shared/user-cells";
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { exportCSV, exportExcel, exportJSON, exportPDF } from "@/lib/export";
import { fetcher, mutateJson, useApi } from "@/lib/hooks";
import { canWriteData } from "@/lib/roles";
import type { Paginated, TrackedUserDTO } from "@/lib/types";
import { buildQuery, formatNumber, timeAgo } from "@/lib/utils";

import {
  DEFAULT_USER_EXPORT_KEYS,
  mapUsersToExportRows,
  UsersExportDialog,
  type UserExportFormat,
  type UserExportScope,
} from "./users-export-dialog";
import { UserFormDialog } from "./user-form-dialog";

type SortKey =
  | "name"
  | "registerNo"
  | "department"
  | "totalSolved"
  | "todaySolved"
  | "currentStreak"
  | "ranking";

export function UsersView() {
  const { role: adminRole } = useCurrentAdmin();
  const canWrite = canWriteData(adminRole);

  const [filters, setFilters] = useState<FilterState>({ ...EMPTY_FILTERS });
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [sort, setSort] = useState<SortKey>("totalSolved");
  const [dir, setDir] = useState<"asc" | "desc">("desc");

  const [formOpen, setFormOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [exportBusy, setExportBusy] = useState(false);
  const [editing, setEditing] = useState<TrackedUserDTO | null>(null);
  const [deleting, setDeleting] = useState<TrackedUserDTO | null>(null);
  const [busy, setBusy] = useState(false);

  const query = useMemo(
    () =>
      buildQuery({
        ...filters,
        page,
        pageSize,
        sort,
        dir,
      }),
    [filters, page, pageSize, sort, dir],
  );

  const { data, error, isLoading, mutate } =
    useApi<Paginated<TrackedUserDTO>>(`/api/users${query}`);

  function applyFilters(next: FilterState) {
    setFilters(next);
    setPage(1);
  }

  function toggleSort(key: SortKey) {
    if (sort === key) {
      setDir((prev) => (prev === "asc" ? "desc" : "asc"));
    } else {
      setSort(key);
      setDir(key === "name" || key === "registerNo" ? "asc" : "desc");
    }
    setPage(1);
  }

  async function confirmDelete() {
    if (!deleting) return;
    setBusy(true);
    try {
      await mutateJson(`/api/users/${deleting.id}`, "DELETE");
      toast.success(`${deleting.name} and their history were removed.`);
      setDeleting(null);
      mutate();
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "The user could not be deleted.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function refreshOne(user: TrackedUserDTO) {
    const toastId = toast.loading(`Refreshing ${user.leetcodeUsername}…`);
    try {
      await mutateJson("/api/sync", "POST", { userIds: [user.id] });
      toast.success(`${user.name} refreshed.`, { id: toastId });
      mutate();
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "The refresh failed.",
        { id: toastId },
      );
    }
  }

  const rows = data?.rows ?? [];

  const filterSummary = useMemo(() => {
    const parts: string[] = [];
    if (filters.department && filters.department !== "all") parts.push(filters.department);
    if (filters.role && filters.role !== "all") parts.push(filters.role);
    if (filters.year && filters.year !== "all") parts.push(`Year ${filters.year}`);
    if (filters.section && filters.section !== "all") parts.push(`Sec ${filters.section}`);
    if (filters.status && filters.status !== "all") parts.push(filters.status);
    if (filters.search?.trim()) parts.push(`"${filters.search.trim()}"`);
    return parts.join(" · ");
  }, [filters]);

  /** Fetches all users (ignoring filters), filtered users, or the current page. */
  async function fetchUsersForExport(scope: UserExportScope): Promise<TrackedUserDTO[]> {
    if (scope === "page") return rows;
    const params =
      scope === "all"
        ? { pageSize: "all", sort, dir }
        : { ...filters, pageSize: "all", sort, dir };
    const all = await fetcher<Paginated<TrackedUserDTO>>(
      `/api/users${buildQuery(params)}`,
    );
    return all.rows;
  }

  async function quickExport(format: UserExportFormat, scope: UserExportScope = "all") {
    setExportBusy(true);
    const toastId = toast.loading(
      `Preparing ${scope === "all" ? "all users " : ""}${format.toUpperCase()} export…`,
    );
    try {
      const users = await fetchUsersForExport(scope);
      if (users.length === 0) {
        toast.error("There is nothing to export with the current selection.", { id: toastId });
        return;
      }
      const exportRows = mapUsersToExportRows(users, DEFAULT_USER_EXPORT_KEYS);
      const baseName = scope === "all" ? "control-unit-all-users" : "control-unit-users";
      const subtitle = [
        `${formatNumber(exportRows.length)} record${exportRows.length === 1 ? "" : "s"}`,
        scope === "filtered" && filterSummary ? filterSummary : null,
      ]
        .filter(Boolean)
        .join(" · ");

      if (format === "xlsx") await exportExcel(exportRows, baseName, "All Users");
      else if (format === "csv") exportCSV(exportRows, baseName);
      else if (format === "json") exportJSON(exportRows, baseName);
      else await exportPDF(exportRows, baseName, "Tracked Users", subtitle);

      toast.success(
        `Exported ${formatNumber(exportRows.length)} user${exportRows.length === 1 ? "" : "s"}.`,
        { id: toastId },
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "The export failed.", { id: toastId });
    } finally {
      setExportBusy(false);
    }
  }

  const hasActiveFilters = Boolean(filterSummary);

  return (
    <div className="animate-in-up">
      <PageHeader
        title="Users"
        description="Every student and staff member whose LeetCode profile is tracked."
        actions={
          <>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="sm" disabled={isLoading || exportBusy}>
                  {exportBusy ? <Loader2 className="animate-spin" /> : <Download />}
                  Export
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-60">
                <DropdownMenuLabel>Export all users</DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={() => void quickExport("xlsx", "all")}>
                  <FileSpreadsheet />
                  All users — Excel (.xlsx)
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => void quickExport("csv", "all")}>
                  <Table2 />
                  All users — CSV (.csv)
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => void quickExport("pdf", "all")}>
                  <FileText />
                  All users — PDF (.pdf)
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => void quickExport("json", "all")}>
                  <FileJson />
                  All users — JSON (.json)
                </DropdownMenuItem>
                {hasActiveFilters ? (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuLabel>Current filtered view</DropdownMenuLabel>
                    <DropdownMenuItem onSelect={() => void quickExport("xlsx", "filtered")}>
                      <FileSpreadsheet />
                      Filtered — Excel (.xlsx)
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => void quickExport("csv", "filtered")}>
                      <Table2 />
                      Filtered — CSV (.csv)
                    </DropdownMenuItem>
                  </>
                ) : null}
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={() => setExportOpen(true)}>
                  <SlidersHorizontal />
                  Custom export options…
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            {canWrite ? (
              <>
                <Button asChild variant="outline" size="sm">
                  <Link href="/import">
                    <Upload />
                    Import
                  </Link>
                </Button>
                <Button
                  size="sm"
                  onClick={() => {
                    setEditing(null);
                    setFormOpen(true);
                  }}
                >
                  <Plus />
                  Add user
                </Button>
              </>
            ) : null}
          </>
        }
      />

      <Card className="mb-4 p-3">
        <FilterBar
          value={filters}
          onChange={applyFilters}
          fields={[
            "search",
            "department",
            "role",
            "year",
            "section",
            "status",
            "minSolved",
            "maxSolved",
          ]}
        />
      </Card>

      <Card className="overflow-hidden">
        {error ? (
          <ErrorState message={error.message} onRetry={() => mutate()} />
        ) : isLoading && rows.length === 0 ? (
          <LoadingRows cols={7} />
        ) : rows.length === 0 ? (
          <EmptyState
            icon={Users}
            title="No users match these filters"
            description="Adjust or clear the filters, or import your spreadsheet to get started."
            action={
              canWrite ? (
                <Button asChild variant="navy" className="mt-1">
                  <Link href="/import">Import users</Link>
                </Button>
              ) : undefined
            }
          />
        ) : (
          <>
            <Table>
              <TableHeader>
                <TableRow>
                  <SortableHead
                    label="User"
                    field="name"
                    sort={sort}
                    dir={dir}
                    onSort={toggleSort}
                  />
                  <TableHead>LeetCode ID</TableHead>
                  <TableHead>Role</TableHead>
                  <SortableHead
                    label="Total"
                    field="totalSolved"
                    sort={sort}
                    dir={dir}
                    onSort={toggleSort}
                    align="right"
                  />
                  <SortableHead
                    label="Today"
                    field="todaySolved"
                    sort={sort}
                    dir={dir}
                    onSort={toggleSort}
                    align="right"
                  />
                  <TableHead className="text-right">Easy</TableHead>
                  <TableHead className="text-right">Medium</TableHead>
                  <TableHead className="text-right">Hard</TableHead>
                  <SortableHead
                    label="Streak"
                    field="currentStreak"
                    sort={sort}
                    dir={dir}
                    onSort={toggleSort}
                    align="right"
                  />
                  <TableHead>Status</TableHead>
                  <TableHead>Synced</TableHead>
                  <TableHead className="w-10" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((user) => (
                  <TableRow key={user.id}>
                    <TableCell className="min-w-[200px]">
                      <UserCell user={user} />
                    </TableCell>
                    <TableCell>
                      <LeetCodeLink username={user.leetcodeUsername} />
                    </TableCell>
                    <TableCell>
                      <RoleBadge role={user.role} />
                    </TableCell>
                    <TableCell className="tabular text-right font-semibold">
                      {formatNumber(user.totalSolved)}
                    </TableCell>
                    <TableCell className="text-right">
                      <TodayCell value={user.todaySolved} />
                    </TableCell>
                    <TableCell className="tabular text-right text-[var(--easy)]">
                      {formatNumber(user.easySolved)}
                    </TableCell>
                    <TableCell className="tabular text-right text-amber-600 dark:text-[var(--medium)]">
                      {formatNumber(user.mediumSolved)}
                    </TableCell>
                    <TableCell className="tabular text-right text-[var(--hard)]">
                      {formatNumber(user.hardSolved)}
                    </TableCell>
                    <TableCell className="text-right">
                      <StreakBadge days={user.currentStreak} />
                    </TableCell>
                    <TableCell>
                      <StatusBadge
                        status={user.status}
                        syncError={user.syncError}
                      />
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                      {timeAgo(user.lastSyncedAt)}
                    </TableCell>
                    <TableCell>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            aria-label={`Actions for ${user.name}`}
                          >
                            <MoreHorizontal />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem asChild>
                            <Link href={`/users/${user.id}`}>
                              <Eye />
                              View profile
                            </Link>
                          </DropdownMenuItem>
                          {canWrite ? (
                            <>
                              <DropdownMenuItem
                                onSelect={() => {
                                  setEditing(user);
                                  setFormOpen(true);
                                }}
                              >
                                <Pencil />
                                Edit
                              </DropdownMenuItem>
                              <DropdownMenuItem onSelect={() => refreshOne(user)}>
                                <RefreshCw />
                                Refresh from LeetCode
                              </DropdownMenuItem>
                              <DropdownMenuSeparator />
                              <DropdownMenuItem
                                variant="destructive"
                                onSelect={() => setDeleting(user)}
                              >
                                <Trash2 />
                                Delete
                              </DropdownMenuItem>
                            </>
                          ) : null}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>

            <Pagination
              page={data?.page ?? 1}
              pageSize={data?.pageSize ?? pageSize}
              total={data?.total ?? 0}
              pageCount={data?.pageCount ?? 1}
              onPageChange={setPage}
              onPageSizeChange={(size) => {
                setPageSize(size);
                setPage(1);
              }}
            />
          </>
        )}
      </Card>

      <UserFormDialog
        open={formOpen}
        onOpenChange={setFormOpen}
        user={editing}
        onSaved={() => mutate()}
      />

      <UsersExportDialog
        open={exportOpen}
        onOpenChange={setExportOpen}
        totalAll={hasActiveFilters ? null : (data?.total ?? 0)}
        totalFiltered={data?.total ?? 0}
        currentPageCount={rows.length}
        hasActiveFilters={hasActiveFilters}
        filterSummary={filterSummary}
        fetchUsers={fetchUsersForExport}
      />

      <Dialog
        open={Boolean(deleting)}
        onOpenChange={(open) => !open && setDeleting(null)}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Delete this user?</DialogTitle>
            <DialogDescription>
              <strong>{deleting?.name}</strong> ({deleting?.registerNo}) and
              their entire daily history will be permanently removed. This cannot
              be undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setDeleting(null)}
              disabled={busy}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={confirmDelete}
              disabled={busy}
            >
              <Trash2 />
              Delete permanently
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function SortableHead({
  label,
  field,
  sort,
  dir,
  onSort,
  align = "left",
}: {
  label: string;
  field: SortKey;
  sort: SortKey;
  dir: "asc" | "desc";
  onSort: (field: SortKey) => void;
  align?: "left" | "right";
}) {
  const active = sort === field;
  return (
    <TableHead className={align === "right" ? "text-right" : undefined}>
      <button
        onClick={() => onSort(field)}
        className={`inline-flex items-center gap-1 uppercase tracking-wide transition-colors hover:text-foreground ${
          active ? "text-foreground" : ""
        }`}
      >
        {label}
        {active ? (
          dir === "asc" ? (
            <ArrowUp className="size-3" />
          ) : (
            <ArrowDown className="size-3" />
          )
        ) : (
          <ChevronsUpDown className="size-3 opacity-40" />
        )}
      </button>
    </TableHead>
  );
}
