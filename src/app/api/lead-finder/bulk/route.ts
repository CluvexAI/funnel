// Large Lead Finder searches (50 to 10,000 leads): the same category searched in the biggest cities of a state or country, or of the cities inside a pin's radius.
// They run for hours, so they are started here, saved, and read again later.
//   POST   /api/lead-finder/bulk {query, count, country, state, withWebsites}  or  {query, count, lat, lon, radiusKm, withWebsites}  starts one. The credits for all `count` leads
//          are held; when it ends only the leads delivered are kept.
//   GET    /api/lead-finder/bulk                     the workspace's large searches, with their progress.
//   GET    /api/lead-finder/bulk?id=…                one search and a preview of its leads.
//   GET    /api/lead-finder/bulk?id=…&download=csv   its leads as a spreadsheet file.
//   DELETE /api/lead-finder/bulk?id=…                stops a running search (the leads found so far are kept and charged), or removes a finished one from the list.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { failure, readJson, str } from "@/lib/auth/http";
import { guard } from "@/lib/auth/session";
import { matchCountry } from "@/lib/geo/world";
import { BULK_COUNTS, bulkLeads, estimateMinutes, refreshBulk, startBulk, stopBulk, type BulkView } from "@/lib/lead-finder/bulk";
import { listBulk, getBulk, removeBulk, type BulkSearch } from "@/lib/lead-finder/bulk-store";
import { leadsToCsv } from "@/lib/lead-finder/bulk-csv";
import { loadCities, nearestCity } from "@/lib/lead-finder/cities";
import { engineConfig } from "@/lib/lead-finder/engine";
import { ensureEngine, waitForEngine } from "@/lib/lead-finder/engine-supervisor";
import { cleanRadius, validPoint } from "@/lib/lead-finder/radius";
import { creditsFor } from "@/lib/credits/meter";
import { currentWorkspace } from "@/lib/workspace-context";
import { ownerRoute } from "@/lib/workspace-guard";

const recent: number[] = [];
const MAX_PER_MINUTE = 3;
const MAX_RUNNING = 3; // large searches a workspace may have running at once: the engine does one job at a time

function summary(v: BulkView) {
  const { search: s, progress: p } = v;
  const left = p.jobs.filter((j) => j.state === "pending" || j.state === "working").reduce((n, j) => n + (j.cities * (100 - j.percent)) / 100, 0);
  return {
    id: s.id, createdAt: s.createdAt, query: s.query, where: s.where, target: s.target, withWebsites: s.withWebsites, cities: s.cities, available: s.available, note: s.note,
    state: s.state, settled: s.settled, percent: p.percent, found: s.settled ? s.delivered : Math.min(p.places, s.target), delivered: s.delivered, kept: s.kept, held: s.heldUnits, finishedAt: s.finishedAt,
    etaMinutes: s.settled ? 0 : estimateMinutes(Math.ceil(left), s.withWebsites),
  };
}

const stored = (s: BulkSearch): BulkView => ({ search: s, progress: { jobs: [], percent: s.settled ? 100 : 0, places: s.delivered, finished: s.settled } });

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

  const count = Number(r.body.count);
  if (!(BULK_COUNTS as readonly number[]).includes(count)) return failure({ error: "Choose one of the large search sizes.", code: "invalid", status: 400 });
  const query = str(r.body.query).trim();
  if (query.length < 2) return failure({ error: "Enter what kind of business.", code: "invalid", status: 400 });
  if (listBulk().filter((s) => s.state === "running").length >= MAX_RUNNING) return failure({ error: `You already have ${MAX_RUNNING} large searches running. Wait for one to finish, or stop one.`, code: "busy", status: 429 });

  const cities = await loadCities();
  if (!cities.length) return failure({ error: "The city list could not be read, so a large search cannot start.", code: "no_cities", status: 503 });
  const lat = Number(r.body.lat), lon = Number(r.body.lon);
  const radiusKm = cleanRadius(r.body.radiusKm);
  const pin = r.body.lat !== undefined && r.body.lon !== undefined && validPoint({ lat, lon }) ? { lat, lon } : null;
  let cc: string, state = "", where: string;
  if (pin && radiusKm) {
    const near = nearestCity(cities, pin);
    if (!near) return failure({ error: "Could not place that pin.", code: "invalid", status: 400 });
    cc = near.cc;
    where = `Pin ${lat.toFixed(2)}, ${lon.toFixed(2)} · ${radiusKm} km`;
  } else {
    const country = matchCountry(str(r.body.country));
    if (!country) return failure({ error: "Choose a country (and a state if you want one).", code: "invalid", status: 400 });
    cc = country.code;
    state = str(r.body.state).trim().slice(0, 80);
    where = [state, country.name].filter(Boolean).join(", ");
  }

  const up = await waitForEngine(90_000); // before anything is held
  if (up.state !== "up") return failure({ error: up.message, code: "engine_unavailable", status: 503 });

  const ws = currentWorkspace();
  const started = await startBulk(cfg, { query, cc, state, where, pin: pin && radiusKm ? pin : null, radiusKm: radiusKm ?? undefined, target: count, withWebsites: r.body.withWebsites === true, workspace: ws }, now, cities);
  if (!started.ok) return failure({ error: started.error, code: started.code, status: started.status });
  const s = started.search;
  return NextResponse.json({ ok: true, configured: true, id: s.id, cities: s.cities, note: s.note, etaMinutes: estimateMinutes(s.cities, s.withWebsites) });
}

