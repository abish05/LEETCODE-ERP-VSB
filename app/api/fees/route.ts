import type { NextRequest } from "next/server";
import { randomUUID } from "node:crypto";
import { z } from "zod";

import { badRequest, handleError, notFound, ok } from "@/lib/api";
import { recordAuditLog } from "@/lib/audit";
import { resolveDepartmentScope } from "@/lib/department-scope";
import { calculateBalance, summarizeDues } from "@/lib/fee-calc";
import { requirePermission } from "@/lib/permission-guard";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const paymentSchema = z.object({
  action: z.literal("RECORD_PAYMENT"),
  accountId: z.string().min(1),
  amount: z.number().positive().max(10_000_000),
  mode: z.enum(["CASH", "CHEQUE", "DD", "NEFT", "UPI", "CARD", "ONLINE_GATEWAY", "ADJUSTMENT"]),
  paidOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  instrumentRef: z.string().max(100).optional(),
  bankName: z.string().max(120).optional(),
  receiptNo: z.string().min(1).max(60),
});

const reverseSchema = z.object({
  action: z.literal("REVERSE_PAYMENT"),
  paymentId: z.string().min(1),
  reason: z.string().min(5).max(500),
});

/** GET /api/fees — accounts and balances within the caller's scope. */
export async function GET(request: NextRequest) {
  const { admin, response } = await requirePermission("fees.read", {
    resource: "GET /api/fees",
  });
  if (response) return response;

  try {
    const sp = new URL(request.url).searchParams;
    const scope = await resolveDepartmentScope(admin, sp.get("department"), "GET /api/fees");
    if (!scope.ok) return scope.response;

    const accounts = await prisma.feeAccount.findMany({
      where: {
        ...(scope.department ? { user: { department: scope.department } } : {}),
        ...(sp.get("userId") ? { userId: sp.get("userId") as string } : {}),
        ...(sp.get("status") ? { status: sp.get("status") as "OPEN" } : {}),
      },
      orderBy: { dueDate: "asc" },
      take: Math.min(Number(sp.get("limit") ?? 200), 1000),
      select: {
        id: true,
        amountDue: true,
        concession: true,
        dueDate: true,
        status: true,
        remarks: true,
        user: { select: { id: true, name: true, registerNo: true, department: true } },
        structure: {
          select: { id: true, name: true, category: true, lateFeePerDay: true, lateFeeCap: true },
        },
        payments: { select: { amount: true, paidOn: true, reversedAt: true } },
      },
    });

    const rows = accounts.map((a) => ({
      id: a.id,
      user: a.user,
      structure: { id: a.structure.id, name: a.structure.name, category: a.structure.category },
      status: a.status,
      remarks: a.remarks,
      balance: calculateBalance({
        amountDue: a.amountDue,
        concession: a.concession,
        dueDate: a.dueDate,
        payments: a.payments,
        lateFeePerDay: a.structure.lateFeePerDay,
        lateFeeCap: a.structure.lateFeeCap,
      }),
    }));

    return ok({
      accounts: rows,
      totals: summarizeDues(rows.map((r) => r.balance)),
      scope: { department: scope.department },
    });
  } catch (error) {
    return handleError(error);
  }
}

/**
 * POST /api/fees — record or reverse a payment that has already happened.
 *
 * This system records payments; it never takes them. There is no gateway
 * credential anywhere in it, and nothing here moves money. A payment is never
 * deleted either: a reversal writes a second row and leaves the first.
 */
export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null);

  if (body?.action === "REVERSE_PAYMENT") {
    const { admin, response } = await requirePermission("fees.payment_reverse", {
      resource: "POST /api/fees REVERSE_PAYMENT",
    });
    if (response) return response;

    try {
      const parsed = reverseSchema.safeParse(body);
      if (!parsed.success) return badRequest("Validation failed", parsed.error.flatten());

      const payment = await prisma.feePayment.findUnique({
        where: { id: parsed.data.paymentId },
        select: { id: true, amount: true, accountId: true, reversedAt: true, receiptNo: true },
      });
      if (!payment) return notFound("Payment not found.");
      if (payment.reversedAt) return badRequest("This payment is already reversed.");

      const reversal = await prisma.$transaction(async (tx) => {
        await tx.feePayment.update({
          where: { id: payment.id },
          data: { reversedAt: new Date(), reversalReason: parsed.data.reason },
        });
        // The contra entry carries the negative, so a collection report built
        // from payment rows balances without needing to know about reversals.
        return tx.feePayment.create({
          data: {
            accountId: payment.accountId,
            amount: -payment.amount,
            mode: "ADJUSTMENT",
            paidOn: new Date(),
            receiptNo: `REV-${payment.receiptNo}-${randomUUID().slice(0, 6)}`,
            reversesId: payment.id,
            instrumentRef: parsed.data.reason.slice(0, 100),
            recordedById: admin.id,
          },
          select: { id: true, receiptNo: true },
        });
      });

      await recordAuditLog({
        actorId: admin.id,
        action: "FEE_PAYMENT_REVERSED",
        metadata: {
          paymentId: payment.id,
          reversalId: reversal.id,
          amount: payment.amount,
          reason: parsed.data.reason,
        },
      });

      return ok(reversal);
    } catch (error) {
      return handleError(error);
    }
  }

  const { admin, response } = await requirePermission("fees.payment_record", {
    resource: "POST /api/fees RECORD_PAYMENT",
  });
  if (response) return response;

  try {
    const parsed = paymentSchema.safeParse(body);
    if (!parsed.success) return badRequest("Validation failed", parsed.error.flatten());

    const account = await prisma.feeAccount.findUnique({
      where: { id: parsed.data.accountId },
      select: { id: true, status: true, userId: true },
    });
    if (!account) return notFound("Fee account not found.");
    if (account.status === "WRITTEN_OFF") {
      return badRequest("This account is written off. Reopen it before recording a payment.");
    }

    const paidOn = new Date(parsed.data.paidOn);
    if (paidOn.getTime() > Date.now() + 86_400_000) {
      return badRequest("A payment cannot be recorded with a future date.");
    }

    const payment = await prisma.feePayment.create({
      data: {
        accountId: account.id,
        amount: parsed.data.amount,
        mode: parsed.data.mode,
        paidOn,
        instrumentRef: parsed.data.instrumentRef ?? null,
        bankName: parsed.data.bankName ?? null,
        receiptNo: parsed.data.receiptNo,
        recordedById: admin.id,
      },
      select: { id: true, receiptNo: true },
    });

    await recordAuditLog({
      actorId: admin.id,
      action: "FEE_PAYMENT_RECORDED",
      metadata: {
        paymentId: payment.id,
        accountId: account.id,
        userId: account.userId,
        amount: parsed.data.amount,
        mode: parsed.data.mode,
        receiptNo: payment.receiptNo,
      },
    });

    return ok(payment, { status: 201 });
  } catch (error) {
    return handleError(error);
  }
}
