// The sending rules, with no clock, network or storage of their own. The caller passes the time, the leads and what can be sent
// right now; these functions change the stored state and say which single message to send next.
//
// A message is claimed (saved as "sending") before it goes to the provider. A claim that never settles, because the server
// stopped, is not sent again: we cannot know whether it went, and a missed follow-up is better than a repeated one.

import type { CrmLead, ConsentRecord, SuppressionEntry } from "@/components/pipeline/types";
import { inSchedule } from "@/lib/outreach/schedule";
import { render } from "@/lib/outreach/template";
import { normalizeE164 } from "@/lib/twilio/validate";
import { suppressed, usableEmail, withdrawn } from "./audience";
import type { Db } from "./store";
import { LIMITS, type Channel, type Enrollment, type Reactivation, type SendWindow } from "./types";

const HOUR = 3_600_000;
export const RETRY_MS = 15 * 60_000;
export const MAX_ATTEMPTS = 3;
export const STALE_CLAIM_MS = 10 * 60_000;
export const COOLDOWN_MS = 180 * 24 * HOUR;

export interface Leads { byId: Map<string, CrmLead>; consentRecords: ConsentRecord[]; suppression: SuppressionEntry[] }
export interface Job { enrollmentId: string; leadId: string; step: number; channel: Channel; to: string; subject: string; body: string }
export type SendResult = { ok: true; id: string } | { ok: false; error: string; permanent: boolean; optedOut?: boolean };

export const inWindow = (t: number, w: SendWindow): boolean =>
  !w.on || inSchedule(t, { timezone: w.timezone, days: [0, 1, 2, 3, 4, 5, 6].map((d) => ({ enabled: w.days.includes(d), start: w.start, end: w.end })) });

const open = (e: Enrollment): boolean => e.status === "waiting" || e.status === "active";

/** Leads this reactivation must not take on: it had them in the last 180 days, or another one is still busy with them. */
export function takenLeads(db: Db, reactivationId: string, now: number): Set<string> {
  return new Set(db.enrollments
    .filter((e) => (e.reactivationId === reactivationId ? open(e) || (e.lastContactedAt ?? 0) > now - COOLDOWN_MS : open(e)))
    .map((e) => e.leadId));
}

export function enrol(db: Db, item: Reactivation, leadIds: string[], now: number, newId: () => string): number {
  // Finished records older than the cooldown no longer protect anyone, so they make room.
  db.enrollments = db.enrollments.filter((e) => open(e) || (e.lastContactedAt ?? e.createdAt) > now - COOLDOWN_MS);
  const taken = takenLeads(db, item.id, now);
  const fresh = leadIds.filter((id) => !taken.has(id)).slice(0, Math.max(0, LIMITS.enrollments - db.enrollments.length));
  db.enrollments.push(...fresh.map((leadId): Enrollment => ({ id: newId(), reactivationId: item.id, leadId, status: "waiting", step: 0, nextAt: null, createdAt: now, attempts: 0 })));
  return fresh.length;
}

/** Starts waiting people, never more than `perHour` in any hour, and spread over the hour rather than all at once. */
export function release(db: Db, item: Reactivation, now: number): number {
  if (!inWindow(now, item.window)) return 0;
  const mine = db.enrollments.filter((e) => e.reactivationId === item.id);
  const started = mine.filter((e) => (e.startedAt ?? 0) > now - HOUR).length;
  const due = mine.filter((e) => e.status === "active" && e.step === 0).length; // released, not sent yet
  const room = Math.min(item.perHour - started, Math.ceil(item.perHour / 30) - due);
  const next = mine.filter((e) => e.status === "waiting").slice(0, Math.max(0, room));
  for (const e of next) Object.assign(e, { status: "active", startedAt: now, nextAt: now });
  return next.length;
}

const finish = (e: Enrollment, status: Enrollment["status"], note?: string): void => {
  e.status = status; e.nextAt = null; delete e.sending;
  if (note) e.note = note.slice(0, 200);
};

/** On to the next message, or done. */
function advance(e: Enrollment, item: Reactivation, now: number): void {
  e.step++; e.attempts = 0; delete e.sending;
  const next = item.steps[e.step];
  if (next) e.nextAt = now + next.delayMin * 60_000; else finish(e, "done");
}

export function closeStaleClaims(db: Db, now: number): void {
  for (const e of db.enrollments) if (e.sending && e.sending.at <= now - STALE_CLAIM_MS) finish(e, "failed", "A send was interrupted. It was not repeated.");
}

export function addressFor(lead: CrmLead, channel: Channel): string | null {
  if (channel === "sms") return normalizeE164(lead.phone);
  return usableEmail(lead.email) ? lead.email.trim() : null;
}

