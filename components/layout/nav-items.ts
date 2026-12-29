import {
  BarChart3,
  BedDouble,
  Bell,
  BookMarked,
  Bus,
  CalendarCheck,
  RefreshCw,
  Building2,
  CalendarDays,
  FileSpreadsheet,
  FileText,
  GraduationCap,
  LayoutDashboard,
  Layers3,
  Settings,
  ShieldCheck,
  Trophy,
  Upload,
  Users,
  Wallet,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { PLANNED_MODULE_ROLES } from "@/lib/roles";
import type { AdminRole } from "@/lib/roles";

export interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  /** Match nested routes (e.g. /users/[id]) as well as the exact path. */
  deep?: boolean;
  /** Restrict nav visibility to these roles. Undefined = all authenticated roles. */
  allowedRoles?: readonly AdminRole[];
  /**
   * The module is planned but not built. The link still resolves — it opens a
   * page that says so — and the nav marks it, so nobody mistakes an empty
   * screen for "no records".
   */
  comingSoon?: boolean;
}

export interface NavSection {
  heading: string;
  items: NavItem[];
}

export const NAV_SECTIONS: NavSection[] = [
  {
    heading: "Overview",
    items: [
      { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
      { href: "/users", label: "Users", icon: Users, deep: true },
      { href: "/faculty/dashboard", label: "Faculty Portal", icon: GraduationCap, deep: true },
    ],
  },
  {
    heading: "Reports",
    items: [
      { href: "/reports/daily", label: "Daily Report", icon: CalendarDays },
      { href: "/reports/leaderboard", label: "Leaderboard", icon: Trophy },
      { href: "/reports/split", label: "Split Report", icon: Layers3 },
      {
        href: "/reports/od",
        label: "OD Reports & Export",
        icon: FileSpreadsheet,
        allowedRoles: ["SUPER_ADMIN", "ADMIN", "PRINCIPAL", "HOD", "AHOD"],
      },
    ],
  },
  {
    heading: "Attendance",
    items: [
      { href: "/attendance", label: "Attendance", icon: CalendarCheck },
      {
        href: "/attendance/sync",
        label: "Sync & Mapping",
        icon: RefreshCw,
        allowedRoles: ["SUPER_ADMIN", "ADMIN"],
      },
    ],
  },
  {
    heading: "Documents",
    items: [
      // No allowedRoles: the page checks documents.read, which is a permission
      // rather than a role, so an OS Office account granted the bundle gets the
      // link without being made an ADMIN.
      { href: "/documents", label: "Documents", icon: FileText },
    ],
  },
  {
    heading: "Analytics",
    items: [
      {
        href: "/management/intelligence",
        label: "Intelligence",
        icon: BarChart3,
        allowedRoles: ["SUPER_ADMIN", "ADMIN", "PRINCIPAL", "HOD", "AHOD"],
      },
      {
        href: "/analytics",
        label: "Departments",
        icon: Building2,
        allowedRoles: ["SUPER_ADMIN", "ADMIN", "PRINCIPAL", "HOD", "AHOD"],
      },
      {
        href: "/analytics/staff",
        label: "Staff",
        icon: GraduationCap,
        allowedRoles: ["SUPER_ADMIN", "ADMIN", "PRINCIPAL", "HOD", "AHOD"],
      },
    ],
  },
  {
    heading: "Campus Services",
    items: [
      {
        href: "/library",
        label: "Library",
        icon: BookMarked,
        comingSoon: true,
        allowedRoles: PLANNED_MODULE_ROLES,
      },
      {
        href: "/hostel",
        label: "Hostel",
        icon: BedDouble,
        comingSoon: true,
        allowedRoles: PLANNED_MODULE_ROLES,
      },
      {
        href: "/transport",
        label: "Transport",
        icon: Bus,
        comingSoon: true,
        allowedRoles: PLANNED_MODULE_ROLES,
      },
      {
        href: "/finance",
        label: "Fees & Finance",
        icon: Wallet,
        comingSoon: true,
        allowedRoles: PLANNED_MODULE_ROLES,
      },
    ],
  },
  {
    heading: "Administration",
    items: [
      {
        href: "/import",
        label: "Bulk Import",
        icon: Upload,
        allowedRoles: ["SUPER_ADMIN", "ADMIN"],
      },
      { href: "/notifications", label: "Notifications", icon: Bell },
      {
        href: "/management/student-access",
        label: "Student Access",
        icon: ShieldCheck,
        allowedRoles: ["SUPER_ADMIN", "ADMIN"],
      },
      {
        href: "/management/assignments",
        label: "Dept & Faculty Assignments",
        icon: Building2,
        allowedRoles: ["SUPER_ADMIN", "ADMIN", "PRINCIPAL", "HOD", "AHOD"],
      },
      {
        href: "/management/campus",
        label: "Campus & Career",
        icon: GraduationCap,
        allowedRoles: ["SUPER_ADMIN", "ADMIN", "PRINCIPAL", "HOD", "AHOD"],
      },
      {
        href: "/settings",
        label: "Settings",
        icon: Settings,
        allowedRoles: ["SUPER_ADMIN", "ADMIN"],
      },
      {
        href: "/settings/administrators",
        label: "Administrators",
        icon: ShieldCheck,
        allowedRoles: ["SUPER_ADMIN"],
      },
      {
        href: "/settings/permissions",
        label: "Roles & Permissions",
        icon: ShieldCheck,
        allowedRoles: ["SUPER_ADMIN"],
      },
    ],
  },
];

export const ALL_NAV_ITEMS = NAV_SECTIONS.flatMap((section) => section.items);
