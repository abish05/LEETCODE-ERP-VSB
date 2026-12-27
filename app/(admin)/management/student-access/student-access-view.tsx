"use client";

import { useState } from "react";
import {
  Copy,
  KeyRound,
  Link2,
  Loader2,
  Power,
  RefreshCw,
  Trash2,
  UserCheck,
} from "lucide-react";
import { toast } from "sonner";

import { PageHeader } from "@/components/shared/page-header";
import { EmptyState, ErrorState, LoadingRows } from "@/components/shared/states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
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
import { formatDateTime } from "@/lib/utils";

interface ActivationAccountRow {
  id: string;
  registerNo: string;
  name: string;
  department: string;
  verifiedEmail: string | null;
  status: string;
  activationMethod: string | null;
  lastLoginAt: string | null;
}

interface AssignmentRow {
  id: string;
  department: string;
  notes: string | null;
  createdAt: string;
  faculty: { id: string; name: string; email: string; role: string };
  student: { id: string; registerNo: string; name: string; department: string };
}

export function StudentAccessView({ isSuperAdmin }: { isSuperAdmin: boolean }) {
  return (
    <div className="animate-in-up space-y-6">
      <PageHeader
        title="Student Access & Assignments"
        description="Issue one-time activation codes for the Student Portal, manage Entra identity bindings, and assign faculty mentors."
      />

      <Tabs defaultValue="activation" className="space-y-4">
        <TabsList>
          <TabsTrigger value="activation" className="gap-1.5">
            <KeyRound className="size-4" />
            Student Activation
          </TabsTrigger>
          <TabsTrigger value="assignments" className="gap-1.5">
            <Link2 className="size-4" />
            Faculty Assignments
          </TabsTrigger>
        </TabsList>

        <TabsContent value="activation">
          <ActivationPanel isSuperAdmin={isSuperAdmin} />
        </TabsContent>

        <TabsContent value="assignments">
          <AssignmentsPanel isSuperAdmin={isSuperAdmin} />
        </TabsContent>
      </Tabs>
    </div>
  );
}

