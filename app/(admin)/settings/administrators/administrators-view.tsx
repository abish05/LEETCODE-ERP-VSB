"use client";

import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Archive,
  ArrowRight,
  Building2,
  CheckCircle2,
  Download,
  History,
  KeyRound,
  Loader2,
  Pencil,
  Plus,
  Power,
  RefreshCw,
  Search,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  UserCog,
  UserPlus,
  Users,
  Wrench,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";

import { PageHeader } from "@/components/shared/page-header";
import { Pagination } from "@/components/shared/pagination";
import { EmptyState, ErrorState, LoadingRows } from "@/components/shared/states";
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
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox, Switch } from "@/components/ui/misc";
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { DEPARTMENTS } from "@/lib/constants";
import type { DepartmentCorrectionPlan } from "@/lib/department-correction";
import { mutateJson, useApi } from "@/lib/hooks";
import {
  ADMIN_ROLES,
  canArchiveAndClearAudit,
  canRunDepartmentCorrection,
  requiresDepartment,
  ROLE_META,
  type AdminRole,
} from "@/lib/roles";
import { buildQuery, formatDateTime, timeAgo } from "@/lib/utils";

interface AdminRow {
  id: string;
  name: string;
  email: string;
  role: AdminRole;
  department: string | null;
  isActive: boolean;
  entraOid: string | null;
  entraTenantId: string | null;
  createdAt: string;
  updatedAt: string;
  lastLoginAt: string | null;
  lastActive: string | null;
}

interface AuditLogRow {
  id: string;
  action: string;
  actorEmail: string | null;
  actorRole: AdminRole | null;
  targetEmail: string | null;
  metadata: Record<string, unknown> | null;
  ipAddress: string | null;
  createdAt: string;
}

interface AuditArchiveRow {
  id: string;
  archivedAt: string;
  clearedByEmail: string;
  clearedByRole: AdminRole;
  reason: string;
  recordCount: number;
  filterSummary: { beforeDate?: string | null; action?: string | null } | null;
  ipAddress: string | null;
}

interface CorrectionExecutionReport {
  executedAt: string;
  updatedCount: number;
  summary: DepartmentCorrectionPlan["summary"];
  changesByTransition: DepartmentCorrectionPlan["changesByTransition"];
  affectedByTargetDepartment: DepartmentCorrectionPlan["affectedByTargetDepartment"];
  unknownBranchSummary: DepartmentCorrectionPlan["unknownBranchSummary"];
}

const ARCHIVE_CONFIRMATION_PHRASE = "ARCHIVE AND CLEAR AUDIT LOGS";

const AUDIT_ACTION_LABELS: Record<
  string,
  {
    label: string;
    variant: "success" | "destructive" | "warning" | "navy" | "gold" | "muted";
  }
> = {
  LOGIN_SUCCESS: { label: "Login success", variant: "success" },
  LOGIN_DENIED_UNKNOWN: { label: "Denied: unknown user", variant: "destructive" },
  LOGIN_DENIED_INACTIVE: { label: "Denied: inactive", variant: "warning" },
  LOGIN_DENIED_WRONG_TENANT: { label: "Denied: wrong tenant", variant: "destructive" },
  LOGIN_DENIED_INVALID_CLAIMS: { label: "Denied: invalid claims", variant: "destructive" },
  LOGOUT: { label: "Logout", variant: "muted" },
  IDENTITY_BOUND: { label: "Entra OID bound", variant: "navy" },
  ADMIN_CREATED: { label: "Admin created", variant: "gold" },
  ADMIN_UPDATED: { label: "Admin updated", variant: "navy" },
  ADMIN_ROLE_CHANGED: { label: "Role changed", variant: "warning" },
  ADMIN_ACTIVATED: { label: "Account activated", variant: "success" },
  ADMIN_DEACTIVATED: { label: "Account deactivated", variant: "destructive" },
  ADMIN_DELETED: { label: "Admin deleted", variant: "destructive" },
  ACCESS_DENIED_RBAC: { label: "RBAC denied (403)", variant: "destructive" },
  SETTINGS_UPDATED: { label: "Settings updated", variant: "navy" },
  AUDIT_ARCHIVED_AND_CLEARED: { label: "Audit archived & cleared", variant: "warning" },
  DEPARTMENT_CORRECTION_EXECUTED: { label: "Dept correction run", variant: "gold" },
};

