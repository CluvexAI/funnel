// Launching, pausing and the every-minute pass, for the current workspace. The store is read fresh around every send, so an
// unsubscribe or a pause that happens while a message is on its way is kept.

import { randomUUID } from "node:crypto";
import type { CrmDb } from "@/components/pipeline/types";
import { resolveAccess } from "@/lib/admin/access";
import { getAuthDb } from "@/lib/auth/store";
import { readCrm } from "@/lib/crm/store";
import { variablesIn } from "@/lib/outreach/template";
import { allWorkspaces, currentWorkspace, runInWorkspace } from "@/lib/workspace-context";
import { toolsBlockedReason } from "@/lib/workspace-guard";
import { claimNext, closeStaleClaims, enrol, finishIfEmpty, inWindow, optOut, release, settle, addressFor, takenLeads, type Leads } from "./engine";
import { getCalendar } from "@/lib/booking/store";
import { answerWaiting, type Generate } from "./assistant";
import { matchAudience, suppressed, withdrawn } from "./audience";
import { canAfford, take } from "./billing";
import { sendNotices } from "./notices";
import { outreachBlocked } from "./preview";
import { checkMailbox, type Fetcher } from "./imap";
import { channelProblem, channelReady, deliver, sendingOn, type Sender } from "./send";
import { mutate, read, type Saved } from "./store";
import { LIMITS, type Channel, type Reactivation } from "./types";

const MAX_SENDS_PER_PASS = 30;
const REPLY_WATCH_MS = 30 * 24 * 3_600_000;

function leadsNow(): Leads {
  const crm = (readCrm(currentWorkspace()).doc ?? {}) as Partial<CrmDb>;
  return {
    byId: new Map((crm.leads ?? []).map((l) => [l.id, l])),
    consentRecords: crm.consentRecords ?? [],
    suppression: [...(crm.suppression ?? []), ...outreachBlocked()],
  };
}

const refuse = (status: number, code: string, error: string): Saved => ({ ok: false, status, code, error });

function readiness(item: Reactivation): string {
  const channels: Channel[] = [...(item.smsFrom ? ["sms" as const] : []), ...(item.emailSenderId ? ["email" as const] : [])];
  if (!channels.length) return "Choose a number or a mailbox to send from.";
  for (const c of channels) { const p = channelProblem(item, c); if (p) return p; }
  const usable = item.steps.filter((s) => channels.includes(s.channel));
  if (!usable.length) return "None of your messages uses a channel you chose to send from.";
  if (usable.some((s) => !s.body.trim() || (s.channel === "email" && !s.subject.trim()))) return "Every message needs its text, and every email a subject.";
  const unknown = usable.flatMap((s) => variablesIn(`${s.subject} ${s.body}`)).filter((v) => !["first_name", "sender_name", "city"].includes(v));
  if (unknown.length) return `This message uses {{${unknown[0]}}}, which we cannot fill in.`;
  const g = item.goal;
  if (g.kind === "book" && !getCalendar(g.calendarId)?.active) return "Choose an active calendar for the assistant to book into.";
  if (g.kind === "collect" && !g.questions.some((q) => q.text.trim())) return "Add at least one question for the assistant to ask.";
  if (g.kind === "interest" && g.outcomes.filter((o) => o.label.trim()).length < 2) return "Add at least two outcomes.";
  return item.window.on && !item.window.days.length ? "Choose at least one day to send on." : "";
}

