import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Official GitHub REST API client (read-only, minimum scopes).
 * Supports both public profile URL syncing and optional authorized OAuth tokens.
 */

const GITHUB_API = "https://api.github.com";

export function parseGitHubUsername(input: string): string | null {
  if (!input) return null;
  const trimmed = input.trim();
  const urlMatch = trimmed.match(
    /^https?:\/\/(?:www\.)?github\.com\/([A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?)\/?$/i,
  );
  if (urlMatch) return urlMatch[1];
  if (/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/.test(trimmed)) {
    return trimmed;
  }
  return null;
}

export interface GitHubRepoSummary {
  githubRepoId: string;
  name: string;
  fullName: string;
  htmlUrl: string;
  description: string | null;
  language: string | null;
  stars: number;
  forks: number;
  defaultBranch: string;
  isPrivate: boolean;
  isArchived: boolean;
  pushedAt: Date | null;
}

export interface GitHubSyncResult {
  ok: true;
  githubUserId: string;
  username: string;
  publicReposCount: number;
  followersCount: number;
  repositories: GitHubRepoSummary[];
}

export interface GitHubSyncFailure {
  ok: false;
  statusCode: number | null;
  error: string;
}

export async function fetchGitHubProfileAndRepos(
  username: string,
  bearerToken?: string,
): Promise<GitHubSyncResult | GitHubSyncFailure> {
  const token = bearerToken || process.env.GITHUB_API_TOKEN || undefined;
  const headers: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "User-Agent": "LeetTrack-AI-Institutional-Platform",
    "X-GitHub-Api-Version": "2022-11-28",
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };

  try {
    const userRes = await fetch(`${GITHUB_API}/users/${encodeURIComponent(username)}`, {
      headers,
      signal: AbortSignal.timeout(8_000),
      cache: "no-store",
    });

    if (userRes.status === 404) {
      return { ok: false, statusCode: 404, error: "GitHub user not found." };
    }
    if (userRes.status === 403 || userRes.status === 429) {
      return {
        ok: false,
        statusCode: userRes.status,
        error: "GitHub API rate limit reached. Please retry later.",
      };
    }
    if (!userRes.ok) {
      return {
        ok: false,
        statusCode: userRes.status,
        error: `GitHub API returned status ${userRes.status}.`,
      };
    }

    const userJson = (await userRes.json()) as {
      id: number;
      login: string;
      public_repos: number;
      followers: number;
    };

    const reposRes = await fetch(
      `${GITHUB_API}/users/${encodeURIComponent(userJson.login)}/repos?per_page=100&sort=updated&type=owner`,
      {
        headers,
        signal: AbortSignal.timeout(10_000),
        cache: "no-store",
      },
    );

    const repositories: GitHubRepoSummary[] = [];
    if (reposRes.ok) {
      const reposJson = (await reposRes.json()) as Array<{
        id: number;
        name: string;
        full_name: string;
        html_url: string;
        description: string | null;
        language: string | null;
        stargazers_count: number;
        forks_count: number;
        default_branch: string;
        private: boolean;
        archived: boolean;
        pushed_at: string | null;
      }>;

      for (const r of reposJson) {
        repositories.push({
          githubRepoId: String(r.id),
          name: r.name,
          fullName: r.full_name,
          htmlUrl: r.html_url,
          description: r.description ?? null,
          language: r.language ?? null,
          stars: r.stargazers_count ?? 0,
          forks: r.forks_count ?? 0,
          defaultBranch: r.default_branch ?? "main",
          isPrivate: Boolean(r.private),
          isArchived: Boolean(r.archived),
          pushedAt: r.pushed_at ? new Date(r.pushed_at) : null,
        });
      }
    }

    return {
      ok: true,
      githubUserId: String(userJson.id),
      username: userJson.login,
      publicReposCount: userJson.public_repos ?? repositories.length,
      followersCount: userJson.followers ?? 0,
      repositories,
    };
  } catch {
    return {
      ok: false,
      statusCode: null,
      error: "Could not reach GitHub API right now.",
    };
  }
}

export function isGitHubOAuthConfigured(
  env: Record<string, string | undefined> = process.env,
): boolean {
  return Boolean(env.GITHUB_CLIENT_ID?.trim() && env.GITHUB_CLIENT_SECRET?.trim());
}

function getStateSecret(): string {
  const secret = process.env.AUTH_SECRET?.trim();
  if (!secret || secret.length < 16) {
    throw new Error("AUTH_SECRET is required to sign GitHub OAuth state.");
  }
  return secret;
}

export function signGitHubOAuthState(userId: string): string {
  const payload = Buffer.from(
    JSON.stringify({ userId, exp: Date.now() + 10 * 60_000 }),
    "utf8",
  ).toString("base64url");
  const sig = createHmac("sha256", getStateSecret())
    .update(payload)
    .digest("base64url");
  return `${payload}.${sig}`;
}

export function verifyGitHubOAuthState(state: string | null): string | null {
  if (!state) return null;
  const parts = state.split(".");
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  try {
    const expected = createHmac("sha256", getStateSecret())
      .update(payload)
      .digest("base64url");
    const a = Buffer.from(sig);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
    const decoded = JSON.parse(
      Buffer.from(payload, "base64url").toString("utf8"),
    ) as { userId: string; exp: number };
    if (!decoded.userId || decoded.exp <= Date.now()) return null;
    return decoded.userId;
  } catch {
    return null;
  }
}
