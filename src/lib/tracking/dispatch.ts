// Turns a stored lead into events on every enabled destination. Each destination is isolated (one failing platform never
// blocks the others) and failed sends retry with backoff from the cron tick.
import { sendTo } from "./connectors";
import { hashEmail, hashName, hashPhone } from "./hash";
import { addEvent, allEvents, deliveriesOf, dueDeliveries, funnelDestinations, getDestination, getEvent, listDestinations, newId, upsertDelivery } from "./store";
import { sanitizeAttribution, sanitizeTouch } from "./touch";
import type { Attribution, Delivery, Destination, EventName, Touch, TrackedEvent } from "./types";

export const MAX_ATTEMPTS = 6;
const BACKOFF_MIN = [1, 5, 15, 60, 240, 720];
export const EVENT_ID_RE = /^[A-Za-z0-9_-]{16,64}$/;

export { sanitizeTouch, sanitizeAttribution };

/** "meta · Campaign X · Ad Y" — the label shown in the report. Last paid touch wins, first touch is the fallback. */
export function sourceLabel(t: Touch): string {
  const platform = t.fbclid || t.fbc ? "meta" : t.gclid || t.gbraid || t.wbraid ? "google" : t.ttclid ? "tiktok" : t.epik ? "pinterest" : t.ScCid ? "snapchat" : t.utm_source?.toLowerCase() || (t.referrer ? "referral" : "direct");
  return [platform, t.utm_campaign || t.cx_cid, t.cx_ad || t.utm_content, t.cx_kw || t.utm_term].filter(Boolean).join(" · ");
}

export function buildEvent(i: { id: string; workspaceId: string | null; pipelineId: string; page: string; name?: EventName; funnelId?: string; withheld?: boolean; value?: number; currency?: string; consented: boolean; email?: string; phone?: string; fullName?: string; ip?: string; ua?: string; url?: string; attribution?: Attribution; touch?: Touch; at?: number }): TrackedEvent {
  const touch: Touch = { ...(i.attribution?.firstTouch ?? {}), ...(i.attribution?.lastTouch ?? {}), ...(i.touch ?? {}) };
  const parts = (i.fullName ?? "").trim().split(/\s+/).filter(Boolean);
  return {
    id: i.id, at: i.at ?? Date.now(), workspaceId: i.workspaceId, pipelineId: i.pipelineId, page: i.page, name: i.name ?? "lead", value: i.value, currency: i.currency,
    consented: i.consented, url: i.url ?? "", touch, funnelId: i.funnelId, withheld: i.withheld || undefined,
    user: { emailH: i.email ? hashEmail(i.email) : undefined, phoneH: i.phone ? hashPhone(i.phone) : undefined, fnH: parts[0] ? hashName(parts[0]) : undefined, lnH: parts.length > 1 ? hashName(parts[parts.length - 1]) : undefined, ip: i.ip, ua: i.ua },
    click: sourceLabel(touch),
  };
}

/**
 * The ad accounts a workspace's leads may go to. Every destination set up so far is the agency's, so a reseller's leads
 * (their contacts, even hashed) go to none.
 */
export const destinationsFor = (workspaceId: string | null): Destination[] => (workspaceId ? [] : listDestinations());

/** Everywhere one event may go: the funnel's own destinations, and for a lead or won deal the agency's (never twice to one pixel). */
export function targetsOf(e: TrackedEvent): Destination[] {
  if (e.withheld) return [];
  const contact = e.name === "lead" || e.name === "won";
  const own = e.funnelId ? funnelDestinations(e.funnelId).filter((d) => (d.workspaceId ?? null) === e.workspaceId && (contact || d.platform === "meta")) : [];
  const agency = contact ? destinationsFor(e.workspaceId).filter((d) => !own.some((o) => o.enabled && o.platform === d.platform && o.pixelId === d.pixelId)) : [];
  return [...own, ...agency];
}
const mayReceive = (d: Destination, e: TrackedEvent): boolean => (d.funnelId ? d.funnelId === e.funnelId && (d.workspaceId ?? null) === e.workspaceId : !e.workspaceId);

async function deliver(e: TrackedEvent, d: Destination, prev?: Delivery, test = false): Promise<Delivery> {
  const now = Date.now();
  const base = { eventId: e.id, destinationId: d.id, platform: d.platform, at: now, test: test || undefined };
  // Also covers a send queued, or asked for again by hand, before leads were kept to their own workspace.
  if (!test && (e.withheld || !mayReceive(d, e))) return { ...base, status: "skipped", attempts: prev?.attempts ?? 0, nextAttemptAt: 0, error: "This event may not be sent to this account." };
  if (d.consentRule === "consent" && !e.consented) return { ...base, status: "skipped", attempts: prev?.attempts ?? 0, nextAttemptAt: 0, error: "Lead did not consent." };
  const attempts = (prev?.attempts ?? 0) + 1;
  const r = await sendTo(d, e, { test });
  if (r.skipped) return { ...base, status: "skipped", attempts, nextAttemptAt: 0, error: r.skipped };
  if (r.ok) return { ...base, status: "sent", attempts, nextAttemptAt: 0, response: r.response?.slice(0, 300) };
  if (test || attempts >= MAX_ATTEMPTS) return { ...base, status: "failed", attempts, nextAttemptAt: 0, error: r.error };
  return { ...base, status: "pending", attempts, nextAttemptAt: now + BACKOFF_MIN[Math.min(attempts - 1, BACKOFF_MIN.length - 1)] * 60_000, error: r.error };
}

