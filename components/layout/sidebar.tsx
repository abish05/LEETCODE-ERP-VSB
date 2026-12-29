"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { PanelLeftClose, PanelLeftOpen, X } from "lucide-react";

import { BrandLockup } from "@/components/brand";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { COLLEGE_LOCATION, COLLEGE_SHORT } from "@/lib/constants";

import { hasRole, type AdminRole } from "@/lib/roles";
import { NAV_SECTIONS } from "./nav-items";

function isActive(pathname: string, href: string, deep?: boolean) {
  if (pathname === href) return true;
  // "/users" should stay lit on "/users/abc", but "/analytics" must not on
  // "/analytics/staff" — only `deep` items opt into prefix matching.
  return deep ? pathname.startsWith(`${href}/`) : false;
}

export function SidebarNav({
  role,
  collapsed = false,
  onNavigate,
}: {
  role: AdminRole;
  collapsed?: boolean;
  onNavigate?: () => void;
}) {
  const pathname = usePathname();

  const visibleSections = NAV_SECTIONS.map((section) => ({
    ...section,
    items: section.items.filter(
      (item) => !item.allowedRoles || hasRole(role, item.allowedRoles),
    ),
  })).filter((section) => section.items.length > 0);

  return (
    <nav
      aria-label="Primary navigation"
      className={cn(
        "flex-1 space-y-5 overflow-y-auto scrollbar-thin py-4",
        collapsed ? "px-2.5" : "px-3",
      )}
    >
      {visibleSections.map((section) => (
        <div key={section.heading}>
          {!collapsed ? (
            <p className="px-2.5 pb-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-white/40">
              {section.heading}
            </p>
          ) : (
            <div className="mx-auto mb-2 h-px w-6 bg-white/10" aria-hidden="true" />
          )}
          <ul className="space-y-0.5">
            {section.items.map((item) => {
              const active = isActive(pathname, item.href, item.deep);
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    onClick={onNavigate}
                    title={
                      collapsed
                        ? item.comingSoon
                          ? `${item.label} (coming soon)`
                          : item.label
                        : undefined
                    }
                    aria-label={
                      item.comingSoon ? `${item.label} (coming soon)` : undefined
                    }
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "group relative flex items-center rounded-md text-[13px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3b82f6]",
                      collapsed
                        ? "justify-center p-2.5"
                        : "gap-2.5 px-2.5 py-2",
                      active
                        ? "bg-white/12 text-white"
                        : "text-white/65 hover:bg-white/7 hover:text-white",
                    )}
                  >
                    {active ? (
                      <span
                        aria-hidden="true"
                        className="absolute left-0 top-1/2 h-4 w-[3px] -translate-y-1/2 rounded-r-full bg-[#3b82f6]"
                      />
                    ) : null}
                    <item.icon
                      className={cn(
                        "size-[17px] shrink-0 transition-colors",
                        active
                          ? "text-[#60a5fa]"
                          : "text-white/45 group-hover:text-white/85",
                      )}
                    />
                    {!collapsed ? (
                      <>
                        <span className="truncate">{item.label}</span>
                        {item.comingSoon ? (
                          <span
                            aria-hidden="true"
                            className="ml-auto shrink-0 rounded-full bg-white/10 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-[0.08em] text-white/55"
                          >
                            Soon
                          </span>
                        ) : null}
                      </>
                    ) : null}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}

export function Sidebar({
  role,
  open,
  collapsed = false,
  onToggleCollapsed,
  onClose,
}: {
  role: AdminRole;
  open: boolean;
  collapsed?: boolean;
  onToggleCollapsed?: () => void;
  onClose: () => void;
}) {
  return (
    <>
      {/* Mobile scrim */}
      <div
        onClick={onClose}
        aria-hidden
        className={cn(
          "fixed inset-0 z-40 bg-slate-950/60 backdrop-blur-[2px] transition-opacity lg:hidden",
          open ? "opacity-100" : "pointer-events-none opacity-0",
        )}
      />

      <aside
        className={cn(
          "brand-gradient fixed inset-y-0 left-0 z-50 flex flex-col border-r border-white/8 transition-[transform,width] duration-200 ease-out",
          collapsed ? "w-[264px] lg:w-[72px]" : "w-[264px]",
          "lg:translate-x-0",
          open ? "translate-x-0" : "-translate-x-full",
        )}
      >
        <div
          className={cn(
            "flex h-14 items-center border-b border-white/10",
            collapsed ? "justify-center px-2" : "justify-between gap-2 px-3.5",
          )}
        >
          <Link
            href="/dashboard"
            onClick={onClose}
            className={cn("min-w-0", collapsed ? "" : "flex-1")}
            aria-label="CONTROL UNIT Dashboard"
          >
            <BrandLockup collapsed={collapsed} />
          </Link>
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={onClose}
            className="text-white/70 hover:bg-white/10 hover:text-white lg:hidden"
            aria-label="Close navigation"
          >
            <X />
          </Button>
        </div>

        <SidebarNav role={role} collapsed={collapsed} onNavigate={onClose} />

        <div
          className={cn(
            "border-t border-white/10 text-[11px] leading-relaxed text-white/45",
            collapsed ? "flex justify-center p-2.5" : "flex items-center justify-between gap-2 px-3.5 py-3",
          )}
        >
          {!collapsed ? (
            <div className="min-w-0">
              <p className="truncate font-semibold text-white/70">{COLLEGE_SHORT}</p>
              <p className="truncate text-[10px]">{COLLEGE_LOCATION}</p>
            </div>
          ) : null}
          {onToggleCollapsed ? (
            <button
              type="button"
              onClick={onToggleCollapsed}
              aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
              title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
              className="hidden size-7 shrink-0 place-items-center rounded-md text-white/55 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3b82f6] lg:grid"
            >
              {collapsed ? (
                <PanelLeftOpen className="size-4" />
              ) : (
                <PanelLeftClose className="size-4" />
              )}
            </button>
          ) : null}
        </div>
      </aside>
    </>
  );
}
