import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  buildAttendanceUserFilter,
  type AttendanceScopeRequest,
} from "../lib/attendance-scope";

const req = (o: Partial<AttendanceScopeRequest> = {}): AttendanceScopeRequest => ({
  role: "STUDENT",
  scope: "INSTITUTION",
  department: null,
  allowedClassIds: [],
  ...o,
});

function where(o: Partial<AttendanceScopeRequest> = {}) {
  const r = buildAttendanceUserFilter(req(o));
  assert.ok(r.ok, "expected an allowed scope");
  return r.where;
}

describe("lib/attendance-scope", () => {
  it("never mixes staff into a student list", () => {
    // The defect this fixes: no role filter at all, so lecturers appeared in
    // the student attendance roll with their department shown as a class.
    assert.equal(where({ role: "STUDENT" }).role, "STUDENT");
    assert.equal(where({ role: "STAFF" }).role, "STAFF");
  });

  it("scopes staff by department only — they hold no class", () => {
    const w = where({ role: "STAFF", department: "CSE" });
    assert.equal(w.department, "CSE");
    assert.equal(w.classMemberships, undefined);
  });

  it("ignores a class or section asked for on a staff query", () => {
    const w = where({
      role: "STAFF",
      requestedClassId: "c1",
      requestedSection: "A",
      requestedYear: "3",
    });
    assert.equal(w.classMemberships, undefined);
    assert.equal(w.section, undefined);
    assert.equal(w.year, undefined);
  });

  it("refuses staff attendance to a class teacher", () => {
    const r = buildAttendanceUserFilter(req({ role: "STAFF", scope: "ASSIGNED" }));
    assert.equal(r.ok, false);
    assert.equal(r.ok === false && r.kind, "forbidden");
  });

  it("confines a class teacher to their own classes", () => {
    const w = where({ scope: "ASSIGNED", allowedClassIds: ["c1", "c2"] });
    assert.deepEqual(w.classMemberships, {
      some: { classId: { in: ["c1", "c2"] }, isActive: true },
    });
  });

  it("lets a class teacher narrow to one of their own classes", () => {
    const w = where({
      scope: "ASSIGNED",
      allowedClassIds: ["c1", "c2"],
      requestedClassId: "c2",
    });
    assert.deepEqual(w.classMemberships, {
      some: { classId: { in: ["c2"] }, isActive: true },
    });
  });

  it("refuses a class teacher a class that is not theirs", () => {
    const r = buildAttendanceUserFilter(
      req({ scope: "ASSIGNED", allowedClassIds: ["c1"], requestedClassId: "c9" }),
    );
    assert.equal(r.ok, false);
    assert.equal(r.ok === false && r.kind, "forbidden");
  });

  it("returns empty, not everything, when a teacher has no class assigned", () => {
    // Falling through to an unfiltered query here would show one teacher the
    // whole college. It must be empty instead.
    const r = buildAttendanceUserFilter(req({ scope: "ASSIGNED", allowedClassIds: [] }));
    assert.equal(r.ok, false);
    assert.equal(r.ok === false && r.kind, "empty");
  });

  it("pins a HOD to their department", () => {
    const w = where({ scope: "DEPARTMENT", department: "ECE" });
    assert.equal(w.department, "ECE");
  });

  it("keeps the department pin when a HOD also picks a class", () => {
    const w = where({
      scope: "DEPARTMENT",
      department: "ECE",
      requestedClassId: "c5",
    });
    assert.equal(w.department, "ECE");
    assert.deepEqual(w.classMemberships, {
      some: { classId: "c5", isActive: true },
    });
  });

  it("leaves an institution-wide viewer unpinned", () => {
    const w = where({ scope: "INSTITUTION", department: null });
    assert.equal(w.department, undefined);
    assert.equal(w.classMemberships, undefined);
  });

  it("filters by year and section without needing a class row", () => {
    const w = where({ requestedYear: "3", requestedSection: "a" });
    assert.equal(w.year, "3");
    assert.equal(w.section, "A", "section should be upper-cased to match storage");
  });

  it("applies year and section on top of a class teacher's own classes", () => {
    const w = where({
      scope: "ASSIGNED",
      allowedClassIds: ["c1"],
      requestedSection: "B",
    });
    assert.deepEqual(w.classMemberships, {
      some: { classId: { in: ["c1"] }, isActive: true },
    });
    assert.equal(w.section, "B");
  });
});
