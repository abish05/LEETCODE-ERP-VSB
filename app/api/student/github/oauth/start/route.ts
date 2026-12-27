import { NextResponse, type NextRequest } from "next/server";

import { isGitHubOAuthConfigured, signGitHubOAuthState } from "@/lib/github";
import { requireStudent } from "@/lib/student-auth";
import { isTokenEncryptionConfigured } from "@/lib/token-crypto";

export const dynamic = "force-dynamic";

/** GET /api/student/github/oauth/start — initiates min-scope GitHub OAuth (`read:user`). */
export async function GET(request: NextRequest) {
  const { student, response } = await requireStudent();
  if (response) return response;

  if (!isGitHubOAuthConfigured() || !isTokenEncryptionConfigured()) {
    return NextResponse.redirect(
      new URL("/student/github?error=oauth_not_configured", request.url),
    );
  }

  const state = signGitHubOAuthState(student.userId);
  const redirectUri = new URL("/api/student/github/oauth/callback", request.url).toString();
  const authorizeUrl = new URL("https://github.com/login/oauth/authorize");
  authorizeUrl.searchParams.set("client_id", process.env.GITHUB_CLIENT_ID!);
  authorizeUrl.searchParams.set("redirect_uri", redirectUri);
  authorizeUrl.searchParams.set("scope", "read:user");
  authorizeUrl.searchParams.set("state", state);

  return NextResponse.redirect(authorizeUrl);
}
