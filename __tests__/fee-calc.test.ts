import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  calculateBalance,
  combineConcessions,
  concessionFor,
  summarizeDues,
  type PaymentRecord,
} from "../lib/fee-calc";

const d = (s: string) => new Date(`${s}T00:00:00.000Z`);
const pay = (amount: number, on: string, reversed?: string): PaymentRecord => ({
  amount,
  paidOn: d(on),
  reversedAt: reversed ? d(reversed) : null,
});

describe("fee balance", () => {
  it("computes a straightforward balance", () => {
    const b = calculateBalance(
      { amountDue: 50000, concession: 0, dueDate: null, payments: [pay(20000, "2026-06-01")] },
      d("2026-07-01"),
    );
    assert.equal(b.amountPaid, 20000);
    assert.equal(b.balance, 30000);
    assert.equal(b.isSettled, false);
  });

  it("never reports a negative balance", () => {
    const b = calculateBalance(
      { amountDue: 10000, concession: 0, dueDate: null, payments: [pay(12000, "2026-06-01")] },
      d("2026-07-01"),
    );
    assert.equal(b.balance, 0);
    assert.equal(b.creditBalance, 2000, "an overpayment is a credit, not a negative debt");
    assert.equal(b.isSettled, true);
  });

  it("excludes a reversed payment rather than deleting it", () => {
    const b = calculateBalance(
      {
        amountDue: 50000,
        concession: 0,
        dueDate: null,
        payments: [pay(20000, "2026-06-01"), pay(20000, "2026-06-05", "2026-06-10")],
      },
      d("2026-07-01"),
    );
    assert.equal(b.amountPaid, 20000);
    assert.equal(b.balance, 30000);
    assert.equal(b.reversedPayments, 1, "the reversal stays visible");
  });

  it("caps a concession at the amount due", () => {
    const b = calculateBalance(
      { amountDue: 10000, concession: 25000, dueDate: null, payments: [] },
      d("2026-07-01"),
    );
    assert.equal(b.concession, 10000, "a concession cannot create a refund");
    assert.equal(b.netPayable, 0);
    assert.equal(b.balance, 0);
  });
});

describe("late fees", () => {
  const base = {
    amountDue: 10000,
    concession: 0,
    dueDate: d("2026-06-01"),
    lateFeePerDay: 50,
    lateFeeCap: null as number | null,
  };

  it("charges nothing before the due date", () => {
    const b = calculateBalance({ ...base, payments: [] }, d("2026-05-20"));
    assert.equal(b.lateFee, 0);
    assert.equal(b.daysOverdue, 0);
  });

  it("accrues per day after the due date", () => {
    const b = calculateBalance({ ...base, payments: [] }, d("2026-06-11"));
    assert.equal(b.daysOverdue, 10);
    assert.equal(b.lateFee, 500);
    assert.equal(b.balance, 10500);
  });

  it("stops accruing on the day the account was settled", () => {
    // Paid 5 days late; evaluated 6 months later. The fee must reflect the
    // payment date, not today.
    const b = calculateBalance(
      { ...base, payments: [pay(10000, "2026-06-06")] },
      d("2026-12-28"),
    );
    assert.equal(b.daysOverdue, 5, "not 210");
    assert.equal(b.lateFee, 250);
  });

  it("honours a cap", () => {
    const b = calculateBalance(
      { ...base, lateFeeCap: 1000, payments: [] },
      d("2027-06-01"),
    );
    assert.equal(b.lateFee, 1000);
  });

  it("charges no late fee when nothing was payable", () => {
    const b = calculateBalance(
      { ...base, concession: 10000, payments: [] },
      d("2026-12-01"),
    );
    assert.equal(b.netPayable, 0);
    assert.equal(b.lateFee, 0, "a fully waived fee cannot be late");
  });

  it("settles on the payment that crosses the amount payable", () => {
    const b = calculateBalance(
      {
        ...base,
        payments: [pay(4000, "2026-06-03"), pay(6000, "2026-06-04")],
      },
      d("2026-12-28"),
    );
    assert.equal(b.daysOverdue, 3, "the second payment cleared it on the 4th");
    assert.equal(b.lateFee, 150);
  });
});

describe("scholarships", () => {
  it("applies a fixed amount, capped at the liability", () => {
    assert.deepEqual(concessionFor({ amount: 5000, percentage: null }, 20000), {
      concession: 5000,
      basis: "AMOUNT",
    });
    assert.equal(concessionFor({ amount: 50000, percentage: null }, 20000).concession, 20000);
  });

  it("applies a percentage of the liability", () => {
    assert.deepEqual(concessionFor({ amount: null, percentage: 25 }, 40000), {
      concession: 10000,
      basis: "PERCENTAGE",
    });
  });

  it("treats a percentage above 100 as 100", () => {
    assert.equal(concessionFor({ amount: null, percentage: 150 }, 10000).concession, 10000);
  });

  it("gives nothing against a zero liability", () => {
    assert.equal(concessionFor({ amount: 5000, percentage: null }, 0).basis, "NONE");
  });

  it("applies several awards largest first and reports what did not fit", () => {
    const r = combineConcessions(
      [
        { amount: 3000, percentage: null },
        { amount: 40000, percentage: null },
        { amount: 2000, percentage: null },
      ],
      40000,
    );
    assert.equal(r.totalConcession, 40000);
    assert.equal(r.applied, 1, "the largest award alone covers the liability");
    assert.equal(r.unusable, 2);
  });

  it("never exceeds the liability when awards total more", () => {
    const r = combineConcessions(
      [
        { amount: 30000, percentage: null },
        { amount: 30000, percentage: null },
      ],
      40000,
    );
    assert.equal(r.totalConcession, 40000);
  });
});

describe("dues summary", () => {
  it("totals across accounts and counts the overdue ones", () => {
    const paid = calculateBalance(
      { amountDue: 10000, concession: 0, dueDate: d("2026-01-01"), payments: [pay(10000, "2026-01-01")] },
      d("2026-12-28"),
    );
    const overdue = calculateBalance(
      { amountDue: 25000, concession: 5000, dueDate: d("2026-06-01"), payments: [] },
      d("2026-06-11"),
    );

    const s = summarizeDues([paid, overdue]);
    assert.equal(s.totalPaid, 10000);
    assert.equal(s.totalOutstanding, 20000);
    assert.equal(s.overdueAccounts, 1, "a settled account is not overdue");
  });
});
