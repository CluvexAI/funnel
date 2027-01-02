// Content calendar of one saved persona: POST {index, answers} writes 30 days of social media topics from the chosen framework and
// the persona's psychographics. Credits are taken first and returned if the writer fails (lib/credits/meter.ts). Running it again replaces the earlier one.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson } from "@/lib/auth/http";
import { metered } from "@/lib/credits/meter";
import { GenerationError } from "@/lib/ideal-persona/errors";
import { generateCalendar } from "@/lib/ideal-persona/calendar";
import { checkCalendarInput } from "@/lib/ideal-persona/calendar-shape";
import { getSet, setCalendar, SET_ID } from "@/lib/ideal-persona/store";
import { currentWorkspace } from "@/lib/workspace-context";
import { ownerRoute } from "@/lib/workspace-guard";

type Ctx = { params: Promise<{ id: string }> };
const TOOL = "ideal-persona-calendar"; // not exported: a route file may only export its handlers
const MAX_PER_MINUTE = 6;
const recent = new Map<string, number[]>();
function tooFast(key: string, now = Date.now()): boolean {
  const list = (recent.get(key) ?? []).filter((t) => now - t < 60_000);
  if (list.length >= MAX_PER_MINUTE) return true;
  list.push(now);
  recent.set(key, list);
  if (recent.size > 500) for (const k of recent.keys()) { if (!(recent.get(k) ?? []).some((t) => now - t < 60_000)) recent.delete(k); }
  return false;
}

export const POST = ownerRoute(async (request: NextRequest, { params }: Ctx) => {
  await connection();
  const id = (await params).id;
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const index = r.body.index === undefined ? 0 : Number(r.body.index);
  const set = SET_ID.test(id) ? getSet(id) : null;
  if (!set || !Number.isInteger(index) || index < 0 || index >= set.personas.length) return failure({ error: "Not found.", code: "not_found", status: 404 });
  const checked = checkCalendarInput(r.body.answers);
  if (!checked.ok) return failure({ error: checked.error, code: "invalid", status: 400 });
  if (!set.personas[index].analysis) return failure({ error: "Write the deep analysis of this persona first. The calendar is written from it.", code: "no_analysis", status: 409 });
  const ws = currentWorkspace();
  if (tooFast(ws ?? "agency")) return failure({ error: "Too many requests. Wait a minute and try again.", code: "throttled", status: 429 });

  try {
    const paid = await metered(ws, TOOL, () => generateCalendar(set.input, set.personas[index], checked.answers));
    if (!paid.ok) return failure({ error: paid.error, code: paid.code, status: paid.status });
    const saved = setCalendar(id, index, paid.value);
    return saved ? done({ set: saved }) : failure({ error: "Not found.", code: "not_found", status: 404 });
  } catch (error) {
    if (error instanceof GenerationError) return failure({ error: error.message, code: error.code, status: error.code === "not_configured" ? 503 : error.code === "busy" ? 429 : 502 });
    return failure({ error: "The calendar could not be written. Try again.", code: "failed", status: 502 });
  }
}, ["admin", "reseller"]);
