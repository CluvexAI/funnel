// POST /api/ai-voice/session: signs the caller's workspace in to the AI Voice Assistant (creating its own fresh account on the first visit)
// and sets the assistant's sign-in cookies, so the framed assistant opens already signed in as THIS account and no other.
// The workspace is read from the Cluvex sign-in, never from the request. The cookies are replaced on every call, so switching
// Cluvex accounts in one browser never leaves the previous account's agents showing.

import { NextResponse, connection } from "next/server";
import type { NextRequest } from "next/server";
import { failure } from "@/lib/auth/http";
import { ownerRoute } from "@/lib/workspace-guard";
import { workspaceOf } from "@/lib/workspace";
import { sessionFromRequest } from "@/lib/auth/session";
import { COOKIE_TOKEN, COOKIE_USER, voiceSessionFor } from "@/lib/ai-voice/account";
import { dograhUi, warmDograh } from "@/lib/ai-voice/dograh";

const MAX_AGE = 60 * 60 * 24 * 30;

export const POST = ownerRoute(async (request: NextRequest) => {
  await connection();
  const ws = workspaceOf(sessionFromRequest(request)?.user);
  let s;
  try { s = await voiceSessionFor(ws); } catch (e) { return failure({ error: e instanceof Error ? e.message : "The voice assistant is not available.", code: "unavailable", status: 502 }); }
  const ui = dograhUi();
  if (ui.ok) warmDograh(ui.origin, `${COOKIE_TOKEN}=${s.token}; ${COOKIE_USER}=${encodeURIComponent(JSON.stringify(s.user))}`); // compile its pages in the background
  const res = NextResponse.json({ ok: true, created: s.created }, { headers: { "Cache-Control": "no-store" } });
  const base = { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax" as const, maxAge: MAX_AGE, path: "/", ...(process.env.DOGRAH_COOKIE_DOMAIN ? { domain: process.env.DOGRAH_COOKIE_DOMAIN } : {}) };
  res.cookies.set(COOKIE_TOKEN, s.token, base);
  res.cookies.set(COOKIE_USER, JSON.stringify(s.user), base);
  return res;
});
