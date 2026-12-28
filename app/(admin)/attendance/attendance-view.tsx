"use client";

import { useMemo, useState } from "react";
import { AlertTriangle, CalendarCheck, Clock, TrendingDown, Users } from "lucide-react";

import { PageHeader } from "@/components/shared/page-header";
import { StatCard } from "@/components/shared/stat-card";
import { EmptyState, ErrorState, LoadingRows } from "@/components/shared/states";
import { Badge } from "@/components/ui/badge";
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
import { useApi } from "@/lib/hooks";
import { formatDateTime } from "@/lib/utils";

interface StudentSummary {
  countedDays: number;
  presentDays: number;
  absentDays: number;
  unmappedDays: number;
  excludedDays: number;
  percentage: number | null;
  isShort: boolean;
}

interface ReportResponse {
  scope: string;
  from: string;
  to: string;
  department: string | null;
  policy: {
    shortagePercent: number;
    approvedOdCountsPresent: boolean;
    isOfficial: boolean;
    source: { id: string; name: string; version: number } | null;
  };
  lastPublishedAt: string | null;
  averagePercentage: number | null;
  shortageCount: number;
  students: Array<{
    id: string;
    name: string;
    registerNo: string;
    department: string;
    year: string | null;
    section: string | null;
    summary: StudentSummary | null;
  }>;
}

/** IST-anchored first/last day of the current month. */
function monthBounds(): { from: string; to: string } {
  const now = new Date(Date.now() + 5.5 * 3600_000);
  const y = now.getUTCFullYear();
  const m = now.getUTCMonth();
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  const mm = String(m + 1).padStart(2, "0");
  return { from: `${y}-${mm}-01`, to: `${y}-${mm}-${String(last).padStart(2, "0")}` };
}

/**
 * The single attendance dashboard.
 *
 * Principal, HOD and Class Staff all render this; which students appear is
 * decided server-side by the caller's permission scope, so the component has
 * no scoping logic of its own to get wrong.
 */
export function AttendanceView({ title, description }: { title: string; description: string }) {
  const bounds = useMemo(monthBounds, []);
  const [from, setFrom] = useState(bounds.from);
  const [to, setTo] = useState(bounds.to);

  const { data, error, isLoading, mutate } = useApi<ReportResponse>(
    `/api/attendance/report?from=${from}&to=${to}`,
  );

  const students = data?.students ?? [];
  const withData = students.filter((s) => (s.summary?.countedDays ?? 0) > 0);
  const unmappedTotal = students.reduce((n, s) => n + (s.summary?.unmappedDays ?? 0), 0);

  return (
    <div className="animate-in-up">
      <PageHeader
        title={title}
        description={description}
        actions={
          <>
            <Input
              type="date"
              value={from}
              max={to}
              onChange={(e) => setFrom(e.target.value)}
              aria-label="From date"
              className="w-[10.5rem]"
            />
            <Input
              type="date"
              value={to}
              min={from}
              onChange={(e) => setTo(e.target.value)}
              aria-label="To date"
              className="w-[10.5rem]"
            />
          </>
        }
      />

      {data?.lastPublishedAt ? (
        <p className="mb-4 flex items-center gap-2 text-xs text-muted-foreground">
          <Clock className="size-3.5" />
          Last published {formatDateTime(data.lastPublishedAt)}
        </p>
      ) : null}

      {data && !data.policy.isOfficial ? (
        <div className="mb-4 flex flex-wrap items-center gap-2 rounded-lg border border-amber-500/30 bg-amber-500/8 px-4 py-2.5 text-sm">
          <AlertTriangle className="size-4 shrink-0 text-amber-600" />
          <span className="text-amber-800 dark:text-amber-200">
            <strong>Provisional figures.</strong> No attendance policy has been
            approved yet, so these percentages use a default {data.policy.shortagePercent}%
            threshold. Do not issue this as an official shortage list.
          </span>
        </div>
      ) : data?.policy.source ? (
        <p className="mb-4 text-xs text-muted-foreground">
          Policy: {data.policy.source.name} (v{data.policy.source.version}) ·
          minimum {data.policy.shortagePercent}%
        </p>
      ) : null}

      {unmappedTotal > 0 ? (
        <div className="mb-4 flex flex-wrap items-center gap-2 rounded-lg border border-amber-500/30 bg-amber-500/8 px-4 py-2.5 text-sm">
          <AlertTriangle className="size-4 shrink-0 text-amber-600" />
          <span className="text-amber-800 dark:text-amber-200">
            {unmappedTotal} day(s) carry a source status that has not been confirmed
            yet. They are excluded from every percentage below until an
            administrator maps the code.
          </span>
        </div>
      ) : null}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Students" value={students.length} icon={Users} accent="navy" loading={isLoading} />
        <StatCard
          label="Average Attendance"
          value={data?.averagePercentage === null || data?.averagePercentage === undefined ? "—" : `${data.averagePercentage}%`}
          hint={`${withData.length} with recorded days`}
          icon={CalendarCheck}
          accent="success"
          loading={isLoading}
        />
        <StatCard
          label="Shortage"
          value={data?.shortageCount ?? 0}
          hint={`below ${data?.policy.shortagePercent ?? 75}%`}
          icon={TrendingDown}
          accent="hard"
          loading={isLoading}
        />
        <StatCard label="Unconfirmed Days" value={unmappedTotal} hint="excluded from totals" icon={AlertTriangle} accent="gold" loading={isLoading} />
      </div>

      <Card className="mt-4 overflow-hidden">
        {error ? (
          <ErrorState message={error.message} onRetry={() => mutate()} />
        ) : isLoading && students.length === 0 ? (
          <LoadingRows cols={7} />
        ) : students.length === 0 ? (
          <EmptyState
            icon={CalendarCheck}
            title="No attendance to show"
            description="Either no students fall in your scope, or no attendance has been published for this range yet."
          />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Register No</TableHead>
                <TableHead>Name</TableHead>
                <TableHead>Class</TableHead>
                <TableHead className="text-right">Present</TableHead>
                <TableHead className="text-right">Absent</TableHead>
                <TableHead className="text-right">Counted</TableHead>
                <TableHead className="text-right">Unconfirmed</TableHead>
                <TableHead className="text-right">Attendance</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {students.map((s) => (
                <TableRow key={s.id}>
                  <TableCell className="font-mono text-xs">{s.registerNo}</TableCell>
                  <TableCell className="font-medium">{s.name}</TableCell>
                  <TableCell className="whitespace-nowrap text-sm text-muted-foreground">
                    {s.department}
                    {s.year ? ` · Y${s.year}` : ""}
                    {s.section ? `-${s.section}` : ""}
                  </TableCell>
                  <TableCell className="tabular text-right">{s.summary?.presentDays ?? 0}</TableCell>
                  <TableCell className="tabular text-right">{s.summary?.absentDays ?? 0}</TableCell>
                  <TableCell className="tabular text-right text-muted-foreground">
                    {s.summary?.countedDays ?? 0}
                  </TableCell>
                  <TableCell className="tabular text-right text-amber-600 dark:text-amber-400">
                    {s.summary?.unmappedDays ?? 0}
                  </TableCell>
                  <TableCell className="text-right">
                    {s.summary?.percentage === null || s.summary === null ? (
                      <span className="text-xs text-muted-foreground">no data</span>
                    ) : (
                      <Badge variant={s.summary.isShort ? "destructive" : "success"}>
                        {s.summary.percentage}%
                      </Badge>
                    )}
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
