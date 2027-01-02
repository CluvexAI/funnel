// Reactivations of the signed-in owner's workspace.
// GET: the drafts and what the editor can choose from (pipelines, tags, calendars, senders). POST: saves a new draft.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson } from "@/lib/auth/http";
import { prices } from "@/lib/reactivation/billing";
import { editorOptions } from "@/lib/reactivation/options";
import { sendingOn } from "@/lib/reactivation/send";
import { createReactivation, listReactivations, read } from "@/lib/reactivation/store";
import { ownerRoute } from "@/lib/workspace-guard";

export const GET = ownerRoute(async () => {
  await connection();
  const counts: Record<string, Record<string, number>> = {};
  const outcomes: Record<string, Record<string, number>> = {};
  for (const e of read().enrollments) { const c = (counts[e.reactivationId] ??= { total: 0, contacted: 0 }); c.total++; if (e.lastContactedAt) c.contacted++; if (e.bookingId) c.booked = (c.booked ?? 0) + 1; if (e.handover) c.needsYou = (c.needsYou ?? 0) + 1; if (e.outcome) outcomes[e.reactivationId] = { ...outcomes[e.reactivationId], [e.outcome]: (outcomes[e.reactivationId]?.[e.outcome] ?? 0) + 1 }; c[e.status] = (c[e.status] ?? 0) + 1; }
  return done({ items: listReactivations(), options: editorOptions(), counts, outcomes, sendingOn: sendingOn(), prices: prices(), mailErrors: Object.entries(read().mailboxes).filter(([, m]) => m.error).map(([id, m]) => ({ id, error: m.error })) });
}, ["admin", "reseller"]);

export const POST = ownerRoute(async (request: NextRequest) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const saved = createReactivation(r.body);
  return saved.ok ? done({ item: saved.item }, { status: 201 }) : failure(saved);
}, ["admin", "reseller"]);
