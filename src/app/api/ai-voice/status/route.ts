// AI Voice Assistant: is Dograh (the voice-agent platform) running?
//   GET  /api/ai-voice/status  - looks, changes nothing.
//   POST /api/ai-voice/status  - looks, and starts it when it is not running (on this computer). { retry: true } restarts a stuck start (admins).
// The addresses come from the server's environment (DOGRAH_UI_URL, DOGRAH_API_URL); the request cannot choose where the check goes.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done } from "@/lib/auth/http";
import { guard } from "@/lib/auth/session";
import { ownerRoute } from "@/lib/workspace-guard";
import { checkDograh } from "@/lib/ai-voice/dograh";
import { ensureDograh } from "@/lib/ai-voice/supervisor";

const NO_STORE = { headers: { "Cache-Control": "no-store" } };

export const GET = ownerRoute(async (request: NextRequest) => {
  await connection();
  const admin = guard(request, ["admin"]).ok;
  const status = await checkDograh();
  return done({ state: status.up ? "up" : "down", url: status.url, admin }, NO_STORE);
});

export const POST = ownerRoute(async (request: NextRequest) => {
  await connection();
  const admin = guard(request, ["admin"]).ok;
  const body = (await request.json().catch(() => null)) as { retry?: unknown } | null;
  const r = await ensureDograh(process.env, { retry: admin && body?.retry === true });
  return done({ state: r.state, url: r.status.url, admin, ...(r.state === "failed" ? { reason: admin ? r.reason : "The voice assistant is not available right now.", log: admin ? r.log : "" } : {}) }, NO_STORE);
});
