// The detail of one reactivation in the current workspace: totals, its people, a conversation, and taking over from the
// assistant. A person is only ever reached through their own reactivation, so ids from another workspace find nothing.

import { randomUUID } from "node:crypto";
import type { CrmDb } from "@/components/pipeline/types";
import { readCrm } from "@/lib/crm/store";
import { currentWorkspace } from "@/lib/workspace-context";
import { suppressed, withdrawn } from "./audience";
import { take } from "./billing";
import { TOOK_OVER } from "./notices";
import { outreachBlocked } from "./preview";
import { channelProblem, channelReady, deliver, sendingOn, type Sender } from "./send";
import { mutate, read } from "./store";
import { LIMITS, type Enrollment } from "./types";

const crm = () => (readCrm(currentWorkspace()).doc ?? {}) as Partial<CrmDb>;
const MAX_ROWS = 500;

export interface PersonRow { id: string; name: string; status: Enrollment["status"]; outcome: string; handover: string; booked: boolean; sent: number; lastContactedAt: number | null; repliedAt: number | null }
export interface Totals { people: number; contacted: number; messages: number; replied: number; tapped: number; booked: number; needsYou: number; optedOut: number; failed: number; outcomes: Record<string, number> }

export function detail(id: string): { totals: Totals; people: PersonRow[] } | null {
  const db = read();
  if (!db.items.some((x) => x.id === id)) return null;
  const names = new Map((crm().leads ?? []).map((l) => [l.id, l.name]));
  const mine = db.enrollments.filter((e) => e.reactivationId === id);
  const count = (f: (e: Enrollment) => unknown) => mine.filter(f).length;
  const totals: Totals = {
    people: mine.length, contacted: count((e) => e.lastContactedAt), messages: mine.reduce((n, e) => n + (e.messages ?? 0), 0),
    replied: count((e) => e.repliedAt), tapped: count((e) => e.clickedAt), booked: count((e) => e.bookingId), needsYou: count((e) => e.handover),
    optedOut: count((e) => e.status === "opted_out"), failed: count((e) => e.status === "failed"), outcomes: {},
  };
  for (const e of mine) if (e.outcome) totals.outcomes[e.outcome] = (totals.outcomes[e.outcome] ?? 0) + 1;
  // Those waiting for a person come first, then the latest to answer.
  const rows = [...mine].sort((a, b) => Number(!!b.handover) - Number(!!a.handover) || (b.repliedAt ?? b.lastContactedAt ?? 0) - (a.repliedAt ?? a.lastContactedAt ?? 0)).slice(0, MAX_ROWS);
  return {
    totals,
    people: rows.map((e) => ({ id: e.id, name: names.get(e.leadId) || "No longer in the CRM", status: e.status, outcome: e.outcome ?? "", handover: e.handover ?? "", booked: !!e.bookingId, sent: e.messages ?? 0, lastContactedAt: e.lastContactedAt ?? null, repliedAt: e.repliedAt ?? null })),
  };
}

function find(id: string, personId: string) {
  const db = read();
  const item = db.items.find((x) => x.id === id);
  const e = item && db.enrollments.find((x) => x.id === personId && x.reactivationId === id);
  return item && e ? { db, item, e } : null;
}

export function conversation(id: string, personId: string) {
  const found = find(id, personId);
  if (!found) return null;
  const { db, e } = found;
  return {
    messages: db.inbound.filter((m) => m.enrollmentId === e.id).map((m) => ({ id: m.id, ours: !!m.ours, auto: !!m.auto, channel: m.channel, text: m.text, at: m.at })).sort((a, b) => a.at - b.at),
    answers: e.answers ?? {}, handover: e.handover ?? "", note: e.note ?? "", canReply: !!(e.sent?.sms || e.sent?.email) && e.status !== "opted_out",
  };
}

type Out = { ok: true } | { ok: false; status: number; code: string; error: string };
const fail = (status: number, code: string, error: string): Out => ({ ok: false, status, code, error });
const missing = () => fail(404, "missing", "Not found.");

/** The assistant and the follow-ups stop for this person. Their messages are still recorded. */
export function takeOver(id: string, personId: string): Out {
  return mutate((db): Out => {
    const e = db.enrollments.find((x) => x.id === personId && x.reactivationId === id);
    if (!e) return missing();
    e.handover = TOOK_OVER;
    delete e.answerDue;
    if (e.status === "waiting" || e.status === "active") { e.status = "stopped"; e.nextAt = null; delete e.sending; e.note = TOOK_OVER; }
    return { ok: true };
  });
}

/** A message the owner types, on the channel this person last used. */
export async function replyByHand(id: string, personId: string, text: string, now = Date.now(), send: Sender = deliver): Promise<Out> {
  const found = find(id, personId);
  if (!found) return missing();
  const { db, item, e } = found;
  const body = text.trim().slice(0, LIMITS.smsBody);
  if (!body) return fail(400, "text", "Write a message first.");
  if (!sendingOn()) return fail(409, "off", "Sending is off on this server.");
  const last = [...db.inbound].reverse().find((m) => m.enrollmentId === e.id && !m.ours);
  const channel = last?.channel ?? (e.sent?.sms ? "sms" : "email");
  const to = e.sent?.[channel];
  const lead = (crm().leads ?? []).find((l) => l.id === e.leadId);
  if (!to || !lead) return fail(409, "no_address", "There is no address to write to.");
  const blocked = [...(crm().suppression ?? []), ...outreachBlocked(), ...db.suppressions.map((s, i) => ({ id: `r${i}`, channel: s.channel, value: s.value, identifierType: s.channel === "email" ? ("email" as const) : ("phone" as const), reason: "opt_out" as const, at: s.at }))];
  if (e.status === "opted_out" || lead.doNotContact || suppressed(blocked, lead, channel) || withdrawn(crm().consentRecords ?? [], lead.id, channel)) return fail(409, "opted_out", "This person has opted out, so they cannot be messaged.");
  const problem = channelProblem(item, channel);
  if (problem) return fail(409, "not_ready", problem);
  if (!channelReady(item, channel, now)) return fail(429, "limit", "The sending limit is reached. Try again later.");
  const paid = take("reactivation-message", now);
  if (!paid.ok) return fail(402, paid.code, paid.error);
  takeOver(id, personId);
  const result = await send(item, { enrollmentId: e.id, leadId: e.leadId, step: -1, channel, to, subject: "Re: your message", body }, now).catch(() => ({ ok: false as const, error: "Send failed.", permanent: false }));
  if (!result.ok) { paid.undo(); return fail(502, "send", result.error); }
  paid.done();
  mutate((d) => {
    const mine = d.enrollments.find((x) => x.id === personId);
    if (mine) { mine.lastContactedAt = now; mine.messages = (mine.messages ?? 0) + 1; }
    d.inbound.push({ id: `out_${randomUUID()}`, enrollmentId: personId, channel, text: body, at: now, providerId: result.id, ours: true });
    d.log.push({ id: `log_${randomUUID()}`, enrollmentId: personId, step: -1, channel, ok: true, providerId: result.id, detail: "", at: now });
  });
  return { ok: true };
}
