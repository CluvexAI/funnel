// Everything the Admin tracking screens show. Admin-only: built from the platform-level tracking stores, never exposed to resellers.
import { allDeliveries, allEvents, listDestinations, toPublic } from "./store";
import { PLATFORMS, type Delivery, type TrackedEvent } from "./types";

const pct = (n: number, d: number) => (d ? Math.round((n / d) * 100) : 0);

export function trackingOverview(now = Date.now()) {
  // Leads and won deals; funnel page activity has its own log on the funnel.
  const events = allEvents().filter((e) => e.name === "lead" || e.name === "won");
  const deliveries = allDeliveries().filter((d) => !d.test);
  const byEvent = new Map<string, Delivery[]>();
  for (const d of deliveries) byEvent.set(d.eventId, [...(byEvent.get(d.eventId) ?? []), d]);
  const leads = events.filter((e) => e.name === "lead");
  const t = (e: TrackedEvent) => e.touch;
  const quality = {
    total: events.length,
    clickId: pct(events.filter((e) => t(e).fbclid || t(e).gclid || t(e).gbraid || t(e).wbraid || t(e).ttclid || t(e).epik || t(e).ScCid).length, events.length),
    browserId: pct(events.filter((e) => t(e).fbp || t(e).fbc || t(e).ttp).length, events.length),
    email: pct(events.filter((e) => e.user.emailH).length, events.length),
    phone: pct(events.filter((e) => e.user.phoneH).length, events.length),
    campaign: pct(events.filter((e) => t(e).utm_campaign || t(e).cx_cid).length, events.length),
  };
  const status = (s: Delivery["status"]) => deliveries.filter((d) => d.status === s).length;
  const pending = deliveries.filter((d) => d.status === "pending");
  const health = {
    sent: status("sent"), failed: status("failed"), pending: pending.length, skipped: status("skipped"),
    failureRate: pct(status("failed"), status("sent") + status("failed")),
    oldestPendingMinutes: pending.length ? Math.round((now - Math.min(...pending.map((d) => d.at))) / 60_000) : 0,
    byPlatform: PLATFORMS.map((p) => ({ platform: p, sent: deliveries.filter((d) => d.platform === p && d.status === "sent").length, failed: deliveries.filter((d) => d.platform === p && d.status === "failed").length, pending: pending.filter((d) => d.platform === p).length })),
  };
  // Which ad is working: leads grouped by platform · campaign · ad · keyword.
  const groups = new Map<string, { source: string; leads: number; won: number; value: number }>();
  for (const e of events) {
    const g = groups.get(e.click) ?? { source: e.click, leads: 0, won: 0, value: 0 };
    if (e.name === "won") { g.won++; g.value += e.value ?? 0; } else g.leads++;
    groups.set(e.click, g);
  }
  const attribution = [...groups.values()].sort((a, b) => b.leads - a.leads).slice(0, 50);
  const recent = [...events].reverse().slice(0, 100).map((e) => ({
    id: e.id, at: e.at, name: e.name, page: e.page, source: e.click, workspaceId: e.workspaceId, consented: e.consented,
    hasClickId: !!(t(e).fbclid || t(e).gclid || t(e).ttclid || t(e).epik || t(e).ScCid || t(e).gbraid || t(e).wbraid), hasBrowserId: !!(t(e).fbp || t(e).fbc || t(e).ttp), hasEmail: !!e.user.emailH,
    deliveries: (byEvent.get(e.id) ?? []).map((d) => ({ destinationId: d.destinationId, platform: d.platform, status: d.status, attempts: d.attempts, error: d.error, at: d.at })),
  }));
  return { destinations: listDestinations().map(toPublic), quality, health, attribution, recent, leads: leads.length };
}
