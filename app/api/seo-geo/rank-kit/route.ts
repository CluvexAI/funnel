// Ranking copy kit: money keywords plus title, headline, sub-headline, meta title, meta description and the other on-page ranking parameters for one keyword.
// Pure and free: built from the owner's inputs and facts only, with no network and no model.
//   {keyword, business, city?, audience?, kind?, facts?, phone?, email?, questions?, seeds?, host?, picks?, format?: "md"}
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson, str } from "@/lib/auth/http";
import { buildPlan } from "@/lib/seo-geo/keywords/plan";
import { KIT_KINDS, buildRankKit, kitMarkdown, type KitInput, type KitKind } from "@/lib/seo-geo/rank-kit/build";
import { normHost } from "@/lib/seo-geo/playbook/store";
import { listScans } from "@/lib/seo-geo/store";
import { ownerRoute } from "@/lib/workspace-guard";

const one = (v: unknown, max: number): string => (typeof v === "string" ? v.replace(/[<>]/g, "").replace(/\s+/g, " ").trim().slice(0, max) : "");
const lines = (v: unknown, n: number, max: number): string[] => (Array.isArray(v) ? v : typeof v === "string" ? v.split("\n") : []).map((x) => one(x, max)).filter(Boolean).slice(0, n);

export const POST = ownerRoute(async (request: NextRequest) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const keyword = one(r.body.keyword, 80).toLowerCase(), business = one(r.body.business, 80);
  if (keyword.length < 3) return failure({ error: "Enter the money keyword the page is for (for example: root canal treatment).", code: "invalid", status: 400 });
  if (!business) return failure({ error: "Enter the business name.", code: "invalid", status: 400 });
  const input: KitInput = {
    keyword, business, city: one(r.body.city, 60), audience: one(r.body.audience, 80), kind: KIT_KINDS.includes(r.body.kind as KitKind) ? (r.body.kind as KitKind) : "service",
    facts: lines(r.body.facts, 40, 240), phone: one(r.body.phone, 30), email: one(r.body.email, 80), questions: lines(r.body.questions, 12, 140),
  };
  const kit = buildRankKit(input);
  if (r.body.format === "md") {
    const picks = r.body.picks && typeof r.body.picks === "object" ? Object.fromEntries(Object.entries(r.body.picks as Record<string, unknown>).map(([k, v]) => [k, one(v, 400)])) : {};
    return done({ text: kitMarkdown(normHost(str(r.body.host)), input, kit, picks), name: `ranking-copy-${keyword.replace(/[^a-z0-9]+/g, "-")}.md` });
  }
  const host = normHost(str(r.body.host));
  const scan = host ? listScans().find((s) => s.status === "ready" && normHost(s.host) === host) : undefined;
  const plan = buildPlan({ seeds: [keyword, ...lines(r.body.seeds, 9, 80)], services: [], city: input.city, audience: input.audience, brand: business, competitors: [], pages: (scan?.pages ?? []).filter((p) => p.status < 400).map((p) => ({ url: p.url, title: p.title })) });
  return done({ kit, money: plan.money.slice(0, 10).map((m) => ({ term: m.term, intent: m.intent, bucket: m.bucket, page: m.page, action: m.action })), notes: plan.notes });
}, ["admin", "reseller"]);
