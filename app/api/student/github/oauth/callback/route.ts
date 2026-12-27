import { NextResponse, type NextRequest } from "next/server";

import { recordAuditLog } from "@/lib/audit";
import { isGitHubOAuthConfigured, verifyGitHubOAuthState } from "@/lib/github";
import { prisma } from "@/lib/prisma";
import { requireStudent } from "@/lib/student-auth";
import { encryptToken, isTokenEncryptionConfigured } from "@/lib/token-crypto";

export const dynamic = "force-dynamic";

/** GET /api/student/github/oauth/callback — verifies state, encrypts token at rest, binds safely. */
export async function GET(request: NextRequest) {
  const { student, response } = await requireStudent();
  if (response) return response;

  if (!isGitHubOAuthConfigured() || !isTokenEncryptionConfigured()) {
    return NextResponse.redirect(
      new URL("/student/github?error=oauth_not_configured", request.url),
    );
  }

  const { searchParams } = new URL(request.url);
  const code = searchParams.get("code");
  const state = searchParams.get("state");

  const stateUserId = verifyGitHubOAuthState(state);
  if (!code || !stateUserId || stateUserId !== student.userId) {
    return NextResponse.redirect(new URL("/student/github?error=invalid_state", request.url));
  }

  try {
    const redirectUri = new URL("/api/student/github/oauth/callback", request.url).toString();
    const tokenRes = await fetch("https://github.com/login/oauth/access_token", {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        client_id: process.env.GITHUB_CLIENT_ID,
        client_secret: process.env.GITHUB_CLIENT_SECRET,
        code,
        redirect_uri: redirectUri,
      }),
      signal: AbortSignal.timeout(8_000),
    });

    const tokenJson = (await tokenRes.json()) as {
      access_token?: string;
      scope?: string;
      error?: string;
    };
    if (!tokenJson.access_token) {
      return NextResponse.redirect(new URL("/student/github?error=token_exchange", request.url));
    }

    const userRes = await fetch("https://api.github.com/user", {
      headers: {
        Authorization: `Bearer ${tokenJson.access_token}`,
        Accept: "application/vnd.github+json",
        "User-Agent": "LeetTrack-AI-Institutional-Platform",
      },
      signal: AbortSignal.timeout(8_000),
    });
    if (!userRes.ok) {
      return NextResponse.redirect(new URL("/student/github?error=profile_fetch", request.url));
    }
    const ghUser = (await userRes.json()) as {
      id: number;
      login: string;
      public_repos: number;
      followers: number;
    };

    const githubUserId = String(ghUser.id);
    const conflict = await prisma.studentGitHubConnection.findUnique({
      where: { githubUserId },
    });
    if (conflict && conflict.userId !== student.userId) {
      return NextResponse.redirect(new URL("/student/github?error=already_linked", request.url));
    }

    const { ciphertext, keyVersion } = encryptToken(tokenJson.access_token);
    const profileUrl = `https://github.com/${ghUser.login}`;

    await prisma.$transaction([
      prisma.studentGitHubConnection.upsert({
        where: { userId: student.userId },
        create: {
          userId: student.userId,
          githubUserId,
          username: ghUser.login,
          profileUrl,
          accessTokenEncrypted: ciphertext,
          tokenKeyVersion: keyVersion,
          scopes: tokenJson.scope ?? "read:user",
          isOAuthConnected: true,
          publicReposCount: ghUser.public_repos ?? 0,
          followersCount: ghUser.followers ?? 0,
        },
        update: {
          githubUserId,
          username: ghUser.login,
          profileUrl,
          accessTokenEncrypted: ciphertext,
          tokenKeyVersion: keyVersion,
          scopes: tokenJson.scope ?? "read:user",
          isOAuthConnected: true,
          revokedAt: null,
          publicReposCount: ghUser.public_repos ?? 0,
          followersCount: ghUser.followers ?? 0,
        },
      }),
      prisma.user.update({
        where: { id: student.userId },
        data: { githubUrl: profileUrl },
      }),
    ]);

    await recordAuditLog({
      action: "GITHUB_CONNECTED",
      targetEmail: student.verifiedEmail,
      metadata: {
        userId: student.userId,
        username: ghUser.login,
        method: "oauth",
        scopes: tokenJson.scope ?? "read:user",
      },
    });

    return NextResponse.redirect(new URL("/student/github?connected=1", request.url));
  } catch (err) {
    console.error("[github-oauth] Callback error:", err);
    return NextResponse.redirect(new URL("/student/github?error=callback_failed", request.url));
  }
}
