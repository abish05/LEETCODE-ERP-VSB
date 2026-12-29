import type { LucideIcon } from "lucide-react";
import { Clock } from "lucide-react";

import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";

/**
 * An honest placeholder for a module that is planned but not built.
 *
 * It states plainly that nothing is recorded yet, so nobody reads an empty
 * screen as "no books issued" or "no fees due" when the truth is that the
 * module has never run. The planned list is what the module will do, not a
 * claim about what it does.
 */
export function ComingSoon({
  title,
  description,
  icon: Icon,
  planned,
  note,
}: {
  title: string;
  description: string;
  icon: LucideIcon;
  planned: readonly string[];
  note?: string;
}) {
  return (
    <div>
      <PageHeader
        title={title}
        description={description}
        actions={
          <Badge variant="warning" className="gap-1.5">
            <Clock className="size-3.5" />
            Coming soon
          </Badge>
        }
      />

      <Card>
        <CardContent className="flex flex-col items-center gap-5 px-6 py-12 text-center">
          <span className="grid size-14 place-items-center rounded-full bg-secondary text-muted-foreground">
            <Icon className="size-7" />
          </span>

          <div className="max-w-md">
            <p className="font-semibold">This module is not available yet</p>
            <p className="mt-1 text-sm text-muted-foreground">
              {note ??
                "Nothing is being recorded here. The screen is a placeholder for a module scheduled for a later phase."}
            </p>
          </div>

          <div className="w-full max-w-md text-left">
            <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
              Planned
            </p>
            <ul className="space-y-1.5">
              {planned.map((item) => (
                <li
                  key={item}
                  className="flex items-start gap-2.5 text-sm text-muted-foreground"
                >
                  <span
                    aria-hidden="true"
                    className="mt-[7px] size-1.5 shrink-0 rounded-full bg-muted-foreground/40"
                  />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
