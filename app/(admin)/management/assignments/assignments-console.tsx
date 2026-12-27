"use client";

import { useState } from "react";
import {
  AlertTriangle,
  Building2,
  CalendarPlus,
  Download,
  History,
  Layers3,
  Loader2,
  Plus,
  UserCheck,
  Users,
} from "lucide-react";
import { toast } from "sonner";

import { BulkAssignStudentsDialog } from "@/components/management/bulk-assign-students-dialog";
import { PageHeader } from "@/components/shared/page-header";
import { EmptyState, ErrorState } from "@/components/shared/states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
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
import { getAllOfficialDepartmentCodes } from "@/lib/departments";
import { mutateJson, useApi } from "@/lib/hooks";
import type { AdminRole } from "@/lib/roles";

interface AcademicYearRow {
  id: string;
  label: string;
  startsOn: string;
  endsOn: string;
  isActive: boolean;
  classCount: number;
}

interface DepartmentHodRow {
  code: string;
  name: string;
  studentCount: number;
  classCount: number;
  pendingHodOdCount: number;
  missingHod: boolean;
  primaryHod: { id: string; adminId: string; name: string; email: string } | null;
  actingHod: { id: string; adminId: string; name: string; email: string } | null;
}

interface ClassRow {
  id: string;
  academicYearId: string;
  academicYearLabel: string;
  department: string;
  year: number;
  section: string;
  label: string;
  studentCount: number;
  primaryStaff: { assignmentId: string; adminId: string; name: string; email: string } | null;
  coFaculty: Array<{ assignmentId: string; adminId: string; name: string; email: string }>;
  missingPrimaryStaff: boolean;
}

interface StaffAssignmentRow {
  id: string;
  classId: string;
  classLabel: string;
  department: string;
  assignmentRole: "PRIMARY_OD_REVIEWER" | "CO_FACULTY";
  effectiveFrom: string;
  staff: { id: string; name: string; email: string; department: string | null };
}

interface CandidateRow {
  id: string;
  name: string;
  email: string;
  department: string | null;
}

interface TrackedStaffRow {
  id: string;
  registerNo: string;
  name: string;
  department: string;
  email: string | null;
}

interface HistoryRow {
  id: string;
  targetType: string;
  action: string;
  department: string | null;
  actorEmail: string | null;
  actorRole: string | null;
  reason: string | null;
  createdAt: string;
}

