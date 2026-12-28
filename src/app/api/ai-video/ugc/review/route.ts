// POST {brief, options, script: {hook, lines, cta}}: the quality review of a script the person edited: claims the brief does not make, numbers that are not in it,
// buyer-style lines, brand names, lines too long for their clip, a weak hook. Nothing is charged.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson } from "@/lib/auth/http";
import { KIE_VOICES } from "@/lib/ai-images/kie-models";
import { cleanBrief, cleanOptions } from "@/lib/ai-video/ugc/brief";
import { cleanScriptInput } from "@/lib/ai-video/ugc/run";
import { reviewScript } from "@/lib/ai-video/ugc/script";
import { ownerRoute } from "@/lib/workspace-guard";

export const POST = ownerRoute(async (request: NextRequest) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const b = (r.body ?? {}) as { brief?: unknown; options?: unknown; script?: unknown };
  const brief = cleanBrief((b.brief ?? {}) as Record<string, unknown>);
  if (!brief.ok) return failure({ error: brief.error, code: "invalid", status: 400 });
  const opts = cleanOptions((b.options ?? {}) as Record<string, unknown>, KIE_VOICES.map((v) => v.id));
  if (!opts.ok) return failure({ error: opts.error, code: "invalid", status: 400 });
  const script = cleanScriptInput(b.script);
  if (!script) return failure({ error: "Write the script first.", code: "invalid", status: 400 });
  return done({ review: reviewScript(script, brief.value, opts.value) });
}, ["admin", "reseller"]);
