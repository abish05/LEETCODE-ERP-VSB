"use client";

import { useState } from "react";
import { AlertTriangle, CheckCircle2, Loader2, RefreshCw, Save, Server } from "lucide-react";
import { toast } from "sonner";

import { PageHeader } from "@/components/shared/page-header";
import { EmptyState, ErrorState } from "@/components/shared/states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import { DEFAULT_ATTENDANCE_POLICY } from "@/lib/attendance-calc";
import { mutateJson, useApi } from "@/lib/hooks";
import { formatDateTime, formatNumber } from "@/lib/utils";

const SYNC_TYPES = [
  { value: "TODAY", label: "Today" },
  { value: "YESTERDAY", label: "Yesterday" },
  { value: "CUSTOM", label: "Custom date range" },
  { value: "MONTHLY", label: "Whole month" },
  { value: "HISTORICAL", label: "Initial historical load" },
  { value: "INCREMENTAL", label: "Incremental" },
] as const;

const STATUSES = [
  "PRESENT", "ABSENT", "LEAVE", "HOLIDAY", "WEEKLY_OFF", "ON_DUTY", "HALF_DAY", "UNMAPPED",
] as const;

interface Job {
  id: string; status: string; syncType: string;
  dateFrom: string; dateTo: string; requestedBy: string;
  startedAt: string; finishedAt: string | null; durationMs: number;
  totalFetched: number; totalProcessed: number; totalPublished: number;
  duplicatesSkipped: number; unmappedRecords: number;
  failedRecords: number; deviceErrors: number;
  errorSummary: string | null; message: string | null;
}

interface SyncResponse {
  active: { id: string; status: string; lastHeartbeat: string | null; agentHostname: string | null } | null;
  unmappedStatusCodes: number;
  jobs: Job[];
}

interface Mapping {
  id: string; sourceCode: string; normalizedStatus: string;
  isUnmapped: boolean; countsAsPresent: boolean; countsTowardTotal: boolean;
  label: string | null; updatedBy: string | null;
}

function badgeFor(status: string) {
  if (status === "SUCCESS") return "success" as const;
  if (status === "PARTIAL") return "warning" as const;
  if (status === "FAILED" || status === "CANCELLED") return "destructive" as const;
  return "navy" as const;
}

