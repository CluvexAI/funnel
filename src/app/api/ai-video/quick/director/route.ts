// The AI Video Director employee. POST {action: "improve", kind: "image" | "video", prompt} answers with a better prompt and notes on what changed.
// POST {action: "review", id} checks the scenes of a Long video (read from the store, not from the browser) and answers with a score and suggested fixes.
// It only suggests: nothing is generated, saved or charged here.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson } from "@/lib/auth/http";
import { improvePrompt, reviewScenes } from "@/lib/ai-video/quick/director";
import { getLong } from "@/lib/ai-video/quick/long-store";
import { ownerRoute } from "@/lib/workspace-guard";

export const POST = ownerRoute(async (request: NextRequest) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const body = (r.body ?? {}) as { action?: unknown; kind?: unknown; prompt?: unknown; id?: unknown };
  if (body.action === "improve") {
    const out = await improvePrompt(body.prompt, body.kind);
    return out.ok ? done({ result: out.result }, { headers: { "Cache-Control": "no-store" } }) : failure({ error: out.error, code: "invalid", status: 400 });
  }
  if (body.action === "review") {
    const p = typeof body.id === "string" ? getLong(body.id) : null;
    if (!p) return failure({ error: "That video was not found.", code: "not_found", status: 404 });
    const review = await reviewScenes(p.scenes.map((s) => ({ id: s.id, prompt: s.prompt })), p.style);
    return done({ review }, { headers: { "Cache-Control": "no-store" } });
  }
  return failure({ error: "Choose improve or review.", code: "invalid", status: 400 });
}, ["admin", "reseller"]);
