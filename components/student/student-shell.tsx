"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Award,
  BedDouble,
  BookMarked,
  Bus,
  CalendarCheck,
  Bell,
  BookOpen,
  Briefcase,
  CalendarDays,
  Code2,
  FolderGit2,
  Globe,
  LayoutDashboard,
  Linkedin,
  LogOut,
  Menu,
  Plane,
  Target,
  User,
  Wallet,
  X,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";

import { BrandLockup } from "@/components/brand";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn, initials } from "@/lib/utils";

interface StudentNavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  /** Planned but not built; the nav marks it and the page says so. */
  comingSoon?: boolean;
}

const STUDENT_NAV: StudentNavItem[] = [
  { href: "/student/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/student/profile", label: "My Profile", icon: User },
  { href: "/student/leetcode", label: "My LeetCode", icon: Code2 },
  { href: "/student/goals", label: "Coding Goals", icon: Target },
  { href: "/student/academics", label: "Academics", icon: BookOpen },
  { href: "/student/attendance", label: "My Attendance", icon: CalendarCheck },
  { href: "/student/github", label: "My GitHub", icon: FolderGit2 },
  { href: "/student/linkedin", label: "My LinkedIn", icon: Linkedin },
  { href: "/student/projects", label: "My Projects", icon: Briefcase },
  { href: "/student/deployments", label: "Deployments", icon: Globe },
  { href: "/student/portfolio", label: "My Portfolio", icon: User },
  { href: "/student/placements", label: "Placements", icon: Briefcase },
  { href: "/student/certificates", label: "Certificates", icon: Award },
  { href: "/student/events", label: "Events & Notices", icon: CalendarDays },
  { href: "/student/od", label: "OD Applications", icon: Plane },
  { href: "/student/notifications", label: "Notifications", icon: Bell },
  // Planned modules. The links resolve to a page that says the module is not
  // built, so an empty screen is never read as "no dues" or "no books issued".
  { href: "/student/fees", label: "Fee Status", icon: Wallet, comingSoon: true },
  { href: "/student/library", label: "Library", icon: BookMarked, comingSoon: true },
  { href: "/student/hostel", label: "Hostel", icon: BedDouble, comingSoon: true },
  { href: "/student/transport", label: "Transport", icon: Bus, comingSoon: true },
];

export function StudentShell({
  student,
  children,
}: {
  student: { name: string; registerNo: string; department: string };
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();

  useEffect(() => setOpen(false), [pathname]);

  return (
    <div className="min-h-dvh bg-background">
      {/* Mobile scrim */}
      <div
        onClick={() => setOpen(false)}
        aria-hidden
        className={cn(
          "fixed inset-0 z-40 bg-slate-950/60 backdrop-blur-[2px] transition-opacity lg:hidden",
          open ? "opacity-100" : "pointer-events-none opacity-0",
        )}
      />

      <aside
        className={cn(
          "brand-gradient fixed inset-y-0 left-0 z-50 flex w-[260px] flex-col transition-transform duration-300 lg:translate-x-0",
          open ? "translate-x-0" : "-translate-x-full",
        )}
      >
        <div className="flex items-center justify-between border-b border-white/10 px-4 py-4">
          <Link href="/student/dashboard" className="min-w-0 flex-1">
            <BrandLockup variant="student" />
          </Link>
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={() => setOpen(false)}
            className="text-white/70 hover:bg-white/10 hover:text-white lg:hidden"
            aria-label="Close navigation"
          >
            <X />
          </Button>
        </div>

        <nav className="flex-1 space-y-0.5 overflow-y-auto px-3 py-5">
          <p className="px-3 pb-2 text-[10px] font-semibold uppercase tracking-[0.12em] text-white/40">
            Student Portal
          </p>
          {STUDENT_NAV.map((item) => {
            const active =
              pathname === item.href || pathname.startsWith(`${item.href}/`);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "group relative flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
                  active
                    ? "bg-white/12 text-white"
                    : "text-white/70 hover:bg-white/8 hover:text-white",
                )}
              >
                {active ? (
                  <span className="absolute left-0 top-1/2 h-5 w-1 -translate-y-1/2 rounded-r-full bg-sky-300" />
                ) : null}
                <item.icon
                  className={cn(
                    "size-[18px] shrink-0",
                    active ? "text-sky-300" : "text-white/50 group-hover:text-white/80",
                  )}
                />
                <span className="truncate">{item.label}</span>
                {item.comingSoon ? (
                  <span className="ml-auto shrink-0 rounded-full bg-white/10 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-[0.08em] text-white/55">
                    Soon
                  </span>
                ) : null}
              </Link>
            );
          })}
        </nav>

        <div className="border-t border-white/10 p-4 text-xs text-white/60">
          <p className="truncate font-semibold text-white">{student.name}</p>
          <p className="font-mono text-[11px]">{student.registerNo}</p>
          <Badge variant="navy" className="mt-2 bg-white/12 text-[10px] text-white">
            {student.department}
          </Badge>
        </div>
      </aside>

      <div className="lg:pl-[260px]">
        <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-border bg-card/85 px-4 backdrop-blur-md lg:px-6">
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={() => setOpen(true)}
            className="lg:hidden"
            aria-label="Open navigation"
          >
            <Menu />
          </Button>
          <p className="text-sm font-semibold">Student Intelligence Portal</p>
          <div className="ml-auto flex items-center gap-2">
            <ThemeToggle />
            <span className="hidden size-8 place-items-center rounded-full bg-navy text-[11px] font-semibold text-white sm:grid">
              {initials(student.name)}
            </span>
            <form action="/api/student/auth/logout" method="POST">
              <Button variant="outline" size="sm" type="submit">
                <LogOut className="size-3.5" />
                Sign out
              </Button>
            </form>
          </div>
        </header>

        <main className="px-4 py-6 lg:px-6 lg:py-8">{children}</main>
      </div>
    </div>
  );
}
