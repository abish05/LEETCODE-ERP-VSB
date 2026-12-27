import type { NextRequest } from "next/server";
import { z } from "zod";

import { badRequest, forbidden, handleError, notFound, ok } from "@/lib/api";
import { prisma } from "@/lib/prisma";
import { requireStudent } from "@/lib/student-auth";

export const dynamic = "force-dynamic";

/** GET /api/student/goals — student's coding goals & active challenges. */
export async function GET() {
  const { student, response } = await requireStudent();
  if (response) return response;

  try {
    const [goals, challenges] = await Promise.all([
      prisma.codingGoal.findMany({
        where: { userId: student.userId },
        orderBy: [{ status: "asc" }, { endsOn: "asc" }],
      }),
      prisma.codingChallenge.findMany({
        where: {
          OR: [
            { scopeType: "INSTITUTION" },
            { scopeType: "DEPARTMENT", department: student.department },
          ],
        },
        orderBy: { startsAt: "desc" },
        take: 20,
        include: {
          participants: {
            where: { userId: student.userId },
            select: { id: true, score: true, joinedAt: true },
          },
          _count: { select: { participants: true } },
        },
      }),
    ]);

    return ok({
      currentStats: {
        totalSolved: student.totalSolved,
        currentStreak: student.currentStreak,
        hardSolved: student.hardSolved,
      },
      goals: goals.map((g) => ({
        ...g,
        startsOn: g.startsOn.toISOString(),
        endsOn: g.endsOn.toISOString(),
        currentValue:
          g.targetType === "STREAK_DAYS"
            ? student.currentStreak
            : g.targetType === "HARD_SOLVED"
              ? student.hardSolved
              : Math.max(0, student.totalSolved - g.baselineValue),
      })),
      challenges: challenges.map((c) => ({
        id: c.id,
        title: c.title,
        description: c.description,
        scopeType: c.scopeType,
        startsAt: c.startsAt.toISOString(),
        endsAt: c.endsAt.toISOString(),
        participantCount: c._count.participants,
        joined: c.participants.length > 0,
      })),
    });
  } catch (error) {
    return handleError(error);
  }
}

const createGoalSchema = z.object({
  title: z.string().trim().min(3).max(120),
  targetType: z.enum(["TOTAL_SOLVED", "WEEKLY_SOLVED", "STREAK_DAYS", "HARD_SOLVED"]),
  targetValue: z.number().int().min(1).max(5000),
  endsOn: z.string().min(8),
});

export async function POST(request: NextRequest) {
  const { student, response } = await requireStudent();
  if (response) return response;

  try {
    const body = await request.json();
    if (body?.action === "JOIN_CHALLENGE" && typeof body.challengeId === "string") {
      const challenge = await prisma.codingChallenge.findUnique({
        where: { id: body.challengeId },
      });
      if (!challenge) return notFound("Challenge not found.");
      await prisma.codingChallengeParticipation.upsert({
        where: {
          challengeId_userId: { challengeId: challenge.id, userId: student.userId },
        },
        create: { challengeId: challenge.id, userId: student.userId },
        update: {},
      });
      return ok({ joined: true });
    }

    const parsed = createGoalSchema.safeParse(body);
    if (!parsed.success) return badRequest("Validation failed", parsed.error.flatten());

    const endsOn = new Date(parsed.data.endsOn);
    if (Number.isNaN(endsOn.getTime())) return badRequest("Invalid target date.");

    const baselineValue =
      parsed.data.targetType === "WEEKLY_SOLVED" || parsed.data.targetType === "TOTAL_SOLVED"
        ? student.totalSolved
        : 0;

    const goal = await prisma.codingGoal.create({
      data: {
        userId: student.userId,
        title: parsed.data.title,
        targetType: parsed.data.targetType,
        targetValue: parsed.data.targetValue,
        baselineValue,
        endsOn,
        status: "ACTIVE",
      },
    });
    return ok({ id: goal.id }, { status: 201 });
  } catch (error) {
    return handleError(error);
  }
}

const patchGoalSchema = z.object({
  id: z.string().min(1),
  status: z.enum(["COMPLETED", "CANCELLED"]),
});

export async function PATCH(request: NextRequest) {
  const { student, response } = await requireStudent();
  if (response) return response;

  try {
    const parsed = patchGoalSchema.safeParse(await request.json());
    if (!parsed.success) return badRequest("Validation failed", parsed.error.flatten());

    const existing = await prisma.codingGoal.findUnique({ where: { id: parsed.data.id } });
    if (!existing) return notFound("Goal not found.");
    if (existing.userId !== student.userId) return forbidden("Not your goal.");

    await prisma.codingGoal.update({
      where: { id: existing.id },
      data: { status: parsed.data.status },
    });
    return ok({ id: existing.id, status: parsed.data.status });
  } catch (error) {
    return handleError(error);
  }
}