export function AdministratorsView({
  currentAdmin,
}: {
  currentAdmin: {
    id: string;
    name: string;
    email: string;
    role: AdminRole;
    department: string | null;
  };
}) {
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState("all");
  const [deptFilter, setDeptFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");

  const [createOpen, setCreateOpen] = useState(false);
  const [editing, setEditing] = useState<AdminRow | null>(null);
  const [deleting, setDeleting] = useState<AdminRow | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const query = useMemo(
    () =>
      buildQuery({
        q: search.trim(),
        role: roleFilter,
        department: deptFilter,
        status: statusFilter,
      }),
    [search, roleFilter, deptFilter, statusFilter],
  );

  const { data, error, isLoading, mutate } = useApi<{ admins: AdminRow[] }>(
    `/api/admins${query}`,
  );
  const { data: allData, mutate: mutateAll } = useApi<{ admins: AdminRow[] }>(
    "/api/admins",
  );
  const { data: metaData } = useApi<{ departments: string[] }>("/api/meta");

  const admins = data?.admins ?? [];
  const allAdmins = allData?.admins ?? admins;

  const departmentOptions = useMemo(() => {
    const set = new Set<string>(DEPARTMENTS);
    for (const d of metaData?.departments ?? []) set.add(d);
    for (const a of allAdmins) {
      if (a.department) set.add(a.department);
    }
    return [...set].sort();
  }, [metaData, allAdmins]);

  const stats = useMemo(() => {
    const total = allAdmins.length;
    const active = allAdmins.filter((a) => a.isActive).length;
    const superAdmins = allAdmins.filter(
      (a) => a.role === "SUPER_ADMIN" && a.isActive,
    ).length;
    const inactive = total - active;
    return { total, active, superAdmins, inactive };
  }, [allAdmins]);

  async function refreshBoth() {
    await Promise.all([mutate(), mutateAll()]);
  }

  async function toggleActive(target: AdminRow) {
    setBusyId(target.id);
    try {
      await mutateJson("/api/admins", "PATCH", {
        id: target.id,
        isActive: !target.isActive,
      });
      toast.success(
        target.isActive
          ? `${target.name} has been deactivated and their sessions were revoked.`
          : `${target.name} has been activated.`,
      );
      await refreshBoth();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Status update failed.");
    } finally {
      setBusyId(null);
    }
  }

  async function confirmDelete() {
    if (!deleting) return;
    setBusyId(deleting.id);
    try {
      await mutateJson("/api/admins", "DELETE", { id: deleting.id });
      toast.success(`${deleting.name} has been removed.`);
      setDeleting(null);
      await refreshBoth();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Delete failed.");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="animate-in-up space-y-6">
      <PageHeader
        title="Administrators & RBAC"
        description="Manage Microsoft Entra ID authorized administrators across 5 roles, enforce department-scoped access, archive/export audit history, and run verified department corrections."
        actions={
          <Button size="sm" onClick={() => setCreateOpen(true)}>
            <UserPlus className="size-4" />
            Add administrator
          </Button>
        }
      />

      {/* ── Summary KPIs ───────────────────────────────────────────── */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <SummaryCard
          label="Total Accounts"
          value={stats.total}
          icon={Users}
          tone="text-primary bg-primary/10"
        />
        <SummaryCard
          label="Active"
          value={stats.active}
          icon={CheckCircle2}
          tone="text-emerald-600 bg-emerald-500/12 dark:text-emerald-400"
        />
        <SummaryCard
          label="Active Super Admins"
          value={stats.superAdmins}
          icon={ShieldCheck}
          tone="text-indigo-600 bg-indigo-500/12 dark:text-indigo-400"
        />
        <SummaryCard
          label="Inactive"
          value={stats.inactive}
          icon={XCircle}
          tone="text-amber-600 bg-amber-500/12 dark:text-amber-400"
        />
      </div>

      <Tabs defaultValue="accounts" className="space-y-4">
        <TabsList className="flex-wrap">
          <TabsTrigger value="accounts" className="gap-1.5">
            <UserCog className="size-4" />
            Administrators
          </TabsTrigger>
          <TabsTrigger value="audit" className="gap-1.5">
            <History className="size-4" />
            Audit History
          </TabsTrigger>
          {canRunDepartmentCorrection(currentAdmin.role) ? (
            <TabsTrigger value="correction" className="gap-1.5">
              <Wrench className="size-4" />
              Department Correction
            </TabsTrigger>
          ) : null}
        </TabsList>

        {/* ── Administrators tab ────────────────────────────────────── */}
        <TabsContent value="accounts" className="space-y-4">
          <Card className="p-3">
            <div className="flex flex-wrap items-center gap-3">
              <div className="relative min-w-[220px] flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search by name, email, or department…"
                  className="pl-9"
                  aria-label="Search administrators"
                />
              </div>

              <Select value={roleFilter} onValueChange={setRoleFilter}>
                <SelectTrigger className="w-[10.5rem]" aria-label="Filter by role">
                  <SelectValue placeholder="All roles" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All roles</SelectItem>
                  {ADMIN_ROLES.map((r) => (
                    <SelectItem key={r} value={r}>
                      {ROLE_META[r].label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Select value={deptFilter} onValueChange={setDeptFilter}>
                <SelectTrigger className="w-[11rem]" aria-label="Filter by department">
                  <SelectValue placeholder="All departments" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All departments</SelectItem>
                  <SelectItem value="unassigned">Institution-wide</SelectItem>
                  {departmentOptions.map((d) => (
                    <SelectItem key={d} value={d}>
                      {d}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Select value={statusFilter} onValueChange={setStatusFilter}>
                <SelectTrigger className="w-[9.5rem]" aria-label="Filter by status">
                  <SelectValue placeholder="All statuses" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All statuses</SelectItem>
                  <SelectItem value="active">Active</SelectItem>
                  <SelectItem value="inactive">Inactive</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </Card>

          <Card className="overflow-hidden">
            {error ? (
              <ErrorState message={error.message} onRetry={() => refreshBoth()} />
            ) : isLoading && admins.length === 0 ? (
              <LoadingRows cols={8} rows={4} />
            ) : admins.length === 0 ? (
              <EmptyState
                icon={Shield}
                title="No administrators match"
                description="Try clearing your search or filters, or pre-authorize a new Microsoft Entra ID administrator."
              />
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Administrator</TableHead>
                    <TableHead>Role</TableHead>
                    <TableHead>Department</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Entra Tenant ID</TableHead>
                    <TableHead>Entra Object ID</TableHead>
                    <TableHead>Last Login</TableHead>
                    <TableHead>Last Active</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {admins.map((a) => {
                    const isSelf = a.id === currentAdmin.id;
                    const roleMeta = ROLE_META[a.role];
                    const isBusy = busyId === a.id;
                    return (
                      <TableRow
                        key={a.id}
                        className={!a.isActive ? "opacity-65" : undefined}
                      >
                        <TableCell>
                          <div className="flex flex-col">
                            <span className="flex items-center gap-2 font-medium">
                              {a.name}
                              {isSelf ? (
                                <Badge variant="navy" className="text-[10px]">
                                  You
                                </Badge>
                              ) : null}
                            </span>
                            <span className="text-xs text-muted-foreground">
                              {a.email}
                            </span>
                          </div>
                        </TableCell>
                        <TableCell>
                          <Badge variant={roleMeta.badgeVariant}>
                            {roleMeta.label}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-xs">
                          {a.department ? (
                            <Badge variant="outline">{a.department}</Badge>
                          ) : (
                            <span className="text-muted-foreground">
                              Institution-wide
                            </span>
                          )}
                        </TableCell>
                        <TableCell>
                          {a.isActive ? (
                            <Badge variant="success">Active</Badge>
                          ) : (
                            <Badge variant="destructive">Inactive</Badge>
                          )}
                        </TableCell>
                        <TableCell className="font-mono text-[11px] text-muted-foreground">
                          {a.entraTenantId ? (
                            <span title={a.entraTenantId}>
                              {a.entraTenantId.slice(0, 8)}…{a.entraTenantId.slice(-4)}
                            </span>
                          ) : (
                            "—"
                          )}
                        </TableCell>
                        <TableCell>
                          {a.entraOid ? (
                            <span
                              className="inline-flex items-center gap-1 font-mono text-[11px] text-emerald-700 dark:text-emerald-400"
                              title={a.entraOid}
                            >
                              <KeyRound className="size-3 shrink-0" />
                              {a.entraOid.slice(0, 8)}…{a.entraOid.slice(-4)}
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-xs text-amber-700 dark:text-amber-400">
                              <ShieldAlert className="size-3.5 shrink-0" />
                              Pending bind
                            </span>
                          )}
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                          {a.lastLoginAt ? (
                            <span title={formatDateTime(a.lastLoginAt)}>
                              {timeAgo(a.lastLoginAt)}
                            </span>
                          ) : (
                            "Never"
                          )}
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                          {a.lastActive ? (
                            <span title={formatDateTime(a.lastActive)}>
                              {timeAgo(a.lastActive)}
                            </span>
                          ) : (
                            "Never"
                          )}
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="flex items-center justify-end gap-1">
                            <Button
                              variant="ghost"
                              size="icon-sm"
                              onClick={() => setEditing(a)}
                              disabled={isBusy}
                              title={`Edit ${a.name}`}
                              aria-label={`Edit ${a.name}`}
                            >
                              <Pencil className="size-4" />
                            </Button>
                            {!isSelf ? (
                              <>
                                <Button
                                  variant="ghost"
                                  size="icon-sm"
                                  onClick={() => toggleActive(a)}
                                  disabled={isBusy}
                                  title={
                                    a.isActive
                                      ? "Deactivate account"
                                      : "Activate account"
                                  }
                                  aria-label={
                                    a.isActive
                                      ? `Deactivate ${a.name}`
                                      : `Activate ${a.name}`
                                  }
                                  className={
                                    a.isActive
                                      ? "text-amber-600 hover:text-amber-700"
                                      : "text-emerald-600 hover:text-emerald-700"
                                  }
                                >
                                  {isBusy ? (
                                    <Loader2 className="size-4 animate-spin" />
                                  ) : (
                                    <Power className="size-4" />
                                  )}
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="icon-sm"
                                  onClick={() => setDeleting(a)}
                                  disabled={isBusy}
                                  title={`Delete ${a.name}`}
                                  aria-label={`Delete ${a.name}`}
                                  className="text-destructive hover:text-destructive"
                                >
                                  <Trash2 className="size-4" />
                                </Button>
                              </>
                            ) : null}
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            )}
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-sm">Role permissions reference</CardTitle>
              <CardDescription>
                Roles and department scopes are enforced server-side against
                PostgreSQL on every API request and protected page.
              </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-3 md:grid-cols-2 lg:grid-cols-5">
              {ADMIN_ROLES.map((r) => (
                <div
                  key={r}
                  className="rounded-lg border border-border bg-secondary/30 p-3.5"
                >
                  <Badge variant={ROLE_META[r].badgeVariant}>
                    {ROLE_META[r].label}
                  </Badge>
                  <p className="mt-1.5 text-[11px] font-medium text-foreground/80">
                    {ROLE_META[r].scopeLabel}
                  </p>
                  <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
                    {ROLE_META[r].description}
                  </p>
                </div>
              ))}
            </CardContent>
          </Card>
        </TabsContent>

        {/* ── Audit History tab ─────────────────────────────────────── */}
        <TabsContent value="audit">
          <AuditHistoryPanel
            canArchiveClear={canArchiveAndClearAudit(currentAdmin.role)}
          />
        </TabsContent>

        {/* ── Department Correction tab ─────────────────────────────── */}
        {canRunDepartmentCorrection(currentAdmin.role) ? (
          <TabsContent value="correction">
            <DepartmentCorrectionPanel />
          </TabsContent>
        ) : null}
      </Tabs>

      <AdminFormDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        mode="create"
        isSelf={false}
        departments={departmentOptions}
        onSaved={refreshBoth}
      />

      <AdminFormDialog
        open={Boolean(editing)}
        onOpenChange={(open) => !open && setEditing(null)}
        mode="edit"
        admin={editing}
        isSelf={editing?.id === currentAdmin.id}
        departments={departmentOptions}
        onSaved={refreshBoth}
      />

      <Dialog
        open={Boolean(deleting)}
        onOpenChange={(open) => !open && setDeleting(null)}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Remove administrator?</DialogTitle>
            <DialogDescription>
              <strong>{deleting?.name}</strong> ({deleting?.email}) will lose
              access immediately and all active sessions will be deleted. Audit
              log entries referencing this account are retained.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleting(null)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={confirmDelete}
              disabled={busyId === deleting?.id}
            >
              {busyId === deleting?.id ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <Trash2 className="size-4" />
              )}
              Remove administrator
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function SummaryCard({
  label,
  value,
  icon: Icon,
  tone,
}: {
  label: string;
  value: number;
  icon: typeof Users;
  tone: string;
}) {
  return (
    <Card className="p-4">
      <div className="flex items-center justify-between gap-2">
        <div>
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
            {label}
          </p>
          <p className="tabular mt-1 text-2xl font-bold">{value}</p>
        </div>
        <span className={`grid size-10 place-items-center rounded-xl ${tone}`}>
          <Icon className="size-5" />
        </span>
      </div>
    </Card>
  );
}

function AdminFormDialog({
  open,
  onOpenChange,
  mode,
  admin,
  isSelf,
  departments,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mode: "create" | "edit";
  admin?: AdminRow | null;
  isSelf: boolean;
  departments: string[];
  onSaved: () => Promise<void>;
}) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<AdminRole>("STAFF");
  const [department, setDepartment] = useState("");
  const [isActive, setIsActive] = useState(true);
  const [entraTenantId, setEntraTenantId] = useState("");
  const [entraOid, setEntraOid] = useState("");
  const [saving, setSaving] = useState(false);

  const needsDept = requiresDepartment(role);

  useEffect(() => {
    if (!open) return;
    if (mode === "edit" && admin) {
      setName(admin.name);
      setEmail(admin.email);
      setRole(admin.role);
      setDepartment(admin.department ?? "");
      setIsActive(admin.isActive);
      setEntraTenantId(admin.entraTenantId ?? "");
      setEntraOid(admin.entraOid ?? "");
    } else {
      setName("");
      setEmail("");
      setRole("STAFF");
      setDepartment("");
      setIsActive(true);
      setEntraTenantId("");
      setEntraOid("");
    }
  }, [open, mode, admin]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (needsDept && !department.trim()) {
      toast.error(`Please select a department for the ${role} role.`);
      return;
    }

    setSaving(true);
    try {
      if (mode === "create") {
        await mutateJson("/api/admins", "POST", {
          name: name.trim(),
          email: email.trim().toLowerCase(),
          role,
          department: needsDept ? department.trim() : null,
          isActive,
          entraTenantId: entraTenantId.trim(),
          entraOid: entraOid.trim(),
        });
        toast.success(
          `Administrator "${name.trim()}" added as ${ROLE_META[role].label}.`,
        );
      } else if (admin) {
        await mutateJson("/api/admins", "PATCH", {
          id: admin.id,
          name: name.trim(),
          ...(isSelf
            ? {}
            : {
                role,
                isActive,
                department: needsDept ? department.trim() : null,
              }),
          entraTenantId: entraTenantId.trim(),
          entraOid: entraOid.trim(),
        });
        toast.success("Administrator updated.");
      }
      await onSaved();
      onOpenChange(false);
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Could not save administrator.",
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {mode === "create" ? "Add administrator" : "Edit administrator"}
          </DialogTitle>
          <DialogDescription>
            {mode === "create"
              ? "Pre-authorize a Microsoft 365 account. New accounts default to least-privilege department-scoped Staff."
              : "Update display name, role, assigned department, status, or Microsoft Entra ID binding."}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={submit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="adm-name">Full name</Label>
            <Input
              id="adm-name"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Dr. Jane Doe"
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="adm-email">Microsoft 365 Email</Label>
            <Input
              id="adm-email"
              type="email"
              required
              disabled={mode === "edit"}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="user@vsbcetc.org"
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="adm-role">Assigned Role</Label>
              <Select
                value={role}
                onValueChange={(v) => {
                  const nextRole = v as AdminRole;
                  setRole(nextRole);
                  if (!requiresDepartment(nextRole)) {
                    setDepartment("");
                  }
                }}
                disabled={isSelf}
              >
                <SelectTrigger id="adm-role">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {ADMIN_ROLES.map((r) => (
                    <SelectItem key={r} value={r}>
                      {ROLE_META[r].label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label htmlFor="adm-dept">
                Department {needsDept ? "*" : "(Institution-wide)"}
              </Label>
              <Select
                value={department || "none"}
                onValueChange={(v) => setDepartment(v === "none" ? "" : v)}
                disabled={isSelf || !needsDept}
              >
                <SelectTrigger id="adm-dept">
                  <SelectValue
                    placeholder={
                      needsDept ? "Select department" : "All departments"
                    }
                  />
                </SelectTrigger>
                <SelectContent>
                  {!needsDept ? (
                    <SelectItem value="none">Institution-wide</SelectItem>
                  ) : null}
                  {departments.map((d) => (
                    <SelectItem key={d} value={d}>
                      {d}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <p className="text-xs text-muted-foreground">
            {isSelf
              ? "You cannot change your own role or department."
              : ROLE_META[role].description}
          </p>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="adm-tid">Entra Tenant ID (GUID)</Label>
              <Input
                id="adm-tid"
                value={entraTenantId}
                onChange={(e) => setEntraTenantId(e.target.value)}
                placeholder="Optional if single-tenant"
                className="font-mono text-xs"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="adm-oid">Entra Object ID (GUID)</Label>
              <Input
                id="adm-oid"
                value={entraOid}
                onChange={(e) => setEntraOid(e.target.value)}
                placeholder="Binds on first login if blank"
                className="font-mono text-xs"
              />
            </div>
          </div>

          {!isSelf ? (
            <div className="flex items-center justify-between rounded-lg border border-border px-3.5 py-2.5">
              <div>
                <p className="text-sm font-medium">Account active</p>
                <p className="text-xs text-muted-foreground">
                  Inactive accounts cannot sign in and active sessions are revoked.
                </p>
              </div>
              <Switch checked={isActive} onCheckedChange={setIsActive} />
            </div>
          ) : null}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <Plus className="size-4" />
              )}
              {mode === "create" ? "Add administrator" : "Save changes"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/* ─── Audit History & Durable Archive Management ─────────────────────────── */

function AuditHistoryPanel({ canArchiveClear }: { canArchiveClear: boolean }) {
  const [page, setPage] = useState(1);
  const [action, setAction] = useState("all");
  const [q, setQ] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");

  const [archiveOpen, setArchiveOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [beforeDate, setBeforeDate] = useState("");
  const [archiving, setArchiving] = useState(false);

  const query = useMemo(
    () =>
      buildQuery({
        page,
        pageSize: 20,
        action,
        q: q.trim(),
        from,
        to,
      }),
    [page, action, q, from, to],
  );

  const csvUrl = useMemo(
    () =>
      `/api/audit-logs${buildQuery({
        format: "csv",
        action,
        q: q.trim(),
        from,
        to,
      })}`,
    [action, q, from, to],
  );

  const { data, error, isLoading, mutate } = useApi<{
    rows: AuditLogRow[];
    total: number;
    totalAll: number;
    archiveCount: number;
    page: number;
    pageSize: number;
    pageCount: number;
  }>(`/api/audit-logs${query}`);

  const {
    data: archiveData,
    mutate: mutateArchives,
  } = useApi<{ archives: AuditArchiveRow[] }>(
    canArchiveClear ? "/api/audit-logs/archives" : null,
  );

  const rows = data?.rows ?? [];
  const archives = archiveData?.archives ?? [];

  async function handleArchiveClear(e: React.FormEvent) {
    e.preventDefault();
    setArchiving(true);
    try {
      const res = await mutateJson<{
        archived: number;
        archiveId: string;
      }>("/api/audit-logs/archive-clear", "POST", {
        confirmation: confirmation.trim(),
        reason: reason.trim(),
        ...(beforeDate ? { beforeDate } : {}),
        ...(action !== "all" ? { action } : {}),
      });
      toast.success(
        `Archived & cleared ${res.archived} audit record(s). Archive ID: ${res.archiveId.slice(0, 8)}…`,
      );
      setArchiveOpen(false);
      setReason("");
      setConfirmation("");
      setBeforeDate("");
      setPage(1);
      await Promise.all([mutate(), mutateArchives()]);
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Archive & clear operation failed.",
      );
    } finally {
      setArchiving(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <SummaryCard
          label="Total Audit Records"
          value={data?.totalAll ?? 0}
          icon={History}
          tone="text-primary bg-primary/10"
        />
        <SummaryCard
          label="Matching Filter"
          value={data?.total ?? 0}
          icon={Search}
          tone="text-indigo-600 bg-indigo-500/12 dark:text-indigo-400"
        />
        <SummaryCard
          label="Durable Archives"
          value={data?.archiveCount ?? 0}
          icon={Archive}
          tone="text-emerald-600 bg-emerald-500/12 dark:text-emerald-400"
        />
      </div>

      <Card className="p-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative min-w-[200px] flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setPage(1);
              }}
              placeholder="Search actor or target email…"
              className="pl-9"
              aria-label="Search audit logs"
            />
          </div>

          <Select
            value={action}
            onValueChange={(v) => {
              setAction(v);
              setPage(1);
            }}
          >
            <SelectTrigger className="w-[13.5rem]" aria-label="Filter by action">
              <SelectValue placeholder="All events" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All events</SelectItem>
              {Object.entries(AUDIT_ACTION_LABELS).map(([key, meta]) => (
                <SelectItem key={key} value={key}>
                  {meta.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Input
            type="date"
            value={from}
            onChange={(e) => {
              setFrom(e.target.value);
              setPage(1);
            }}
            aria-label="From date"
            className="w-[9.5rem]"
          />
          <Input
            type="date"
            value={to}
            onChange={(e) => {
              setTo(e.target.value);
              setPage(1);
            }}
            aria-label="To date"
            className="w-[9.5rem]"
          />

          <Button asChild variant="outline" size="sm">
            <a href={csvUrl} download>
              <Download className="size-4" />
              Export CSV
            </a>
          </Button>

          {canArchiveClear ? (
            <Button
              variant="destructive"
              size="sm"
              onClick={() => setArchiveOpen(true)}
              disabled={(data?.totalAll ?? 0) === 0}
            >
              <Archive className="size-4" />
              Archive &amp; Clear
            </Button>
          ) : null}
        </div>
      </Card>

      <Card className="overflow-hidden">
        {error ? (
          <ErrorState message={error.message} onRetry={() => mutate()} />
        ) : isLoading && rows.length === 0 ? (
          <LoadingRows cols={6} rows={6} />
        ) : rows.length === 0 ? (
          <EmptyState
            icon={History}
            title="No audit events match"
            description="Authentication attempts, role updates, department corrections, and access denials will appear here."
          />
        ) : (
          <>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Time</TableHead>
                  <TableHead>Event</TableHead>
                  <TableHead>Actor</TableHead>
                  <TableHead>Target</TableHead>
                  <TableHead>Details</TableHead>
                  <TableHead>IP</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((row) => {
                  const meta = AUDIT_ACTION_LABELS[row.action] ?? {
                    label: row.action,
                    variant: "muted" as const,
                  };
                  return (
                    <TableRow key={row.id}>
                      <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                        {formatDateTime(row.createdAt)}
                      </TableCell>
                      <TableCell>
                        <Badge variant={meta.variant}>{meta.label}</Badge>
                      </TableCell>
                      <TableCell className="text-xs">
                        {row.actorEmail ? (
                          <div>
                            <p className="font-medium">{row.actorEmail}</p>
                            {row.actorRole ? (
                              <p className="text-[10px] text-muted-foreground">
                                {ROLE_META[row.actorRole]?.label ?? row.actorRole}
                              </p>
                            ) : null}
                          </div>
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {row.targetEmail ?? "—"}
                      </TableCell>
                      <TableCell className="max-w-[260px] truncate font-mono text-[11px] text-muted-foreground">
                        {row.metadata ? JSON.stringify(row.metadata) : "—"}
                      </TableCell>
                      <TableCell className="whitespace-nowrap font-mono text-[11px] text-muted-foreground">
                        {row.ipAddress ?? "—"}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>

            <Pagination
              page={data?.page ?? 1}
              pageSize={data?.pageSize ?? 20}
              total={data?.total ?? 0}
              pageCount={data?.pageCount ?? 1}
              onPageChange={setPage}
              onPageSizeChange={() => setPage(1)}
            />
          </>
        )}
      </Card>

      {/* ── Durable archives list ──────────────────────────────────── */}
      {canArchiveClear ? (
        <Card className="overflow-hidden">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-sm">
              <Archive className="size-4" />
              Durable Audit Archives
            </CardTitle>
            <CardDescription>
              Every archive-and-clear operation permanently backs up the removed
              records here along with who performed it and why. Archives cannot be
              deleted from the UI.
            </CardDescription>
          </CardHeader>
          {archives.length === 0 ? (
            <CardContent className="pb-6 text-sm text-muted-foreground">
              No audit archives have been created yet.
            </CardContent>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Archived At</TableHead>
                  <TableHead>Cleared By</TableHead>
                  <TableHead className="text-right">Records</TableHead>
                  <TableHead>Reason</TableHead>
                  <TableHead className="text-right">Backup</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {archives.map((arch) => (
                  <TableRow key={arch.id}>
                    <TableCell className="whitespace-nowrap text-xs">
                      {formatDateTime(arch.archivedAt)}
                    </TableCell>
                    <TableCell className="text-xs">
                      <p className="font-medium">{arch.clearedByEmail}</p>
                      <p className="text-[10px] text-muted-foreground">
                        {ROLE_META[arch.clearedByRole]?.label ?? arch.clearedByRole}
                      </p>
                    </TableCell>
                    <TableCell className="tabular text-right text-xs font-semibold">
                      {arch.recordCount}
                    </TableCell>
                    <TableCell className="max-w-[300px] truncate text-xs text-muted-foreground">
                      {arch.reason}
                    </TableCell>
                    <TableCell className="text-right">
                      <Button asChild variant="outline" size="sm">
                        <a
                          href={`/api/audit-logs/archives?id=${encodeURIComponent(arch.id)}&download=true`}
                          download
                        >
                          <Download className="size-3.5" />
                          JSON
                        </a>
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </Card>
      ) : null}

      {/* ── Archive & Clear confirmation dialog ────────────────────── */}
      <Dialog open={archiveOpen} onOpenChange={setArchiveOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-destructive">
              <AlertTriangle className="size-5" />
              Archive and clear audit logs
            </DialogTitle>
            <DialogDescription>
              Matching audit records will be permanently backed up to{" "}
              <code className="rounded bg-secondary px-1 font-mono text-xs">
                audit_archives
              </code>{" "}
              before being removed from the active log table. A permanent{" "}
              <code className="rounded bg-secondary px-1 font-mono text-xs">
                AUDIT_ARCHIVED_AND_CLEARED
              </code>{" "}
              entry will be recorded.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleArchiveClear} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="arch-before">
                Clear records on or before (optional — leave blank for all)
              </Label>
              <Input
                id="arch-before"
                type="date"
                value={beforeDate}
                onChange={(e) => setBeforeDate(e.target.value)}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="arch-reason">Reason for clearing *</Label>
              <Input
                id="arch-reason"
                required
                minLength={5}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="e.g., Q4 quarterly log rotation after backup verification"
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="arch-confirm">
                Type <code className="font-mono text-xs font-bold">{ARCHIVE_CONFIRMATION_PHRASE}</code> to confirm *
              </Label>
              <Input
                id="arch-confirm"
                required
                value={confirmation}
                onChange={(e) => setConfirmation(e.target.value)}
                placeholder={ARCHIVE_CONFIRMATION_PHRASE}
                className="font-mono text-xs"
              />
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setArchiveOpen(false)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                variant="destructive"
                disabled={
                  archiving ||
                  confirmation.trim() !== ARCHIVE_CONFIRMATION_PHRASE ||
                  reason.trim().length < 5
                }
              >
                {archiving ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <Archive className="size-4" />
                )}
                Archive &amp; clear
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/* ─── Department Data Correction Utility (SUPER_ADMIN only) ─────────────── */

function DepartmentCorrectionPanel() {
  const { data, error, isLoading, mutate } = useApi<DepartmentCorrectionPlan>(
    "/api/departments/correction",
  );
  const [approved, setApproved] = useState(false);
  const [executing, setExecuting] = useState(false);
  const [report, setReport] = useState<CorrectionExecutionReport | null>(null);

  async function executeCorrection() {
    if (!approved) return;
    setExecuting(true);
    try {
      const result = await mutateJson<CorrectionExecutionReport>(
        "/api/departments/correction",
        "POST",
        { approved: true },
      );
      setReport(result);
      setApproved(false);
      await mutate();
      toast.success(
        `Department correction complete: ${result.updatedCount} record(s) updated.`,
      );
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Department correction failed.",
      );
    } finally {
      setExecuting(false);
    }
  }

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="flex-row flex-wrap items-start justify-between gap-3">
          <div>
            <CardTitle className="flex items-center gap-2 text-base">
              <Building2 className="size-4" />
              Verified branch-code mappings
            </CardTitle>
            <CardDescription>
              Extracts chars 7–9 from 12-digit register numbers (format:{" "}
              <code className="font-mono text-xs">7237 + YY + BBB + SSS</code>).
              Unverified branch codes and malformed register numbers are{" "}
              <strong>never modified</strong>.
            </CardDescription>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => mutate()}
            disabled={isLoading}
          >
            <RefreshCw className={isLoading ? "size-4 animate-spin" : "size-4"} />
            Refresh preview
          </Button>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-2">
          {Object.entries(data?.mappings ?? { "104": "CSE", "205": "IT" }).map(
            ([code, dept]) => (
              <Badge key={code} variant="navy" className="px-3 py-1 font-mono text-xs">
                {code} <ArrowRight className="mx-1 size-3" /> {dept}
              </Badge>
            ),
          )}
        </CardContent>
      </Card>

      {report ? (
        <Card className="border-emerald-500/40 bg-emerald-500/5">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-sm text-emerald-700 dark:text-emerald-300">
              <CheckCircle2 className="size-4" />
              Correction Report — {formatDateTime(report.executedAt)}
            </CardTitle>
            <CardDescription>
              Updated <strong>{report.updatedCount}</strong> user record(s) inside a
              single transaction. All LeetCode stats, snapshots, and notifications
              were preserved, and an audit event was recorded.
            </CardDescription>
          </CardHeader>
        </Card>
      ) : null}

      {error ? (
        <Card>
          <ErrorState message={error.message} onRetry={() => mutate()} />
        </Card>
      ) : isLoading || !data ? (
        <Card>
          <LoadingRows cols={4} rows={4} />
        </Card>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
            <SummaryCard
              label="Total Users"
              value={data.summary.totalUsers}
              icon={Users}
              tone="text-primary bg-primary/10"
            />
            <SummaryCard
              label="To Update"
              value={data.summary.toUpdate}
              icon={Wrench}
              tone="text-amber-600 bg-amber-500/12 dark:text-amber-400"
            />
            <SummaryCard
              label="Already Correct"
              value={data.summary.alreadyCorrect}
              icon={CheckCircle2}
              tone="text-emerald-600 bg-emerald-500/12 dark:text-emerald-400"
            />
            <SummaryCard
              label="Unknown Code"
              value={data.summary.unknownBranchCount}
              icon={ShieldAlert}
              tone="text-indigo-600 bg-indigo-500/12 dark:text-indigo-400"
            />
            <SummaryCard
              label="Malformed"
              value={data.summary.malformedCount}
              icon={AlertTriangle}
              tone="text-destructive bg-destructive/12"
            />
          </div>

          {/* ── Approval & Execute bar ─────────────────────────────── */}
          <Card className="border-amber-500/35 bg-amber-500/5 p-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <label className="flex cursor-pointer items-start gap-2.5 text-sm">
                <Checkbox
                  checked={approved}
                  onCheckedChange={(v) => setApproved(Boolean(v))}
                  disabled={data.summary.toUpdate === 0 || executing}
                />
                <span>
                  I have reviewed the preview and approve updating{" "}
                  <strong>{data.summary.toUpdate}</strong> record(s) inside a
                  database transaction.
                </span>
              </label>
              <Button
                variant="navy"
                onClick={executeCorrection}
                disabled={!approved || executing || data.summary.toUpdate === 0}
              >
                {executing ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <CheckCircle2 className="size-4" />
                )}
                Execute correction
              </Button>
            </div>
          </Card>

          <div className="grid gap-4 lg:grid-cols-2">
            {/* Affected transitions */}
            <Card className="overflow-hidden">
              <CardHeader>
                <CardTitle className="text-sm">Changes by Transition</CardTitle>
                <CardDescription>
                  Counts grouped by current department → proposed department.
                </CardDescription>
              </CardHeader>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Old Department</TableHead>
                    <TableHead>Proposed Department</TableHead>
                    <TableHead className="text-right">Count</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.changesByTransition.length === 0 ? (
                    <TableRow>
                      <TableCell
                        colSpan={3}
                        className="py-6 text-center text-sm text-muted-foreground"
                      >
                        No mapped department corrections needed.
                      </TableCell>
                    </TableRow>
                  ) : (
                    data.changesByTransition.map((row) => (
                      <TableRow key={`${row.oldDepartment}->${row.newDepartment}`}>
                        <TableCell>
                          <Badge variant="muted">{row.oldDepartment}</Badge>
                        </TableCell>
                        <TableCell>
                          <Badge variant="success">{row.newDepartment}</Badge>
                        </TableCell>
                        <TableCell className="tabular text-right font-semibold">
                          {row.count}
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </Card>

            {/* Unknown branch codes */}
            <Card className="overflow-hidden">
              <CardHeader>
                <CardTitle className="text-sm">
                  Unverified Branch Codes (Untouched)
                </CardTitle>
                <CardDescription>
                  These codes have no verified mapping and will remain unchanged.
                </CardDescription>
              </CardHeader>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Branch Code</TableHead>
                    <TableHead className="text-right">Records</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.unknownBranchSummary.length === 0 ? (
                    <TableRow>
                      <TableCell
                        colSpan={2}
                        className="py-6 text-center text-sm text-muted-foreground"
                      >
                        No unverified branch codes found.
                      </TableCell>
                    </TableRow>
                  ) : (
                    data.unknownBranchSummary.map((row) => (
                      <TableRow key={row.branchCode}>
                        <TableCell className="font-mono text-xs font-medium">
                          {row.branchCode}
                        </TableCell>
                        <TableCell className="tabular text-right font-semibold">
                          {row.count}
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </Card>
          </div>

          {/* Detailed Preview table */}
          <Card className="overflow-hidden">
            <CardHeader>
              <CardTitle className="text-sm">
                Proposed Changes Preview ({data.changes.length})
              </CardTitle>
              <CardDescription>
                Showing first 100 proposed changes.
              </CardDescription>
            </CardHeader>
            <div className="max-h-72 overflow-y-auto scrollbar-thin">
              <Table>
                <TableHeader className="sticky top-0 bg-card z-10">
                  <TableRow>
                    <TableHead>Register No</TableHead>
                    <TableHead>Name</TableHead>
                    <TableHead>Code</TableHead>
                    <TableHead>Old</TableHead>
                    <TableHead>Proposed</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.changes.slice(0, 100).map((c) => (
                    <TableRow key={c.id}>
                      <TableCell className="font-mono text-xs">
                        {c.registerNo}
                      </TableCell>
                      <TableCell className="text-xs font-medium">{c.name}</TableCell>
                      <TableCell className="font-mono text-xs">
                        {c.branchCode}
                      </TableCell>
                      <TableCell>
                        <Badge variant="muted">{c.oldDepartment}</Badge>
                      </TableCell>
                      <TableCell>
                        <Badge variant="success">{c.newDepartment}</Badge>
                      </TableCell>
                    </TableRow>
                  ))}
                  {data.changes.length === 0 ? (
                    <TableRow>
                      <TableCell
                        colSpan={5}
                        className="py-6 text-center text-sm text-muted-foreground"
                      >
                        All verified register numbers already have the correct
                        department.
                      </TableCell>
                    </TableRow>
                  ) : null}
                </TableBody>
              </Table>
            </div>
          </Card>

          {/* Malformed Register Numbers */}
          <Card className="overflow-hidden">
            <CardHeader>
              <CardTitle className="text-sm">
                Malformed / Non-Standard Register Numbers ({data.malformed.length})
              </CardTitle>
              <CardDescription>
                Left untouched. Showing first 50 records.
              </CardDescription>
            </CardHeader>
            <div className="max-h-64 overflow-y-auto scrollbar-thin">
              <Table>
                <TableHeader className="sticky top-0 bg-card z-10">
                  <TableRow>
                    <TableHead>Register No</TableHead>
                    <TableHead>Name</TableHead>
                    <TableHead>Current Dept</TableHead>
                    <TableHead>Reason</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.malformed.slice(0, 50).map((m) => (
                    <TableRow key={m.id}>
                      <TableCell className="font-mono text-xs">
                        {m.registerNo}
                      </TableCell>
                      <TableCell className="text-xs">{m.name}</TableCell>
                      <TableCell className="text-xs">{m.currentDepartment}</TableCell>
                      <TableCell>
                        <Badge variant="warning">
                          {m.reason === "unexpected_college_code"
                            ? "Unexpected college code"
                            : "Invalid format"}
                        </Badge>
                      </TableCell>
                    </TableRow>
                  ))}
                  {data.malformed.length === 0 ? (
                    <TableRow>
                      <TableCell
                        colSpan={4}
                        className="py-6 text-center text-sm text-muted-foreground"
                      >
                        No malformed register numbers found.
                      </TableCell>
                    </TableRow>
                  ) : null}
                </TableBody>
              </Table>
            </div>
          </Card>
        </>
      )}
    </div>
  );
}
