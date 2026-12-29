/**
 * Microsoft Graph client for SharePoint / OneDrive for Business.
 *
 * Chosen over Google Drive because the college runs Microsoft 365: it already
 * owns the storage, and this authenticates against the *same* Entra tenant the
 * portal already signs users in with, so there is no second identity system
 * and no second set of credentials to govern.
 *
 * App-only (client credentials) auth. The client secret is read from the
 * server environment and never serialised into a response.
 *
 * NOT YET EXERCISED AGAINST A REAL TENANT. The request shapes follow Graph v1.0
 * as published, but no call in this file has been made against live SharePoint.
 * Treat the integration as unverified until it has been.
 */

const GRAPH = "https://graph.microsoft.com/v1.0";

/** Graph refuses a simple upload above 4 MiB; larger files need a session. */
const SIMPLE_UPLOAD_LIMIT = 4 * 1024 * 1024;

/** Chunk size for upload sessions. Must be a multiple of 320 KiB. */
const UPLOAD_CHUNK_BYTES = 5 * 320 * 1024;

export interface GraphConfig {
  tenantId: string;
  clientId: string;
  clientSecret: string;
  /**
   * Which document library to write to, as either:
   *  - a drive id (preferred, unambiguous), or
   *  - a site path such as "contoso.sharepoint.com:/sites/ControlUnit",
   *    which is resolved to the site's default library.
   */
  driveId: string | null;
  sitePath: string | null;
}

export function readGraphConfig(
  env: Record<string, string | undefined> = process.env,
): GraphConfig | null {
  const tenantId = env.GRAPH_TENANT_ID?.trim();
  const clientId = env.GRAPH_CLIENT_ID?.trim();
  const clientSecret = env.GRAPH_CLIENT_SECRET?.trim();
  const driveId = env.GRAPH_DRIVE_ID?.trim() || null;
  const sitePath = env.GRAPH_SITE_PATH?.trim() || null;

  if (!tenantId || !clientId || !clientSecret) return null;
  // Without somewhere to write, the integration is not configured — rather
  // than silently defaulting to the app's own OneDrive, which no one owns.
  if (!driveId && !sitePath) return null;

  return { tenantId, clientId, clientSecret, driveId, sitePath };
}

export function isGraphConfigured(
  env: Record<string, string | undefined> = process.env,
): boolean {
  return readGraphConfig(env) !== null;
}

/* ── Authentication ───────────────────────────────────────────────────── */

let cachedToken: { token: string; expiresAt: number } | null = null;

export function resetGraphToken(): void {
  cachedToken = null;
}

export async function getAccessToken(config: GraphConfig): Promise<string> {
  // Re-use until a minute before expiry; a token request per upload would be
  // both slow and throttled.
  if (cachedToken && cachedToken.expiresAt > Date.now() + 60_000) {
    return cachedToken.token;
  }

  const response = await fetch(
    `https://login.microsoftonline.com/${encodeURIComponent(config.tenantId)}/oauth2/v2.0/token`,
    {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: config.clientId,
        client_secret: config.clientSecret,
        grant_type: "client_credentials",
        scope: "https://graph.microsoft.com/.default",
      }),
    },
  );

  if (!response.ok) {
    // The body can echo the client id; it is not surfaced.
    throw new Error(`Microsoft Graph authentication failed (${response.status}).`);
  }

  const data = (await response.json()) as {
    access_token?: string;
    expires_in?: number;
  };
  if (!data.access_token) {
    throw new Error("Microsoft Graph authentication returned no token.");
  }

  cachedToken = {
    token: data.access_token,
    expiresAt: Date.now() + (data.expires_in ?? 3600) * 1000,
  };
  return cachedToken.token;
}

async function graphFetch(
  config: GraphConfig,
  path: string,
  init: RequestInit = {},
): Promise<Response> {
  const token = await getAccessToken(config);
  const headers = new Headers(init.headers);
  headers.set("authorization", `Bearer ${token}`);

  const url = path.startsWith("http") ? path : `${GRAPH}${path}`;
  let response = await fetch(url, { ...init, headers });

  if (response.status === 401) {
    resetGraphToken();
    headers.set("authorization", `Bearer ${await getAccessToken(config)}`);
    response = await fetch(url, { ...init, headers });
  }
  return response;
}