export function launch(id: string, input: { senderName?: unknown; consent?: unknown }, now = Date.now()): Saved {
  const item = read().items.find((x) => x.id === id);
  if (!item) return refuse(404, "missing", "Reactivation not found.");
  if (item.status !== "draft" && item.status !== "paused") return refuse(409, "state", "This reactivation has already been launched.");
  const senderName = (typeof input.senderName === "string" ? input.senderName.trim() : "").slice(0, LIMITS.senderName) || item.senderName || "";
  if (!senderName) return refuse(400, "sender_name", "Enter the business name to sign the messages with.");
  if (input.consent !== true) return refuse(400, "consent", "Confirm that these people agreed to be contacted.");
  const problem = readiness(item);
  if (problem) return refuse(409, "not_ready", problem);

  const channels: Channel[] = [...(item.smsFrom ? ["sms" as const] : []), ...(item.emailSenderId ? ["email" as const] : [])];
  return mutate((db): Saved => {
    const stored = db.items.find((x) => x.id === id)!;
    // People are chosen once, at the first launch. Resuming carries on with the same people.
    if (!stored.launchedAt) {
      const leads = leadsNow();
      const { people } = matchAudience({ leads: [...leads.byId.values()], consentRecords: leads.consentRecords, suppression: leads.suppression }, stored.audience, channels, now, takenLeads(db, id, now));
      if (!enrol(db, stored, people.map((p) => p.lead.id), now, () => `en_${randomUUID()}`)) return refuse(409, "nobody", "Nobody matches right now, so there is nothing to send.");
      stored.launchedAt = now;
    }
    Object.assign(stored, { status: "running", senderName, attestedAt: now, updatedAt: now, pausedFor: undefined, waitingFor: undefined, told: { ...stored.told, paused: false } });
    return { ok: true, item: stored };
  });
}

export function pause(id: string, now = Date.now()): Saved {
  return mutate((db): Saved => {
    const item = db.items.find((x) => x.id === id);
    if (!item) return refuse(404, "missing", "Reactivation not found.");
    if (item.status !== "running") return refuse(409, "state", "This reactivation is not running.");
    Object.assign(item, { status: "paused", updatedAt: now });
    return { ok: true, item };
  });
}

/** One pass over one workspace. */
export async function runWorkspace(now = Date.now(), send: Sender = deliver, mail?: Fetcher, generate?: Generate): Promise<{ sent: number; failed: number }> {
  const total = { sent: 0, failed: 0 };
  // Replies are read before anything is sent, including for a while after a reactivation has finished.
  const db0 = read();
  const recent = new Set(db0.enrollments.filter((e) => (e.lastContactedAt ?? 0) > now - REPLY_WATCH_MS).map((e) => e.reactivationId));
  const unread = new Set<string>();
  for (const sender of new Set(db0.items.filter((x) => x.emailSenderId && (x.status === "running" || recent.has(x.id))).map((x) => x.emailSenderId))) {
    if (!(await checkMailbox(sender, now, mail)).ok) unread.add(sender);
  }
  // People who wrote back are answered first, at any hour: they are waiting. A paused reactivation stays quiet.
  const waiting = new Set(read().enrollments.filter((e) => e.answerDue !== undefined || e.answering !== undefined).map((e) => e.reactivationId));
  for (const id of waiting) {
    const leads = leadsNow();
    const mayMessage = (lead: NonNullable<ReturnType<Leads["byId"]["get"]>>, channel: Channel) =>
      !lead.doNotContact && !suppressed(leads.suppression, lead, channel) && !withdrawn(leads.consentRecords, lead.id, channel);
    total.sent += await answerWaiting(id, leads.byId, mayMessage, send, now, generate);
  }
  const running = read().items.filter((x) => x.status === "running");
  for (const { id, emailSenderId } of running) {
    if (unread.has(emailSenderId)) continue; // we cannot tell who has answered, so nothing more goes out
    mutate((db) => { closeStaleClaims(db, now); const item = db.items.find((x) => x.id === id); if (item?.status === "running") release(db, item, now); });
    while (total.sent + total.failed < MAX_SENDS_PER_PASS) {
      const money = canAfford("reactivation-message", now);
      const go = mutate((db) => {
        const item = db.items.find((x) => x.id === id);
        if (!item || item.status !== "running") return false;
        const due = inWindow(now, item.window) && db.enrollments.some((e) => e.reactivationId === id && e.status === "active" && !e.sending && e.nextAt !== null && e.nextAt <= now);
        if (money.ok) { delete item.waitingFor; return true; }
        if (due && money.code === "credits") Object.assign(item, { status: "paused", pausedFor: money.error, told: { ...item.told, paused: false }, updatedAt: now });
        else if (due) item.waitingFor = money.error;
        return false;
      });
      if (!go) break;
      const leads = leadsNow();
      const next = mutate((db) => {
        const item = db.items.find((x) => x.id === id);
        if (!item) return null;
        const job = claimNext(db, item, leads, now, { sms: channelReady(item, "sms", now), email: channelReady(item, "email", now) });
        finishIfEmpty(db, item);
        return job && { item, job };
      });
      if (!next) break;
      const paid = take("reactivation-message", now);
      const result = !paid.ok ? { ok: false as const, permanent: false, error: paid.error }
        : await send(next.item, next.job, now).catch((e: unknown) => ({ ok: false as const, permanent: false, error: e instanceof Error ? e.message : String(e) }));
      if (paid.ok) { if (result.ok) paid.done(); else paid.undo(); }
      mutate((db) => { const item = db.items.find((x) => x.id === id) ?? next.item; settle(db, item, next.job, result, now, `log_${randomUUID()}`); finishIfEmpty(db, item); });
      total[result.ok ? "sent" : "failed"]++;
    }
  }
  sendNotices(now);
  return total;
}

