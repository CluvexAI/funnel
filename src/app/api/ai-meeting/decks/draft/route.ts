// POST { outline, count?, personaId? }: the AI drafts a deck from an outline. Returns the draft only (nothing is saved); the owner reviews and saves it.
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson, str } from "@/lib/auth/http";
import { ownerRoute } from "@/lib/workspace-guard";
import { draftDeck } from "@/lib/ai-meeting/deck-draft";
import { getPersona } from "@/lib/ai-meeting/store";

const recent: number[] = [];
const throttled = (max: number): boolean => { const now = Date.now(); while (recent.length && now - recent[0] > 60_000) recent.shift(); if (recent.length >= max) return true; recent.push(now); return false; };

export const POST = ownerRoute(async (request: NextRequest) => {
  await connection();
  const j = await readJson(request);
  if ("blocked" in j) return j.blocked;
  if (throttled(6)) return failure({ error: "Too many drafts at once. Wait a minute.", code: "throttled", status: 429 });
  const persona = getPersona(str(j.body.personaId));
  const r = await draftDeck(str(j.body.outline), Number(j.body.count), persona?.language || str(j.body.language) || "English", persona ?? undefined);
  return r.ok ? done({ deck: r.deck }) : failure({ error: r.error, code: "invalid", status: r.status ?? 400 });
});
