"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Bell,
  ChevronRight,
  LogOut,
  Menu,
  PanelLeft,
  ShieldCheck,
  UserCircle2,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useApi } from "@/lib/hooks";
import { canManageAdmins, canViewSettings, canWriteData, ROLE_META } from "@/lib/roles";
import { initials } from "@/lib/utils";
import type { CurrentAdminInfo } from "./admin-role-context";
import { NAV_SECTIONS } from "./nav-items";
import { GlobalSearch } from "./global-search";
import { SyncButton } from "./sync-button";
import { ThemeToggle } from "./theme-toggle";

function useBreadcrumb(): { section: string; title: string } {
  const pathname = usePathname();
  if (pathname.startsWith("/users/") && pathname !== "/users") {
    return { section: "Overview", title: "User Profile" };
  }
  if (pathname.startsWith("/faculty/od-approvals")) {
    return { section: "OD Management", title: "OD Approvals" };
  }
  for (const section of NAV_SECTIONS) {
    const exact = section.items.find((item) => item.href === pathname);
    if (exact) return { section: section.heading, title: exact.label };
  }
  for (const section of NAV_SECTIONS) {
    const prefix = section.items.find(
      (item) => item.deep && pathname.startsWith(`${item.href}/`),
    );
    if (prefix) return { section: section.heading, title: prefix.label };
  }
  return { section: "CONTROL UNIT", title: "Dashboard" };
}

export function Topbar({
  admin,
  collapsed = false,
  onToggleCollapsed,
  onOpenSidebar,
  signOutAction,
}: {
  admin: CurrentAdminInfo;
  collapsed?: boolean;
  onToggleCollapsed?: () => void;
  onOpenSidebar: () => void;
  signOutAction: () => Promise<void>;
}) {
  const { section, title } = useBreadcrumb();
  const roleMeta = ROLE_META[admin.role];
  const { data: unread } = useApi<{ unread: number }>(
    "/api/notifications/count",
    { refreshInterval: 60_000 },
  );
  const count = unread?.unread ?? 0;

  return (
    <header className="sticky top-0 z-30 border-b border-border bg-card/90 backdrop-blur-md">
      <div className="flex h-14 items-center gap-2.5 px-4 lg:px-6">
        <Button
          variant="ghost"
          size="icon-sm"
          onClick={onOpenSidebar}
          className="lg:hidden"
          aria-label="Open navigation"
        >
          <Menu />
        </Button>

        {onToggleCollapsed ? (
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={onToggleCollapsed}
            className="hidden text-muted-foreground hover:text-foreground lg:inline-flex"
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          >
            <PanelLeft className="size-4" />
          </Button>
        ) : null}

        <nav
          aria-label="Breadcrumb"
          className="flex min-w-0 items-center gap-1.5 text-sm"
        >
          <span className="hidden truncate text-xs font-medium text-muted-foreground sm:inline">
            {section}
          </span>
          <ChevronRight
            aria-hidden="true"
            className="hidden size-3.5 shrink-0 text-muted-foreground/60 sm:inline"
          />
          <h1 className="truncate font-semibold tracking-tight text-foreground">
            {title}
          </h1>
        </nav>

        <div className="ml-auto flex flex-1 items-center justify-end gap-2">
          <div className="hidden flex-1 justify-end md:flex">
            <GlobalSearch />
          </div>

          {canWriteData(admin.role) ? (
            <SyncButton className="hidden sm:inline-flex" />
          ) : (
            <div className="hidden items-center gap-1.5 sm:inline-flex">
              {admin.department ? (
                <Badge variant="navy" className="text-[10px]">
                  {admin.department}
                </Badge>
              ) : null}
              <Badge variant="muted" className="text-[10px]">
                Read-only
              </Badge>
            </div>
          )}

          <Button
            variant="ghost"
            size="icon-sm"
            asChild
            className="relative"
            aria-label={`Notifications${count > 0 ? ` (${count} unread)` : ""}`}
          >
            <Link href="/notifications">
              <Bell />
              {count > 0 ? (
                <span className="absolute -right-0.5 -top-0.5 grid min-w-4 place-items-center rounded-full bg-primary px-1 text-[10px] font-bold leading-4 text-primary-foreground">
                  {count > 99 ? "99+" : count}
                </span>
              ) : null}
            </Link>
          </Button>

          <ThemeToggle />

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                className="grid size-8 place-items-center rounded-full bg-navy text-[11px] font-semibold text-white ring-1 ring-border transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                aria-label="Account menu"
              >
                {initials(admin.name)}
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-64">
              <DropdownMenuLabel className="space-y-1.5 font-normal">
                <span className="block text-sm font-semibold">{admin.name}</span>
                <span className="block truncate text-xs text-muted-foreground">
                  {admin.email}
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  <Badge variant={roleMeta.badgeVariant} className="text-[10px]">
                    {roleMeta.label}
                  </Badge>
                  {admin.department ? (
                    <Badge variant="outline" className="text-[10px]">
                      {admin.department}
                    </Badge>
                  ) : null}
                </div>
              </DropdownMenuLabel>
              {canViewSettings(admin.role) || canManageAdmins(admin.role) ? (
                <DropdownMenuSeparator />
              ) : null}
              {canViewSettings(admin.role) ? (
                <DropdownMenuItem asChild>
                  <Link href="/settings">
                    <UserCircle2 />
                    Settings
                  </Link>
                </DropdownMenuItem>
              ) : null}
              {canManageAdmins(admin.role) ? (
                <DropdownMenuItem asChild>
                  <Link href="/settings/administrators">
                    <ShieldCheck />
                    Administrators
                  </Link>
                </DropdownMenuItem>
              ) : null}
              <DropdownMenuSeparator />
              <DropdownMenuItem asChild variant="destructive">
                <form action={signOutAction} className="w-full">
                  <button type="submit" className="flex w-full items-center gap-2">
                    <LogOut />
                    Sign out
                  </button>
                </form>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {/* Search drops below the bar on narrow screens. */}
      <div className="border-t border-border px-4 py-2 md:hidden">
        <GlobalSearch />
      </div>
    </header>
  );
}
