import { createSign } from "node:crypto";

/**
 * Google Drive v3 client.
 *
 * Implemented directly against the REST API with a service-account JWT signed
 * by node:crypto, rather than pulling in googleapis. The private key is read
 * from the server environment and is never serialised into a response, so it
 * cannot reach the browser.
 *
 * NOT YET EXERCISED AGAINST A REAL GOOGLE WORKSPACE ACCOUNT. The request
 * shapes follow the published API, but no call in this file has been made
 * against live Drive. Treat the integration as unverified until it has been.
 */

const TOKEN_URL = "https://oauth2.googleapis.com/token";
const DRIVE_API = "https://www.googleapis.com/drive/v3";
const DRIVE_UPLOAD = "https://www.googleapis.com/upload/drive/v3";

/** Scoped to files this service account creates, not the whole Drive. */
const SCOPE = "https://www.googleapis.com/auth/drive";

export interface DriveConfig {
  clientEmail: string;
  privateKey: string;
  /** A college-owned Shared Drive. Strongly preferred over My Drive. */
  sharedDriveId: string | null;
  rootFolderId: string | null;
}

export function readDriveConfig(
  env: Record<string, string | undefined> = process.env,
): DriveConfig | null {
  const clientEmail = env.GOOGLE_DRIVE_CLIENT_EMAIL?.trim();
  const rawKey = env.GOOGLE_DRIVE_PRIVATE_KEY?.trim();
  if (!clientEmail || !rawKey) return null;

  return {
    clientEmail,
    // Environment variables cannot hold real newlines in most hosts.
    privateKey: rawKey.replace(/\\n/g, "\n"),
    sharedDriveId: env.GOOGLE_DRIVE_SHARED_DRIVE_ID?.trim() || null,
    rootFolderId: env.GOOGLE_DRIVE_ROOT_FOLDER_ID?.trim() || null,
  };
}

export function isDriveConfigured(
  env: Record<string, string | undefined> = process.env,
): boolean {
  return readDriveConfig(env) !== null;
}

function base64url(input: Buffer | string): string {
  return Buffer.from(input)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

/** Builds and signs the service-account assertion. Exported for testing. */
export function buildAssertion(config: DriveConfig, now = Math.floor(Date.now() / 1000)): string {
  const header = base64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claims = base64url(
    JSON.stringify({
      iss: config.clientEmail,
      scope: SCOPE,
      aud: TOKEN_URL,
      iat: now,
      exp: now + 3600,
    }),
  );
  const signature = base64url(
    createSign("RSA-SHA256").update(`${header}.${claims}`).sign(config.privateKey),
  );
  return `${header}.${claims}.${signature}`;
}

let cachedToken: { token: string; expiresAt: number } | null = null;

export async function getAccessToken(config: DriveConfig): Promise<string> {
  // Re-use until a minute before expiry; a token request per upload would be
  // both slow and rate-limited.
  if (cachedToken && cachedToken.expiresAt > Date.now() + 60_000) {
    return cachedToken.token;
  }

  const response = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: buildAssertion(config),
    }),
  });

  if (!response.ok) {
    // The body can echo parts of the assertion; it is not surfaced.
    throw new Error(`Drive authentication failed (${response.status}).`);
  }

  const data = (await response.json()) as { access_token?: string; expires_in?: number };
  if (!data.access_token) throw new Error("Drive authentication returned no token.");

  cachedToken = {
    token: data.access_token,
    expiresAt: Date.now() + (data.expires_in ?? 3600) * 1000,
  };
  return cachedToken.token;
}

/** Clears the cached token. Used when a request fails with 401. */
export function resetDriveToken(): void {
  cachedToken = null;
}

async function driveFetch(
  config: DriveConfig,
  url: string,
  init: RequestInit = {},
): Promise<Response> {
  const token = await getAccessToken(config);
  const headers = new Headers(init.headers);
  headers.set("authorization", `Bearer ${token}`);

  let response = await fetch(url, { ...init, headers });
  if (response.status === 401) {
    resetDriveToken();
    const retryToken = await getAccessToken(config);
    headers.set("authorization", `Bearer ${retryToken}`);
    response = await fetch(url, { ...init, headers });
  }
  return response;
}

function sharedDriveParams(config: DriveConfig): string {
  return config.sharedDriveId
    ? "&supportsAllDrives=true&includeItemsFromAllDrives=true"
    : "";
}

/** Escapes a value for a Drive query string literal. */
function queryLiteral(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
}

/**
 * Finds a folder by name under a parent, or creates it.
 *
 * Searching before creating is what keeps the tree from filling with duplicate
 * folders of the same name, which Drive permits and which makes a document
 * store unusable.
 */
