import assert from "node:assert/strict";
import { describe, it } from "node:test";
import * as XLSX from "xlsx";

import { DEPARTMENTS } from "../lib/constants";
import {
  APPROVED_DEPARTMENT_ALIASES,
  dedupeOfficialDepartments,
  getAllOfficialDepartmentCodes,
  getDepartmentInfo,
  getDepartmentName,
  isOfficialDepartment,
  normalizeDepartment,
  OFFICIAL_DEPARTMENT_CODES,
  OFFICIAL_DEPARTMENTS,
  resolveOfficialDepartment,
  VERIFIED_BRANCH_CODES,
} from "../lib/departments";
import {
  mapBranchCodeToDepartment,
  parseRegisterNumber,
} from "../lib/department-correction";
import { checkDepartmentAccess } from "../lib/department-scope";
import { parseSpreadsheet } from "../lib/import";
import {
  canArchiveAndClearAudit,
  canAssignRole,
  canManageAdmins,
  canManageSettings,
  canRunDepartmentCorrection,
  canWriteData,
} from "../lib/roles";

const EXPECTED_SEVEN = ["AI&DS", "AIML", "CSE", "ECE", "EEE", "IT", "MECH"];

describe("Official 7-Department Registry", () => {
  it("contains exactly the 7 official departments including AIML and MECH", () => {
    assert.deepEqual([...OFFICIAL_DEPARTMENT_CODES], EXPECTED_SEVEN);
    assert.deepEqual([...DEPARTMENTS], EXPECTED_SEVEN);
    assert.deepEqual(getAllOfficialDepartmentCodes(), EXPECTED_SEVEN);
    assert.equal(OFFICIAL_DEPARTMENTS.length, 7);
    assert.equal(isOfficialDepartment("AIML"), true);
    assert.equal(isOfficialDepartment("MECH"), true);
  });

  it("has no duplicate department codes or duplicate dedupe output", () => {
    assert.equal(new Set(OFFICIAL_DEPARTMENT_CODES).size, 7);
    const deduped = dedupeOfficialDepartments(
      ["AIDS", "AI&DS", "  ai&ds ", "B.TECH IT", "IT", "III", "CSE", "ECE+D266:D318", "ECE"],
      { includeAllOfficial: true },
    );
    assert.deepEqual(deduped, EXPECTED_SEVEN);
  });

  it("maps official names accurately", () => {
    assert.equal(getDepartmentName("AI&DS"), "Artificial Intelligence and Data Science");
    assert.equal(getDepartmentName("AIML"), "Artificial Intelligence and Machine Learning");
    assert.equal(getDepartmentName("CSE"), "Computer Science and Engineering");
    assert.equal(getDepartmentName("ECE"), "Electronics and Communication Engineering");
    assert.equal(getDepartmentName("EEE"), "Electrical and Electronics Engineering");
    assert.equal(getDepartmentName("IT"), "Information Technology");
    assert.equal(getDepartmentName("MECH"), "Mechanical Engineering");
    assert.equal(getDepartmentInfo("AIDS")?.code, "AI&DS");
  });

  it("keeps only the 3 verified register-number branch codes (104=CSE, 106=ECE, 205=IT)", () => {
    assert.deepEqual(
      { ...VERIFIED_BRANCH_CODES },
      { "104": "CSE", "106": "ECE", "205": "IT" },
    );
    assert.equal(mapBranchCodeToDepartment("104"), "CSE");
    assert.equal(mapBranchCodeToDepartment("106"), "ECE");
    assert.equal(mapBranchCodeToDepartment("205"), "IT");
    assert.equal(mapBranchCodeToDepartment("105"), null);
    assert.equal(mapBranchCodeToDepartment("243"), null);
    assert.equal(mapBranchCodeToDepartment("234"), null);
    assert.equal(mapBranchCodeToDepartment("999"), null);
  });

  it("resolves register number 723725106253 to ECE", () => {
    const parsed = parseRegisterNumber("723725106253");
    assert.equal(parsed.valid, true);
    if (parsed.valid) {
      assert.equal(parsed.collegeCode, "7237");
      assert.equal(parsed.batchYear, "25");
      assert.equal(parsed.branchCode, "106");
      assert.equal(parsed.studentNumber, "253");
      assert.equal(mapBranchCodeToDepartment(parsed.branchCode), "ECE");
    }
  });
});

