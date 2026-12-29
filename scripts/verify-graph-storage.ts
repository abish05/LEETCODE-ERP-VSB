/**
 * End-to-end check of the SharePoint document store.
 *
 * The Graph client is written against the published API but, until this runs,
 * has never spoken to a real tenant. This exercises every operation the upload
 * path depends on, against a real site, and cleans up after itself.
 *
 *   npx tsx scripts/verify-graph-storage.ts
 *
 * Reads GRAPH_* from the environment. Writes one small file to a
 * "_control-unit-selftest" folder and recycles it at the end.
 */
import "dotenv/config";

import {
  downloadFile,
  ensureFolderPath,
  getAccessToken,
  readGraphConfig,
  recycleFile,
  resolveDriveId,
  statFile,
  uploadFile,
} from "../lib/documents/graph-client";

const FOLDER = ["_control-unit-selftest"];

function step(n: number, label: string) {
  process.stdout.write(`${String(n).padStart(2)}. ${label.padEnd(46)}`);
}
function ok(detail = "") {
  console.log(`ok   ${detail}`);
}
function fail(error: unknown): never {
  console.log("FAILED");
  console.error(`\n    ${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
}

async function main() {
  const config = readGraphConfig();
  if (!config) {
    console.error(
      "\nNot configured. Set GRAPH_TENANT_ID, GRAPH_CLIENT_ID, GRAPH_CLIENT_SECRET,\n" +
        "and either GRAPH_SITE_PATH or GRAPH_DRIVE_ID. See docs/erp/SETUP_RUNBOOK.md Part B.\n",
    );
    process.exit(1);
  }
  console.log(
    `\nTenant ${config.tenantId.slice(0, 8)}… · ` +
      `${config.driveId ? `drive ${config.driveId.slice(0, 12)}…` : `site ${config.sitePath}`}\n`,
  );

  step(1, "authenticate (client credentials)");
  try {
    await getAccessToken(config);
    ok();
  } catch (e) {
    fail(e);
  }

  step(2, "resolve the document library");
  let driveId: string;
  try {
    driveId = await resolveDriveId(config);
    ok(driveId.slice(0, 24) + "…");
  } catch (e) {
    fail(e);
  }

  step(3, "create the folder path");
  try {
    await ensureFolderPath(config, driveId, FOLDER);
    ok(FOLDER.join("/"));
  } catch (e) {
    fail(e);
  }

  step(4, "create it again (must not duplicate)");
  try {
    await ensureFolderPath(config, driveId, FOLDER);
    ok("409 treated as success");
  } catch (e) {
    fail(e);
  }

  // A real PDF header, so the tenant sees the content type it was told.
  const bytes = new TextEncoder().encode(
    `%PDF-1.7\n% CONTROL UNIT storage self-test ${new Date().toISOString()}\n`,
  );

  step(5, "upload a small file");
  let itemId: string;
  try {
    const result = await uploadFile(config, {
      driveId,
      bytes,
      fileName: `selftest-${Date.now()}.pdf`,
      folderPath: FOLDER,
      mimeType: "application/pdf",
    });
    itemId = result.itemId;
    ok(`${result.sizeBytes} bytes`);
  } catch (e) {
    fail(e);
  }

  step(6, "stat it (size must match)");
  try {
    const stat = await statFile(config, driveId, itemId);
    if (!stat.exists) throw new Error("uploaded file does not exist");
    if (stat.sizeBytes !== bytes.length) {
      throw new Error(`stored ${stat.sizeBytes} bytes, uploaded ${bytes.length}`);
    }
    ok(`${stat.sizeBytes} bytes`);
  } catch (e) {
    fail(e);
  }

  step(7, "download and compare bytes");
  try {
    const { body } = await downloadFile(config, driveId, itemId);
    if (!body) throw new Error("download returned no body");
    const got = Buffer.from(await new Response(body).arrayBuffer());
    if (!got.equals(Buffer.from(bytes))) {
      throw new Error("downloaded bytes differ from what was uploaded");
    }
    ok("identical");
  } catch (e) {
    fail(e);
  }

  step(8, "recycle it");
  try {
    await recycleFile(config, driveId, itemId);
    const after = await statFile(config, driveId, itemId);
    if (after.exists && !after.deleted) throw new Error("file is still live after delete");
    ok("in the recycle bin, not erased");
  } catch (e) {
    fail(e);
  }

  console.log(
    `\nAll checks passed. The "${FOLDER[0]}" folder is left behind (empty) — ` +
      "delete it by hand if you like.\n",
  );
}

main().catch(fail);