/** A paused, blocked, expired or switched-off reseller sends nothing. */
function mayRun(ws: string | null): boolean {
  if (!ws) return true;
  const user = getAuthDb().users.find((u) => u.kind === "reseller" && u.resellerId === ws);
  if (!user || toolsBlockedReason(user)) return false;
  const access = resolveAccess(ws, user.accountState);
  return !access.hold && access.tools.reactivation === true;
}

const KEY = Symbol.for("cluvex.reactivationPass");
const busy = (): { on: boolean } => { const g = globalThis as unknown as Record<symbol, { on: boolean } | undefined>; return (g[KEY] ??= { on: false }); };

/** Every workspace. The scheduler and the cron tick both call this; only one pass runs at a time. */
export async function runReactivationTick(now = Date.now()): Promise<{ sent: number; failed: number; skipped?: string }> {
  if (!sendingOn()) return { sent: 0, failed: 0, skipped: "Sending is off on this server." };
  const lock = busy();
  if (lock.on) return { sent: 0, failed: 0, skipped: "A pass is already running." };
  lock.on = true;
  try {
    const total = { sent: 0, failed: 0 };
    for (const ws of allWorkspaces()) {
      if (!mayRun(ws)) continue;
      const r = await runInWorkspace(ws, () => runWorkspace(now));
      total.sent += r.sent; total.failed += r.failed;
    }
    return total;
  } finally { lock.on = false; }
}

export function startReactivationScheduler(): void {
  const g = globalThis as unknown as { __reactivation?: ReturnType<typeof setInterval> };
  if (!sendingOn() || g.__reactivation || process.env.VITEST) return;
  g.__reactivation = setInterval(() => { void runReactivationTick().catch(() => undefined); }, 60_000);
  g.__reactivation.unref?.();
}

/** A lapsed reseller's leads move to their host: the host must keep honouring who said no, and the old runs stop. */
export function carryOptOuts(fromWs: string, toWs: string): number {
  const from = runInWorkspace(fromWs, () => mutate((db) => {
    for (const item of db.items) if (item.status === "running") item.status = "paused";
    return db.suppressions;
  }));
  if (!from.length) return 0;
  return runInWorkspace(toWs, () => mutate((db) => {
    const fresh = from.filter((s) => !db.suppressions.some((x) => x.channel === s.channel && x.value === s.value));
    db.suppressions.push(...fresh);
    return fresh.length;
  }));
}

// ── Opting out ───────────────────────────────────────────────────────────────

export const enrollmentExists = (id: string): boolean => read().enrollments.some((e) => e.id === id);

/** The unsubscribe link: stops every message to this person, by email and by text, now and later. */
export function unsubscribe(enrollmentId: string, now = Date.now()): boolean {
  const leads = leadsNow();
  return mutate((db) => {
    const e = db.enrollments.find((x) => x.id === enrollmentId);
    if (!e) return false;
    const lead = leads.byId.get(e.leadId);
    const addresses = lead ? (["email", "sms"] as const).flatMap((channel) => { const value = addressFor(lead, channel); return value ? [{ channel, value }] : []; }) : [];
    optOut(db, e.leadId, addresses, "Unsubscribed", now);
    return true;
  });
}
