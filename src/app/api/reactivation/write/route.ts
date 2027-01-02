// POST {url, steps:[{channel, delayMin}]}: messages written from the business's website. Charged only when the AI delivers.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson, str } from "@/lib/auth/http";
import { metered } from "@/lib/credits/meter";
import { cleanDraft } from "@/lib/reactivation/store";
import { readSite, writeMessages, type Written } from "@/lib/reactivation/writer";
import { currentWorkspace } from "@/lib/workspace-context";
import { ownerRoute } from "@/lib/workspace-guard";

const recent = new Map<string, number[]>();
const MAX_PER_MINUTE = 5;

function throttled(who: string, now = Date.now()): boolean {
  const times = (recent.get(who) ?? []).filter((t) => now - t < 60_000);
  const over = times.length >= MAX_PER_MINUTE;
  if (!over) times.push(now);
  recent.set(who, times);
  return over;
}

class NoText extends Error {}

export const POST = ownerRoute(async (request: NextRequest) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const ws = currentWorkspace();
  if (throttled(ws ?? "agency")) return failure({ error: "Too many at once. Wait a minute and try again.", code: "throttled", status: 429 });
  const slots = cleanDraft({ steps: r.body.steps }).steps.map(({ channel, delayMin }) => ({ channel, delayMin }));
  if (!slots.length) return failure({ error: "Add a message first.", code: "steps", status: 400 });
  const site = await readSite(str(r.body.url));
  if (!site.ok) return failure(site);
  try {
    const out = await metered<Written[]>(ws, "reactivation-ai", async () => {
      const messages = await writeMessages(site.text, slots);
      if (!messages) throw new NoText(); // refunds the credits
      return messages;
    });
    return out.ok ? done({ messages: out.value }) : failure(out);
  } catch (e) {
    if (e instanceof NoText) return failure({ error: "The AI writer could not write these just now. You were not charged. Try again, or write them yourself.", code: "ai", status: 502 });
    throw e;
  }
}, ["admin", "reseller"]);
