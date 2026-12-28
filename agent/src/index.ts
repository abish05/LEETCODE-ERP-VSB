import { hostname } from "node:os";

import { readCsvRows, type AgentRow } from "./csv-source.js";

/**
 * CONTROL UNIT attendance agent.
 *
 * Runs on a campus machine that can reach eTimeTrackLite over the LAN. It is
 * the durable runner for synchronisation: CONTROL UNIT only queues a job and
 * validates what comes back, so no server request has to stay open while a
 * whole college is read.
 *
 *   node dist/index.js                      poll forever
 *   node dist/index.js --once               claim at most one job, then exit
 *   node dist/index.js --source=csv file    read a CSV instead of Oracle
 */

const BASE_URL = required("CONTROL_UNIT_URL").replace(/\/+$/, "");
const SECRET = required("ATTENDANCE_AGENT_SECRET");
const POLL_MS = Number(process.env.AGENT_POLL_MS ?? 30_000);
const BATCH_SIZE = Number(process.env.AGENT_BATCH_SIZE ?? 500);
const HEARTBEAT_MS = 60_000;

function required(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    console.error(`[agent] ${name} is not set. See agent/README.md.`);
    process.exit(1);
  }
  return value;
}

interface Job {
  id: string;
  claimToken: string;
  syncType: string;
  sourceKey: string;
  dateFrom: string;
  dateTo: string;
}

async function api<T>(
  path: string,
  init: { method?: string; body?: unknown; headers?: Record<string, string> } = {},
): Promise<T> {
  const response = await fetch(`${BASE_URL}${path}`, {
    method: init.method ?? "GET",
    headers: {
      Authorization: `Bearer ${SECRET}`,
      "x-agent-hostname": hostname(),
      ...(init.body ? { "Content-Type": "application/json" } : {}),
      ...init.headers,
    },
    body: init.body ? JSON.stringify(init.body) : undefined,
  });

  const text = await response.text();
  if (!response.ok) {
    throw new Error(`${init.method ?? "GET"} ${path} → ${response.status}: ${text.slice(0, 300)}`);
  }
  return (text ? JSON.parse(text) : {}) as T;
}

async function readSource(job: Job): Promise<AgentRow[]> {
  const csvArg = process.argv.find((a) => a.startsWith("--source=csv"));
  if (csvArg) {
    const file = process.argv[process.argv.indexOf(csvArg) + 1];
    if (!file) throw new Error("--source=csv requires a file path.");
    console.log(`[agent] reading CSV ${file}`);
    const rows = readCsvRows(file);
    // The CSV may span more than the requested window.
    return rows.filter(
      (r) => r.attendanceDate >= job.dateFrom && r.attendanceDate <= job.dateTo,
    );
  }

  const { readFromOracle } = await import("./oracle.js");
  console.log(`[agent] querying Oracle for ${job.dateFrom} → ${job.dateTo}`);
  return readFromOracle(job.dateFrom, job.dateTo);
}

async function runJob(job: Job): Promise<void> {
  console.log(`[agent] claimed job ${job.id} (${job.syncType} ${job.dateFrom}→${job.dateTo})`);

  const beat = setInterval(() => {
    api(`/api/attendance/agent/jobs/${job.id}/heartbeat`, {
      method: "POST",
      headers: { "x-claim-token": job.claimToken },
    }).catch((e) => console.warn("[agent] heartbeat failed:", (e as Error).message));
  }, HEARTBEAT_MS);

  try {
    const rows = await readSource(job);
    const batches = Math.max(1, Math.ceil(rows.length / BATCH_SIZE));
    console.log(`[agent] ${rows.length} source row(s) → ${batches} batch(es)`);

    for (let i = 0; i < batches; i++) {
      const slice = rows.slice(i * BATCH_SIZE, (i + 1) * BATCH_SIZE);
      await api("/api/attendance/agent/batches", {
        method: "POST",
        body: {
          jobId: job.id,
          claimToken: job.claimToken,
          sequence: i,
          expectedBatches: batches,
          rows: slice,
        },
      });
      console.log(`[agent]   batch ${i + 1}/${batches} (${slice.length} rows) accepted`);
    }

    const result = await api<{ published: boolean; status: string; reason?: string }>(
      `/api/attendance/agent/jobs/${job.id}/complete`,
      {
        method: "POST",
        body: {
          claimToken: job.claimToken,
          expectedBatches: batches,
          reportedFetched: rows.length,
        },
      },
    );
    console.log(
      result.published
        ? `[agent] job ${job.id} published (${result.status})`
        : `[agent] job ${job.id} NOT published: ${result.reason ?? result.status}`,
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`[agent] job ${job.id} failed:`, message);
    // Tell the server, so it records the failure and publishes nothing.
    await api(`/api/attendance/agent/jobs/${job.id}/complete`, {
      method: "POST",
      body: { claimToken: job.claimToken, failed: true, errorSummary: message.slice(0, 2000) },
    }).catch(() => undefined);
  } finally {
    clearInterval(beat);
  }
}

async function tick(): Promise<boolean> {
  const { job } = await api<{ job: Job | null }>("/api/attendance/agent/jobs");
  if (!job) return false;
  await runJob(job);
  return true;
}

async function main(): Promise<void> {
  const once = process.argv.includes("--once");
  console.log(`[agent] CONTROL UNIT attendance agent on ${hostname()} → ${BASE_URL}`);

  if (once) {
    const did = await tick();
    if (!did) console.log("[agent] no pending job.");
    return;
  }

  for (;;) {
    try {
      const did = await tick();
      if (!did) await new Promise((r) => setTimeout(r, POLL_MS));
    } catch (error) {
      console.error("[agent] poll error:", (error as Error).message);
      await new Promise((r) => setTimeout(r, POLL_MS));
    }
  }
}

main().catch((error) => {
  console.error("[agent] fatal:", error);
  process.exit(1);
});
