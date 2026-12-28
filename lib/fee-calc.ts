/**
 * Fee balances and late fees.
 *
 * Money arithmetic, so the rules are conservative by design:
 *   - a balance never goes negative; an overpayment is reported as a credit;
 *   - a reversed payment is excluded rather than deleted;
 *   - late fees stop accruing on the day of payment, not today;
 *   - concessions can never exceed the amount due.
 */

export interface PaymentRecord {
  amount: number;
  paidOn: Date;
  reversedAt: Date | null;
}

export interface AccountInput {
  amountDue: number;
  concession: number;
  dueDate: Date | null;
  payments: readonly PaymentRecord[];
  lateFeePerDay?: number | null;
  lateFeeCap?: number | null;
}

export interface FeeBalance {
  amountDue: number;
  concession: number;
  /** Due less concession, before late fees. */
  netPayable: number;
  amountPaid: number;
  lateFee: number;
  /** What the student still owes. Never negative. */
  balance: number;
  /** Any amount paid beyond what was owed. */
  creditBalance: number;
  isSettled: boolean;
  daysOverdue: number;
  reversedPayments: number;
}

/** Rounds to paise, so repeated arithmetic cannot drift. */
function money(value: number): number {
  return Math.round(value * 100) / 100;
}

function wholeDaysBetween(from: Date, to: Date): number {
  const DAY = 86_400_000;
  const a = Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate());
  const b = Date.UTC(to.getUTCFullYear(), to.getUTCMonth(), to.getUTCDate());
  return Math.max(0, Math.floor((b - a) / DAY));
}

export function calculateBalance(account: AccountInput, asOf = new Date()): FeeBalance {
  const amountDue = money(Math.max(0, account.amountDue));
  // A concession larger than the liability would create a refund the office
  // never approved.
  const concession = money(Math.min(Math.max(0, account.concession), amountDue));
  const netPayable = money(amountDue - concession);

  const active = account.payments.filter((p) => p.reversedAt === null);
  const amountPaid = money(active.reduce((sum, p) => sum + Math.max(0, p.amount), 0));

  // Late fees stop on the day the account was cleared. Charging to today for
  // a bill settled in March would invent a debt.
  const settledOn = settlementDate(active, netPayable);
  const effectiveDate = settledOn ?? asOf;

  const daysOverdue =
    account.dueDate && effectiveDate > account.dueDate
      ? wholeDaysBetween(account.dueDate, effectiveDate)
      : 0;

  let lateFee = 0;
  if (account.lateFeePerDay && daysOverdue > 0 && netPayable > 0) {
    lateFee = money(daysOverdue * account.lateFeePerDay);
    if (account.lateFeeCap !== null && account.lateFeeCap !== undefined) {
      lateFee = money(Math.min(lateFee, account.lateFeeCap));
    }
  }

  const totalOwed = money(netPayable + lateFee);
  const balance = money(Math.max(0, totalOwed - amountPaid));
  const creditBalance = money(Math.max(0, amountPaid - totalOwed));

  return {
    amountDue,
    concession,
    netPayable,
    amountPaid,
    lateFee,
    balance,
    creditBalance,
    isSettled: balance === 0,
    daysOverdue,
    reversedPayments: account.payments.length - active.length,
  };
}

/** The date cumulative payments first met the amount payable, if they have. */
function settlementDate(
  payments: readonly PaymentRecord[],
  netPayable: number,
): Date | null {
  if (netPayable <= 0) return null;
  const ordered = [...payments].sort((a, b) => a.paidOn.getTime() - b.paidOn.getTime());
  let running = 0;
  for (const p of ordered) {
    running += Math.max(0, p.amount);
    if (running >= netPayable) return p.paidOn;
  }
  return null;
}

/* ── Scholarships ─────────────────────────────────────────────────────── */

export interface ScholarshipInput {
  amount: number | null;
  percentage: number | null;
}

/**
 * The concession an award produces against a given liability.
 *
 * Capped at the liability: a scholarship reduces what is owed, it does not
 * become cash owed back to the student.
 */
export function concessionFor(
  award: ScholarshipInput,
  amountDue: number,
): { concession: number; basis: "AMOUNT" | "PERCENTAGE" | "NONE" } {
  if (amountDue <= 0) return { concession: 0, basis: "NONE" };

  if (award.amount !== null && award.amount > 0) {
    return { concession: money(Math.min(award.amount, amountDue)), basis: "AMOUNT" };
  }
  if (award.percentage !== null && award.percentage > 0) {
    const pct = Math.min(award.percentage, 100);
    return { concession: money((pct / 100) * amountDue), basis: "PERCENTAGE" };
  }
  return { concession: 0, basis: "NONE" };
}

/**
 * Several awards against one liability, applied largest first.
 *
 * Order matters once the total exceeds the liability: applying the smallest
 * first would exhaust the cap on awards the student could have kept, which is
 * the wrong outcome for the student.
 */
export function combineConcessions(
  awards: readonly ScholarshipInput[],
  amountDue: number,
): { totalConcession: number; applied: number; unusable: number } {
  const amounts = awards
    .map((a) => concessionFor(a, amountDue).concession)
    .filter((c) => c > 0)
    .sort((a, b) => b - a);

  let total = 0;
  let applied = 0;
  for (const c of amounts) {
    if (total >= amountDue) break;
    total = money(Math.min(amountDue, total + c));
    applied++;
  }

  return { totalConcession: total, applied, unusable: amounts.length - applied };
}

/** Summary across a student's accounts, for a dues or a shortage list. */
export function summarizeDues(
  balances: readonly FeeBalance[],
): { totalPayable: number; totalPaid: number; totalOutstanding: number; overdueAccounts: number } {
  return {
    totalPayable: money(balances.reduce((n, b) => n + b.netPayable + b.lateFee, 0)),
    totalPaid: money(balances.reduce((n, b) => n + b.amountPaid, 0)),
    totalOutstanding: money(balances.reduce((n, b) => n + b.balance, 0)),
    overdueAccounts: balances.filter((b) => b.balance > 0 && b.daysOverdue > 0).length,
  };
}
