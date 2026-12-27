"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { CheckCircle2, ExternalLink, Search, Users } from "lucide-react";
import { toast } from "sonner";

import { PageHeader } from "@/components/shared/page-header";
import { Pagination } from "@/components/shared/pagination";
import { EmptyState, ErrorState, LoadingRows } from "@/components/shared/states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { mutateJson, useApi } from "@/lib/hooks";
import { buildQuery, formatNumber } from "@/lib/utils";

interface FacultyStudentRow {
  id: string;
  registerNo: string;
  name: string;
  department: string;
  year: string | null;
  section: string | null;
  leetcodeUsername: string;
  totalSolved: number;
  currentStreak: number;
  githubUrl: string | null;
  linkedinUrl: string | null;
  studentAccount: { status: string; lastLoginAt: string | null } | null;
  linkedInProfile: { profileUrl: string | null; verifiedAt: string | null } | null;
}

export default function FacultyStudentsPage() {
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [verifyingId, setVerifyingId] = useState<string | null>(null);

  async function verifyLinkedIn(userId: string) {
    setVerifyingId(userId);
    try {
      await mutateJson(`/api/faculty/linkedin/${userId}/verify`, "POST", {
        note: "Verified by faculty from student directory.",
      });
      toast.success("LinkedIn profile marked as faculty-verified.");
      await mutate();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Verification failed.");
    } finally {
      setVerifyingId(null);
    }
  }

  const query = useMemo(
    () => buildQuery({ search: search.trim(), page, pageSize: 25 }),
    [search, page],
  );

  const { data, error, isLoading, mutate } = useApi<{
    scopeMode: string;
    rows: FacultyStudentRow[];
    total: number;
    page: number;
    pageSize: number;
    pageCount: number;
  }>(`/api/faculty/students${query}`);

  const rows = data?.rows ?? [];

  return (
    <div className="animate-in-up space-y-4">
      <PageHeader
        title="My Students"
        description={
          data?.scopeMode === "assigned_students"
            ? "Showing strictly students assigned to you via FacultyStudentAssignment."
            : data?.scopeMode === "department"
              ? "Showing students in your authorized department (transition-ready for assigned-only access)."
              : "Institution-wide student directory."
        }
      />

      <Card className="p-3">
        <div className="relative max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search name, register no., LeetCode ID…"
            className="pl-9"
          />
        </div>
      </Card>

      <Card className="overflow-hidden">
        {error ? (
          <ErrorState message={error.message} onRetry={() => mutate()} />
        ) : isLoading && rows.length === 0 ? (
          <LoadingRows cols={7} rows={6} />
        ) : rows.length === 0 ? (
          <EmptyState
            icon={Users}
            title="No students found"
            description="No students match your current filter or assignment scope."
          />
        ) : (
          <>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Student</TableHead>
                  <TableHead>Dept</TableHead>
                  <TableHead>LeetCode</TableHead>
                  <TableHead className="text-right">Solved</TableHead>
                  <TableHead className="text-right">Streak</TableHead>
                  <TableHead>LinkedIn</TableHead>
                  <TableHead>Portal Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((s) => (
                  <TableRow key={s.id}>
                    <TableCell>
                      <Link href={`/users/${s.id}`} className="font-medium hover:underline">
                        {s.name}
                      </Link>
                      <p className="font-mono text-xs text-muted-foreground">{s.registerNo}</p>
                    </TableCell>
                    <TableCell className="text-xs">
                      {s.department}
                      {s.year ? ` · Y${s.year}` : ""}
                      {s.section ? `-${s.section}` : ""}
                    </TableCell>
                    <TableCell className="font-mono text-xs">{s.leetcodeUsername}</TableCell>
                    <TableCell className="tabular text-right font-semibold">
                      {formatNumber(s.totalSolved)}
                    </TableCell>
                    <TableCell className="tabular text-right">{s.currentStreak}d</TableCell>
                    <TableCell>
                      {s.linkedInProfile ? (
                        <div className="flex flex-wrap items-center gap-1.5">
                          {s.linkedInProfile.profileUrl ? (
                            <a
                              href={s.linkedInProfile.profileUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-xs text-primary hover:underline"
                            >
                              Profile <ExternalLink className="size-3" />
                            </a>
                          ) : null}
                          {s.linkedInProfile.verifiedAt ? (
                            <Badge variant="success" className="text-[10px]">
                              Verified
                            </Badge>
                          ) : (
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-6 px-2 text-[11px]"
                              disabled={verifyingId === s.id}
                              onClick={() => verifyLinkedIn(s.id)}
                            >
                              <CheckCircle2 className="size-3" />
                              {verifyingId === s.id ? "Verifying…" : "Verify"}
                            </Button>
                          )}
                        </div>
                      ) : (
                        <span className="text-xs text-muted-foreground">—</span>
                      )}
                    </TableCell>
                    <TableCell>
                      {s.studentAccount?.status === "ACTIVE" ? (
                        <Badge variant="success">Activated</Badge>
                      ) : s.studentAccount?.status === "SUSPENDED" ? (
                        <Badge variant="destructive">Suspended</Badge>
                      ) : (
                        <Badge variant="muted">Not activated</Badge>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>

            <Pagination
              page={data?.page ?? 1}
              pageSize={data?.pageSize ?? 25}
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