async function GET_(request: NextRequest): Promise<Response> {
  await connection();
  const g = guard(request, ["admin", "reseller"]);
  if (!g.ok) return failure({ error: g.error, code: "forbidden", status: g.status });
  const cfg = engineConfig();
  if (!cfg) return NextResponse.json({ ok: true, configured: false, searches: [] });
  const ws = currentWorkspace();
  const id = request.nextUrl.searchParams.get("id");

  if (!id) {
    const out = [];
    for (const s of listBulk()) {
      let v: BulkView | null = null;
      try { v = s.settled ? stored(s) : await refreshBulk(cfg, s.id, ws); } catch { v = null; }
      out.push(summary(v ?? stored(s)));
    }
    if (out.some((s) => !s.settled)) void ensureEngine().catch(() => undefined); // a waiting search needs the engine up
    return NextResponse.json({ ok: true, configured: true, searches: out, ...creditsFor(ws, "lead-finder") });
  }

  if (!/^[0-9a-f]{16}$/.test(id) || !getBulk(id)) return failure({ error: "That search was not found.", code: "not_found", status: 404 });
  let v: BulkView | null;
  try { v = await refreshBulk(cfg, id, ws); } catch { return failure({ error: "The scraper engine is not reachable right now. Try again in a minute.", code: "engine_error", status: 502 }); }
  if (!v) return failure({ error: "That search was not found.", code: "not_found", status: 404 });

  const leads = (await bulkLeads(cfg, v.search, v.search.settled ? undefined : v.progress)).slice(0, v.search.settled ? v.search.delivered : v.search.target);
  if (request.nextUrl.searchParams.get("download") === "csv") {
    return new Response(leadsToCsv(leads), { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="leads-${id}.csv"`, "cache-control": "no-store" } });
  }
  return NextResponse.json({ ok: true, configured: true, ...summary(v), total: leads.length, leads: leads.slice(0, 50) });
}

async function DELETE_(request: NextRequest): Promise<Response> {
  await connection();
  const g = guard(request, ["admin", "reseller"]);
  if (!g.ok) return failure({ error: g.error, code: "forbidden", status: g.status });
  const cfg = engineConfig();
  const id = request.nextUrl.searchParams.get("id") ?? "";
  const s = /^[0-9a-f]{16}$/.test(id) ? getBulk(id) : undefined;
  if (!s) return failure({ error: "That search was not found.", code: "not_found", status: 404 });
  if (s.settled) { removeBulk(id); return NextResponse.json({ ok: true, removed: true }); }
  if (!cfg) return failure({ error: "The scraper engine is not set up.", code: "engine_error", status: 503 });
  try {
    const v = await stopBulk(cfg, id, currentWorkspace());
    return NextResponse.json({ ok: true, ...(v ? summary(v) : {}) });
  } catch {
    return failure({ error: "The scraper engine is not reachable right now. Try again in a minute.", code: "engine_error", status: 502 });
  }
}

export const POST = ownerRoute(POST_);
export const GET = ownerRoute(GET_);
export const DELETE = ownerRoute(DELETE_);
