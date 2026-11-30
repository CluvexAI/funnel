// Who is this request? Reads/sets the learner's session cookie. Server-only.

import type { NextRequest, NextResponse } from "next/server";
import type { Academy, Student } from "./shared";
import { studentForSession } from "./store";
import { SESSION_DAYS, hashToken, sessionCookieName } from "./students";

export function currentStudent(request: NextRequest, academy: Academy): Student | null {
  const raw = request.cookies.get(sessionCookieName(academy.id))?.value;
  return raw ? studentForSession(academy.id, hashToken(raw)) : null;
}

export const sessionHash = (request: NextRequest, academy: Academy): string => {
  const raw = request.cookies.get(sessionCookieName(academy.id))?.value;
  return raw ? hashToken(raw) : "";
};

const secure = (request: NextRequest) => request.nextUrl.protocol === "https:" || request.headers.get("x-forwarded-proto") === "https";

export function setSessionCookie(res: NextResponse, request: NextRequest, academy: Academy, token: string): void {
  res.cookies.set(sessionCookieName(academy.id), token, { httpOnly: true, sameSite: "lax", secure: secure(request), path: "/", maxAge: SESSION_DAYS * 86400 });
}

export function clearSessionCookie(res: NextResponse, request: NextRequest, academy: Academy): void {
  res.cookies.set(sessionCookieName(academy.id), "", { httpOnly: true, sameSite: "lax", secure: secure(request), path: "/", maxAge: 0 });
}

/** Best-effort caller address for throttling (the dev server has no proxy header). */
export const callerAddress = (request: NextRequest): string =>
  (request.headers.get("x-forwarded-for")?.split(",")[0] ?? request.headers.get("x-real-ip") ?? "local").trim().slice(0, 64);
