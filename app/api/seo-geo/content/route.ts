// Content Creation: GET lists saved drafts, POST writes a new one from the owner's facts. The built-in writer is free; the optional AI pass is charged as one
// content draft (lib/credits/meter.ts) and falls back to the built-in text if no model can be used.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson } from "@/lib/auth/http";
import { metered } from "@/lib/credits/meter";
import { writeDraft } from "@/lib/seo-geo/content/ai";
import { cleanInput } from "@/lib/seo-geo/content/clean";
import { scoreContent } from "@/lib/seo-geo/content/score";
import { createContent, listContent } from "@/lib/seo-geo/content/store";
import { currentWorkspace } from "@/lib/workspace-context";
import { ownerRoute } from "@/lib/workspace-guard";

export const GET = ownerRoute(async () => {
  await connection();
  const items = listContent().map((c) => ({ id: c.id, updatedAt: c.updatedAt, kind: c.input.kind, keyword: c.input.keyword, business: c.input.business, h1: c.draft.h1, engine: c.engine, score: scoreContent(c.draft, c.input).score }));
  return done({ items });
}, ["admin", "reseller"]);

// {input, useAi?: boolean}
export const POST = ownerRoute(async (request: NextRequest) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const c = cleanInput(r.body.input);
  if (!c.ok) return failure({ error: c.error, code: "invalid", status: 400 });
  const wantAi = r.body.useAi === true && !!process.env.ANTHROPIC_API_KEY?.trim();
  const out = wantAi ? await metered(currentWorkspace(), "seo-geo-content", () => writeDraft(c.input, true)) : ({ ok: true, value: await writeDraft(c.input, false) } as const);
  if (!out.ok) return failure({ error: out.error, code: out.code, status: out.status });
  const saved = createContent(c.input, out.value.draft, out.value.engine);
  return done({ id: saved.id, item: saved, note: r.body.useAi === true && !wantAi ? "No AI key is set up, so the built-in writer was used." : out.value.why }, { status: 201 });
}, ["admin", "reseller"]);
