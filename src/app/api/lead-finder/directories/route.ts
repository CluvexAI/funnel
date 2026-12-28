// Lead Finder via the directory reader (TradeIndia, Sulekha, Y Combinator).
//   POST /api/lead-finder/directories {urls, count, followWebsites, followLinks}  reads pasted links instead (a business's website, or a directory page): same charge, no keyword needed.
//   POST /api/lead-finder/directories {query, city, state, country, sources[], count, followWebsites}  starts a search: quota and credits (price x leads asked for)
//        are charged before it starts, and refunded if it cannot start. A directory that does not allow automated reading comes back empty with the reason, not hidden.
//   GET  /api/lead-finder/directories                  {configured, up, sources[], credits, price}: what the form shows.
//   GET  /api/lead-finder/directories?id=…             status, each directory's outcome and the businesses so far (only the workspace's own searches).

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { failure, readJson, str } from "@/lib/auth/http";
import { guard } from "@/lib/auth/session";
import { cleanLinks, cleanSources, DIRECTORY_COUNTS, DIRECTORY_SOURCES, directoryConfig, readDirectoryJob, readerUp, startDirectoryJob, startLinkJob } from "@/lib/lead-finder/directories";
import { currentWorkspace } from "@/lib/workspace-context";
import { creditsFor, metered } from "@/lib/credits/meter";
import { ownerRoute } from "@/lib/workspace-guard";

const recent: number[] = [];
const MAX_PER_MINUTE = 4; // each search opens many pages on other people's websites

const OFFLINE = "The directory reader is not running. Start it with: npm run directories:start";

async function POST_(request: NextRequest): Promise<Response> {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const g = guard(request, ["admin", "reseller"]);
  if (!g.ok) return failure({ error: g.error, code: "forbidden", status: g.status });
  const cfg = directoryConfig();
  if (!cfg) return NextResponse.json({ ok: true, configured: false });

  const now = Date.now();
  while (recent.length && now - recent[0] > 60_000) recent.shift();
  if (recent.length >= MAX_PER_MINUTE) return failure({ error: "Too many searches. Wait a minute and try again.", code: "throttled", status: 429 });
  recent.push(now);

  const count = DIRECTORY_COUNTS.includes(Number(r.body.count) as never) ? Number(r.body.count) : 20;
  const wantsLinks = r.body.urls !== undefined && r.body.urls !== null && r.body.urls !== "";
  if (wantsLinks) {
    if (!cleanLinks(r.body.urls).length) return failure({ error: "Paste a link that starts with http:// or https://.", code: "invalid", status: 400 });
    if (!(await readerUp(cfg))) return failure({ error: OFFLINE, code: "engine_unavailable", status: 503 }); // before anything is charged
    const wsLinks = currentWorkspace();
    try {
      const out = await metered(wsLinks, "lead-finder", async () => {
        const job = await startLinkJob(cfg, { urls: r.body.urls, workspace: wsLinks, count, followWebsites: r.body.followWebsites !== false, followLinks: r.body.followLinks !== false });
        if ("error" in job) throw new Error(job.error); // refunds the charge
        return job;
      }, { now, units: count });
      if (!out.ok) return failure({ error: out.error, code: out.code, status: out.status });
      return NextResponse.json({ ok: true, configured: true, id: out.value.id });
    } catch (e) {
      const message = e instanceof Error && /^(Paste |The directory reader rejected)/.test(e.message) ? e.message : OFFLINE;
      return failure({ error: message, code: "engine_error", status: 502 });
    }
  }

  const sources = cleanSources(r.body.sources);
  if (!sources.length) return failure({ error: "Choose at least one directory.", code: "invalid", status: 400 });
  const query = str(r.body.query);
  if (query.trim().length < 2) return failure({ error: "Enter what kind of business.", code: "invalid", status: 400 });
  const location = [str(r.body.city), str(r.body.state), str(r.body.country)].map((x) => x.trim()).filter(Boolean).join(", ");
  if (!(await readerUp(cfg))) return failure({ error: OFFLINE, code: "engine_unavailable", status: 503 }); // before anything is charged

  const ws = currentWorkspace();
  try {
    const out = await metered(ws, "lead-finder", async () => {
      const job = await startDirectoryJob(cfg, { query, location, sources, workspace: ws, count, followWebsites: r.body.followWebsites !== false });
      if ("error" in job) throw new Error(job.error); // refunds the charge
      return job;
    }, { now, units: count });
    if (!out.ok) return failure({ error: out.error, code: out.code, status: out.status });
    return NextResponse.json({ ok: true, configured: true, id: out.value.id });
  } catch (e) {
    const message = e instanceof Error && /^(Enter |Choose |The directory reader rejected)/.test(e.message) ? e.message : OFFLINE;
    return failure({ error: message, code: "engine_error", status: 502 });
  }
}

async function GET_(request: NextRequest): Promise<Response> {
  await connection();
  const g = guard(request, ["admin", "reseller"]);
  if (!g.ok) return failure({ error: g.error, code: "forbidden", status: g.status });
  const cfg = directoryConfig();
  if (!cfg) return NextResponse.json({ ok: true, configured: false });
  const id = request.nextUrl.searchParams.get("id");
  if (!id) return NextResponse.json({ ok: true, configured: true, up: await readerUp(cfg), sources: DIRECTORY_SOURCES, ...creditsFor(currentWorkspace(), "lead-finder") });
  try {
    const out = await readDirectoryJob(cfg, id, currentWorkspace());
    if (!out) return failure({ error: "That search was not found.", code: "not_found", status: 404 });
    return NextResponse.json({ ok: true, configured: true, ...out });
  } catch {
    return failure({ error: OFFLINE, code: "engine_error", status: 502 });
  }
}

export const POST = ownerRoute(POST_);
export const GET = ownerRoute(GET_);
