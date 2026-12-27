"use client";

import { BookOpen, Calendar, ExternalLink } from "lucide-react";

import { EmptyState, ErrorState } from "@/components/shared/states";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/misc";
import { useApi } from "@/lib/hooks";

interface AcademicsPayload {
  classInfo: {
    id: string;
    label: string;
    academicYearLabel: string;
    subjects: Array<{
      id: string;
      code: string;
      name: string;
      credits: number | null;
      termName: string;
      timetable: Array<{ id: string; dayOfWeek: number; startTime: string; endTime: string; room: string | null }>;
      resources: Array<{ id: string; title: string; resourceType: string; externalUrl: string | null }>;
    }>;
  } | null;
  events: Array<{
    id: string;
    title: string;
    category: string;
    startsAt: string;
    endsAt: string;
    description: string | null;
  }>;
}

const DAYS = ["", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export default function StudentAcademicsPage() {
  const { data, error, isLoading, mutate } = useApi<AcademicsPayload>("/api/student/academics");

  if (error) return <Card><ErrorState message={error.message} onRetry={() => mutate()} /></Card>;
  if (isLoading || !data) return <Skeleton className="h-64 w-full" />;

  return (
    <div className="animate-in-up space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Academics</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {data.classInfo
            ? `${data.classInfo.label} · ${data.classInfo.academicYearLabel}`
            : "Subjects, timetable, study resources, and academic calendar."}
        </p>
      </div>

      {!data.classInfo || data.classInfo.subjects.length === 0 ? (
        <Card>
          <EmptyState
            icon={BookOpen}
            title="No subjects mapped yet"
            description="Your department will publish class subjects, timetable slots, and study resources here."
          />
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {data.classInfo.subjects.map((sub) => (
            <Card key={sub.id}>
              <CardHeader>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <CardTitle className="text-base">{sub.name}</CardTitle>
                    <CardDescription>{sub.code} · {sub.termName}</CardDescription>
                  </div>
                  {sub.credits ? <Badge variant="muted">{sub.credits} cr</Badge> : null}
                </div>
              </CardHeader>
              <CardContent className="space-y-3 text-xs">
                {sub.timetable.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5">
                    {sub.timetable.map((t) => (
                      <Badge key={t.id} variant="navy" className="text-[10px]">
                        {DAYS[t.dayOfWeek] ?? "Day"} {t.startTime}–{t.endTime}{t.room ? ` · ${t.room}` : ""}
                      </Badge>
                    ))}
                  </div>
                ) : null}
                {sub.resources.length > 0 ? (
                  <ul className="space-y-1 border-t border-border pt-2">
                    {sub.resources.map((r) => (
                      <li key={r.id} className="flex items-center justify-between">
                        <span>{r.title}</span>
                        {r.externalUrl ? (
                          <a href={r.externalUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-primary hover:underline">
                            Open <ExternalLink className="size-3" />
                          </a>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                ) : null}
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Calendar className="size-4 text-primary" /> Academic Calendar
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {data.events.length === 0 ? (
            <p className="text-sm text-muted-foreground">No upcoming academic events.</p>
          ) : (
            data.events.map((ev) => (
              <div key={ev.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border px-3 py-2 text-sm">
                <div>
                  <p className="font-medium">{ev.title}</p>
                  {ev.description ? <p className="text-xs text-muted-foreground">{ev.description}</p> : null}
                </div>
                <div className="flex items-center gap-2">
                  <Badge variant="muted" className="text-[10px]">{ev.category}</Badge>
                  <span className="text-xs text-muted-foreground">
                    {new Date(ev.startsAt).toLocaleDateString("en-IN", { dateStyle: "medium" })}
                  </span>
                </div>
              </div>
            ))
          )}
        </CardContent>
      </Card>
    </div>
  );
}
