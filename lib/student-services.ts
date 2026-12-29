import type { AdminRole } from "@/lib/roles";

/**
 * Library fines and grievance visibility.
 *
 * Both are small but easy to get wrong in ways that matter: a fine that charges
 * for days the library was shut, or a grievance that leaks the name of a
 * student who asked to stay anonymous.
 */

export interface FineRules {
  /** Rupees per day late. Configuration, never a constant. */
  perDayAmount: number;
  /** Days after the due date before a fine starts. */
  graceDays: number;
  /** Upper bound, so a forgotten book cannot accrue without limit. */
  maxAmount: number | null;
}

export const DEFAULT_FINE_RULES: FineRules = {
  perDayAmount: 1,
  graceDays: 0,
  maxAmount: null,
};

export interface FineResult {
  daysLate: number;
  chargeableDays: number;
  amount: number;
}

/** Days strictly between two dates, counted in whole days. */
function wholeDaysBetween(from: Date, to: Date): number {
  const DAY = 86_400_000;
  const a = Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate());
  const b = Date.UTC(to.getUTCFullYear(), to.getUTCMonth(), to.getUTCDate());
  return Math.max(0, Math.floor((b - a) / DAY));
}

/**
 * Closed days are excluded. Charging a student for a day they could not
 * physically return the book is indefensible, and holidays are exactly when
 * books go unreturned.
 */
export function calculateFine(params: {
  dueAt: Date;
  returnedAt: Date;
  rules?: FineRules;
  /** Dates (YYYY-MM-DD) on which the library was shut. */
  closedDays?: readonly string[];
}): FineResult {
  const rules = params.rules ?? DEFAULT_FINE_RULES;
  const daysLate = wholeDaysBetween(params.dueAt, params.returnedAt);
  if (daysLate <= rules.graceDays) {
    return { daysLate, chargeableDays: 0, amount: 0 };
  }

  const closed = new Set(params.closedDays ?? []);
  let chargeable = 0;
  const cursor = new Date(params.dueAt);
  cursor.setUTCDate(cursor.getUTCDate() + rules.graceDays);

  for (let i = 0; i < daysLate - rules.graceDays; i++) {
    cursor.setUTCDate(cursor.getUTCDate() + 1);
    if (!closed.has(cursor.toISOString().slice(0, 10))) chargeable++;
  }

  const raw = chargeable * rules.perDayAmount;
  const amount =
    rules.maxAmount === null ? raw : Math.min(raw, rules.maxAmount);

  return { daysLate, chargeableDays: chargeable, amount };
}

/* ── Grievance visibility ─────────────────────────────────────────────── */

export interface GrievanceView {
  id: string;
  userId: string;
  isAnonymous: boolean;
  isSensitive: boolean;
  department: string | null;
  assignedToId: string | null;
}

export interface Viewer {
  adminId: string;
  role: AdminRole;
  department: string | null;
  /** Granted separately; sensitive categories are not part of the base grant. */
  canSeeSensitive: boolean;
}

/**
 * Who may open a grievance.
 *
 * Sensitive categories (harassment and the like) are deliberately *not*
 * readable by everyone who can read grievances — including HODs, who may be
 * the subject of the complaint.
 */
export function canViewGrievance(
  g: GrievanceView,
  viewer: Viewer,
): { allowed: boolean; reason?: string } {
  if (g.isSensitive && !viewer.canSeeSensitive) {
    return {
      allowed: false,
      reason: "This grievance is restricted to authorised handlers.",
    };
  }

  // Explicit assignment always wins — someone has to be able to act on it.
  if (g.assignedToId && g.assignedToId === viewer.adminId) {
    return { allowed: true };
  }

  if (viewer.role === "SUPER_ADMIN" || viewer.role === "ADMIN" || viewer.role === "PRINCIPAL") {
    return { allowed: true };
  }

  if (viewer.role === "HOD" || viewer.role === "AHOD") {
    if (!viewer.department) {
      return { allowed: false, reason: "No department assigned." };
    }
    return g.department === viewer.department
      ? { allowed: true }
      : { allowed: false, reason: "Another department's grievance." };
  }

  return { allowed: false, reason: "Insufficient role." };
}

/**
 * Strips the complainant's identity from an anonymous grievance.
 *
 * Returning the row with `userId` intact would defeat the entire feature, so
 * redaction happens here rather than being left to each caller to remember.
 */
export function redactGrievance<T extends GrievanceView>(
  g: T,
  // Accepted but deliberately unused: anonymity does not depend on who is
  // asking. There is no role for which an anonymous complaint becomes named.
  _viewer: Viewer,
): Omit<T, "userId"> & { userId: string | null } {
  const keepIdentity = !g.isAnonymous;
  return { ...g, userId: keepIdentity ? g.userId : null };
}
