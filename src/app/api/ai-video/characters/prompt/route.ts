// POST {characterId, idea, preset?}: the AI Video Director drafts a scene picture prompt for a character. Only a suggestion: nothing is made or charged. Limited to 10 a minute per workspace.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson } from "@/lib/auth/http";
import { draftScenePrompt } from "@/lib/ai-video/characters/draft";
import { getCharacter } from "@/lib/ai-video/characters/store";
import { ownerRoute } from "@/lib/workspace-guard";
import { currentWorkspace } from "@/lib/workspace-context";

const hits = new Map<string, number[]>();
const LIMIT = 10;

export const POST = ownerRoute(async (request: NextRequest) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const b = (r.body ?? {}) as { characterId?: unknown; idea?: unknown; preset?: unknown };
  const ws = String(currentWorkspace() ?? "agency");
  const now = Date.now();
  const recent = (hits.get(ws) ?? []).filter((t) => now - t < 60_000);
  if (recent.length >= LIMIT) return failure({ error: "Too many drafts in a minute. Wait a moment and try again.", code: "rate_limited", status: 429 });
  hits.set(ws, [...recent, now]);
  const ch = getCharacter(b.characterId);
  if (!ch) return failure({ error: "Choose a character.", code: "not_found", status: 404 });
  const idea = typeof b.idea === "string" ? b.idea : "";
  const out = await draftScenePrompt({ idea, preset: typeof b.preset === "string" ? b.preset : undefined, gender: ch.gender, hairNote: ch.hairNote });
  return done({ prompt: out.prompt, planner: out.planner, note: out.note });
}, ["admin", "reseller"]);