describe("Approved legacy alias normalization & unknown preservation", () => {
  it("normalizes all 4 approved legacy aliases correctly", () => {
    assert.deepEqual({ ...APPROVED_DEPARTMENT_ALIASES }, {
      AIDS: "AI&DS",
      "B.TECH IT": "IT",
      III: "CSE",
      "ECE+D266:D318": "ECE",
    });

    assert.equal(normalizeDepartment("AIDS"), "AI&DS");
    assert.equal(normalizeDepartment("  aids  "), "AI&DS");
    assert.equal(normalizeDepartment("B.TECH IT"), "IT");
    assert.equal(normalizeDepartment("b.tech   it"), "IT");
    assert.equal(normalizeDepartment("III"), "CSE");
    assert.equal(normalizeDepartment("iii"), "CSE");
    assert.equal(normalizeDepartment("ECE+D266:D318"), "ECE");
  });

  it("does not silently reassign unknown department names", () => {
    assert.equal(normalizeDepartment("CIVIL"), "CIVIL");
    assert.equal(normalizeDepartment("AGRI"), "AGRI");
    assert.equal(normalizeDepartment("ROBOTICS"), "ROBOTICS");
    assert.equal(resolveOfficialDepartment("CIVIL"), null);
    assert.equal(resolveOfficialDepartment("AGRI"), null);
    assert.equal(resolveOfficialDepartment("ROBOTICS"), null);
    assert.equal(isOfficialDepartment("CIVIL"), false);
  });

  it("accepts AIML and MECH even with zero students", () => {
    assert.equal(resolveOfficialDepartment("AIML"), "AIML");
    assert.equal(resolveOfficialDepartment("aiml"), "AIML");
    assert.equal(resolveOfficialDepartment("MECH"), "MECH");
    assert.equal(resolveOfficialDepartment(" mech "), "MECH");
    assert.deepEqual(
      dedupeOfficialDepartments(["CSE"], { includeAllOfficial: true }),
      EXPECTED_SEVEN,
    );
  });
});

describe("Import spreadsheet department validation", () => {
  it("accepts official codes + approved aliases and rejects unknown departments", () => {
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.json_to_sheet([
      {
        "Register No": "723725104001",
        Name: "Alice",
        Department: "AIDS",
        Year: "2",
        Section: "A",
        Role: "Student",
        "LeetCode Username": "alice_lc",
      },
      {
        "Register No": "723725205002",
        Name: "Bob",
        Department: "B.TECH IT",
        Year: "2",
        Section: "A",
        Role: "Student",
        "LeetCode Username": "bob_lc",
      },
      {
        "Register No": "723725104003",
        Name: "Carol",
        Department: "AIML",
        Year: "1",
        Section: "A",
        Role: "Student",
        "LeetCode Username": "carol_lc",
      },
      {
        "Register No": "723725104004",
        Name: "Dan",
        Department: "ROBOTICS",
        Year: "1",
        Section: "A",
        Role: "Student",
        "LeetCode Username": "dan_lc",
      },
    ]);
    XLSX.utils.book_append_sheet(wb, ws, "Users");
    const buffer = XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;

    const result = parseSpreadsheet(buffer, "test.xlsx");
    assert.equal(result.valid.length, 3);
    assert.equal(result.valid[0].department, "AI&DS");
    assert.equal(result.valid[1].department, "IT");
    assert.equal(result.valid[2].department, "AIML");
    assert.equal(result.issues.length, 1);
    assert.match(result.issues[0].reason, /Unknown department "ROBOTICS"/);
  });
});

describe("RBAC department-scoped access across all 5 roles", () => {
  it("allows HOD and STAFF strictly their assigned department (including AIML/MECH)", () => {
    const hod = { role: "HOD" as const, department: "AIML" };
    assert.deepEqual(checkDepartmentAccess(hod, "aiml"), {
      allowed: true,
      effectiveDepartment: "AIML",
      isScoped: true,
    });
    assert.deepEqual(checkDepartmentAccess(hod, "CSE"), {
      allowed: false,
      reason: "cross_department",
    });

    const staff = { role: "STAFF" as const, department: "MECH" };
    assert.deepEqual(checkDepartmentAccess(staff, undefined), {
      allowed: true,
      effectiveDepartment: "MECH",
      isScoped: true,
    });
    assert.deepEqual(checkDepartmentAccess(staff, "IT"), {
      allowed: false,
      reason: "cross_department",
    });
  });

  it("preserves PRINCIPAL read-only, ADMIN restrictions, and SUPER_ADMIN full access", () => {
    assert.deepEqual(checkDepartmentAccess({ role: "PRINCIPAL", department: null }, "MECH"), {
      allowed: true,
      effectiveDepartment: "MECH",
      isScoped: false,
    });
    assert.equal(canWriteData("PRINCIPAL"), false);
    assert.equal(canManageSettings("PRINCIPAL"), false);

    assert.equal(canWriteData("ADMIN"), true);
    assert.equal(canManageAdmins("ADMIN"), false);
    assert.equal(canArchiveAndClearAudit("ADMIN"), false);
    assert.equal(canRunDepartmentCorrection("ADMIN"), false);
    assert.equal(canAssignRole("ADMIN", "SUPER_ADMIN"), false);

    assert.equal(canWriteData("SUPER_ADMIN"), true);
    assert.equal(canManageAdmins("SUPER_ADMIN"), true);
    assert.equal(canManageSettings("SUPER_ADMIN"), true);
    assert.equal(canArchiveAndClearAudit("SUPER_ADMIN"), true);
    assert.equal(canRunDepartmentCorrection("SUPER_ADMIN"), true);
    assert.equal(canAssignRole("SUPER_ADMIN", "HOD"), true);
  });
});