export function AssignmentsConsole({
  role,
  department,
}: {
  role: AdminRole;
  department: string | null;
}) {
  const isSuperAdmin = role === "SUPER_ADMIN";
  const canManageClasses = role === "SUPER_ADMIN" || role === "ADMIN";
  const officialDepts = getAllOfficialDepartmentCodes();

  const { data: ayData, mutate: mutateAy } = useApi<{ academicYears: AcademicYearRow[] }>(
    "/api/management/academic-years",
  );
  const { data: hodData, error: hodError, mutate: mutateHods } = useApi<{
    departments: DepartmentHodRow[];
    hodCandidates: CandidateRow[];
  }>("/api/management/departments/hods");
  const { data: classData, mutate: mutateClasses } = useApi<{ classes: ClassRow[] }>(
    "/api/management/classes",
  );
  const { data: staffData, mutate: mutateStaff } = useApi<{
    assignments: StaffAssignmentRow[];
    staffCandidates: CandidateRow[];
    trackedStaff: TrackedStaffRow[];
  }>("/api/management/staff-assignments");
  const { data: unassignedData, mutate: mutateUnassigned } = useApi<{
    classesWithoutPrimary: Array<{
      id: string;
      label: string;
      department: string;
      studentCount: number;
    }>;
    unassignedStaff: Array<{ id: string; name: string; email: string; department: string | null }>;
    incompleteSummary: {
      missingYearOnly: number;
      missingSectionOnly: number;
      missingBoth: number;
      totalIncomplete: number;
      withoutActiveClassMembership: number;
    };
  }>("/api/management/classes/unassigned");
  const { data: historyData, mutate: mutateHistory } = useApi<{ history: HistoryRow[] }>(
    "/api/management/assignments/history",
  );

  // Forms state
  const [ayLabel, setAyLabel] = useState("");
  const [ayStart, setAyStart] = useState("");
  const [ayEnd, setAyEnd] = useState("");
  const [hodDept, setHodDept] = useState<string>(officialDepts[0] ?? "CSE");
  const [hodAdminId, setHodAdminId] = useState("");
  const [hodActing, setHodActing] = useState(false);

  const [clsDept, setClsDept] = useState<string>(officialDepts[0] ?? "CSE");
  const [clsYear, setClsYear] = useState("2");
  const [clsSection, setClsSection] = useState("A");
  const [clsAyId, setClsAyId] = useState("");

  const [saClassId, setSaClassId] = useState("");
  const [saSelection, setSaSelection] = useState(""); // "admin:<id>" or "user:<id>"
  const [saEmail, setSaEmail] = useState("");
  const [saRole, setSaRole] = useState<"PRIMARY_OD_REVIEWER" | "CO_FACULTY">("PRIMARY_OD_REVIEWER");

  const [memClassId, setMemClassId] = useState("");
  const [memRegNo, setMemRegNo] = useState("");
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkClassId, setBulkClassId] = useState<string | undefined>(undefined);
  const [busy, setBusy] = useState(false);

  async function refreshAll() {
    await Promise.all([
      mutateAy(),
      mutateHods(),
      mutateClasses(),
      mutateStaff(),
      mutateUnassigned(),
      mutateHistory(),
    ]);
  }

  async function createAcademicYear(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await mutateJson("/api/management/academic-years", "POST", {
        label: ayLabel.trim(),
        startsOn: ayStart,
        endsOn: ayEnd,
        setActive: true,
      });
      toast.success("Academic year saved & activated.");
      setAyLabel("");
      await refreshAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save academic year.");
    } finally {
      setBusy(false);
    }
  }

  async function assignHod(e: React.FormEvent) {
    e.preventDefault();
    if (!hodAdminId) {
      toast.error("Please select an HOD account.");
      return;
    }
    setBusy(true);
    try {
      await mutateJson("/api/management/departments/hods", "POST", {
        department: hodDept,
        adminId: hodAdminId,
        isActing: hodActing,
      });
      toast.success(`HOD assigned to ${hodDept}.`);
      setHodAdminId("");
      await refreshAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "HOD assignment failed.");
    } finally {
      setBusy(false);
    }
  }

  async function deactivateHod(id: string) {
    setBusy(true);
    try {
      await mutateJson(`/api/management/departments/hods/${id}`, "PATCH", {
        action: "DEACTIVATE",
        reason: "Deactivated from Department Assignments console.",
      });
      toast.success("HOD assignment deactivated.");
      await refreshAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not deactivate HOD.");
    } finally {
      setBusy(false);
    }
  }

  async function createClass(e: React.FormEvent) {
    e.preventDefault();
    const activeAy = clsAyId || ayData?.academicYears.find((y) => y.isActive)?.id;
    if (!activeAy) {
      toast.error("Create an active Academic Year first.");
      return;
    }
    setBusy(true);
    try {
      await mutateJson("/api/management/classes", "POST", {
        academicYearId: activeAy,
        department: clsDept,
        year: Number(clsYear),
        section: clsSection.trim().toUpperCase(),
      });
      toast.success("Class created.");
      await refreshAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not create class.");
    } finally {
      setBusy(false);
    }
  }

  async function assignStudentToClass(e: React.FormEvent) {
    e.preventDefault();
    if (!memClassId) {
      toast.error("Select a class first.");
      return;
    }
    setBusy(true);
    try {
      await mutateJson(`/api/management/classes/${memClassId}/members`, "POST", {
        registerNo: memRegNo.trim().toUpperCase(),
        reason: "TRANSFER",
      });
      toast.success(`Student ${memRegNo.trim().toUpperCase()} assigned to class.`);
      setMemRegNo("");
      await refreshAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to assign student.");
    } finally {
      setBusy(false);
    }
  }

  async function assignStaff(e: React.FormEvent) {
    e.preventDefault();
    if (!saClassId || !saSelection) {
      toast.error("Select both a class and a staff member.");
      return;
    }

    const isTracked = saSelection.startsWith("user:");
    const selectedId = saSelection.slice(saSelection.indexOf(":") + 1);
    if (isTracked && !saEmail.trim()) {
      toast.error("Enter the staff member's Microsoft 365 email so they can sign in.");
      return;
    }

    setBusy(true);
    try {
      const res = await mutateJson<{ provisionedAdmin?: boolean; staffEmail?: string }>(
        "/api/management/staff-assignments",
        "POST",
        isTracked
          ? {
              classId: saClassId,
              staffUserId: selectedId,
              email: saEmail.trim(),
              assignmentRole: saRole,
            }
          : {
              classId: saClassId,
              adminId: selectedId,
              assignmentRole: saRole,
            },
      );
      toast.success(
        res.provisionedAdmin
          ? `Provisioned ${res.staffEmail} as STAFF and assigned to class.`
          : "Staff assigned to class.",
      );
      setSaSelection("");
      setSaEmail("");
      await refreshAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Staff assignment failed.");
    } finally {
      setBusy(false);
    }
  }

  async function updateStaffAssignment(
    id: string,
    action: "PROMOTE_PRIMARY" | "DEMOTE_CO_FACULTY" | "DEACTIVATE",
  ) {
    setBusy(true);
    try {
      await mutateJson(`/api/management/staff-assignments/${id}`, "PATCH", {
        action,
        reason: `Updated via Assignments Console (${action}).`,
      });
      toast.success("Staff assignment updated.");
      await refreshAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Update failed.");
    } finally {
      setBusy(false);
    }
  }

  if (hodError) {
    return (
      <Card>
        <ErrorState message={hodError.message} onRetry={() => refreshAll()} />
      </Card>
    );
  }

  const depts = hodData?.departments ?? [];
  const classes = classData?.classes ?? [];
  const staffAssignments = staffData?.assignments ?? [];
  const history = historyData?.history ?? [];
  const activeAy = ayData?.academicYears.find((y) => y.isActive);

  return (
    <div className="animate-in-up space-y-6">
      <PageHeader
        title="Department & Faculty Assignments"
        description={
          department
            ? `Scoped to department ${department}. Manage class routing and review assignment history.`
            : "Configure academic years, HODs, classes, staff reviewers, and monitor unassigned gaps for the 4-stage OD workflow."
        }
        actions={
          <Button asChild variant="outline">
            <a href="/api/management/assignments/history?format=csv">
              <Download className="size-4" /> Export History CSV
            </a>
          </Button>
        }
      />

      <Tabs defaultValue="overview" className="space-y-4">
        <TabsList className="flex h-auto flex-wrap gap-1">
          <TabsTrigger value="overview">
            <Building2 className="mr-1.5 size-3.5" /> Department Overview
          </TabsTrigger>
          <TabsTrigger value="hods">
            <UserCheck className="mr-1.5 size-3.5" /> HOD Assignments
          </TabsTrigger>
          <TabsTrigger value="classes">
            <Layers3 className="mr-1.5 size-3.5" /> Class Management
          </TabsTrigger>
          <TabsTrigger value="staff">
            <Users className="mr-1.5 size-3.5" /> Staff-to-Class
          </TabsTrigger>
          <TabsTrigger value="unassigned">
            <AlertTriangle className="mr-1.5 size-3.5" /> Unassigned & Gaps
          </TabsTrigger>
          <TabsTrigger value="history">
            <History className="mr-1.5 size-3.5" /> History
          </TabsTrigger>
        </TabsList>

        {/* 1. Department Overview */}
        <TabsContent value="overview">
          <Card className="overflow-hidden">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Department</TableHead>
                  <TableHead className="text-right">Students</TableHead>
                  <TableHead className="text-right">Classes</TableHead>
                  <TableHead>Active HOD</TableHead>
                  <TableHead className="text-right">Pending HOD ODs</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {depts.map((d) => (
                  <TableRow key={d.code}>
                    <TableCell>
                      <p className="font-semibold">{d.code}</p>
                      <p className="text-xs text-muted-foreground">{d.name}</p>
                    </TableCell>
                    <TableCell className="tabular text-right">{d.studentCount}</TableCell>
                    <TableCell className="tabular text-right">{d.classCount}</TableCell>
                    <TableCell>
                      {d.actingHod ? (
                        <div>
                          <p className="font-medium">{d.actingHod.name} (Acting)</p>
                          <p className="text-xs text-muted-foreground">{d.actingHod.email}</p>
                        </div>
                      ) : d.primaryHod ? (
                        <div>
                          <p className="font-medium">{d.primaryHod.name}</p>
                          <p className="text-xs text-muted-foreground">{d.primaryHod.email}</p>
                        </div>
                      ) : (
                        <span className="text-xs text-muted-foreground">Not assigned</span>
                      )}
                    </TableCell>
                    <TableCell className="tabular text-right">{d.pendingHodOdCount}</TableCell>
                    <TableCell>
                      {d.missingHod ? (
                        <Badge variant="warning">Missing HOD</Badge>
                      ) : (
                        <Badge variant="success">Configured</Badge>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>
        </TabsContent>

        {/* 2. HOD Assignments */}
        <TabsContent value="hods" className="space-y-4">
          {isSuperAdmin ? (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Assign or Replace Department HOD</CardTitle>
                <CardDescription>
                  SUPER_ADMIN only. Only active accounts with role HOD can be assigned.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <form onSubmit={assignHod} className="grid gap-3 sm:grid-cols-4">
                  <div className="space-y-1.5">
                    <Label>Department</Label>
                    <Select value={hodDept} onValueChange={setHodDept}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {officialDepts.map((d) => (
                          <SelectItem key={d} value={d}>{d}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1.5 sm:col-span-2">
                    <Label>HOD Account</Label>
                    <Select value={hodAdminId} onValueChange={setHodAdminId}>
                      <SelectTrigger>
                        <SelectValue placeholder="Select active HOD…" />
                      </SelectTrigger>
                      <SelectContent>
                        {(hodData?.hodCandidates ?? []).map((h) => (
                          <SelectItem key={h.id} value={h.id}>
                            {h.name} ({h.email})
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="flex items-end gap-2">
                    <Button type="submit" disabled={busy || (hodData?.hodCandidates.length ?? 0) === 0} className="w-full">
                      {busy ? <Loader2 className="size-4 animate-spin" /> : <UserCheck className="size-4" />}
                      Assign HOD
                    </Button>
                  </div>
                </form>
                <label className="mt-3 inline-flex items-center gap-2 text-xs text-muted-foreground">
                  <input
                    type="checkbox"
                    checked={hodActing}
                    onChange={(e) => setHodActing(e.target.checked)}
                  />
                  Mark as temporary Acting HOD (preserves primary assignment history)
                </label>
              </CardContent>
            </Card>
          ) : null}

          <Card className="overflow-hidden">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Department</TableHead>
                  <TableHead>Primary HOD</TableHead>
                  <TableHead>Acting HOD</TableHead>
                  <TableHead className="text-right">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {depts.map((d) => (
                  <TableRow key={d.code}>
                    <TableCell className="font-semibold">{d.code}</TableCell>
                    <TableCell>
                      {d.primaryHod ? `${d.primaryHod.name} (${d.primaryHod.email})` : "—"}
                    </TableCell>
                    <TableCell>
                      {d.actingHod ? `${d.actingHod.name} (${d.actingHod.email})` : "—"}
                    </TableCell>
                    <TableCell className="text-right">
                      {isSuperAdmin && (d.actingHod || d.primaryHod) ? (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busy}
                          onClick={() => deactivateHod((d.actingHod ?? d.primaryHod)!.id)}
                        >
                          Deactivate
                        </Button>
                      ) : (
                        <span className="text-xs text-muted-foreground">—</span>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>
        </TabsContent>

        {/* 3. Class Management */}
        <TabsContent value="classes" className="space-y-4">
          {isSuperAdmin ? (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <CalendarPlus className="size-4" /> Academic Year Configuration
                </CardTitle>
                <CardDescription>
                  Active year: <strong>{activeAy?.label ?? "None configured yet"}</strong>
                </CardDescription>
              </CardHeader>
              <CardContent>
                <form onSubmit={createAcademicYear} className="grid gap-3 sm:grid-cols-4">
                  <div className="space-y-1.5">
                    <Label htmlFor="ay-label">Label</Label>
                    <Input id="ay-label" required value={ayLabel} onChange={(e) => setAyLabel(e.target.value)} placeholder="2025-26" />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="ay-start">Start Date</Label>
                    <Input id="ay-start" type="date" required value={ayStart} onChange={(e) => setAyStart(e.target.value)} />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="ay-end">End Date</Label>
                    <Input id="ay-end" type="date" required value={ayEnd} onChange={(e) => setAyEnd(e.target.value)} />
                  </div>
                  <div className="flex items-end">
                    <Button type="submit" disabled={busy} className="w-full">Activate Year</Button>
                  </div>
                </form>
              </CardContent>
            </Card>
          ) : null}

          {canManageClasses ? (
            <div className="grid gap-4 lg:grid-cols-2">
              <Card>
                <CardHeader>
                  <CardTitle className="text-base">Create Class</CardTitle>
                  <CardDescription>Supports all 7 departments, years 1–6, and any section (A–E, S1, etc.).</CardDescription>
                </CardHeader>
                <CardContent>
                  <form onSubmit={createClass} className="grid gap-3 sm:grid-cols-4">
                    <Select value={clsAyId || activeAy?.id || ""} onValueChange={setClsAyId}>
                      <SelectTrigger><SelectValue placeholder="Year" /></SelectTrigger>
                      <SelectContent>
                        {(ayData?.academicYears ?? []).map((y) => (
                          <SelectItem key={y.id} value={y.id}>{y.label}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <Select value={clsDept} onValueChange={setClsDept}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {officialDepts.map((d) => (
                          <SelectItem key={d} value={d}>{d}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <Input type="number" min={1} max={6} value={clsYear} onChange={(e) => setClsYear(e.target.value)} placeholder="Yr" />
                    <Input value={clsSection} onChange={(e) => setClsSection(e.target.value)} placeholder="Sec (A-E)" />
                    <Button type="submit" disabled={busy} className="sm:col-span-4">
                      <Plus className="size-4" /> Create Class
                    </Button>
                  </form>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle className="text-base">Assign / Transfer Student</CardTitle>
                  <CardDescription>Moves a canonical student record into an active class with full history.</CardDescription>
                </CardHeader>
                <CardContent>
                  <form onSubmit={assignStudentToClass} className="grid gap-3 sm:grid-cols-3">
                    <Select value={memClassId} onValueChange={setMemClassId}>
                      <SelectTrigger className="sm:col-span-2"><SelectValue placeholder="Select class…" /></SelectTrigger>
                      <SelectContent>
                        {classes.map((c) => (
                          <SelectItem key={c.id} value={c.id}>{c.label}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <Input required value={memRegNo} onChange={(e) => setMemRegNo(e.target.value)} placeholder="Register No" className="font-mono" />
                    <Button type="submit" disabled={busy} className="sm:col-span-3">Assign Student</Button>
                  </form>
                  <Button
                    type="button"
                    variant="outline"
                    className="mt-2.5 w-full"
                    disabled={classes.length === 0}
                    onClick={() => {
                      setBulkClassId(memClassId || classes[0]?.id);
                      setBulkOpen(true);
                    }}
                  >
                    <Users className="size-4" />
                    Bulk Select &amp; Add Students…
                  </Button>
                </CardContent>
              </Card>
            </div>
          ) : null}

          <Card className="overflow-hidden">
            {classes.length === 0 ? (
              <EmptyState icon={Layers3} title="No classes yet" description="Create an active academic year and add classes above." />
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Class</TableHead>
                    <TableHead>Academic Year</TableHead>
                    <TableHead className="text-right">Students</TableHead>
                    <TableHead>Primary OD Reviewer</TableHead>
                    <TableHead>Status</TableHead>
                    {canManageClasses ? <TableHead className="text-right">Action</TableHead> : null}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {classes.map((c) => (
                    <TableRow key={c.id}>
                      <TableCell className="font-medium">{c.label}</TableCell>
                      <TableCell className="text-xs">{c.academicYearLabel}</TableCell>
                      <TableCell className="tabular text-right">{c.studentCount}</TableCell>
                      <TableCell>{c.primaryStaff ? c.primaryStaff.name : "—"}</TableCell>
                      <TableCell>
                        {c.missingPrimaryStaff ? (
                          <Badge variant="warning">Missing Primary Staff</Badge>
                        ) : (
                          <Badge variant="success">Ready</Badge>
                        )}
                      </TableCell>
                      {canManageClasses ? (
                        <TableCell className="text-right">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setBulkClassId(c.id);
                              setBulkOpen(true);
                            }}
                          >
                            <Plus className="size-3.5" /> Add Students
                          </Button>
                        </TableCell>
                      ) : null}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </Card>

          <BulkAssignStudentsDialog
            open={bulkOpen}
            onOpenChange={setBulkOpen}
            classes={classes}
            initialClassId={bulkClassId}
            onAssigned={refreshAll}
          />
        </TabsContent>

        {/* 4. Staff-to-Class Assignments */}
        <TabsContent value="staff" className="space-y-4">
          {canManageClasses ? (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Assign Staff to Class</CardTitle>
                <CardDescription>
                  Select an existing login-enabled STAFF account or any faculty member from the <strong>Staff</strong> page ({staffData?.trackedStaff?.length ?? 0} tracked).
                  Exactly one active <strong>PRIMARY_OD_REVIEWER</strong> per class handles Stage 2 OD approvals.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <form onSubmit={assignStaff} className="grid gap-3 sm:grid-cols-4">
                  <Select value={saClassId} onValueChange={setSaClassId}>
                    <SelectTrigger><SelectValue placeholder="Select class…" /></SelectTrigger>
                    <SelectContent>
                      {classes.map((c) => (
                        <SelectItem key={c.id} value={c.id}>{c.label}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Select
                    value={saSelection}
                    onValueChange={(v) => {
                      setSaSelection(v);
                      if (v.startsWith("user:")) {
                        const uid = v.slice(5);
                        const match = staffData?.trackedStaff?.find((t) => t.id === uid);
                        setSaEmail(match?.email ?? "");
                      } else {
                        setSaEmail("");
                      }
                    }}
                  >
                    <SelectTrigger><SelectValue placeholder="Select STAFF…" /></SelectTrigger>
                    <SelectContent className="max-h-72">
                      {(staffData?.staffCandidates?.length ?? 0) > 0 ? (
                        <SelectGroup>
                          <SelectLabel>Login-Enabled STAFF Accounts</SelectLabel>
                          {staffData!.staffCandidates.map((s) => (
                            <SelectItem key={`admin:${s.id}`} value={`admin:${s.id}`}>
                              {s.name} ({s.department ?? "No dept"})
                            </SelectItem>
                          ))}
                        </SelectGroup>
                      ) : null}
                      {(staffData?.trackedStaff?.length ?? 0) > 0 ? (
                        <SelectGroup>
                          <SelectLabel>Staff Directory (from Staff page)</SelectLabel>
                          {staffData!.trackedStaff.map((t) => (
                            <SelectItem key={`user:${t.id}`} value={`user:${t.id}`}>
                              {t.name} ({t.department} · #{t.registerNo})
                            </SelectItem>
                          ))}
                        </SelectGroup>
                      ) : null}
                    </SelectContent>
                  </Select>
                  <Select value={saRole} onValueChange={(v) => setSaRole(v as "PRIMARY_OD_REVIEWER" | "CO_FACULTY")}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="PRIMARY_OD_REVIEWER">Primary OD Reviewer</SelectItem>
                      <SelectItem value="CO_FACULTY">Co-Faculty</SelectItem>
                    </SelectContent>
                  </Select>
                  <Button type="submit" disabled={busy}>
                    {busy ? <Loader2 className="size-4 animate-spin" /> : null}
                    Assign Staff
                  </Button>
                </form>

                {saSelection.startsWith("user:") ? (
                  <div className="grid gap-2 rounded-md border border-dashed border-primary/40 bg-primary/5 p-3 sm:grid-cols-3">
                    <div className="text-xs text-muted-foreground sm:col-span-2">
                      <p className="font-medium text-foreground">
                        Link Microsoft 365 email for this faculty member
                      </p>
                      <p className="mt-0.5">
                        Creates an Entra-ready <strong>STAFF</strong> login account (OID binds on first sign-in) so they can access Stage 2 OD approvals.
                      </p>
                    </div>
                    <Input
                      type="email"
                      required
                      value={saEmail}
                      onChange={(e) => setSaEmail(e.target.value)}
                      placeholder="faculty@vsbcetc.org"
                    />
                  </div>
                ) : null}
              </CardContent>
            </Card>
          ) : null}

          <Card className="overflow-hidden">
            {staffAssignments.length === 0 ? (
              <EmptyState icon={Users} title="No staff assignments yet" description="Assign STAFF accounts to classes above." />
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Class</TableHead>
                    <TableHead>Staff</TableHead>
                    <TableHead>Role</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {staffAssignments.map((a) => (
                    <TableRow key={a.id}>
                      <TableCell className="font-medium">{a.classLabel}</TableCell>
                      <TableCell>
                        <p className="font-medium">{a.staff.name}</p>
                        <p className="text-xs text-muted-foreground">{a.staff.email}</p>
                      </TableCell>
                      <TableCell>
                        <Badge variant={a.assignmentRole === "PRIMARY_OD_REVIEWER" ? "success" : "muted"}>
                          {a.assignmentRole === "PRIMARY_OD_REVIEWER" ? "Primary Reviewer" : "Co-Faculty"}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right">
                        {canManageClasses ? (
                          <div className="inline-flex gap-1.5">
                            {a.assignmentRole === "CO_FACULTY" ? (
                              <Button size="sm" variant="outline" disabled={busy} onClick={() => updateStaffAssignment(a.id, "PROMOTE_PRIMARY")}>
                                Make Primary
                              </Button>
                            ) : null}
                            <Button size="sm" variant="ghost" disabled={busy} onClick={() => updateStaffAssignment(a.id, "DEACTIVATE")}>
                              Deactivate
                            </Button>
                          </div>
                        ) : null}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </Card>
        </TabsContent>

        {/* 5. Unassigned Classes, Staff & Incomplete Students */}
        <TabsContent value="unassigned" className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Card className="p-4">
              <p className="text-xs text-muted-foreground">Classes missing primary staff</p>
              <p className="tabular mt-1 text-2xl font-bold">{unassignedData?.classesWithoutPrimary.length ?? 0}</p>
            </Card>
            <Card className="p-4">
              <p className="text-xs text-muted-foreground">Unassigned active STAFF</p>
              <p className="tabular mt-1 text-2xl font-bold">{unassignedData?.unassignedStaff.length ?? 0}</p>
            </Card>
            <Card className="p-4">
              <p className="text-xs text-muted-foreground">Students missing year/section</p>
              <p className="tabular mt-1 text-2xl font-bold">{unassignedData?.incompleteSummary.totalIncomplete ?? 0}</p>
            </Card>
            <Card className="p-4">
              <p className="text-xs text-muted-foreground">Students without active class</p>
              <p className="tabular mt-1 text-2xl font-bold">{unassignedData?.incompleteSummary.withoutActiveClassMembership ?? 0}</p>
            </Card>
          </div>
          <Card className="p-4 text-xs text-muted-foreground">
            Incomplete breakdown: Missing year only = <strong>{unassignedData?.incompleteSummary.missingYearOnly ?? 0}</strong> ·
            Missing section only = <strong>{unassignedData?.incompleteSummary.missingSectionOnly ?? 0}</strong> ·
            Missing both = <strong>{unassignedData?.incompleteSummary.missingBoth ?? 0}</strong>.
          </Card>
        </TabsContent>

        {/* 6. Assignment History */}
        <TabsContent value="history">
          <Card className="overflow-hidden">
            {history.length === 0 ? (
              <EmptyState icon={History} title="No assignment history yet" description="Every HOD, class, staff, and OD reassignment is recorded here permanently." />
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Time</TableHead>
                    <TableHead>Target</TableHead>
                    <TableHead>Action</TableHead>
                    <TableHead>Department</TableHead>
                    <TableHead>Actor</TableHead>
                    <TableHead>Reason</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {history.map((h) => (
                    <TableRow key={h.id}>
                      <TableCell className="whitespace-nowrap text-xs">
                        {new Date(h.createdAt).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}
                      </TableCell>
                      <TableCell className="text-xs">{h.targetType}</TableCell>
                      <TableCell><Badge variant="muted" className="text-[10px]">{h.action}</Badge></TableCell>
                      <TableCell className="text-xs">{h.department ?? "—"}</TableCell>
                      <TableCell className="text-xs">{h.actorEmail ?? "—"}</TableCell>
                      <TableCell className="max-w-xs truncate text-xs text-muted-foreground">{h.reason ?? "—"}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
