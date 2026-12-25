"use client";

import { useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  History,
  KeyRound,
  Loader2,
  Pencil,
  Plus,
  Power,
  Search,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  UserCog,
  UserPlus,
  Users,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";

import { PageHeader } from "@/components/shared/page-header";
import { Pagination } from "@/components/shared/pagination";
import { EmptyState, ErrorState, LoadingRows } from "@/components/shared/states";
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
import { Switch } from "@/components/ui/misc";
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
import { mutateJson, useApi } from "@/lib/hooks";
import { ADMIN_ROLES, ROLE_META, type AdminRole } from "@/lib/roles";
import { buildQuery, formatDate, formatDateTime, timeAgo } from "@/lib/utils";

interface AdminRow {
  id: string;
  name: string;
  email: string;
  role: AdminRole;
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

const AUDIT_ACTION_LABELS: Record<
  string,
  { label: string; variant: "success" | "destructive" | "warning" | "navy" | "gold" | "muted" }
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
};

export function AdministratorsView({
  currentAdmin,
}: {
  currentAdmin: { id: string; name: string; email: string; role: AdminRole };
}) {
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState("all");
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
        status: statusFilter,
      }),
    [search, roleFilter, statusFilter],
  );

  const { data, error, isLoading, mutate } = useApi<{ admins: AdminRow[] }>(
    `/api/admins${query}`,
  );
  const { data: allData, mutate: mutateAll } = useApi<{ admins: AdminRow[] }>(
    "/api/admins",
  );

  const admins = data?.admins ?? [];
  const allAdmins = allData?.admins ?? admins;

  const stats = useMemo(() => {
    const total = allAdmins.length;
    const active = allAdmins.filter((a) => a.isActive).length;
    const superAdmins = allAdmins.filter((a) => a.role === "SUPER_ADMIN" && a.isActive).length;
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
        description="Manage Microsoft Entra ID authorized administrators, assign roles, control account status, and review security audit logs."
        actions={
          <Button size="sm" onClick={() => setCreateOpen(true)}>
            <UserPlus className="size-4" />
            Add administrator
          </Button>
        }
      />

      {/* ── Summary KPIs ───────────────────────────────────────────── */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <SummaryCard label="Total Accounts" value={stats.total} icon={Users} tone="text-primary bg-primary/10" />
        <SummaryCard label="Active" value={stats.active} icon={CheckCircle2} tone="text-emerald-600 bg-emerald-500/12 dark:text-emerald-400" />
        <SummaryCard label="Active Super Admins" value={stats.superAdmins} icon={ShieldCheck} tone="text-indigo-600 bg-indigo-500/12 dark:text-indigo-400" />
        <SummaryCard label="Inactive" value={stats.inactive} icon={XCircle} tone="text-amber-600 bg-amber-500/12 dark:text-amber-400" />
      </div>

      <Tabs defaultValue="accounts" className="space-y-4">
        <TabsList>
          <TabsTrigger value="accounts" className="gap-1.5">
            <UserCog className="size-4" />
            Administrators
          </TabsTrigger>
          <TabsTrigger value="audit" className="gap-1.5">
            <History className="size-4" />
            Audit History
          </TabsTrigger>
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
                  placeholder="Search by name or email…"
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
              <LoadingRows cols={6} rows={4} />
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
                    <TableHead>Status</TableHead>
                    <TableHead>Entra Identity</TableHead>
                    <TableHead>Last Login</TableHead>
                    <TableHead>Created</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {admins.map((a) => {
                    const isSelf = a.id === currentAdmin.id;
                    const roleMeta = ROLE_META[a.role];
                    const isBusy = busyId === a.id;
                    return (
                      <TableRow key={a.id} className={!a.isActive ? "opacity-65" : undefined}>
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
                            <span className="text-xs text-muted-foreground">{a.email}</span>
                          </div>
                        </TableCell>
                        <TableCell>
                          <Badge variant={roleMeta.badgeVariant}>{roleMeta.label}</Badge>
                        </TableCell>
                        <TableCell>
                          {a.isActive ? (
                            <Badge variant="success">Active</Badge>
                          ) : (
                            <Badge variant="destructive">Inactive</Badge>
                          )}
                        </TableCell>
                        <TableCell>
                          {a.entraOid ? (
                            <span className="inline-flex items-center gap-1.5 text-xs text-emerald-700 dark:text-emerald-400">
                              <KeyRound className="size-3.5" />
                              <span title={`TID: ${a.entraTenantId}\nOID: ${a.entraOid}`}>
                                Bound ({a.entraOid.slice(0, 8)}…)
                              </span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1.5 text-xs text-amber-700 dark:text-amber-400">
                              <ShieldAlert className="size-3.5" />
                              Pending first login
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
                          {formatDate(a.createdAt)}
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
                                  title={a.isActive ? "Deactivate account" : "Activate account"}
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
                Roles are always enforced server-side against PostgreSQL on every API request.
              </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-3 md:grid-cols-3">
              {ADMIN_ROLES.map((r) => (
                <div key={r} className="rounded-lg border border-border bg-secondary/30 p-3.5">
                  <Badge variant={ROLE_META[r].badgeVariant}>{ROLE_META[r].label}</Badge>
                  <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
                    {ROLE_META[r].description}
                  </p>
                </div>
              ))}
            </CardContent>
          </Card>
        </TabsContent>

        {/* ── Audit History tab ─────────────────────────────────────── */}
        <TabsContent value="audit">
          <AuditHistoryPanel />
        </TabsContent>
      </Tabs>

      <AdminFormDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        mode="create"
        isSelf={false}
        onSaved={refreshBoth}
      />

      <AdminFormDialog
        open={Boolean(editing)}
        onOpenChange={(open) => !open && setEditing(null)}
        mode="edit"
        admin={editing}
        isSelf={editing?.id === currentAdmin.id}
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
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mode: "create" | "edit";
  admin?: AdminRow | null;
  isSelf: boolean;
  onSaved: () => Promise<void>;
}) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<AdminRole>("VIEWER_ADMIN");
  const [isActive, setIsActive] = useState(true);
  const [entraTenantId, setEntraTenantId] = useState("");
  const [entraOid, setEntraOid] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (mode === "edit" && admin) {
      setName(admin.name);
      setEmail(admin.email);
      setRole(admin.role);
      setIsActive(admin.isActive);
      setEntraTenantId(admin.entraTenantId ?? "");
      setEntraOid(admin.entraOid ?? "");
    } else {
      setName("");
      setEmail("");
      setRole("VIEWER_ADMIN");
      setIsActive(true);
      setEntraTenantId("");
      setEntraOid("");
    }
  }, [open, mode, admin]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      if (mode === "create") {
        await mutateJson("/api/admins", "POST", {
          name: name.trim(),
          email: email.trim().toLowerCase(),
          role,
          isActive,
          entraTenantId: entraTenantId.trim(),
          entraOid: entraOid.trim(),
        });
        toast.success(`Administrator "${name.trim()}" added as ${ROLE_META[role].label}.`);
      } else if (admin) {
        await mutateJson("/api/admins", "PATCH", {
          id: admin.id,
          name: name.trim(),
          ...(isSelf ? {} : { role, isActive }),
          entraTenantId: entraTenantId.trim(),
          entraOid: entraOid.trim(),
        });
        toast.success("Administrator updated.");
      }
      await onSaved();
      onOpenChange(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save administrator.");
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
              ? "Pre-authorize a Microsoft 365 account. New accounts default to least-privilege Viewer Admin."
              : "Update display name, assigned role, active status, or Microsoft Entra ID binding."}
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
              placeholder="user@organization.edu"
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="adm-role">Assigned Role</Label>
            <Select
              value={role}
              onValueChange={(v) => setRole(v as AdminRole)}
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
            {isSelf ? (
              <p className="text-xs text-muted-foreground">
                You cannot change your own role.
              </p>
            ) : (
              <p className="text-xs text-muted-foreground">
                {ROLE_META[role].description}
              </p>
            )}
          </div>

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
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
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

function AuditHistoryPanel() {
  const [page, setPage] = useState(1);
  const [action, setAction] = useState("all");
  const [q, setQ] = useState("");

  const query = useMemo(
    () =>
      buildQuery({
        page,
        pageSize: 20,
        action,
        q: q.trim(),
      }),
    [page, action, q],
  );

  const { data, error, isLoading, mutate } = useApi<{
    rows: AuditLogRow[];
    total: number;
    page: number;
    pageSize: number;
    pageCount: number;
  }>(`/api/audit-logs${query}`);

  const rows = data?.rows ?? [];

  return (
    <div className="space-y-4">
      <Card className="p-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative min-w-[220px] flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setPage(1);
              }}
              placeholder="Filter by actor or target email…"
              className="pl-9"
            />
          </div>
          <Select
            value={action}
            onValueChange={(v) => {
              setAction(v);
              setPage(1);
            }}
          >
            <SelectTrigger className="w-[14rem]">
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
        </div>
      </Card>

      <Card className="overflow-hidden">
        {error ? (
          <ErrorState message={error.message} onRetry={() => mutate()} />
        ) : isLoading && rows.length === 0 ? (
          <LoadingRows cols={5} rows={6} />
        ) : rows.length === 0 ? (
          <EmptyState
            icon={History}
            title="No audit events yet"
            description="Authentication attempts, role updates, and access denials will appear here."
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
                                {ROLE_META[row.actorRole].label}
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
    </div>
  );
}
