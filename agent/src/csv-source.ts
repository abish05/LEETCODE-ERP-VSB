import { readFileSync } from "node:fs";

/**
 * CSV source, so the whole pipeline can be exercised before Oracle access
 * exists. Accepts a flat daily export:
 *   EmployeeCode,Name,Department,Date,Status,InTime,OutTime,DeviceId
 */
export interface AgentRow {
  sourceEmployeeCode: string;
  sourceName: string | null;
  sourceDepartment: string | null;
  attendanceDate: string;
  originalStatus: string;
  firstPunch: string | null;
  lastPunch: string | null;
  deviceId: string | null;
  workedHours: string | null;
}

function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cur += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") { out.push(cur); cur = ""; }
    else cur += ch;
  }
  out.push(cur);
  return out.map((c) => c.trim());
}

const ALIASES: Record<keyof AgentRow, string[]> = {
  sourceEmployeeCode: ["employeecode", "empcode", "code", "registerno", "studentcode"],
  sourceName: ["name", "employeename", "studentname"],
  sourceDepartment: ["department", "departmentname", "dept"],
  attendanceDate: ["date", "attendancedate"],
  originalStatus: ["status", "attendancestatus"],
  firstPunch: ["intime", "firstpunch", "in"],
  lastPunch: ["outtime", "lastpunch", "out"],
  deviceId: ["deviceid", "device"],
  workedHours: ["worktime", "workedhours", "hours"],
};

/** Normalises common date spellings to YYYY-MM-DD; returns "" if unreadable. */
export function normalizeDate(value: string): string {
  const v = value.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return v;
  const m = v.match(/^(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})$/);
  // Indian exports are day-first.
  if (m) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  return "";
}

export function readCsvRows(path: string): AgentRow[] {
  const lines = readFileSync(path, "utf8")
    .split(/\r?\n/)
    .filter((l) => l.trim().length > 0);
  if (lines.length < 2) return [];

  const header = splitCsvLine(lines[0]).map((h) =>
    h.toLowerCase().replace(/[^a-z0-9]/g, ""),
  );
  const index: Partial<Record<keyof AgentRow, number>> = {};
  for (const [field, aliases] of Object.entries(ALIASES) as [keyof AgentRow, string[]][]) {
    const i = header.findIndex((h) => aliases.includes(h));
    if (i !== -1) index[field] = i;
  }
  if (index.sourceEmployeeCode === undefined || index.attendanceDate === undefined) {
    throw new Error(
      `${path}: could not find an employee-code column and a date column in the header.`,
    );
  }

  const at = (cols: string[], field: keyof AgentRow): string | null => {
    const i = index[field];
    if (i === undefined) return null;
    const v = cols[i]?.trim();
    return v ? v : null;
  };

  return lines.slice(1).map((line) => {
    const cols = splitCsvLine(line);
    return {
      sourceEmployeeCode: at(cols, "sourceEmployeeCode") ?? "",
      sourceName: at(cols, "sourceName"),
      sourceDepartment: at(cols, "sourceDepartment"),
      attendanceDate: normalizeDate(at(cols, "attendanceDate") ?? ""),
      originalStatus: at(cols, "originalStatus") ?? "",
      firstPunch: at(cols, "firstPunch"),
      lastPunch: at(cols, "lastPunch"),
      deviceId: at(cols, "deviceId"),
      workedHours: at(cols, "workedHours"),
    };
  });
}
