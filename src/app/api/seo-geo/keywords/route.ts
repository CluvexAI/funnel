// Money keywords. Ideas are free (built from the owner's own services, place and audience, no network). With measured data on, up to three seeds are looked up
// in the keyword data service for volume, cost per click, difficulty and intent: throttled, cached for 7 days and charged once per plan (lib/credits/meter.ts).
//   {host, seeds[], services[], city?, audience?, useData?, format?: "csv" | "md"}
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson, str } from "@/lib/auth/http";
import { metered } from "@/lib/credits/meter";
import { briefComplete } from "@/lib/seo-geo/playbook/extras";
import { getPlaybook, normHost } from "@/lib/seo-geo/playbook/store";
import { buildPlan, planCsv, planMarkdown } from "@/lib/seo-geo/keywords/plan";
import { DEFAULT_MARKET, fetchSuggestions, keywordDataConfigured, type Row } from "@/lib/seo-geo/keywords/live";
import { listScans } from "@/lib/seo-geo/store";
import { currentWorkspace } from "@/lib/workspace-context";
import { ownerRoute } from "@/lib/workspace-guard";

const recent: number[] = [];
const lines = (v: unknown, n: number, max: number): string[] => (Array.isArray(v) ? v : typeof v === "string" ? v.split("\n") : []).map((x) => (typeof x === "string" ? x.replace(/[<>]/g, "").replace(/\s+/g, " ").trim().slice(0, max) : "")).filter(Boolean).slice(0, n);

export const GET = ownerRoute(async () => {
  await connection();
  return done({ dataAvailable: keywordDataConfigured() });
}, ["admin", "reseller"]);

export const POST = ownerRoute(async (request: NextRequest) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const host = normHost(str(r.body.host)); // optional: from Content Creation there may be no website yet
  const pb = getPlaybook(host);
  const seeds = lines(r.body.seeds, 10, 80), services = lines(r.body.services, 10, 80);
  const brand = pb.data.brief.name || str(r.body.business).slice(0, 80) || host.replace(/\..*$/, "");
  const scan = host ? listScans().find((s) => s.status === "ready" && normHost(s.host) === host) : undefined;
  const input = {
    seeds, services: services.length ? services : pb.data.brief.category ? [pb.data.brief.category] : [], city: str(r.body.city).slice(0, 60) || pb.data.brief.where.slice(0, 60), audience: str(r.body.audience).slice(0, 80) || pb.data.brief.whom.slice(0, 80),
    brand, competitors: pb.competitors, pages: (scan?.pages ?? []).filter((p) => p.status < 400).map((p) => ({ url: p.url, title: p.title })),
  };
  if (!input.seeds.length && !input.services.length) return failure({ error: "Enter at least one service or product you sell (for example: root canal treatment).", code: "invalid", status: 400 });

  let data: Row[] = [];
  const notes: string[] = [];
  if (r.body.useData === true) {
    if (!keywordDataConfigured()) notes.push("No keyword data account is set up, so these are ideas without measured volumes.");
    else {
      const now = Date.now();
      while (recent.length && now - recent[0] > 60_000) recent.shift();
      if (recent.length >= 6) return failure({ error: "Too many keyword lookups at once. Wait a minute and try again.", code: "throttled", status: 429 });
      recent.push(now);
      const out = await metered(currentWorkspace(), "seo-geo-keywords", async () => {
        const got = await Promise.all([...input.seeds, ...input.services].slice(0, 3).map((s) => fetchSuggestions(s, DEFAULT_MARKET)));
        const problems = got.map((g) => g.problem).filter(Boolean);
        if (!got.some((g) => g.rows.length) && problems.length) throw new Error(problems[0]);
        return got.flatMap((g) => g.rows);
      }).catch((e: unknown) => ({ ok: false as const, status: 422 as const, code: "data" as const, error: e instanceof Error ? e.message : "The keyword data could not be fetched." }));
      if (!out.ok) return failure({ error: out.error, code: out.code, status: out.status });
      data = out.value;
      if (!data.length) notes.push("The keyword data service returned nothing for these searches, so these are ideas without measured volumes.");
    }
  }
  const plan = buildPlan({ ...input, data });
  plan.notes.push(...notes);
  if (!briefComplete(pb.data.brief) && !pb.data.brief.name) plan.notes.push("Fill in the brand brief in the toolkit to get better ideas (your category, who you serve, where).");
  if (r.body.format === "csv") return done({ text: planCsv(plan), name: `keywords-${host || "plan"}.csv` });
  if (r.body.format === "md") return done({ text: planMarkdown(host || "your business", plan), name: `keywords-${host || "plan"}.md` });
  return done({ plan, dataAvailable: keywordDataConfigured() });
}, ["admin", "reseller"]);
