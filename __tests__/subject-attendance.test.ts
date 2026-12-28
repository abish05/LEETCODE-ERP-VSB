import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { DEFAULT_ATTENDANCE_POLICY } from "../lib/attendance-calc";
import {
  isConducted,
  summarizeAcrossSubjects,
  summarizeSubject,
  type SessionRecord,
} from "../lib/subject-attendance";

const P = DEFAULT_ATTENDANCE_POLICY;

describe("conducted sessions", () => {
  it("counts only sessions that actually took place", () => {
    assert.equal(isConducted("HELD"), true);
    assert.equal(isConducted("SUBSTITUTED"), true);
    assert.equal(isConducted("CANCELLED"), false);
    assert.equal(isConducted("RESCHEDULED"), false);
    assert.equal(isConducted("SCHEDULED"), false);
  });

  it("never counts a cancelled class against a student", () => {
    const sessions: SessionRecord[] = [
      { sessionId: "1", status: "HELD", studentStatus: "PRESENT" },
      { sessionId: "2", status: "CANCELLED" },
      { sessionId: "3", status: "RESCHEDULED" },
    ];
    const s = summarizeSubject(sessions, P);
    assert.equal(s.heldSessions, 1);
    assert.equal(s.notConducted, 2);
    assert.equal(s.percentage, 100, "cancellation is the institution's failure");
  });

  it("counts a substituted class — the class still happened", () => {
    const s = summarizeSubject(
      [{ sessionId: "1", status: "SUBSTITUTED", studentStatus: "ABSENT" }],
      P,
    );
    assert.equal(s.heldSessions, 1);
    assert.equal(s.percentage, 0);
  });

  it("reports an unmarked held session as a visible gap, still in the denominator", () => {
    const s = summarizeSubject(
      [
        { sessionId: "1", status: "HELD", studentStatus: "PRESENT" },
        { sessionId: "2", status: "HELD" },
      ],
      P,
    );
    assert.equal(s.unmarked, 1);
    assert.equal(s.heldSessions, 2);
    assert.equal(s.percentage, 50, "unmarked must not silently inflate the figure");
  });

  it("gives no percentage when nothing has been conducted", () => {
    const s = summarizeSubject([{ sessionId: "1", status: "CANCELLED" }], P);
    assert.equal(s.percentage, null);
    assert.equal(s.isShort, false);
  });

  it("honours the policy on approved OD", () => {
    const sessions: SessionRecord[] = [
      { sessionId: "1", status: "HELD", studentStatus: "ON_DUTY" },
      { sessionId: "2", status: "HELD", studentStatus: "PRESENT" },
    ];
    assert.equal(summarizeSubject(sessions, P).percentage, 100);
    assert.equal(
      summarizeSubject(sessions, { ...P, approvedOdCountsPresent: false }).percentage,
      50,
    );
  });

  it("counts medical leave only when the policy allows it", () => {
    const sessions: SessionRecord[] = [
      { sessionId: "1", status: "HELD", studentStatus: "MEDICAL_LEAVE" },
      { sessionId: "2", status: "HELD", studentStatus: "PRESENT" },
    ];
    assert.equal(summarizeSubject(sessions, P).percentage, 50);
    assert.equal(
      summarizeSubject(sessions, P, { medicalLeaveCountsPresent: true }).percentage,
      100,
    );
  });

  it("flags shortage against the policy threshold, not a constant", () => {
    const sessions: SessionRecord[] = [
      { sessionId: "1", status: "HELD", studentStatus: "PRESENT" },
      { sessionId: "2", status: "HELD", studentStatus: "ABSENT" },
    ];
    assert.equal(summarizeSubject(sessions, P).isShort, true);
    assert.equal(
      summarizeSubject(sessions, { ...P, shortagePercent: 40 }).isShort,
      false,
    );
  });
});

describe("across subjects", () => {
  it("weights by sessions held, not by a mean of percentages", () => {
    const many = summarizeSubject(
      Array.from({ length: 40 }, (_, i) => ({
        sessionId: `a${i}`,
        status: "HELD" as const,
        studentStatus: "PRESENT" as const,
      })),
      P,
    );
    const few = summarizeSubject(
      [
        { sessionId: "b1", status: "HELD", studentStatus: "ABSENT" },
        { sessionId: "b2", status: "HELD", studentStatus: "ABSENT" },
      ],
      P,
    );

    const rolled = summarizeAcrossSubjects(
      [
        { subjectId: "big", summary: many },
        { subjectId: "small", summary: few },
      ],
      P,
    );
    // 40/42 ≈ 95.24, not the 50 a naive average of 100 and 0 would give.
    assert.equal(rolled.overallPercentage, 95.24);
    assert.deepEqual(rolled.shortSubjects, ["small"]);
  });

  it("gives no overall figure when no session has been conducted", () => {
    const none = summarizeSubject([{ sessionId: "x", status: "CANCELLED" }], P);
    const rolled = summarizeAcrossSubjects([{ subjectId: "s", summary: none }], P);
    assert.equal(rolled.overallPercentage, null);
  });
});
