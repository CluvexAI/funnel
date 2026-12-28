// The OpenMausBot browser shown in AI Audit. GET: is it open and what is on it. POST {action: "open" | "close" | "step"}: open it (starting OpenMausBot if needed),
// close it, or do one thing in it by hand (click at a spot, type, press a key, scroll, go to an address, back, reload).

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { failure, readJson } from "@/lib/auth/http";
import { guard } from "@/lib/auth/session";
import { ownerRoute } from "@/lib/workspace-guard";
import { isBuiltin, liveClose, liveOpen, liveState, liveStep } from "@/lib/ai-audit/gmbe/live-browser";
import { waitForOmb } from "@/lib/openmausbot/supervisor";

async function GET_(request: NextRequest): Promise<Response> {
  await connection();
  const g = guard(request, ["admin", "reseller"]);
  if (!g.ok) return failure({ error: g.error, code: "forbidden", status: g.status });
  return NextResponse.json({ ok: true, ...(await liveState()) });
}

async function POST_(request: NextRequest): Promise<Response> {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const g = guard(request, ["admin", "reseller"]);
  if (!g.ok) return failure({ error: g.error, code: "forbidden", status: g.status });
  const body = r.body as { action?: unknown; url?: unknown; step?: unknown };

  if (body.action === "open") {
    // The built-in browser needs no other program; OpenMausBot's has to be up first.
    const up = isBuiltin() ? { state: "up" as const, message: "" } : await waitForOmb(40_000);
    if (up.state === "starting") return NextResponse.json({ ok: false, starting: true, error: up.message }, { status: 202 });
    if (up.state === "failed") return failure({ error: up.message, code: "browser_unavailable", status: 503 });
    const o = await liveOpen(typeof body.url === "string" && body.url ? body.url : undefined);
    return o.ok ? NextResponse.json({ ok: true, ...(await liveState()) }) : failure({ error: o.error, code: "open_failed", status: 502 });
  }
  if (body.action === "close") { await liveClose(); return NextResponse.json({ ok: true, ...(await liveState()) }); }
  if (body.action === "step") {
    const s = await liveStep(body.step);
    return s.ok ? NextResponse.json({ ok: true }) : failure({ error: s.error, code: "step_failed", status: 422 });
  }
  return failure({ error: "Unknown action.", code: "invalid", status: 400 });
}

export const GET = ownerRoute(GET_);
export const POST = ownerRoute(POST_);
