export interface SubjectRow {
  id: string;
  code: string;
  name: string;
  department: string;
  credits: number | null;
  isActive: boolean;
  classSubjectCount?: number;
}

export interface AcademicEventRow {
  id: string;
  title: string;
  category: "EXAM" | "HOLIDAY" | "DEADLINE" | "ACADEMIC";
  department: string | null;
  startsAt: string;
  endsAt: string;
  description: string | null;
}

export interface CompanyRow {
  id: string;
  name: string;
  industry: string | null;
  location: string | null;
  websiteUrl: string | null;
  opportunityCount?: number;
}

export interface OpportunityRow {
  id: string;
  companyId: string;
  title: string;
  kind: "PLACEMENT" | "INTERNSHIP" | "APPRENTICESHIP";
  description: string;
  ctcOrStipend: string | null;
  location: string | null;
  externalUrl: string | null;
  applyDeadline: string;
  status: "DRAFT" | "PUBLISHED" | "CLOSED" | "ARCHIVED";
  company: { name: string };
  eligibility: {
    departments: string[];
    years: number[];
    minLeetCodeSolved: number | null;
  } | null;
  applicationCount: number;
}

export interface CampusEventRow {
  id: string;
  title: string;
  organizer: string;
  category: "WORKSHOP" | "SYMPOSIUM" | "HACKATHON" | "SEMINAR" | "CLUB";
  scopeType: "INSTITUTION" | "DEPARTMENT" | "CLASS";
  department: string | null;
  venue: string;
  startsAt: string;
  endsAt: string;
  maxCapacity: number | null;
  status: "DRAFT" | "PUBLISHED" | "CANCELLED" | "COMPLETED";
  registrationCount: number;
}

export interface AnnouncementRow {
  id: string;
  title: string;
  body: string;
  scopeType: "INSTITUTION" | "DEPARTMENT" | "CLASS";
  department: string | null;
  priority: "NORMAL" | "IMPORTANT" | "URGENT";
  publishAt: string;
}

export interface DeleteTarget {
  url: string;
  kind: "SUBJECT" | "EVENT" | "COMPANY" | "OPPORTUNITY" | "ANNOUNCEMENT";
  id: string;
  typeLabel: string;
  name: string;
  onSuccess: () => Promise<unknown>;
}

export function toDateTimeLocal(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function fromDateTimeLocal(value: string): string {
  if (!value) return "";
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? "" : d.toISOString();
}

export function formatShortDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export function formatShortDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}
