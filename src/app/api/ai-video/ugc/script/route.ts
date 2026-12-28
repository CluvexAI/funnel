// POST {brief, options: {template, seconds}}: three script variants for a UGC ad, each with its review. Claude writes them through the AI Video Director when its key is
// set (within the agent's spend cap); otherwise a template filler does. Nothing is charged and nothing is made. Limited to 10 a minute per workspace.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson } from "@/lib/auth/http";
import { KIE_VOICES } from "@/lib/ai-images/kie-models";
import { cleanBrief, cleanOptions } from "@/lib/ai-video/ugc/brief";
import { reviewScript, writeScripts } from "@/lib/ai-video/ugc/script";
import { ownerRoute } from "@/lib/workspace-guard";
import { currentWorkspace } from "@/lib/workspace-context";

const hits = new Map<string, number[]>();

export const POST = ownerRoute(async (request: NextRequest) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const b = (r.body ?? {}) as { brief?: unknown; options?: unknown };
  const brief = cleanBrief((b.brief ?? {}) as Record<string, unknown>);
  if (!brief.ok) return failure({ error: brief.error, code: "invalid", status: 400 });
  const opts = cleanOptions((b.options ?? {}) as Record<string, unknown>, KIE_VOICES.map((v) => v.id));
  if (!opts.ok) return failure({ error: opts.error, code: "invalid", status: 400 });
  const ws = String(currentWorkspace() ?? "agency");
  const now = Date.now();
  const recent = (hits.get(ws) ?? []).filter((t) => now - t < 60_000);
  if (recent.length >= 10) return failure({ error: "Too many scripts in a minute. Wait a moment and try again.", code: "rate_limited", status: 429 });
  hits.set(ws, [...recent, now]);
  const out = await writeScripts(brief.value, opts.value);
  return done({ planner: out.planner, note: out.note, variants: out.variants.map((script) => ({ script, review: reviewScript(script, brief.value, opts.value) })) });
}, ["admin", "reseller"]);
