// The LinkedIn area of Outreach, beyond the accounts themselves (like Snov.io's LinkedIn menu):
//   My network          the connections the extension read from a linked LinkedIn account's own connections page
//   Connection requests every request the extension sent for a campaign, with what LinkedIn did with it
//   LinkedIn Search     how many searches the AI Employee made (Google searches for the form, plain words and goals), and the goal runner
// Server only; every function works inside the caller's workspace.

import { cleanLinkedin, cleanText, newId, type NetworkEntry, type SearchLogEntry } from "./model";
import { load, mutate } from "./store";

type Fail = { ok: false; status: number; error: string };
const fail = (status: number, error: string): Fail => ({ ok: false, status, error });
export const NETWORK_CAP = 5000;
const DAY = 86_400_000;

// ── My network ───────────────────────────────────────────────────────────────

export interface NetworkIn { name?: unknown; headline?: unknown; url?: unknown; location?: unknown }

/** Connections the extension read from the account's connections page. A person already saved for that account is updated, not duplicated. */
export function saveNetwork(accountId: string, peopleRaw: unknown, now = Date.now()): { ok: true; added: number; updated: number; total: number } | Fail {
  if (!Array.isArray(peopleRaw) || !peopleRaw.length) return fail(400, "No connections sent.");
  return mutate((db) => {
    if (!db.liAccounts.some((a) => a.id === accountId)) return fail(404, "That LinkedIn account isn't linked here.");
    const have = new Map(db.network.filter((n) => n.accountId === accountId).map((n) => [n.url, n]));
    let added = 0, updated = 0;
    for (const raw of (peopleRaw as NetworkIn[]).slice(0, 300)) {
      const url = cleanLinkedin(raw?.url);
      const name = cleanText(raw?.name, 100);
      if (!url || !name) continue;
      const known = have.get(url);
      const headline = cleanText(raw?.headline, 200), location = cleanText(raw?.location, 100);
      if (known) { known.name = name; if (headline) known.headline = headline; if (location) known.location = location; updated++; continue; }
      const entry: NetworkEntry = { id: newId("nw"), accountId, name, headline, url, location, seenAt: now };
      db.network.push(entry); have.set(url, entry); added++;
    }
    if (db.network.length > NETWORK_CAP) db.network = db.network.slice(-NETWORK_CAP);
    const total = db.network.filter((n) => n.accountId === accountId).length;
    return { ok: true as const, added, updated, total };
  });
}

export interface NetworkRow extends NetworkEntry { account: string }

export function networkView(accountIdRaw: unknown, qRaw: unknown, pageRaw: unknown): { ok: true; rows: NetworkRow[]; total: number; page: number; accounts: { id: string; name: string; count: number }[] } {
  const db = load();
  const accountId = typeof accountIdRaw === "string" ? accountIdRaw : "";
  const q = cleanText(qRaw, 80).toLowerCase();
  const name = new Map(db.liAccounts.map((a) => [a.id, a.name]));
  const all = db.network.filter((n) => (!accountId || n.accountId === accountId) && name.has(n.accountId) && (!q || `${n.name} ${n.headline} ${n.location}`.toLowerCase().includes(q))).sort((a, b) => b.seenAt - a.seenAt || (a.name < b.name ? -1 : 1));
  const page = Math.max(0, Math.floor(Number(pageRaw) || 0));
  return {
    ok: true, total: all.length, page,
    rows: all.slice(page * 50, page * 50 + 50).map((n) => ({ ...n, account: name.get(n.accountId) ?? "" })),
    accounts: db.liAccounts.map((a) => ({ id: a.id, name: a.name, count: db.network.filter((n) => n.accountId === a.id).length })),
  };
}

// ── Connection requests ──────────────────────────────────────────────────────

export interface RequestRow { id: string; at: number; name: string; title: string; company: string; url: string; account: string; campaign: string; note: string; status: "sent" | "pending" | "already" | "skipped" | "waiting" }

export function connectionRequests(now = Date.now()): { ok: true; rows: RequestRow[]; stats: { today: number; week: number; total: number; waiting: number; accepted: number } } {
  const db = load();
  const day = (t: number) => new Date(t).toISOString().slice(0, 10);
  const prospects = new Map(db.prospects.map((p) => [p.id, p]));
  const accounts = new Map(db.liAccounts.map((a) => [a.id, a.name]));
  const campaigns = new Map(db.campaigns.map((c) => [c.id, c.name]));
  const accepted = new Set(db.events.filter((e) => e.kind === "connected").map((e) => e.enrollmentId));
  const rows: RequestRow[] = db.tasks.filter((t) => t.action === "connect").map((t) => {
    const p = prospects.get(t.prospectId);
    const status: RequestRow["status"] = t.skippedAt ? "skipped" : t.doneAt ? (accepted.has(t.enrollmentId) ? "already" : t.outcome ?? "sent") : "waiting";
    return { id: t.id, at: t.doneAt ?? t.skippedAt ?? t.dueAt, name: p ? `${p.firstName} ${p.lastName}`.trim() || p.email : "Unknown", title: p?.title ?? "", company: p?.company ?? "", url: p?.linkedin ?? "", account: accounts.get(t.accountId ?? "") ?? "", campaign: campaigns.get(t.campaignId) ?? "", note: t.note, status };
  }).sort((a, b) => b.at - a.at);
  const sent = rows.filter((r) => r.status === "sent" || r.status === "pending");
  return {
    ok: true, rows: rows.slice(0, 500),
    stats: { today: sent.filter((r) => day(r.at) === day(now)).length, week: sent.filter((r) => now - r.at < 7 * DAY).length, total: sent.length, waiting: rows.filter((r) => r.status === "waiting").length, accepted: rows.filter((r) => r.status === "already").length },
  };
}

// ── What the AI Employee searched ────────────────────────────────────────────

export function logSearch(entry: Omit<SearchLogEntry, "id">): void {
  mutate((db) => { db.searchLog = [...db.searchLog, { ...entry, id: newId("sl"), q: cleanText(entry.q, 400), goal: entry.goal ? cleanText(entry.goal, 300) : undefined }].slice(-300); });
}

export function searchStats(now = Date.now()): { ok: true; today: number; week: number; total: number; people: number; history: SearchLogEntry[]; goals: number } {
  const log = load().searchLog;
  const day = (t: number) => new Date(t).toISOString().slice(0, 10);
  return {
    ok: true, total: log.length,
    today: log.filter((l) => day(l.at) === day(now)).length,
    week: log.filter((l) => now - l.at < 7 * DAY).length,
    people: log.reduce((n, l) => n + l.added, 0),
    goals: new Set(log.filter((l) => l.goal).map((l) => l.goal)).size,
    history: log.slice(-60).reverse(),
  };
}
