import Image from "next/image";

import { cn } from "@/lib/utils";
import { APP_NAME, APP_TAGLINE, COLLEGE_SHORT } from "@/lib/constants";

/**
 * Geometric CONTROL UNIT monogram mark (`CU` in deep navy + electric blue).
 * Renders crisply at sidebar, topbar, login, and compact icon sizes.
 */
export function ControlUnitMark({
  size = 36,
  className,
}: {
  size?: number;
  className?: string;
}) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 64 64"
      width={size}
      height={size}
      fill="none"
      aria-hidden="true"
      className={cn("shrink-0", className)}
    >
      <rect width="64" height="64" rx="14" fill="#0B1F3A" />
      <rect
        x="3"
        y="3"
        width="58"
        height="58"
        rx="11"
        stroke="#2563EB"
        strokeOpacity="0.55"
        strokeWidth="2"
      />
      <path
        d="M29.5 22.5C27.2 20.4 24.4 19.5 21.3 19.5C14.7 19.5 10.5 24.6 10.5 32C10.5 39.4 14.7 44.5 21.3 44.5C24.6 44.5 27.5 43.4 29.8 41.1"
        stroke="#FFFFFF"
        strokeWidth="5.2"
        strokeLinecap="round"
      />
      <path
        d="M36 20V35.2C36 40.6 39.2 44.5 44.8 44.5C50.4 44.5 53.5 40.6 53.5 35.2V20"
        stroke="#3B82F6"
        strokeWidth="5.2"
        strokeLinecap="round"
      />
    </svg>
  );
}

/**
 * Institutional college crest artwork (`public/logo.jpg`).
 * Retained for official college reports and Student Portal chrome.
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
      src="/logo.jpg"
      alt={`${COLLEGE_SHORT} crest`}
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
  logoSize = 36,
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
  if (variant === "student") {
    return (
      <div className={cn("flex items-center gap-3", className)}>
        <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-white p-1 shadow-sm ring-1 ring-black/5">
          <CollegeLogo size={logoSize} priority />
        </span>
        {!collapsed ? (
          <span className="min-w-0 leading-tight">
            <span
              className={cn(
                "block truncate text-[15px] font-bold tracking-tight",
                tone === "light" ? "text-white" : "text-foreground",
              )}
            >
              Student Portal
            </span>
            <span
              className={cn(
                "block truncate text-[11px]",
                tone === "light" ? "text-white/60" : "text-muted-foreground",
              )}
            >
              {COLLEGE_SHORT} · LeetTrack
            </span>
          </span>
        ) : null}
      </div>
    );
  }

  return (
    <div
      className={cn(
        "flex items-center",
        collapsed ? "justify-center" : "gap-2.5",
        className,
      )}
    >
      <span className="grid size-9 shrink-0 place-items-center rounded-lg shadow-sm ring-1 ring-white/15">
        <ControlUnitMark size={36} />
      </span>
      {!collapsed ? (
        <span className="min-w-0 leading-tight">
          <span
            className={cn(
              "block truncate text-[14px] font-bold tracking-[0.06em]",
              tone === "light" ? "text-white" : "text-foreground",
            )}
          >
            {APP_NAME}
          </span>
          <span
            className={cn(
              "block truncate text-[10.5px] font-medium",
              tone === "light" ? "text-white/55" : "text-muted-foreground",
            )}
          >
            {APP_TAGLINE}
          </span>
        </span>
      ) : null}
    </div>
  );
}