export function AttendanceSyncView() {
  const [syncType, setSyncType] = useState<string>("TODAY");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [starting, setStarting] = useState(false);

  // Poll while a run is in flight so progress is genuinely live.
  const { data, error, isLoading, mutate } = useApi<SyncResponse>("/api/attendance/sync", {
    refreshInterval: 5000,
  });
  const { data: mappingData, mutate: refreshMappings } =
    useApi<{ rows: Mapping[]; unmappedCount: number }>("/api/attendance/mappings");

  const [draft, setDraft] = useState<Record<string, string>>({});
  const [savingMap, setSavingMap] = useState(false);

  const needsRange = ["CUSTOM", "HISTORICAL", "INCREMENTAL"].includes(syncType);

  async function startSync() {
    setStarting(true);
    try {
      const body: Record<string, string> = { syncType };
      if (needsRange || syncType === "MONTHLY") {
        if (needsRange && (!dateFrom || !dateTo)) {
          toast.error("Choose both a start and an end date.");
          return;
        }
        if (dateFrom) body.dateFrom = dateFrom;
        if (dateTo) body.dateTo = dateTo;
      }
      const result = await mutateJson<{ jobId: string; message: string }>(
        "/api/attendance/sync", "POST", body,
      );
      toast.success(result.message);
      mutate();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not queue the synchronization.");
    } finally {
      setStarting(false);
    }
  }

  async function saveMappings() {
    const entries = Object.entries(draft);
    if (entries.length === 0) {
      toast.error("Nothing changed.");
      return;
    }
    setSavingMap(true);
    try {
      await mutateJson("/api/attendance/mappings", "PUT", {
        entries: entries.map(([sourceCode, normalizedStatus]) => ({
          sourceCode,
          normalizedStatus,
          // Derived from the policy rather than a second hardcoded copy: these
          // two columns are documentation, and they must not drift from the
          // lists the calculation actually uses.
          countsAsPresent: (DEFAULT_ATTENDANCE_POLICY.presentStatuses as readonly string[]).includes(
            normalizedStatus,
          ),
          countsTowardTotal: (
            DEFAULT_ATTENDANCE_POLICY.countableStatuses as readonly string[]
          ).includes(normalizedStatus),
        })),
      });
      toast.success(`Confirmed ${entries.length} status code(s).`);
      setDraft({});
      refreshMappings();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not save the mapping.");
    } finally {
      setSavingMap(false);
    }
  }

  const active = data?.active ?? null;

  return (
    <div className="animate-in-up">
      <PageHeader
        title="Attendance Synchronization"
        description="Collect the whole college's biometric attendance from the central eTimeTrackLite source, validate it, and publish it."
      />

      {(mappingData?.unmappedCount ?? 0) > 0 ? (
        <div className="mb-4 flex flex-wrap items-center gap-2 rounded-lg border border-amber-500/30 bg-amber-500/8 px-4 py-2.5 text-sm">
          <AlertTriangle className="size-4 shrink-0 text-amber-600" />
          <span className="text-amber-800 dark:text-amber-200">
            {mappingData?.unmappedCount} source status code(s) are still unconfirmed.
            Days carrying them publish as <strong>Unmapped</strong> and are left out
            of every percentage until you confirm what they mean below.
          </span>
        </div>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <RefreshCw className="size-4" />
              Sync entire college
            </CardTitle>
            <CardDescription>
              One action covers every department, year, section, student and
              biometric device for the chosen dates. Devices are not selected
              individually — the central source already holds them all.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="syncType">What to synchronize</Label>
              <Select value={syncType} onValueChange={setSyncType}>
                <SelectTrigger id="syncType"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {SYNC_TYPES.map((t) => (
                    <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {needsRange || syncType === "MONTHLY" ? (
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-2">
                  <Label htmlFor="from">{syncType === "MONTHLY" ? "Any date in the month" : "From"}</Label>
                  <Input id="from" type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} />
                </div>
                {needsRange ? (
                  <div className="space-y-2">
                    <Label htmlFor="to">To</Label>
                    <Input id="to" type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} />
                  </div>
                ) : null}
              </div>
            ) : null}

            <Button onClick={startSync} disabled={starting || Boolean(active)} size="lg" className="w-full">
              {starting ? <Loader2 className="animate-spin" /> : <RefreshCw />}
              {active ? `A sync is already ${active.status}` : "SYNC ENTIRE COLLEGE"}
            </Button>

            {active ? (
              <p className="flex items-center gap-2 text-xs text-muted-foreground">
                <Server className="size-3.5" />
                Agent {active.agentHostname ?? "—"} · last contact{" "}
                {active.lastHeartbeat ? formatDateTime(active.lastHeartbeat) : "not yet"}
              </p>
            ) : (
              <p className="text-xs text-muted-foreground">
                The campus attendance agent picks the job up within about 30 seconds.
                Nothing is published unless the full range validates.
              </p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Source status mapping</CardTitle>
            <CardDescription>
              Confirm what each eSSL code means. Nothing is assumed — an
              unconfirmed code never becomes Present or Absent.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="max-h-72 overflow-y-auto scrollbar-thin rounded-lg border border-border">
              <Table>
                <TableHeader className="sticky top-0">
                  <TableRow>
                    <TableHead>Code</TableHead>
                    <TableHead>Means</TableHead>
                    <TableHead className="w-24">State</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(mappingData?.rows ?? []).map((row) => (
                    <TableRow key={row.id}>
                      <TableCell className="font-mono font-semibold">{row.sourceCode}</TableCell>
                      <TableCell>
                        <Select
                          value={draft[row.sourceCode] ?? row.normalizedStatus}
                          onValueChange={(v) => setDraft((d) => ({ ...d, [row.sourceCode]: v }))}
                        >
                          <SelectTrigger className="h-8"><SelectValue /></SelectTrigger>
                          <SelectContent>
                            {STATUSES.map((s) => (
                              <SelectItem key={s} value={s}>{s.replace(/_/g, " ")}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </TableCell>
                      <TableCell>
                        <Badge variant={row.isUnmapped ? "warning" : "success"}>
                          {row.isUnmapped ? "unconfirmed" : "confirmed"}
                        </Badge>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            <Button onClick={saveMappings} disabled={savingMap || Object.keys(draft).length === 0} className="w-full">
              {savingMap ? <Loader2 className="animate-spin" /> : <Save />}
              Confirm {Object.keys(draft).length || ""} mapping(s)
            </Button>
          </CardContent>
        </Card>
      </div>

      <Card className="mt-4 overflow-hidden">
        <CardHeader>
          <CardTitle>Synchronization history</CardTitle>
          <CardDescription>Every run, who started it, and exactly what it did.</CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          {error ? (
            <ErrorState message={error.message} onRetry={() => mutate()} />
          ) : isLoading && !data ? (
            <EmptyState icon={RefreshCw} title="Loading…" />
          ) : (data?.jobs.length ?? 0) === 0 ? (
            <EmptyState
              icon={CheckCircle2}
              title="No synchronization has run yet"
              description="Press SYNC ENTIRE COLLEGE above to collect the first batch."
            />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Started</TableHead>
                  <TableHead>Range</TableHead>
                  <TableHead>By</TableHead>
                  <TableHead className="text-right">Fetched</TableHead>
                  <TableHead className="text-right">Published</TableHead>
                  <TableHead className="text-right">Dupes</TableHead>
                  <TableHead className="text-right">Unmapped</TableHead>
                  <TableHead className="text-right">Failed</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data!.jobs.map((job) => (
                  <TableRow key={job.id}>
                    <TableCell className="whitespace-nowrap text-xs">{formatDateTime(job.startedAt)}</TableCell>
                    <TableCell className="whitespace-nowrap text-xs">
                      {job.dateFrom === job.dateTo ? job.dateFrom : `${job.dateFrom} → ${job.dateTo}`}
                    </TableCell>
                    <TableCell className="text-xs">{job.requestedBy}</TableCell>
                    <TableCell className="tabular text-right">{formatNumber(job.totalFetched)}</TableCell>
                    <TableCell className="tabular text-right font-semibold">{formatNumber(job.totalPublished)}</TableCell>
                    <TableCell className="tabular text-right text-muted-foreground">{formatNumber(job.duplicatesSkipped)}</TableCell>
                    <TableCell className="tabular text-right text-amber-600 dark:text-amber-400">{formatNumber(job.unmappedRecords)}</TableCell>
                    <TableCell className="tabular text-right text-destructive">{formatNumber(job.failedRecords)}</TableCell>
                    <TableCell>
                      <Badge variant={badgeFor(job.status)} title={job.errorSummary ?? job.message ?? undefined}>
                        {job.status}
                      </Badge>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