/* ── Drive resolution ─────────────────────────────────────────────────── */

let cachedDriveId: { key: string; id: string } | null = null;

/**
 * The document library to write into.
 *
 * Resolved once per configuration and cached: a site lookup on every upload
 * would double the request count for no benefit.
 */
export async function resolveDriveId(config: GraphConfig): Promise<string> {
  if (config.driveId) return config.driveId;

  const key = config.sitePath as string;
  if (cachedDriveId?.key === key) return cachedDriveId.id;

  const site = await graphFetch(config, `/sites/${encodeURI(key)}`);
  if (!site.ok) {
    throw new Error(`Could not resolve SharePoint site (${site.status}).`);
  }
  const siteId = ((await site.json()) as { id: string }).id;

  const drive = await graphFetch(config, `/sites/${siteId}/drive?$select=id`);
  if (!drive.ok) {
    throw new Error(`Could not resolve the site's document library (${drive.status}).`);
  }
  const id = ((await drive.json()) as { id: string }).id;

  cachedDriveId = { key, id };
  return id;
}

/** Escapes a path segment for use in a Graph drive path address. */
function pathSegment(name: string): string {
  return encodeURIComponent(name).replace(/'/g, "%27");
}

/* ── Folders ──────────────────────────────────────────────────────────── */

/**
 * Creates a folder under a parent if it does not already exist.
 *
 * `conflictBehavior: "fail"` plus treating 409 as success is deliberate: two
 * concurrent uploads into the same new folder would otherwise race, and one
 * would get a duplicate folder. Failing and re-reading is the safe order.
 */
export async function ensureFolder(
  config: GraphConfig,
  driveId: string,
  name: string,
  parentPath: readonly string[],
): Promise<void> {
  const parent =
    parentPath.length === 0
      ? `/drives/${driveId}/root/children`
      : `/drives/${driveId}/root:/${parentPath.map(pathSegment).join("/")}:/children`;

  const response = await graphFetch(config, parent, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      name,
      folder: {},
      "@microsoft.graph.conflictBehavior": "fail",
    }),
  });

  if (response.ok || response.status === 409) return;
  throw new Error(`Could not create folder "${name}" (${response.status}).`);
}

/** Walks a folder path, creating what is missing. Returns the path itself. */
export async function ensureFolderPath(
  config: GraphConfig,
  driveId: string,
  path: readonly string[],
): Promise<string[]> {
  for (let i = 0; i < path.length; i++) {
    await ensureFolder(config, driveId, path[i], path.slice(0, i));
  }
  return [...path];
}

/* ── Upload ───────────────────────────────────────────────────────────── */

export interface UploadResult {
  itemId: string;
  driveId: string;
  sizeBytes: number;
}

/**
 * Uploads bytes to a path within the library.
 *
 * Small files go in one request; anything over Graph's 4 MiB simple-upload
 * limit goes through an upload session, chunked.
 */
export async function uploadFile(
  config: GraphConfig,
  params: {
    driveId: string;
    bytes: Uint8Array;
    fileName: string;
    folderPath: readonly string[];
    mimeType: string;
  },
): Promise<UploadResult> {
  const full = [...params.folderPath, params.fileName].map(pathSegment).join("/");

  if (params.bytes.length <= SIMPLE_UPLOAD_LIMIT) {
    const response = await graphFetch(
      config,
      // "rename" rather than "replace": a colliding name must never silently
      // overwrite a document that is already stored.
      `/drives/${params.driveId}/root:/${full}:/content?@microsoft.graph.conflictBehavior=rename`,
      {
        method: "PUT",
        headers: { "content-type": params.mimeType },
        body: params.bytes as BodyInit,
      },
    );
    if (!response.ok) {
      throw new Error(`Upload failed (${response.status}).`);
    }
    const item = (await response.json()) as { id: string; size?: number };
    return {
      itemId: item.id,
      driveId: params.driveId,
      sizeBytes: item.size ?? params.bytes.length,
    };
  }

  return uploadLarge(config, params, full);
}

