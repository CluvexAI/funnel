// AI Visibility run. POST {host, promptIds?, engines?: ("chatgpt"|"gemini"|"google")[], country?}: asks the chosen AI engines the tracked questions (at most 12
// answers a run, the least-run questions first) and records, for each answer, whether the business was linked, named or absent, the sites cited and the
// competitors named. Throttled, charged before the work (1 credit per answer asked) and refunded if no answer could be recorded. Without a data account it says so;
// answers can still be recorded by hand.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson, str } from "@/lib/auth/http";
import { metered } from "@/lib/credits/meter";
import { planAiRun, runAiRun } from "@/lib/seo-geo/ai-visibility";
import { sourceMap, visibility } from "@/lib/seo-geo/playbook/extras";
import { currentWorkspace } from "@/lib/workspace-context";
import { ownerRoute } from "@/lib/workspace-guard";

const recent: number[] = [];
const MAX_PER_MINUTE = 4;

export const POST = ownerRoute(async (request: NextRequest) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const planned = planAiRun(str(r.body.host), { promptIds: r.body.promptIds, engines: r.body.engines, country: r.body.country });
  if (!planned.ok) return failure({ error: planned.error, code: planned.code, status: planned.code === "not_configured" ? 422 : 400 });

  const now = Date.now();
  while (recent.length && now - recent[0] > 60_000) recent.shift();
  if (recent.length >= MAX_PER_MINUTE) return failure({ error: "Too many AI checks at once. Wait a minute and try again.", code: "throttled", status: 429 });
  recent.push(now);

  const out = await metered(currentWorkspace(), "seo-geo-ai-run", () => runAiRun(planned.plan), { units: planned.plan.jobs.length })
    .catch((e: unknown) => ({ ok: false as const, status: 422 as const, code: "data" as const, error: e instanceof Error ? e.message : "The AI engines could not be asked." }));
  if (!out.ok) return failure({ error: out.error, code: out.code, status: out.status });
  const { lines, recorded, unanswered, failed, playbook } = out.value;
  const d = playbook.data;
  return done({ lines, recorded, unanswered, failed, data: d, visibility: visibility(d.runs, d.prompts), sources: sourceMap(d.runs, playbook.competitors) });
}, ["admin", "reseller"]);
