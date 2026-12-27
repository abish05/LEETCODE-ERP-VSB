"use client";

import { useMemo, useState } from "react";
import {
  AlertTriangle,
  History,
  KeyRound,
  Loader2,
  Lock,
  Search,
  ShieldCheck,
  ShieldOff,
} from "lucide-react";
import { toast } from "sonner";

import { PageHeader } from "@/components/shared/page-header";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { mutateJson, useApi } from "@/lib/hooks";
import {
  SCOPE_META,
  type PermissionDefinition,
  type PermissionScope,
} from "@/lib/permissions";
import type { AdminRole } from "@/lib/roles";

interface PermissionsPayload {
  roles: Array<{
    role: AdminRole;
    label: string;
    shortLabel: string;
    description: string;
    scopeLabel: string;
    badgeVariant: "gold" | "navy" | "success" | "warning" | "muted";
  }>;
  modules: Array<{ module: string; permissions: PermissionDefinition[] }>;
  scopes: PermissionScope[];
  matrix: Record<
    AdminRole,
    Record<
      string,
      { granted: boolean; scope: PermissionScope; updatedAt: string; updatedByName: string | null }
    >
  >;
  studentReference: Record<string, { granted: boolean; scope: PermissionScope }>;
  overridesEnabled: boolean;
  activeOverridesCount: number;
  auditLogs: Array<{
    id: string;
    actorEmail: string | null;
    actorRole: AdminRole | null;
    targetRole: AdminRole | null;
    permissionKey: string;
    previousGrant: boolean | null;
    newGrant: boolean | null;
    previousScope: PermissionScope | null;
    newScope: PermissionScope | null;
    reason: string | null;
    createdAt: string;
  }>;
}

interface PendingChange {
  role: AdminRole;
  def: PermissionDefinition;
  currentGranted: boolean;
  currentScope: PermissionScope;
  nextGranted: boolean;
  nextScope: PermissionScope;
}