async function uploadLarge(
  config: GraphConfig,
  params: { driveId: string; bytes: Uint8Array; mimeType: string },
  fullPath: string,
): Promise<UploadResult> {
  const session = await graphFetch(
    config,
    `/drives/${params.driveId}/root:/${fullPath}:/createUploadSession`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        item: { "@microsoft.graph.conflictBehavior": "rename" },
      }),
    },
  );
  if (!session.ok) {
    throw new Error(`Could not start an upload session (${session.status}).`);
  }
  const { uploadUrl } = (await session.json()) as { uploadUrl: string };

  const total = params.bytes.length;
  for (let start = 0; start < total; start += UPLOAD_CHUNK_BYTES) {
    const end = Math.min(start + UPLOAD_CHUNK_BYTES, total);
    const chunk = params.bytes.subarray(start, end);

    // The upload URL carries its own authorisation, so no bearer token here.
    const response = await fetch(uploadUrl, {
      method: "PUT",
      headers: {
        "content-length": String(chunk.length),
        "content-range": `bytes ${start}-${end - 1}/${total}`,
      },
      body: chunk as BodyInit,
    });

    if (response.status === 200 || response.status === 201) {
      const item = (await response.json()) as { id: string; size?: number };
      return { itemId: item.id, driveId: params.driveId, sizeBytes: item.size ?? total };
    }
    if (response.status !== 202) {
      // Abandon the session so a half-written file is not left addressable.
      await fetch(uploadUrl, { method: "DELETE" }).catch(() => {});
      throw new Error(`Chunked upload failed at byte ${start} (${response.status}).`);
    }
  }

  throw new Error("Upload session ended without confirming the file.");
}

/* ── Read, stat, delete ───────────────────────────────────────────────── */

/**
 * Streams a stored file back.
 *
 * Takes no requester on purpose, so it can never be mistaken for an access
 * check: callers must have authorised the read before calling.
 */
export async function downloadFile(
  config: GraphConfig,
  driveId: string,
  itemId: string,
): Promise<{ body: ReadableStream<Uint8Array> | null; mimeType: string | null }> {
  const response = await graphFetch(
    config,
    `/drives/${driveId}/items/${encodeURIComponent(itemId)}/content`,
  );
  if (!response.ok) {
    throw new Error(`Download failed (${response.status}).`);
  }
  return { body: response.body, mimeType: response.headers.get("content-type") };
}

export async function statFile(
  config: GraphConfig,
  driveId: string,
  itemId: string,
): Promise<{ exists: boolean; sizeBytes: number | null; deleted: boolean }> {
  const response = await graphFetch(
    config,
    `/drives/${driveId}/items/${encodeURIComponent(itemId)}?$select=id,size,deleted`,
  );
  if (response.status === 404) return { exists: false, sizeBytes: null, deleted: false };
  if (!response.ok) throw new Error(`Stat failed (${response.status}).`);

  const item = (await response.json()) as { size?: number; deleted?: unknown };
  return {
    exists: true,
    sizeBytes: typeof item.size === "number" ? item.size : null,
    deleted: item.deleted !== undefined,
  };
}

/**
 * Sends an item to the recycle bin.
 *
 * Graph's DELETE is a recycle-bin move, not a permanent erase, which is what
 * we want: an original document is never destroyed by this system.
 */
export async function recycleFile(
  config: GraphConfig,
  driveId: string,
  itemId: string,
): Promise<void> {
  const response = await graphFetch(
    config,
    `/drives/${driveId}/items/${encodeURIComponent(itemId)}`,
    { method: "DELETE" },
  );
  if (!response.ok && response.status !== 404) {
    throw new Error(`Delete failed (${response.status}).`);
  }
}
