// AI Video Creation: is the Open-Higgsfield studio running?
//   GET  /api/ai-video/status  - looks, changes nothing.
//   POST /api/ai-video/status  - looks, and starts the studio when it is not running (on this computer). { retry: true } restarts a stuck start (admins).
// The address comes from the server's environment (OPEN_HIGGSFIELD_URL); the request cannot choose where the check goes.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done } from "@/lib/auth/http";
import { guard } from "@/lib/auth/session";
import { ownerRoute } from "@/lib/workspace-guard";
import { checkStudio } from "@/lib/ai-video/studio";
import { ensureStudio } from "@/lib/ai-video/supervisor";

const NO_STORE = { headers: { "Cache-Control": "no-store" } };

export const GET = ownerRoute(async (request: NextRequest) => {
  await connection();
  // Connecting provider accounts (the studio's Providers page) is for admins: Cluvex shows that link to no one else.
  const g = guard(request, ["admin"]);
  const studio = await checkStudio();
  return done({ state: studio.up ? "up" : "down", studio, canManageProviders: g.ok }, NO_STORE);
});

export const POST = ownerRoute(async (request: NextRequest) => {
  await connection();
  const admin = guard(request, ["admin"]).ok;
  const body = (await request.json().catch(() => null)) as { retry?: unknown } | null;
  const r = await ensureStudio(process.env, { retry: admin && body?.retry === true });
  // Why it failed, and the studio's log, are for admins only.
  return done({ state: r.state, studio: r.studio, canManageProviders: admin, ...(r.state === "failed" ? { reason: admin ? r.reason : "The studio is not available right now.", log: admin ? r.log : "" } : {}) }, NO_STORE);
});
