"use client";

import { useState } from "react";
import { Loader2, Plus, Target, Trophy } from "lucide-react";
import { toast } from "sonner";

import { EmptyState, ErrorState } from "@/components/shared/states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress, Skeleton } from "@/components/ui/misc";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { mutateJson, useApi } from "@/lib/hooks";

interface GoalRow {
  id: string;
  title: string;
  targetType: string;
  targetValue: number;
  currentValue: number;
  endsOn: string;
  status: string;
}

interface ChallengeRow {
  id: string;
  title: string;
  description: string;
  scopeType: string;
  startsAt: string;
  endsAt: string;
  participantCount: number;
  joined: boolean;
}

export default function StudentGoalsPage() {
  const { data, error, isLoading, mutate } = useApi<{
    currentStats: { totalSolved: number; currentStreak: number; hardSolved: number };
    goals: GoalRow[];
    challenges: ChallengeRow[];
  }>("/api/student/goals");

  const [title, setTitle] = useState("");
  const [targetType, setTargetType] = useState("WEEKLY_SOLVED");
  const [targetValue, setTargetValue] = useState("15");
  const [endsOn, setEndsOn] = useState("");
  const [saving, setSaving] = useState(false);

  async function createGoal(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      await mutateJson("/api/student/goals", "POST", {
        title: title.trim(),
        targetType,
        targetValue: Number(targetValue),
        endsOn,
      });
      toast.success("Coding goal created.");
      setTitle("");
      setEndsOn("");
      await mutate();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not create goal.");
    } finally {
      setSaving(false);
    }
  }

  async function joinChallenge(challengeId: string) {
    try {
      await mutateJson("/api/student/goals", "POST", {
        action: "JOIN_CHALLENGE",
        challengeId,
      });
      toast.success("Joined coding challenge.");
      await mutate();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not join challenge.");
    }
  }

  if (error) return <Card><ErrorState message={error.message} onRetry={() => mutate()} /></Card>;
  if (isLoading || !data) return <Skeleton className="h-64 w-full" />;

  return (
    <div className="animate-in-up space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Coding Goals &amp; Challenges</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Set personal targets connected directly to your synced LeetCode progress.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">New Personal Goal</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={createGoal} className="grid gap-3 sm:grid-cols-5">
            <Input required value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Solve 15 this week" className="sm:col-span-2" />
            <Select value={targetType} onValueChange={setTargetType}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="WEEKLY_SOLVED">Problems (+delta)</SelectItem>
                <SelectItem value="TOTAL_SOLVED">Total solved (+delta)</SelectItem>
                <SelectItem value="STREAK_DAYS">Streak days</SelectItem>
                <SelectItem value="HARD_SOLVED">Hard solved</SelectItem>
              </SelectContent>
            </Select>
            <Input type="number" min={1} max={5000} required value={targetValue} onChange={(e) => setTargetValue(e.target.value)} />
            <div className="flex gap-2">
              <Input type="date" required value={endsOn} onChange={(e) => setEndsOn(e.target.value)} />
              <Button type="submit" disabled={saving} aria-label="Add goal">
                {saving ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />}
              </Button>
            </div>
            <Label className="sr-only">Target date</Label>
          </form>
        </CardContent>
      </Card>

      <div className="grid gap-4 md:grid-cols-2">
        {data.goals.length === 0 ? (
          <Card className="md:col-span-2">
            <EmptyState icon={Target} title="No coding goals yet" description="Add your first target above to track progress." />
          </Card>
        ) : (
          data.goals.map((g) => {
            const pct = Math.min(100, Math.round((g.currentValue / Math.max(1, g.targetValue)) * 100));
            return (
              <Card key={g.id}>
                <CardHeader className="pb-2">
                  <div className="flex items-center justify-between gap-2">
                    <CardTitle className="text-sm">{g.title}</CardTitle>
                    <Badge variant={pct >= 100 ? "success" : "navy"}>{pct}%</Badge>
                  </div>
                  <CardDescription>
                    {g.currentValue} / {g.targetValue} · Due {new Date(g.endsOn).toLocaleDateString("en-IN")}
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <Progress value={pct} />
                </CardContent>
              </Card>
            );
          })
        )}
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Trophy className="size-4 text-primary" /> Active Challenges
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {data.challenges.length === 0 ? (
            <p className="text-sm text-muted-foreground">No active coding challenges right now.</p>
          ) : (
            data.challenges.map((c) => (
              <div key={c.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border p-3">
                <div>
                  <p className="font-medium">{c.title}</p>
                  <p className="text-xs text-muted-foreground">{c.description} · {c.participantCount} joined</p>
                </div>
                {c.joined ? (
                  <Badge variant="success">Joined</Badge>
                ) : (
                  <Button size="sm" variant="outline" onClick={() => joinChallenge(c.id)}>Join</Button>
                )}
              </div>
            ))
          )}
        </CardContent>
      </Card>
    </div>
  );
}
