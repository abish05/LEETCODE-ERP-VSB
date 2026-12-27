"use client";

import { useState } from "react";
import { ExternalLink, Flame, Trophy } from "lucide-react";

import { DifficultyDonut, TrendChart } from "@/components/charts";
import { ErrorState } from "@/components/shared/states";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/misc";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useApi } from "@/lib/hooks";
import { formatNumber, timeAgo } from "@/lib/utils";

interface StudentLeetCodeResponse {
  leetcodeUsername: string;
  stats: {
    totalSolved: number;
    easySolved: number;
    mediumSolved: number;
    hardSolved: number;
    todaySolved: number;
    currentStreak: number;
    maxStreak: number;
    ranking: number | null;
    contestRating: number | null;
    contestsCount: number;
    totalActiveDays: number;
    acceptanceRate: number | null;
    lastSyncedAt: string | null;
  };
  periods: { today: number; week: number; month: number };
  departmentRank: { rank: number; outOf: number; department: string };
  snapshots: Array<{ date: string; todaySolved: number; totalSolved: number }>;
}

export default function StudentLeetCodePage() {
  const [days, setDays] = useState("90");
  const { data, error, isLoading, mutate } = useApi<StudentLeetCodeResponse>(
    `/api/student/leetcode?days=${days}`,
  );

  if (error) {
    return (
      <Card>
        <ErrorState message={error.message} onRetry={() => mutate()} />
      </Card>
    );
  }
  if (isLoading || !data) return <Skeleton className="h-96 w-full" />;

  const { stats, periods, departmentRank, snapshots } = data;
  const trend = snapshots.map((s) => ({
    date: s.date,
    solved: s.todaySolved,
    activeUsers: s.todaySolved > 0 ? 1 : 0,
  }));

  return (
    <div className="animate-in-up space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">My LeetCode</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Synced automatically from{" "}
            <span className="font-mono font-medium">{data.leetcodeUsername}</span> · Last
            synced {stats.lastSyncedAt ? timeAgo(stats.lastSyncedAt) : "never"}.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Select value={days} onValueChange={setDays}>
            <SelectTrigger className="w-[9rem]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="30">Last 30 days</SelectItem>
              <SelectItem value="90">Last 90 days</SelectItem>
              <SelectItem value="180">Last 180 days</SelectItem>
              <SelectItem value="365">Last 365 days</SelectItem>
            </SelectContent>
          </Select>
          <Button asChild variant="outline" size="sm">
            <a
              href={`https://leetcode.com/u/${encodeURIComponent(data.leetcodeUsername)}/`}
              target="_blank"
              rel="noopener noreferrer"
            >
              <ExternalLink className="size-3.5" />
              LeetCode
            </a>
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <MetricCard label="Total Solved" value={formatNumber(stats.totalSolved)} sub={`+${periods.month} last 30d`} />
        <MetricCard label="Department Rank" value={`#${departmentRank.rank}`} sub={`of ${departmentRank.outOf} in ${departmentRank.department}`} icon={Trophy} />
        <MetricCard label="Current Streak" value={`${stats.currentStreak} days`} sub={`Max ${stats.maxStreak} days`} icon={Flame} />
        <MetricCard label="Solved This Week" value={formatNumber(periods.week)} sub={`${periods.today} today`} />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="text-base">Daily Activity</CardTitle>
            <CardDescription>Problems solved per day from historical snapshots.</CardDescription>
          </CardHeader>
          <CardContent>
            {trend.length === 0 ? (
              <p className="py-12 text-center text-sm text-muted-foreground">
                No snapshot history recorded yet.
              </p>
            ) : (
              <TrendChart data={trend} />
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Difficulty Mix</CardTitle>
            <CardDescription>
              Easy {stats.easySolved} · Medium {stats.mediumSolved} · Hard {stats.hardSolved}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <DifficultyDonut
              easy={stats.easySolved}
              medium={stats.mediumSolved}
              hard={stats.hardSolved}
            />
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function MetricCard({
  label,
  value,
  sub,
  icon: Icon,
}: {
  label: string;
  value: string;
  sub: string;
  icon?: typeof Trophy;
}) {
  return (
    <Card className="p-4">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
            {label}
          </p>
          <p className="tabular mt-1 text-2xl font-bold">{value}</p>
          <p className="mt-0.5 text-xs text-muted-foreground">{sub}</p>
        </div>
        {Icon ? <Icon className="size-4 text-primary" /> : null}
      </div>
    </Card>
  );
}
