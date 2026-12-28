// The newest picture of the OpenMausBot browser in AI Audit (JPEG). `since` is the number of the picture the page already has; the request waits for a newer one.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { failure } from "@/lib/auth/http";
import { guard } from "@/lib/auth/session";
import { ownerRoute } from "@/lib/workspace-guard";
import { liveFrame } from "@/lib/ai-audit/gmbe/live-browser";

async function GET_(request: NextRequest): Promise<Response> {
  await connection();
  const g = guard(request, ["admin", "reseller"]);
  if (!g.ok) return failure({ error: g.error, code: "forbidden", status: g.status });
  const sp = request.nextUrl.searchParams;
  const f = await liveFrame(Number(sp.get("since")) || 0, Number(sp.get("wait")) || 0);
  if (f.kind === "closed") return failure({ error: "The browser is closed.", code: "closed", status: 404 });
  if (f.kind === "none") return new Response(null, { status: 204, headers: { "cache-control": "no-store" } });
  const bytes = await f.res.arrayBuffer();
  if (bytes.byteLength === 0 || bytes.byteLength > 4 * 1024 * 1024) return new Response(null, { status: 204, headers: { "cache-control": "no-store" } });
  const h = new Headers({ "content-type": "image/jpeg", "cache-control": "no-store" });
  for (const k of ["x-frame-seq", "x-page-url", "x-page-title"]) { const v = f.res.headers.get(k); if (v) h.set(k, v); }
  return new Response(bytes, { status: 200, headers: h });
}

export const GET = ownerRoute(GET_);
