"use client";

import { useState } from "react";
import { AlertTriangle, CalendarCheck, Clock, Info, Plane } from "lucide-react";

import { ErrorState } from "@/components/shared/states";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/misc";
import { useApi } from "@/lib/hooks";
import { formatDateTime } from "@/lib/utils";

interface Summary {
  countedDays: number;
  presentDays: number;
  absentDays: number;
  unmappedDays: number;
  excludedDays: number;
  percentage: number | null;
  isShort: boolean;
}

interface Response {
  month: string;
  lastUpdatedAt: string | null;
  policy: {
    shortagePercent: number;
    approvedOdCountsPresent: boolean;
    isOfficial: boolean;
    note: string;
  };
  shortageWarningSuppressed?: boolean;
  monthSummary: Summary;
  yearSummary: Summary;
  shortageWarning: boolean;
  days: Array<{
    date: string;
    status: string;
    sourceStatus: string;
    onDuty: boolean;
    odEvent: string | null;
  }>;
}

const TONE: Record<string, "success" | "destructive" | "warning" | "navy" | "muted"> = {
  PRESENT: "success",
  ON_DUTY: "navy",
  ABSENT: "destructive",
  LEAVE: "warning",
  HOLIDAY: "muted",
  WEEKLY_OFF: "muted",
  HALF_DAY: "warning",
  UNMAPPED: "warning",
};

export default function StudentAttendancePage() {
  const now = new Date(Date.now() + 5.5 * 3600_000);
  const [month, setMonth] = useState(now.toISOString().slice(0, 7));

  const { data, error, isLoading, mutate } = useApi<Response>(
    `/api/student/attendance?month=${month}`,
  );

  return (
    <div className="animate-in-up">
      <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="text-xl font-bold tracking-tight sm:text-2xl">My Attendance</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Your own biometric attendance as published by the college office.
          </p>
        </div>
        <Input
          type="month"
          value={month}
          onChange={(e) => setMonth(e.target.value)}
          aria-label="Month"
          className="w-[11rem]"
        />
      </div>

      {error ? (
        <Card><ErrorState message={error.message} onRetry={() => mutate()} /></Card>
      ) : isLoading && !data ? (
        <Skeleton className="h-64 w-full" />
      ) : !data ? null : (
        <>
          {data.lastUpdatedAt ? (
            <p className="mb-4 flex items-center gap-2 text-xs text-muted-foreground">
              <Clock className="size-3.5" />
              Last updated {formatDateTime(data.lastUpdatedAt)}
            </p>
          ) : (
            <p className="mb-4 text-xs text-muted-foreground">
              No attendance has been published yet.
            </p>
          )}

          {data.shortageWarning && !data.shortageWarningSuppressed ? (
            <div className="mb-4 flex flex-wrap items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/8 px-4 py-2.5 text-sm">
              <AlertTriangle className="size-4 shrink-0 text-destructive" />
              <span className="text-destructive">
                Your attendance this academic year is below the {data.policy.shortagePercent}%
                requirement. Speak to your class staff.
              </span>
            </div>
          ) : null}

          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {[
              { label: "This month", s: data.monthSummary },
              { label: "This year", s: data.yearSummary },
            ].map(({ label, s }) => (
              <Card key={label} className="p-4">
                <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                  {label}
                </p>
                <p className="tabular mt-2 text-2xl font-bold">
                  {s.percentage === null ? "—" : `${s.percentage}%`}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {s.presentDays} of {s.countedDays} day(s)
                </p>
              </Card>
            ))}
            <Card className="p-4">
              <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                Absent (month)
              </p>
              <p className="tabular mt-2 text-2xl font-bold text-destructive">
                {data.monthSummary.absentDays}
              </p>
            </Card>
            <Card className="p-4">
              <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                Not yet confirmed
              </p>
              <p className="tabular mt-2 text-2xl font-bold text-amber-600 dark:text-amber-400">
                {data.monthSummary.unmappedDays}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">excluded from totals</p>
            </Card>
          </div>

          {data.monthSummary.unmappedDays > 0 ? (
            <p className="mt-4 flex items-start gap-2 rounded-lg border border-border bg-secondary/40 px-4 py-2.5 text-xs text-muted-foreground">
              <Info className="mt-0.5 size-3.5 shrink-0" />
              {data.policy.note}
            </p>
          ) : null}

          <Card className="mt-4">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <CalendarCheck className="size-4" />
                Daily record — {data.month}
              </CardTitle>
              <CardDescription>
                {data.policy.approvedOdCountsPresent
                  ? "Approved On-Duty days count towards your attendance."
                  : "Approved On-Duty days are shown but do not count as present."}
              </CardDescription>
            </CardHeader>
            <CardContent>
              {data.days.length === 0 ? (
                <p className="py-8 text-center text-sm text-muted-foreground">
                  Nothing published for this month.
                </p>
              ) : (
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
                  {data.days.map((d) => (
                    <div
                      key={d.date}
                      className="rounded-lg border border-border p-2.5 text-center"
                      title={`Source status: ${d.sourceStatus}`}
                    >
                      <p className="text-xs font-semibold">{d.date.slice(8)}</p>
                      <p className="text-[10px] text-muted-foreground">
                        {new Date(`${d.date}T00:00:00Z`).toLocaleDateString("en-IN", {
                          weekday: "short",
                        })}
                      </p>
                      <Badge variant={TONE[d.status] ?? "muted"} className="mt-1.5 text-[10px]">
                        {d.status.replace(/_/g, " ")}
                      </Badge>
                      {d.onDuty ? (
                        <p className="mt-1 flex items-center justify-center gap-1 text-[10px] text-muted-foreground">
                          <Plane className="size-3" />
                          {d.odEvent ?? "OD"}
                        </p>
                      ) : null}
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
