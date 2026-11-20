// SEO, AEO and GEO Optimizer: GET lists scans (summary fields only), POST starts one. A scan fetches a third-party site, so starts are throttled,
// charged before the work and refunded if it fails to start (lib/credits/meter.ts).

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson, str } from "@/lib/auth/http";
import { metered } from "@/lib/credits/meter";
import { normalizePublicUrl } from "@/lib/net/safe-fetch";
import { listScans, saveDraftScan, startScan } from "@/lib/seo-geo/store";
import { currentWorkspace } from "@/lib/workspace-context";
import { ownerRoute } from "@/lib/workspace-guard";

const recent: number[] = [];
const MAX_PER_MINUTE = 10;

export const GET = ownerRoute(async () => {
  await connection();
  const scans = listScans().map((s) => ({ id: s.id, createdAt: s.createdAt, url: s.url, host: s.host, status: s.status, percent: s.percent, stage: s.stage, depth: s.depth, siteId: s.siteId ?? null, mode: s.mode ?? "live", scores: { geo: s.scores.geo, seo: s.scores.seo, aeo: s.scores.aeo }, previous: s.previous ?? null }));
  return done({ scans });
}, ["admin", "reseller"]);

// {url, depth: "quick" | "full", siteId?}
export const POST = ownerRoute(async (request: NextRequest) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const now = Date.now();
  while (recent.length && now - recent[0] > 60_000) recent.shift();
  if (recent.length >= MAX_PER_MINUTE) return failure({ error: "Too many scans at once. Wait a minute and try again.", code: "throttled", status: 429 });
  // A preview of a Website Builder site's working copy: instant, no network, no model, so it costs nothing.
  if (r.body.mode === "draft") {
    const d = saveDraftScan(str(r.body.siteId));
    return d.ok ? done({ id: d.scan.id }, { status: 201 }) : failure({ error: d.error, code: "not_found", status: 404 });
  }
  const depth = r.body.depth === "full" ? "full" : "quick";
  const url = str(r.body.url);
  if (!url) return failure({ error: "Enter a website address.", code: "invalid", status: 400 });
  // A bad address is refused before anything is charged (public http/https sites only, standard ports, no credentials).
  try { normalizePublicUrl(url); } catch (e) { return failure({ error: e instanceof Error && e.message ? e.message : "That isn't a website address we can check.", code: "invalid", status: 400 }); }
  recent.push(now);
  const out = await metered(currentWorkspace(), depth === "full" ? "seo-geo-scan-deep" : "seo-geo-scan", async () => {
    const s = startScan(url, depth, str(r.body.siteId) || undefined, now);
    if (!s.ok) throw new Error(s.error);
    return s.scan;
  });
  if (!out.ok) return failure({ error: out.error, code: out.code, status: out.status });
  return done({ id: out.value.id }, { status: 201 });
}, ["admin", "reseller"]);
