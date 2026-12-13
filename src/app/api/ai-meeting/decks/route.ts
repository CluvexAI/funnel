// AI Meeting slide decks the agent presents by sharing its screen. GET lists them; POST saves one (with an id it replaces that deck, without it makes a new one).
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson } from "@/lib/auth/http";
import { ownerRoute } from "@/lib/workspace-guard";
import { listDecks, saveDeck } from "@/lib/ai-meeting/store";

export const GET = ownerRoute(async () => {
  await connection();
  return done({ decks: listDecks() });
});

export const POST = ownerRoute(async (request: NextRequest) => {
  await connection();
  const j = await readJson(request);
  if ("blocked" in j) return j.blocked;
  const r = saveDeck(j.body as Parameters<typeof saveDeck>[0]);
  return r.ok ? done({ deck: r.value }) : failure({ error: r.error, code: "invalid", status: r.status ?? 400 });
});