/** Record the event (once per id) and try every enabled destination now. Never throws. */
export async function dispatchEvent(e: TrackedEvent): Promise<void> {
  const { created, event } = addEvent(e);
  if (!created) return; // a retry of the same submit: platforms already have it (or the queue will retry)
  const dests = targetsOf(event).filter((d) => d.enabled);
  for (const d of dests) upsertDelivery({ eventId: event.id, destinationId: d.id, platform: d.platform, status: "pending", attempts: 0, nextAttemptAt: 0, at: Date.now() });
  await Promise.all(dests.map(async (d) => {
    try { upsertDelivery(await deliver(event, d)); } catch (err) { upsertDelivery({ eventId: event.id, destinationId: d.id, platform: d.platform, status: "pending", attempts: 1, nextAttemptAt: Date.now() + 60_000, error: err instanceof Error ? err.message : "failed", at: Date.now() }); }
  }));
}

/** Cron step: retry what is due. */
export async function retryDue(now = Date.now()): Promise<{ tried: number; sent: number }> {
  let sent = 0;
  const due = dueDeliveries(now, 25);
  for (const del of due) {
    const e = getEvent(del.eventId), d = getDestination(del.destinationId);
    if (!e || !d || !d.enabled) { upsertDelivery({ ...del, status: "skipped", error: "Destination removed or disabled.", nextAttemptAt: 0 }); continue; }
    const next = await deliver(e, d, del);
    upsertDelivery(next);
    if (next.status === "sent") sent++;
  }
  return { tried: due.length, sent };
}

/** Admin: resend one event to one (or every) destination. */
export async function resend(eventId: string, destinationId?: string): Promise<{ ok: boolean; error?: string }> {
  const e = getEvent(eventId);
  if (!e) return { ok: false, error: "Event not found." };
  const dests = targetsOf(e).filter((d) => (destinationId ? d.id === destinationId : d.enabled));
  if (!dests.length) return { ok: false, error: "No destination to send to." };
  for (const d of dests) upsertDelivery(await deliver(e, d, { ...(deliveriesOf(eventId).find((x) => x.destinationId === d.id) as Delivery), attempts: 0 }));
  return { ok: true };
}

/** Admin: send a synthetic test lead to one destination using its platform test mode. Not stored as a real event. */
export async function sendTest(destinationId: string): Promise<{ ok: boolean; error?: string; response?: string; skipped?: string }> {
  const d = getDestination(destinationId);
  if (!d) return { ok: false, error: "Destination not found." };
  const e = buildEvent({ id: newId("test"), workspaceId: d.workspaceId ?? null, funnelId: d.funnelId, pipelineId: "test", page: "admin-test", consented: true, email: "test@example.com", phone: "9999999999", fullName: "Test Lead", url: "https://example.com/test", touch: { gclid: "TEST-GCLID", ttclid: "TEST", epik: "TEST", ScCid: "TEST", fbclid: "TEST" } });
  const r = await sendTo(d, e, { test: true });
  return r.skipped ? { ok: true, skipped: r.skipped } : r;
}

export { allEvents };

/** Offline-conversion feedback: when a lead that came from a tracked form moves to Won, tell the ad platforms (once per lead),
 *  reusing the original click ids and hashed contact data, so their algorithms learn which ads bring paying customers. */
export function trackWonLeads(prevDoc: unknown, nextDoc: unknown): number {
  const leadsOf = (d: unknown) => ((d as { leads?: { id?: string; wonAt?: number; wonAmount?: number; sourceMeta?: { eventId?: string } | null }[] } | null)?.leads ?? []);
  const was = new Set(leadsOf(prevDoc).filter((l) => l.wonAt).map((l) => l.id));
  let n = 0;
  for (const l of leadsOf(nextDoc)) {
    const eventId = l.sourceMeta?.eventId;
    if (!l.wonAt || was.has(l.id) || !eventId) continue;
    const orig = getEvent(eventId);
    if (!orig) continue;
    n++;
    void dispatchEvent({ ...orig, id: `${eventId}_w`, name: "won", at: l.wonAt, value: l.wonAmount || undefined, currency: l.wonAmount ? orig.currency || "INR" : undefined })
      .catch((e) => console.error("[tracking] won dispatch failed:", e instanceof Error ? e.message : e));
  }
  return n;
}
