import { loadSourceMapping, mapRow } from "./source-mapping.js";
import type { AgentRow } from "./csv-source.js";

/**
 * eTimeTrackLite reader.
 *
 * node-oracledb 6.x runs in Thin mode by default, so the college machine does
 * NOT need Oracle Instant Client installed. The query itself lives in
 * source-mapping.json — change that, not this file.
 *
 * The driver is imported dynamically and typed structurally so the agent still
 * compiles and runs in `--source=csv` mode on a machine with no Oracle driver.
 */

interface OracleConnection {
  execute(
    sql: string,
    binds: Record<string, unknown>,
  ): Promise<{ rows?: Record<string, unknown>[] }>;
  close(): Promise<void>;
}

interface OracleDriver {
  outFormat: number;
  OUT_FORMAT_OBJECT: number;
  getConnection(options: {
    user: string;
    password: string;
    connectString: string;
  }): Promise<OracleConnection>;
}

async function loadDriver(): Promise<OracleDriver> {
  try {
    // Specifier built at runtime so TypeScript does not try to resolve the
    // optional driver at build time — CSV mode must work without it.
    const specifier = "oracledb";
    const mod = (await import(/* @vite-ignore */ specifier)) as unknown as {
      default?: OracleDriver;
    } & OracleDriver;
    return mod.default ?? mod;
  } catch {
    throw new Error(
      "The 'oracledb' package is not installed. Run `npm install` in agent/, or use --source=csv.",
    );
  }
}

export async function readFromOracle(
  dateFrom: string,
  dateTo: string,
  mappingPath?: string,
): Promise<AgentRow[]> {
  const mapping = loadSourceMapping(mappingPath);
  const oracledb = await loadDriver();
  oracledb.outFormat = oracledb.OUT_FORMAT_OBJECT;

  const connection = await oracledb.getConnection({
    user: requiredEnv("ORACLE_USER"),
    password: requiredEnv("ORACLE_PASSWORD"),
    connectString: requiredEnv("ORACLE_CONNECT_STRING"),
  });

  try {
    const result = await connection.execute(mapping.sql, { dateFrom, dateTo });
    return (result.rows ?? []).map(
      (raw) => mapRow(raw, mapping) as unknown as AgentRow,
    );
  } finally {
    await connection.close();
  }
}

function requiredEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`${name} is not set. See agent/README.md.`);
  return value;
}
