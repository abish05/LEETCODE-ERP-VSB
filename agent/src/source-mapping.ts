import { readFileSync } from "node:fs";
import { resolve } from "node:path";

/**
 * The single seam between this agent and eTimeTrackLite.
 *
 * The real schema was not available when the agent was written, so the query
 * and the column names live in source-mapping.json rather than in code.
 * Confirming the schema is a config edit, not a rewrite.
 */
export interface SourceMapping {
  sql: string;
  columns: Record<string, string>;
  verified?: boolean;
}

const REQUIRED_FIELDS = [
  "sourceEmployeeCode",
  "attendanceDate",
  "originalStatus",
] as const;

export function loadSourceMapping(path?: string): SourceMapping {
  const file = resolve(path ?? process.env.SOURCE_MAPPING_PATH ?? "source-mapping.json");
  const parsed = JSON.parse(readFileSync(file, "utf8")) as SourceMapping;

  if (!parsed.sql?.includes(":dateFrom") || !parsed.sql.includes(":dateTo")) {
    throw new Error(
      `${file}: sql must bind both :dateFrom and :dateTo, otherwise the whole table would be read.`,
    );
  }
  for (const field of REQUIRED_FIELDS) {
    if (!parsed.columns?.[field]) {
      throw new Error(`${file}: columns.${field} is required.`);
    }
  }
  if (parsed.verified === false) {
    console.warn(
      "[agent] source-mapping.json is marked verified:false — the query has not been confirmed against the real eTimeTrackLite schema yet.",
    );
  }
  return parsed;
}

/** Maps one driver row onto the shape the ingest API expects. */
export function mapRow(
  raw: Record<string, unknown>,
  mapping: SourceMapping,
): Record<string, string | null> {
  const get = (field: string): string | null => {
    const column = mapping.columns[field];
    if (!column) return null;
    const value = raw[column] ?? raw[column.toUpperCase()] ?? raw[column.toLowerCase()];
    if (value === null || value === undefined) return null;
    if (value instanceof Date) return value.toISOString().slice(0, 10);
    return String(value).trim();
  };

  return {
    sourceEmployeeCode: get("sourceEmployeeCode") ?? "",
    sourceName: get("sourceName"),
    sourceDepartment: get("sourceDepartment"),
    attendanceDate: get("attendanceDate") ?? "",
    originalStatus: get("originalStatus") ?? "",
    firstPunch: get("firstPunch"),
    lastPunch: get("lastPunch"),
    deviceId: get("deviceId"),
    workedHours: get("workedHours"),
  };
}