export function PermissionsConsole() {
  const { data, error, isLoading, mutate } = useApi<PermissionsPayload>("/api/permissions");
  const [search, setSearch] = useState("");
  const [moduleFilter, setModuleFilter] = useState("ALL");
  const [previewRole, setPreviewRole] = useState<string>("ADMIN");
  const [pending, setPending] = useState<PendingChange | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);

  const filteredModules = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (data?.modules ?? [])
      .filter((m) => moduleFilter === "ALL" || m.module === moduleFilter)
      .map((m) => ({
        ...m,
        permissions: m.permissions.filter(
          (p) =>
            !q ||
            p.key.toLowerCase().includes(q) ||
            p.label.toLowerCase().includes(q) ||
            p.description.toLowerCase().includes(q) ||
            p.action.toLowerCase().includes(q),
        ),
      }))
      .filter((m) => m.permissions.length > 0);
  }, [data?.modules, moduleFilter, search]);

  async function commitChange(change: PendingChange, changeReason: string) {
    setBusy(true);
    try {
      await mutateJson("/api/permissions", "PATCH", {
        role: change.role,
        permissionKey: change.def.key,
        granted: change.nextGranted,
        scope: change.nextScope,
        reason: changeReason.trim() || undefined,
      });
      toast.success(`Updated ${change.def.key} for ${change.role}.`);
      setPending(null);
      setReason("");
      await mutate();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update permission.");
    } finally {
      setBusy(false);
    }
  }

  function requestChange(change: PendingChange) {
    if (change.def.isSensitive || change.nextScope === "INSTITUTION") {
      setReason("");
      setPending(change);
      return;
    }
    void commitChange(change, "Updated via Roles & Permissions console");
  }

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-20 text-sm text-muted-foreground">
        <Loader2 className="mr-2 size-4 animate-spin" /> Loading permission catalog…
      </div>
    );
  }

  if (error || !data) {
    return (
      <Card className="p-6 text-sm text-destructive">
        Failed to load permissions: {error?.message ?? "Unknown error"}
      </Card>
    );
  }

  const allPermissions = data.modules.flatMap((m) => m.permissions);
  const previewRoleIsStudent = previewRole === "STUDENT";
  const previewEntries = allPermissions.filter((p) => {
    if (previewRoleIsStudent) return data.studentReference[p.key]?.granted;
    return data.matrix[previewRole as AdminRole]?.[p.key]?.granted;
  });

  return (
    <div className="animate-in-up space-y-6">
      <PageHeader
        title="Roles & Permissions"
        description="Configure custom role permissions with strict row-level data scope. Every sensitive change is audited and immediately invalidates server caches."
      />

      {/* Role overview cards */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {data.roles.map((r) => {
          const grantedCount = Object.values(data.matrix[r.role] ?? {}).filter((e) => e.granted).length;
          return (
            <Card key={r.role} className="flex flex-col justify-between">
              <CardHeader className="pb-2">
                <div className="flex items-center justify-between gap-2">
                  <Badge variant={r.badgeVariant}>{r.shortLabel}</Badge>
                  <span className="text-xs font-medium text-muted-foreground">
                    {grantedCount}/{allPermissions.length}
                  </span>
                </div>
                <CardDescription className="mt-1.5 text-[11px] leading-snug">
                  {r.scopeLabel}
                </CardDescription>
              </CardHeader>
              <CardContent className="pt-0">
                <p className="line-clamp-3 text-[11px] text-muted-foreground">{r.description}</p>
              </CardContent>
            </Card>
          );
        })}
      </div>

      <Tabs defaultValue="matrix" className="space-y-4">
        <TabsList className="flex h-auto flex-wrap gap-1">
          <TabsTrigger value="matrix"><ShieldCheck className="mr-1.5 size-3.5" /> Permission Matrix</TabsTrigger>
          <TabsTrigger value="preview"><KeyRound className="mr-1.5 size-3.5" /> Effective Preview</TabsTrigger>
          <TabsTrigger value="audit"><History className="mr-1.5 size-3.5" /> Change History ({data.auditLogs.length})</TabsTrigger>
          <TabsTrigger value="overrides"><ShieldOff className="mr-1.5 size-3.5" /> Individual Overrides</TabsTrigger>
        </TabsList>

        {/* ── MATRIX TAB ───────────────────────────────────────────────── */}
        <TabsContent value="matrix" className="space-y-4">
          <Card className="p-4">
            <div className="flex flex-wrap items-center gap-3">
              <div className="relative min-w-[220px] flex-1">
                <Search className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
                <Input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search permission key, label, or action…"
                  className="pl-8"
                />
              </div>
              <Select value={moduleFilter} onValueChange={setModuleFilter}>
                <SelectTrigger className="w-[220px]">
                  <SelectValue placeholder="All modules" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">All modules ({allPermissions.length})</SelectItem>
                  {data.modules.map((m) => (
                    <SelectItem key={m.module} value={m.module}>
                      {m.module} ({m.permissions.length})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </Card>

          {filteredModules.map((group) => (
            <Card key={group.module}>
              <CardHeader className="pb-2">
                <CardTitle className="text-base">{group.module}</CardTitle>
              </CardHeader>
              <CardContent className="p-0">
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-y border-border bg-muted/40 text-left text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                        <th className="min-w-[260px] px-4 py-2.5">Permission</th>
                        {data.roles.map((r) => (
                          <th key={r.role} className="min-w-[130px] px-3 py-2.5 text-center">
                            {r.shortLabel}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {group.permissions.map((perm) => (
                        <tr key={perm.key} className="hover:bg-muted/20">
                          <td className="px-4 py-3 align-top">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-medium text-foreground">{perm.label}</span>
                              <Badge variant="muted" className="text-[10px]">{perm.action}</Badge>
                              {perm.isSensitive ? (
                                <Badge variant="warning" className="text-[10px]">Sensitive</Badge>
                              ) : null}
                            </div>
                            <p className="mt-0.5 font-mono text-[10px] text-muted-foreground">{perm.key}</p>
                            <p className="mt-0.5 text-[11px] text-muted-foreground">{perm.description}</p>
                          </td>
                          {data.roles.map((r) => {
                            const cell = data.matrix[r.role]?.[perm.key] ?? {
                              granted: false,
                              scope: perm.defaultScope,
                            };
                            const locked = r.role === "SUPER_ADMIN" && Boolean(perm.isSystemLocked);
                            return (
                              <td key={r.role} className="px-2 py-3 text-center align-top">
                                <div className="flex flex-col items-center gap-1.5">
                                  <Button
                                    size="sm"
                                    variant={cell.granted ? "default" : "outline"}
                                    disabled={locked}
                                    onClick={() =>
                                      requestChange({
                                        role: r.role,
                                        def: perm,
                                        currentGranted: cell.granted,
                                        currentScope: cell.scope,
                                        nextGranted: !cell.granted,
                                        nextScope: cell.scope,
                                      })
                                    }
                                    className="h-7 w-24 text-[11px]"
                                  >
                                    {locked ? <Lock className="mr-1 size-3" /> : null}
                                    {cell.granted ? "Allowed" : "Denied"}
                                  </Button>
                                  {cell.granted ? (
                                    <Select
                                      value={cell.scope}
                                      disabled={locked}
                                      onValueChange={(nextScope) =>
                                        requestChange({
                                          role: r.role,
                                          def: perm,
                                          currentGranted: cell.granted,
                                          currentScope: cell.scope,
                                          nextGranted: true,
                                          nextScope: nextScope as PermissionScope,
                                        })
                                      }
                                    >
                                      <SelectTrigger className="h-6 w-24 px-2 text-[10px]">
                                        <SelectValue />
                                      </SelectTrigger>
                                      <SelectContent>
                                        {data.scopes.map((sc) => (
                                          <SelectItem key={sc} value={sc} className="text-xs">
                                            {SCOPE_META[sc].shortLabel}
                                          </SelectItem>
                                        ))}
                                      </SelectContent>
                                    </Select>
                                  ) : (
                                    <span className="text-[10px] text-muted-foreground/60">—</span>
                                  )}
                                </div>
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </CardContent>
            </Card>
          ))}
        </TabsContent>

        {/* ── EFFECTIVE PREVIEW TAB ────────────────────────────────────── */}
        <TabsContent value="preview" className="space-y-4">
          <Card>
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
              <div>
                <CardTitle className="text-base">Effective Permissions Preview</CardTitle>
                <CardDescription>
                  Inspect every allowed permission and strict row-level data scope for a role.
                </CardDescription>
              </div>
              <Select value={previewRole} onValueChange={setPreviewRole}>
                <SelectTrigger className="w-[200px]"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {data.roles.map((r) => (
                    <SelectItem key={r.role} value={r.role}>{r.label}</SelectItem>
                  ))}
                  <SelectItem value="STUDENT">Student (Reference)</SelectItem>
                </SelectContent>
              </Select>
            </CardHeader>
            <CardContent className="space-y-2">
              {previewEntries.length === 0 ? (
                <p className="text-sm text-muted-foreground">No permissions granted.</p>
              ) : (
                <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {previewEntries.map((p) => {
                    const entry = previewRoleIsStudent
                      ? data.studentReference[p.key]
                      : data.matrix[previewRole as AdminRole]?.[p.key];
                    const scopeMeta = entry ? SCOPE_META[entry.scope] : SCOPE_META.OWN;
                    return (
                      <div key={p.key} className="rounded-md border border-border p-3 text-xs">
                        <div className="flex items-start justify-between gap-2">
                          <p className="font-medium">{p.label}</p>
                          <Badge variant={scopeMeta.badgeVariant}>{scopeMeta.shortLabel}</Badge>
                        </div>
                        <p className="mt-1 font-mono text-[10px] text-muted-foreground">{p.key}</p>
                      </div>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* ── AUDIT HISTORY TAB ────────────────────────────────────────── */}
        <TabsContent value="audit">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Immutable Permission Change History</CardTitle>
              <CardDescription>
                Append-only log of role permission and data-scope updates.
              </CardDescription>
            </CardHeader>
            <CardContent className="p-0">
              {data.auditLogs.length === 0 ? (
                <p className="px-6 pb-6 text-sm text-muted-foreground">
                  No permission changes recorded yet. Default policy is active.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-y border-border bg-muted/40 text-left text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                        <th className="px-4 py-2.5">When</th>
                        <th className="px-4 py-2.5">Actor</th>
                        <th className="px-4 py-2.5">Role / Permission</th>
                        <th className="px-4 py-2.5">Change</th>
                        <th className="px-4 py-2.5">Reason</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {data.auditLogs.map((log) => (
                        <tr key={log.id} className="hover:bg-muted/20">
                          <td className="px-4 py-2.5 whitespace-nowrap text-muted-foreground">
                            {new Date(log.createdAt).toLocaleString("en-IN")}
                          </td>
                          <td className="px-4 py-2.5">{log.actorEmail ?? "—"}</td>
                          <td className="px-4 py-2.5">
                            <span className="font-semibold">{log.targetRole ?? "—"}</span>
                            <p className="font-mono text-[10px] text-muted-foreground">{log.permissionKey}</p>
                          </td>
                          <td className="px-4 py-2.5 whitespace-nowrap">
                            <span className="text-muted-foreground">
                              {log.previousGrant ? `Allow (${log.previousScope})` : "Deny"}
                            </span>
                            {" → "}
                            <span className="font-medium">
                              {log.newGrant ? `Allow (${log.newScope})` : "Deny"}
                            </span>
                          </td>
                          <td className="px-4 py-2.5 text-muted-foreground">{log.reason ?? "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* ── OVERRIDES TAB ────────────────────────────────────────────── */}
        <TabsContent value="overrides">
          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <CardTitle className="text-base">Individual Permission Overrides</CardTitle>
                  <CardDescription>
                    Time-bound, audited per-admin exceptions are disabled by default to enforce strict role-based security.
                  </CardDescription>
                </div>
                <Badge variant={data.overridesEnabled ? "warning" : "muted"}>
                  {data.overridesEnabled ? "Enabled" : "Disabled by default"}
                </Badge>
              </div>
            </CardHeader>
            <CardContent className="text-sm text-muted-foreground">
              Active overrides: <strong>{data.activeOverridesCount}</strong>. Set{" "}
              <code className="rounded bg-muted px-1 py-0.5 text-xs">ENABLE_PERMISSION_OVERRIDES=true</code>{" "}
              only after institutional approval of exception governance.
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {/* Sensitive Change Confirmation Modal */}
      <Dialog open={Boolean(pending)} onOpenChange={(open) => !open && !busy && setPending(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <AlertTriangle className="size-4 text-amber-500" /> Confirm Permission Change
            </DialogTitle>
            <DialogDescription>
              You are modifying <strong className="text-foreground">{pending?.def.label}</strong>{" "}
              (<code className="text-xs">{pending?.def.key}</code>) for{" "}
              <strong className="text-foreground">{pending?.role}</strong>.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 text-xs">
            <div className="rounded-md border border-border bg-muted/40 p-3">
              <p>
                From:{" "}
                <strong>
                  {pending?.currentGranted ? `Allowed (${pending.currentScope})` : "Denied"}
                </strong>
              </p>
              <p className="mt-1">
                To:{" "}
                <strong>
                  {pending?.nextGranted ? `Allowed (${pending.nextScope})` : "Denied"}
                </strong>
              </p>
            </div>
            <div className="space-y-1">
              <label className="font-medium text-muted-foreground">
                Reason for audit log {pending?.def.isSensitive ? "(required, min 5 chars)" : "(optional)"}
              </label>
              <textarea
                rows={3}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Document institutional approval or operational reason…"
                className="flex w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPending(null)} disabled={busy}>
              Cancel
            </Button>
            <Button
              disabled={busy || Boolean(pending?.def.isSensitive && reason.trim().length < 5)}
              onClick={() => pending && void commitChange(pending, reason)}
            >
              {busy ? <Loader2 className="mr-1.5 size-4 animate-spin" /> : null}
              Confirm &amp; Audit
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
