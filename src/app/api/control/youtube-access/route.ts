// The YouTube cookies Short Video Reels signs in with (admin only: it is one YouTube session for the whole server). GET -> the status (never the cookies). POST { cookies } saves a Netscape cookies.txt
// (YouTube and Google cookies only). DELETE removes it.
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson } from "@/lib/auth/http";
import { adminRoute } from "@/lib/admin/route";
import { accessStatus, removeCookies, saveCookies } from "@/lib/short-reels/youtube-access";

export const GET = adminRoute(async () => {
  await connection();
  return done({ ok: true, status: await accessStatus() });
});

export const POST = adminRoute(async (request: NextRequest, actor) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const out = await saveCookies(r.body.cookies);
  if (!out.ok) return failure({ error: out.error, code: "invalid", status: 400 });
  console.info(`[short-reels] YouTube cookies saved by ${actor.email} (${out.count} cookies${out.signedIn ? ", signed in" : ", not signed in"})`);
  return done({ ok: true, count: out.count, signedIn: out.signedIn, status: await accessStatus() });
});

export const DELETE = adminRoute(async () => {
  await connection();
  await removeCookies();
  return done({ ok: true, status: await accessStatus() });
});
