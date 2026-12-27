"use client";

import { CalendarDays, Megaphone } from "lucide-react";
import { toast } from "sonner";

import { EmptyState, ErrorState } from "@/components/shared/states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/misc";
import { mutateJson, useApi } from "@/lib/hooks";

interface EventsPayload {
  events: Array<{
    id: string;
    title: string;
    organizer: string;
    category: string;
    scopeType: string;
    venue: string;
    startsAt: string;
    maxCapacity: number | null;
    registeredCount: number;
    myRegistrationStatus: string | null;
  }>;
  announcements: Array<{
    id: string;
    title: string;
    body: string;
    scopeType: string;
    priority: string;
    publishAt: string;
  }>;
}

export default function StudentEventsPage() {
  const { data, error, isLoading, mutate } = useApi<EventsPayload>("/api/student/events");

  async function toggleRegistration(eventId: string, action: "REGISTER" | "CANCEL") {
    try {
      await mutateJson("/api/student/events", "POST", { eventId, action });
      toast.success(action === "REGISTER" ? "Registered for event." : "Registration cancelled.");
      await mutate();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Action failed.");
    }
  }

  if (error) return <Card><ErrorState message={error.message} onRetry={() => mutate()} /></Card>;
  if (isLoading || !data) return <Skeleton className="h-64 w-full" />;

  return (
    <div className="animate-in-up space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Events &amp; Announcements</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Workshops, symposiums, hackathons, and official campus notices scoped to your class and department.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Megaphone className="size-4 text-primary" /> Announcements
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {data.announcements.length === 0 ? (
            <p className="text-sm text-muted-foreground">No active announcements.</p>
          ) : (
            data.announcements.map((a) => (
              <div key={a.id} className="rounded-lg border border-border p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-semibold">{a.title}</p>
                  <Badge variant={a.priority === "URGENT" ? "destructive" : a.priority === "IMPORTANT" ? "warning" : "muted"}>
                    {a.priority}
                  </Badge>
                </div>
                <p className="mt-1 text-sm text-muted-foreground">{a.body}</p>
              </div>
            ))
          )}
        </CardContent>
      </Card>

      {data.events.length === 0 ? (
        <Card>
          <EmptyState icon={CalendarDays} title="No upcoming campus events" description="Check back soon for new workshops and hackathons." />
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {data.events.map((ev) => {
            const registered = ev.myRegistrationStatus === "REGISTERED";
            return (
              <Card key={ev.id}>
                <CardHeader>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <CardTitle className="text-base">{ev.title}</CardTitle>
                      <CardDescription>{ev.organizer} · {ev.category} · {ev.venue}</CardDescription>
                    </div>
                    <Badge variant={registered ? "success" : "navy"}>
                      {registered ? "Registered" : ev.scopeType}
                    </Badge>
                  </div>
                </CardHeader>
                <CardContent className="flex items-center justify-between text-xs text-muted-foreground">
                  <span>
                    {new Date(ev.startsAt).toLocaleDateString("en-IN", { dateStyle: "medium" })} · {ev.registeredCount}
                    {ev.maxCapacity ? `/${ev.maxCapacity}` : ""} going
                  </span>
                  {registered ? (
                    <Button size="sm" variant="outline" onClick={() => toggleRegistration(ev.id, "CANCEL")}>Cancel</Button>
                  ) : (
                    <Button size="sm" onClick={() => toggleRegistration(ev.id, "REGISTER")}>Register</Button>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
