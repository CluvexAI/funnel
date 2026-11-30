import type { NextRequest } from "next/server";
import { done, readJson } from "@/lib/auth/http";
import { logout } from "@/lib/auth/service";
import { clearSessionCookie, sessionFromRequest } from "@/lib/auth/session";

export async function POST(request: NextRequest) {
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const s = sessionFromRequest(request);
  if (s) logout(s.session.id);
  const res = done({});
  clearSessionCookie(res);
  return res;
}
