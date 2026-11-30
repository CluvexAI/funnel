import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson, str } from "@/lib/auth/http";
import { derive, roadmapMarkdown } from "@/lib/seo-geo/playbook/derive";
import { signals } from "@/lib/seo-geo/playbook/extras";
import { getPlaybook, normHost, setProfile } from "@/lib/seo-geo/playbook/store";
import { eeat, parameterProgress } from "@/lib/seo-geo/playbook/readiness";
import { PHASES, STEPS } from "@/lib/seo-geo/playbook/steps";
import { listScans } from "@/lib/seo-geo/store";
import { ownerRoute } from "@/lib/workspace-guard";

const scansFor = (host: string) => listScans().filter((s) => normHost(s.host) === host);

// GET ?host=example.com (&format=md for the roadmap): the guide for one website, with each step's state worked out from its scans.
export const GET = ownerRoute(async (request: NextRequest) => {
  await connection();
  const url = new URL(request.url);
  const host = normHost(url.searchParams.get("host") ?? "");
  if (!host) return failure({ error: "Choose a website.", code: "invalid", status: 400 });
  const scans = scansFor(host);
  const pb = getPlaybook(host);
  if (url.searchParams.get("format") === "md") return done({ markdown: roadmapMarkdown(host, scans, pb.steps, undefined, signals(pb.data)) });
  const d = derive(scans, pb.steps, signals(pb.data));
  const latest = scans.find((s) => s.status === "ready");
  return done({
    host, phases: PHASES, defs: STEPS, view: d.steps, next: d.next?.id ?? null, progress: { overall: d.overall, phases: d.phases },
    eeat: eeat(latest?.checks ?? [], pb.data, { ymylText: [latest?.url ?? "", latest?.summary ?? ""].join(" ") }), parameters: parameterProgress(d.steps),
    profile: { market: pb.market, competitors: pb.competitors }, recorded: pb.steps, data: pb.data,
    scan: latest ? { id: latest.id, createdAt: latest.createdAt, scores: latest.scores, scanCount: scans.filter((s) => s.status === "ready").length } : null,
    first: scans.filter((s) => s.status === "ready").slice(-1).map((s) => ({ createdAt: s.createdAt, scores: s.scores }))[0] ?? null,
  });
}, ["admin", "reseller"]);

// {host, market?, competitors?}
export const PATCH = ownerRoute(async (request: NextRequest) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const host = normHost(str(r.body.host));
  if (!host) return failure({ error: "Choose a website.", code: "invalid", status: 400 });
  const pb = setProfile(host, r.body.market, r.body.competitors);
  return done({ profile: { market: pb.market, competitors: pb.competitors } });
}, ["admin", "reseller"]);