/** Why this person may not be messaged on this channel now, or "". */
function refusal(db: Db, leads: Leads, lead: CrmLead, channel: Channel): string {
  if (lead.doNotContact) return "Marked do not contact.";
  const own = db.suppressions.map((s, i): SuppressionEntry => ({ id: `r${i}`, channel: s.channel, value: s.value, identifierType: s.channel === "email" ? "email" : "phone", reason: "opt_out", at: s.at }));
  if (suppressed([...leads.suppression, ...own], lead, channel)) return "Opted out.";
  return withdrawn(leads.consentRecords, lead.id, channel) ? "Consent withdrawn." : "";
}

/**
 * The next message of this reactivation, claimed. Every rule is checked again here, just before sending. `ready` says whether
 * a channel can send at this moment (false while a rate limit is reached: those people wait, and lose no attempt).
 */
export function claimNext(db: Db, item: Reactivation, leads: Leads, now: number, ready: Record<Channel, boolean>): Job | null {
  if (item.status !== "running" || !inWindow(now, item.window)) return null;
  const sender: Record<Channel, string> = { sms: item.smsFrom, email: item.emailSenderId };
  const due = db.enrollments
    .filter((e) => e.reactivationId === item.id && e.status === "active" && !e.sending && e.nextAt !== null && e.nextAt <= now)
    .sort((a, b) => a.nextAt! - b.nextAt!);
  for (const e of due) {
    const lead = leads.byId.get(e.leadId);
    if (!lead) { finish(e, "stopped", "This lead is no longer in the CRM."); continue; }
    // Steps that can never reach this person (no sender for the channel, or no address) are passed over.
    while (e.status === "active" && item.steps[e.step] && (!sender[item.steps[e.step].channel] || !addressFor(lead, item.steps[e.step].channel))) advance(e, item, now);
    const step = item.steps[e.step];
    if (e.status !== "active" || !step || e.nextAt! > now) { if (e.status === "active" && !step) finish(e, "done"); continue; }
    const no = refusal(db, leads, lead, step.channel);
    if (no) { finish(e, "opted_out", no); continue; }
    if (!ready[step.channel]) continue;
    const vars = { first_name: lead.name.trim().split(/\s+/)[0] ?? "", sender_name: item.senderName ?? "", city: lead.city ?? "" };
    e.sending = { step: e.step, at: now };
    e.sent = { ...e.sent, [step.channel]: addressFor(lead, step.channel)! };
    e.nextAt = null;
    return { enrollmentId: e.id, leadId: lead.id, step: e.step, channel: step.channel, to: addressFor(lead, step.channel)!, subject: render(step.subject, vars).text, body: render(step.body, vars).text };
  }
  return null;
}

export function settle(db: Db, item: Reactivation, job: Job, result: SendResult, now: number, logId: string): void {
  db.log.push({ id: logId, enrollmentId: job.enrollmentId, step: job.step, channel: job.channel, ok: result.ok, providerId: result.ok ? result.id : "", detail: result.ok ? "" : result.error.slice(0, 200), at: now });
  db.log.splice(0, Math.max(0, db.log.length - LIMITS.log));
  if (!result.ok && result.optedOut && !db.suppressions.some((s) => s.channel === job.channel && s.value === job.to)) {
    db.suppressions.push({ channel: job.channel, value: job.to, reason: "Opted out", at: now });
  }
  const e = db.enrollments.find((x) => x.id === job.enrollmentId);
  if (!e || e.sending?.step !== job.step) return; // unsubscribed or deleted while the message was on its way
  if (result.ok) {
    e.lastContactedAt = now;
    e.messages = (e.messages ?? 0) + 1;
    db.inbound.push({ id: `out_${logId}`, enrollmentId: e.id, channel: job.channel, text: job.body.slice(0, LIMITS.inboundText), at: now, providerId: result.id, ours: true });
    db.inbound.splice(0, Math.max(0, db.inbound.length - LIMITS.inbound));
    advance(e, item, now);
    return;
  }
  if (result.optedOut) { finish(e, "opted_out", result.error); return; }
  e.attempts++;
  if (result.permanent || e.attempts >= MAX_ATTEMPTS) { finish(e, "failed", result.error); return; }
  delete e.sending;
  e.nextAt = now + RETRY_MS;
}

/** Marks a running reactivation finished once nobody is left. */
export function finishIfEmpty(db: Db, item: Reactivation): void {
  const stored = db.items.find((x) => x.id === item.id);
  if (stored?.status === "running" && !db.enrollments.some((e) => e.reactivationId === item.id && open(e))) stored.status = "finished";
}

/** Stops everything for this lead and keeps their addresses on the list for good. */
export function optOut(db: Db, leadId: string, addresses: { channel: Channel; value: string }[], reason: string, now: number): void {
  for (const a of addresses) if (a.value && !db.suppressions.some((s) => s.channel === a.channel && s.value === a.value)) db.suppressions.push({ ...a, reason, at: now });
  for (const e of db.enrollments) if (e.leadId === leadId && open(e)) finish(e, "opted_out", reason);
}
