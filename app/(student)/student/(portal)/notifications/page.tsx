"use client";

import { BellOff, CheckCheck } from "lucide-react";
import { toast } from "sonner";

import { EmptyState, ErrorState } from "@/components/shared/states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/misc";
import { mutateJson, useApi } from "@/lib/hooks";
import { timeAgo } from "@/lib/utils";

interface NotifRow {
  id: string;
  category: string;
  title: string;
  message: string;
  read: boolean;
  createdAt: string;
}

export default function StudentNotificationsPage() {
  const { data, error, isLoading, mutate } = useApi<{
    rows: NotifRow[];
    unread: number;
  }>("/api/student/notifications");

  async function markAllRead() {
    try {
      await mutateJson("/api/student/notifications", "PATCH", { all: true });
      toast.success("Marked all as read.");
      await mutate();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update.");
    }
  }

  if (error) {
    return (
      <Card>
        <ErrorState message={error.message} onRetry={() => mutate()} />
      </Card>
    );
  }
  if (isLoading || !data) return <Skeleton className="h-64 w-full" />;

  return (
    <div className="animate-in-up space-y-6">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Notifications</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {data.unread} unread notification(s).
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={markAllRead} disabled={data.unread === 0}>
          <CheckCheck className="size-4" /> Mark all read
        </Button>
      </div>

      <Card className="overflow-hidden">
        {data.rows.length === 0 ? (
          <EmptyState
            icon={BellOff}
            title="All caught up"
            description="Project reviews, deployment alerts, and OD updates will appear here."
          />
        ) : (
          <ul className="divide-y divide-border">
            {data.rows.map((row) => (
              <li key={row.id} className={`p-4 ${row.read ? "opacity-70" : "bg-primary/[0.03]"}`}>
                <div className="flex items-center gap-2">
                  <p className="text-sm font-medium">{row.title}</p>
                  <Badge variant="muted" className="text-[10px]">{row.category}</Badge>
                </div>
                <p className="mt-1 text-xs text-muted-foreground">{row.message}</p>
                <p className="mt-1 text-[11px] text-muted-foreground">{timeAgo(row.createdAt)}</p>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
