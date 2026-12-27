import { NextResponse, type NextRequest } from "next/server";

import {
  logStudentLogout,
  PORTAL_INTENT_COOKIE,
  STUDENT_COOKIE_OPTIONS,
  STUDENT_PENDING_COOKIE,
  STUDENT_SESSION_COOKIE,
} from "@/lib/student-auth";

export const dynamic = "force-dynamic";

/** POST /api/student/auth/logout — revokes student DB session and clears host-only cookies. */
export async function POST(request: NextRequest) {
  const rawToken =
    request.cookies.get("__Secure-lt.student-session")?.value ||
    request.cookies.get("lt.student-session")?.value;

  await logStudentLogout(rawToken);

  const response = NextResponse.redirect(new URL("/login", request.url), {
    status: 303,
  });
  response.cookies.set(STUDENT_SESSION_COOKIE, "", {
    ...STUDENT_COOKIE_OPTIONS,
    maxAge: 0,
  });
  response.cookies.set(STUDENT_PENDING_COOKIE, "", {
    ...STUDENT_COOKIE_OPTIONS,
    maxAge: 0,
  });
  response.cookies.delete(PORTAL_INTENT_COOKIE);
  return response;
}
