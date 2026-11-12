// Lead Finder via the Google Maps Scraper Kit engine (no Google API key).
//   POST /api/lead-finder/engine {query, city, state, country, count} or {query, lat, lon, count}  starts a job: quota and
//        credits (price x leads asked for) are charged before it starts, and refunded if it cannot start.
//   GET  /api/lead-finder/engine                    {configured, credits, price}: what the form shows next to "How many leads?".
//   GET  /api/lead-finder/engine?id=…               status and the businesses found so far (only the workspace's own jobs).

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { failure, readJson, str } from "@/lib/auth/http";
import { guard } from "@/lib/auth/session";
import { engineConfig, LEAD_COUNTS, readJob, startJob } from "@/lib/lead-finder/engine";
import { currentWorkspace } from "@/lib/workspace-context";
import { creditsFor, metered } from "@/lib/credits/meter";
import { ownerRoute } from "@/lib/workspace-guard";

const recent: number[] = [];
const MAX_PER_MINUTE = 6; // each job opens a real browser on the engine's machine

const OFFLINE = "The scraper engine isn't running. Start it with npm run engine:start, then try again.";

async function POST_(request: NextRequest): Promise<Response> {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const g = guard(request, ["admin", "reseller"]);
  if (!g.ok) return failure({ error: g.error, code: "forbidden", status: g.status });
  const cfg = engineConfig();
  if (!cfg) return NextResponse.json({ ok: true, configured: false });

  const now = Date.now();
  while (recent.length && now - recent[0] > 60_000) recent.shift();
  if (recent.length >= MAX_PER_MINUTE) return failure({ error: "Too many searches. Wait a minute and try again.", code: "throttled", status: 429 });
  recent.push(now);

  const ws = currentWorkspace();
  try {
    const count = LEAD_COUNTS.includes(Number(r.body.count) as never) ? Number(r.body.count) : 20;
    const lat = Number(r.body.lat), lon = Number(r.body.lon);
    const pin = r.body.lat !== undefined && r.body.lon !== undefined && Number.isFinite(lat) && Number.isFinite(lon) ? { lat, lon } : null;
    const location = [str(r.body.city), str(r.body.state), str(r.body.country)].map((x) => x.trim()).filter(Boolean).join(", ");
    const out = await metered(ws, "lead-finder", async () => {
      const job = await startJob(cfg, { query: str(r.body.query), location, pin: pin && !str(r.body.city) ? pin : null, workspace: ws, count });
      if ("error" in job) throw new Error(job.error); // refunds the charge
      return job;
    }, { now, units: count });
    if (!out.ok) return failure({ error: out.error, code: out.code, status: out.status });
    return NextResponse.json({ ok: true, configured: true, id: out.value.id });
  } catch (e) {
    const message = e instanceof Error && /^(Enter |The scraper)/.test(e.message) ? e.message : OFFLINE;
    return failure({ error: message, code: "engine_error", status: 502 });
  }
}

async function GET_(request: NextRequest): Promise<Response> {
  await connection();
  const g = guard(request, ["admin", "reseller"]);
  if (!g.ok) return failure({ error: g.error, code: "forbidden", status: g.status });
  const cfg = engineConfig();
  if (!cfg) return NextResponse.json({ ok: true, configured: false });
  const id = request.nextUrl.searchParams.get("id");
  if (!id) return NextResponse.json({ ok: true, configured: true, ...creditsFor(currentWorkspace(), "lead-finder") });
  try {
    const out = await readJob(cfg, id, currentWorkspace());
    if (!out) return failure({ error: "That search was not found.", code: "not_found", status: 404 });
    return NextResponse.json({ ok: true, configured: true, ...out });
  } catch {
    return failure({ error: OFFLINE, code: "engine_error", status: 502 });
  }
}

export const POST = ownerRoute(POST_);
export const GET = ownerRoute(GET_);