function ActivationPanel({ isSuperAdmin }: { isSuperAdmin: boolean }) {
  const { data, error, isLoading, mutate } = useApi<{
    summary: { totalStudents: number; activeBound: number };
    accounts: ActivationAccountRow[];
  }>("/api/management/student-activations");

  const [registerNo, setRegisterNo] = useState("");
  const [days, setDays] = useState("14");
  const [issuing, setIssuing] = useState(false);
  const [issuedCode, setIssuedCode] = useState<{
    registerNo: string;
    name: string;
    code: string;
    expiresAt: string;
  } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  async function issue(e: React.FormEvent) {
    e.preventDefault();
    setIssuing(true);
    try {
      const res = await mutateJson<{
        registerNo: string;
        name: string;
        activationCode: string;
        expiresAt: string;
      }>("/api/management/student-activations", "POST", {
        registerNo: registerNo.trim(),
        expiresInDays: Number(days) || 14,
      });
      setIssuedCode({
        registerNo: res.registerNo,
        name: res.name,
        code: res.activationCode,
        expiresAt: res.expiresAt,
      });
      setRegisterNo("");
      toast.success(`Activation code issued for ${res.registerNo}.`);
      await mutate();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not issue code.");
    } finally {
      setIssuing(false);
    }
  }

  async function accountAction(
    id: string,
    action: "SUSPEND" | "ACTIVATE" | "REVOKE_IDENTITY",
  ) {
    setBusyId(id);
    try {
      await mutateJson(`/api/management/student-accounts/${id}`, "PATCH", { action });
      toast.success(`Updated student account (${action}).`);
      await mutate();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Action failed.");
    } finally {
      setBusyId(null);
    }
  }

  const accounts = data?.accounts ?? [];

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <Card className="p-4">
          <p className="text-xs uppercase tracking-wide text-muted-foreground">Total Students</p>
          <p className="tabular mt-1 text-2xl font-bold">{data?.summary.totalStudents ?? 0}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs uppercase tracking-wide text-muted-foreground">Activated Portal Accounts</p>
          <p className="tabular mt-1 text-2xl font-bold text-emerald-600 dark:text-emerald-400">
            {data?.summary.activeBound ?? 0}
          </p>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Issue one-time activation code</CardTitle>
          <CardDescription>
            Codes are CSPRNG-generated, single-use, expiring, and stored only as SHA-256
            hashes. Copy and share privately with the verified student.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <form onSubmit={issue} className="flex flex-wrap items-end gap-3">
            <div className="min-w-[200px] flex-1 space-y-1.5">
              <Label htmlFor="act-reg">Student Register No</Label>
              <Input
                id="act-reg"
                required
                value={registerNo}
                onChange={(e) => setRegisterNo(e.target.value)}
                placeholder="723725205040"
                className="font-mono"
              />
            </div>
            <div className="w-32 space-y-1.5">
              <Label htmlFor="act-days">Expires (days)</Label>
              <Input
                id="act-days"
                type="number"
                min={1}
                max={90}
                value={days}
                onChange={(e) => setDays(e.target.value)}
              />
            </div>
            <Button type="submit" disabled={issuing}>
              {issuing ? <Loader2 className="size-4 animate-spin" /> : <KeyRound className="size-4" />}
              Issue code
            </Button>
          </form>

          {issuedCode ? (
            <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/8 p-4">
              <p className="text-xs font-medium text-emerald-800 dark:text-emerald-300">
                One-time code for {issuedCode.name} ({issuedCode.registerNo}) — shown ONCE only:
              </p>
              <div className="mt-2 flex items-center gap-2">
                <code className="flex-1 rounded bg-card px-3 py-2 font-mono text-base font-bold tracking-wider">
                  {issuedCode.code}
                </code>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    navigator.clipboard.writeText(issuedCode.code);
                    toast.success("Activation code copied.");
                  }}
                >
                  <Copy className="size-4" />
                  Copy
                </Button>
              </div>
              <p className="mt-1.5 text-xs text-muted-foreground">
                Expires {formatDateTime(issuedCode.expiresAt)}.
              </p>
            </div>
          ) : null}
        </CardContent>
      </Card>

      <Card className="overflow-hidden">
        {error ? (
          <ErrorState message={error.message} onRetry={() => mutate()} />
        ) : isLoading && accounts.length === 0 ? (
          <LoadingRows cols={5} rows={4} />
        ) : accounts.length === 0 ? (
          <EmptyState
            icon={UserCheck}
            title="No activated student accounts yet"
            description="Issue an activation code above or pre-import verified college emails."
          />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Student</TableHead>
                <TableHead>Dept</TableHead>
                <TableHead>Method</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Last Login</TableHead>
                {isSuperAdmin ? <TableHead className="text-right">Controls</TableHead> : null}
              </TableRow>
            </TableHeader>
            <TableBody>
              {accounts.map((a) => (
                <TableRow key={a.id}>
                  <TableCell>
                    <p className="font-medium">{a.name}</p>
                    <p className="font-mono text-xs text-muted-foreground">
                      {a.registerNo} {a.verifiedEmail ? `· ${a.verifiedEmail}` : ""}
                    </p>
                  </TableCell>
                  <TableCell className="text-xs">{a.department}</TableCell>
                  <TableCell className="text-xs">{a.activationMethod ?? "—"}</TableCell>
                  <TableCell>
                    <Badge
                      variant={
                        a.status === "ACTIVE"
                          ? "success"
                          : a.status === "SUSPENDED"
                            ? "destructive"
                            : "warning"
                      }
                    >
                      {a.status}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground">
                    {a.lastLoginAt ? formatDateTime(a.lastLoginAt) : "Never"}
                  </TableCell>
                  {isSuperAdmin ? (
                    <TableCell className="text-right">
                      <div className="flex justify-end gap-1">
                        {a.status === "ACTIVE" ? (
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            disabled={busyId === a.id}
                            title="Suspend account"
                            onClick={() => accountAction(a.id, "SUSPEND")}
                          >
                            <Power className="size-4 text-amber-600" />
                          </Button>
                        ) : (
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            disabled={busyId === a.id}
                            title="Activate account"
                            onClick={() => accountAction(a.id, "ACTIVATE")}
                          >
                            <Power className="size-4 text-emerald-600" />
                          </Button>
                        )}
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          disabled={busyId === a.id}
                          title="Revoke Entra binding"
                          onClick={() => accountAction(a.id, "REVOKE_IDENTITY")}
                        >
                          <RefreshCw className="size-4 text-destructive" />
                        </Button>
                      </div>
                    </TableCell>
                  ) : null}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Card>
    </div>
  );
}

function AssignmentsPanel({ isSuperAdmin }: { isSuperAdmin: boolean }) {
  const { data, error, isLoading, mutate } = useApi<{
    assignments: AssignmentRow[];
  }>("/api/management/assignments");
  const { data: adminsData } = useApi<{
    admins: Array<{ id: string; name: string; email: string; role: string; department: string | null }>;
  }>(isSuperAdmin ? "/api/admins" : null);

  const [adminId, setAdminId] = useState("");
  const [registerNo, setRegisterNo] = useState("");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);

  async function assign(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await mutateJson("/api/management/assignments", "POST", {
        adminId: adminId.trim(),
        registerNo: registerNo.trim(),
        notes: notes.trim() || undefined,
      });
      setRegisterNo("");
      setNotes("");
      toast.success("Faculty assignment saved.");
      await mutate();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save assignment.");
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string) {
    try {
      await mutateJson("/api/management/assignments", "DELETE", { id });
      toast.success("Assignment removed.");
      await mutate();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not remove assignment.");
    }
  }

  const assignments = data?.assignments ?? [];

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Assign student to faculty mentor</CardTitle>
          <CardDescription>
            Creates a `FacultyStudentAssignment` record. Enable{" "}
            <code className="font-mono text-xs">ENFORCE_FACULTY_ASSIGNMENTS=true</code>{" "}
            when mentor assignments are populated to switch STAFF access from department-scoped to assigned-only.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={assign} className="grid gap-3 sm:grid-cols-4">
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="asg-admin">Faculty Account</Label>
              {adminsData?.admins ? (
                <select
                  id="asg-admin"
                  required
                  value={adminId}
                  onChange={(e) => setAdminId(e.target.value)}
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                >
                  <option value="">Select faculty / admin…</option>
                  {adminsData.admins.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name} ({a.role}
                      {a.department ? ` · ${a.department}` : ""})
                    </option>
                  ))}
                </select>
              ) : (
                <Input
                  id="asg-admin"
                  required
                  value={adminId}
                  onChange={(e) => setAdminId(e.target.value)}
                  placeholder="Admin ID (cuid)"
                  className="font-mono text-xs"
                />
              )}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="asg-reg">Student Register No</Label>
              <Input
                id="asg-reg"
                required
                value={registerNo}
                onChange={(e) => setRegisterNo(e.target.value)}
                placeholder="723725205040"
                className="font-mono"
              />
            </div>
            <div className="flex items-end">
              <Button type="submit" disabled={busy} className="w-full">
                {busy ? <Loader2 className="size-4 animate-spin" /> : <Link2 className="size-4" />}
                Assign
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <Card className="overflow-hidden">
        {error ? (
          <ErrorState message={error.message} onRetry={() => mutate()} />
        ) : isLoading && assignments.length === 0 ? (
          <LoadingRows cols={4} rows={4} />
        ) : assignments.length === 0 ? (
          <EmptyState
            icon={Link2}
            title="No mentor assignments yet"
            description="Assign students above to prepare for mentor-scoped project reviews and OD approvals."
          />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Faculty</TableHead>
                <TableHead>Student</TableHead>
                <TableHead>Department</TableHead>
                <TableHead className="text-right">Action</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {assignments.map((a) => (
                <TableRow key={a.id}>
                  <TableCell>
                    <p className="font-medium">{a.faculty.name}</p>
                    <p className="text-xs text-muted-foreground">{a.faculty.email}</p>
                  </TableCell>
                  <TableCell>
                    <p className="font-medium">{a.student.name}</p>
                    <p className="font-mono text-xs text-muted-foreground">{a.student.registerNo}</p>
                  </TableCell>
                  <TableCell className="text-xs">{a.department}</TableCell>
                  <TableCell className="text-right">
                    <Button variant="ghost" size="icon-sm" onClick={() => remove(a.id)} aria-label="Remove assignment">
                      <Trash2 className="size-4 text-destructive" />
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Card>
    </div>
  );
}
