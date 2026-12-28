// OpenMausBot's chat screen for Admin > OpenMausBot. GET: is it running. POST: start it when it is not (and say whether it is starting). Admin only.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { failure, readJson } from "@/lib/auth/http";
import { guard } from "@/lib/auth/session";
import { ownerRoute } from "@/lib/workspace-guard";
import { ensureOmbUi } from "@/lib/openmausbot/supervisor";

async function GET_(request: NextRequest): Promise<Response> {
  await connection();
  const g = guard(request, ["admin"]);
  if (!g.ok) return failure({ error: g.error, code: "forbidden", status: g.status });
  const r = await ensureOmbUi({ ...process.env, OPENMAUSBOT_AUTOSTART: "0" }); // only looks
  return NextResponse.json({ ok: true, state: r.state === "up" ? "up" : "down" });
}

async function POST_(request: NextRequest): Promise<Response> {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const g = guard(request, ["admin"]);
  if (!g.ok) return failure({ error: g.error, code: "forbidden", status: g.status });
  const out = await ensureOmbUi();
  return NextResponse.json({ ok: true, state: out.state, message: out.message });
}

export const GET = ownerRoute(GET_, ["admin"]);
export const POST = ownerRoute(POST_, ["admin"]);