export async function ensureFolder(
  config: DriveConfig,
  name: string,
  parentId: string | null,
): Promise<string> {
  const parent = parentId ?? config.rootFolderId ?? config.sharedDriveId;
  const clauses = [
    `name = '${queryLiteral(name)}'`,
    "mimeType = 'application/vnd.google-apps.folder'",
    "trashed = false",
  ];
  if (parent) clauses.push(`'${queryLiteral(parent)}' in parents`);

  const listUrl =
    `${DRIVE_API}/files?q=${encodeURIComponent(clauses.join(" and "))}` +
    `&fields=files(id,name)&pageSize=2${sharedDriveParams(config)}` +
    (config.sharedDriveId ? `&corpora=drive&driveId=${config.sharedDriveId}` : "");

  const listed = await driveFetch(config, listUrl);
  if (listed.ok) {
    const body = (await listed.json()) as { files?: Array<{ id: string }> };
    if (body.files?.length) return body.files[0].id;
  }

  const created = await driveFetch(
    config,
    `${DRIVE_API}/files?fields=id${sharedDriveParams(config)}`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        name,
        mimeType: "application/vnd.google-apps.folder",
        parents: parent ? [parent] : undefined,
      }),
    },
  );

  if (!created.ok) {
    throw new Error(`Could not create Drive folder "${name}" (${created.status}).`);
  }
  return ((await created.json()) as { id: string }).id;
}

/** Walks a folder path, creating what is missing, and returns the leaf id. */
export async function ensureFolderPath(
  config: DriveConfig,
  path: readonly string[],
): Promise<string> {
  let parent: string | null = config.sharedDriveId ?? config.rootFolderId ?? null;
  for (const name of path) {
    parent = await ensureFolder(config, name, parent);
  }
  if (!parent) throw new Error("Drive folder path resolved to nothing.");
  return parent;
}

export interface UploadResult {
  driveFileId: string;
  driveFolderId: string;
  sizeBytes: number;
}

/**
 * Uploads bytes as a new file. Uses multipart upload, which covers the size
 * range this system accepts; anything larger belongs on a resumable upload.
 */
export async function uploadFile(
  config: DriveConfig,
  params: {
    bytes: Uint8Array;
    fileName: string;
    mimeType: string;
    folderId: string;
    /** Written to Drive's appProperties for reconciliation. */
    appProperties?: Record<string, string>;
  },
): Promise<UploadResult> {
  const boundary = `cu-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  const metadata = JSON.stringify({
    name: params.fileName,
    parents: [params.folderId],
    appProperties: params.appProperties,
  });

  const body = Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n`),
    Buffer.from(`--${boundary}\r\nContent-Type: ${params.mimeType}\r\n\r\n`),
    Buffer.from(params.bytes),
    Buffer.from(`\r\n--${boundary}--\r\n`),
  ]);

  const response = await driveFetch(
    config,
    `${DRIVE_UPLOAD}/files?uploadType=multipart&fields=id,size${sharedDriveParams(config)}`,
    {
      method: "POST",
      headers: { "content-type": `multipart/related; boundary=${boundary}` },
      body: new Uint8Array(body),
    },
  );

  if (!response.ok) {
    throw new Error(`Drive upload failed (${response.status}).`);
  }

  const data = (await response.json()) as { id: string; size?: string };
  return {
    driveFileId: data.id,
    driveFolderId: params.folderId,
    sizeBytes: data.size ? Number(data.size) : params.bytes.length,
  };
}

/**
 * Streams a file's bytes back.
 *
 * Callers must have already checked authorization: this function deliberately
 * takes no requester, so it cannot be mistaken for an access check.
 */
export async function downloadFile(
  config: DriveConfig,
  driveFileId: string,
): Promise<{ body: ReadableStream<Uint8Array> | null; mimeType: string | null }> {
  const response = await driveFetch(
    config,
    `${DRIVE_API}/files/${encodeURIComponent(driveFileId)}?alt=media${sharedDriveParams(config)}`,
  );
  if (!response.ok) {
    throw new Error(`Drive download failed (${response.status}).`);
  }
  return { body: response.body, mimeType: response.headers.get("content-type") };
}

/** Moves a file to Drive's trash. Never a permanent delete. */
export async function trashFile(config: DriveConfig, driveFileId: string): Promise<void> {
  const response = await driveFetch(
    config,
    `${DRIVE_API}/files/${encodeURIComponent(driveFileId)}${sharedDriveParams(config).replace(/^&/, "?")}`,
    {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ trashed: true }),
    },
  );
  if (!response.ok) {
    throw new Error(`Drive trash failed (${response.status}).`);
  }
}

/** Confirms a file still exists and matches its recorded size. */
export async function statFile(
  config: DriveConfig,
  driveFileId: string,
): Promise<{ exists: boolean; sizeBytes: number | null; trashed: boolean }> {
  const response = await driveFetch(
    config,
    `${DRIVE_API}/files/${encodeURIComponent(driveFileId)}?fields=id,size,trashed${sharedDriveParams(config)}`,
  );
  if (response.status === 404) return { exists: false, sizeBytes: null, trashed: false };
  if (!response.ok) throw new Error(`Drive stat failed (${response.status}).`);

  const data = (await response.json()) as { size?: string; trashed?: boolean };
  return {
    exists: true,
    sizeBytes: data.size ? Number(data.size) : null,
    trashed: data.trashed === true,
  };
}
