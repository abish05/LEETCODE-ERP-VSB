import Image from "next/image";

import { cn } from "@/lib/utils";
import { APP_NAME, APP_TAGLINE, COLLEGE_SHORT } from "@/lib/constants";

/**
 * Institutional college logo artwork (`public/logo.png`).
 * Used as the primary logo across CONTROL UNIT, Student Portal, and favicon (`app/icon.png`).
 */
export function CollegeLogo({
  size = 40,
  className,
  priority = false,
}: {
  size?: number;
  className?: string;
  priority?: boolean;
}) {
  return (
    <Image
      src="/logo.png"
      alt={`${COLLEGE_SHORT} logo`}
      width={size}
      height={size}
      priority={priority}
      className={cn("object-contain", className)}
      style={{ width: size, height: "auto" }}
    />
  );
}

export function BrandLockup({
  className,
  logoSize = 32,
  tone = "light",
  collapsed = false,
  variant = "control-unit",
}: {
  className?: string;
  logoSize?: number;
  tone?: "light" | "dark";
  collapsed?: boolean;
  variant?: "control-unit" | "student";
}) {
  const isStudent = variant === "student";
  return (
    <div
      className={cn(
        "flex items-center",
        collapsed ? "justify-center" : "gap-2.5",
        className,
      )}
    >
      <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-white p-0.5 shadow-sm ring-1 ring-black/10">
        <CollegeLogo size={logoSize} priority />
      </span>
      {!collapsed ? (
        <span className="min-w-0 leading-tight">
          <span
            className={cn(
              "block truncate font-bold",
              isStudent
                ? "text-[15px] tracking-tight"
                : "text-[14px] tracking-[0.06em]",
              tone === "light" ? "text-white" : "text-foreground",
            )}
          >
            {isStudent ? "Student Portal" : APP_NAME}
          </span>
          <span
            className={cn(
              "block truncate text-[10.5px] font-medium",
              tone === "light" ? "text-white/60" : "text-muted-foreground",
            )}
          >
            {isStudent ? `${COLLEGE_SHORT} · LeetTrack` : APP_TAGLINE}
          </span>
        </span>
      ) : null}
    </div>
  );
}
