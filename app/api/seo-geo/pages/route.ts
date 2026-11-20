// Page Optimizer: GET lists past runs, POST checks one page for a target search. The page is fetched (public sites only), so a check is throttled and charged
// a small amount before it runs and refunded if it fails (lib/credits/meter.ts). Bad input is refused before anything is charged.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson } from "@/lib/auth/http";
import { metered } from "@/lib/credits/meter";
import { runPageOptimizer, cleanRunInput } from "@/lib/seo-geo/page-optimizer/run";
import { listPages, savePage } from "@/lib/seo-geo/page-optimizer/store";
import { currentWorkspace } from "@/lib/workspace-context";
import { ownerRoute } from "@/lib/workspace-guard";

const recent: number[] = [];
const MAX_PER_MINUTE = 10;

export const GET = ownerRoute(async () => {
  await connection();
  const items = listPages().map((p) => ({ id: p.id, createdAt: p.createdAt, url: p.input.url, keyword: p.input.keyword, intent: p.input.intent, score: p.score, previousScore: p.previous?.score ?? null }));
  return done({ items });
}, ["admin", "reseller"]);

// {url, keyword, intent?, longtail?, business?, city?, facts?, useAi?}
export const POST = ownerRoute(async (request: NextRequest) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const c = cleanRunInput(r.body);
  if (!c.ok) return failure({ error: c.error, code: "invalid", status: 400 });
  const now = Date.now();
  while (recent.length && now - recent[0] > 60_000) recent.shift();
  if (recent.length >= MAX_PER_MINUTE) return failure({ error: "Too many checks at once. Wait a minute and try again.", code: "throttled", status: 429 });
  recent.push(now);
  // With the AI wording on (and a key set up) the whole check is charged as one content draft; without, it is the small page-check price.
  const wantAi = r.body.useAi === true && !!process.env.ANTHROPIC_API_KEY?.trim();
  const out = await metered(currentWorkspace(), wantAi ? "seo-geo-content" : "seo-geo-page", async () => {
    const run = await runPageOptimizer(c.input, undefined, { useAi: wantAi });
    if (!run.ok) throw new Error(run.error);
    return run.run;
  }).catch((e: unknown) => ({ ok: false as const, status: 422 as const, code: "fetch" as const, error: e instanceof Error ? e.message : "The page could not be checked." }));
  if (!out.ok) return failure({ error: out.error, code: out.code, status: out.status });
  const saved = savePage(c.input, out.value, now);
  return done({ id: saved.id, item: saved, note: r.body.useAi === true && !wantAi ? "No AI key is set up, so the built-in writer was used." : out.value.note }, { status: 201 });
}, ["admin", "reseller"]);
