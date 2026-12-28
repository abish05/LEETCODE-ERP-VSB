import { handleError, ok } from "@/lib/api";
import { calculateBalance, summarizeDues } from "@/lib/fee-calc";
import { prisma } from "@/lib/prisma";
import { requireStudent } from "@/lib/student-auth";

export const dynamic = "force-dynamic";

/**
 * GET /api/student/fees — the signed-in student's own fee status.
 *
 * Read-only by design. A student can see what they owe and what has been
 * receipted; nothing on this route can record a payment or alter a balance.
 */
export async function GET() {
  const { student, response } = await requireStudent();
  if (response) return response;

  try {
    const accounts = await prisma.feeAccount.findMany({
      where: { userId: student.userId },
      orderBy: { dueDate: "asc" },
      select: {
        id: true,
        amountDue: true,
        concession: true,
        dueDate: true,
        status: true,
        structure: {
          select: { name: true, category: true, lateFeePerDay: true, lateFeeCap: true },
        },
        payments: {
          orderBy: { paidOn: "desc" },
          select: {
            amount: true,
            paidOn: true,
            reversedAt: true,
            mode: true,
            receiptNo: true,
          },
        },
      },
    });

    const rows = accounts.map((a) => ({
      id: a.id,
      name: a.structure.name,
      category: a.structure.category,
      status: a.status,
      dueDate: a.dueDate,
      balance: calculateBalance({
        amountDue: a.amountDue,
        concession: a.concession,
        dueDate: a.dueDate,
        payments: a.payments,
        lateFeePerDay: a.structure.lateFeePerDay,
        lateFeeCap: a.structure.lateFeeCap,
      }),
      // Reversed receipts stay listed so a student can see what happened to a
      // payment they remember making.
      receipts: a.payments.map((p) => ({
        amount: p.amount,
        paidOn: p.paidOn,
        mode: p.mode,
        receiptNo: p.receiptNo,
        reversed: p.reversedAt !== null,
      })),
    }));

    const awards = await prisma.scholarshipAward.findMany({
      where: { userId: student.userId },
      orderBy: { academicYear: "desc" },
      select: {
        academicYear: true,
        awardedAmount: true,
        sanctionedOn: true,
        disbursedOn: true,
        scholarship: { select: { name: true, provider: true } },
      },
    });

    return ok({
      accounts: rows,
      totals: summarizeDues(rows.map((r) => r.balance)),
      scholarships: awards,
      note: "Balances are as recorded by the office. Contact the finance office about any discrepancy.",
    });
  } catch (error) {
    return handleError(error);
  }
}
