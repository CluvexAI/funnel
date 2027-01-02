// Cluvex AI Assistant: saved chats, messages, actions waiting for a tap, and the daily message count. Per reseller workspace
// (ambientDoc), so one reseller never sees another's; inside a workspace each person sees only their own chats.
// Chats older than RETENTION_DAYS are removed whenever something is written.

import { randomBytes } from "node:crypto";
import { ambientDoc } from "@/lib/workspace-context";
import { indiaDay, isLanguage, type Language } from "./limits";

const io = ambientDoc("assistant", "ASSISTANT_STORE_PATH", "assistant.json");

export const THREAD_ID = /^th_[a-f0-9]{10}$/;
export const ACTION_ID = /^ac_[a-f0-9]{10}$/;
export const MAX_THREADS_PER_USER = 40;
export const MAX_MESSAGES_PER_THREAD = 200;
export const MAX_BODY = 8000;
export const RETENTION_DAYS = 90;
export const ACTION_TTL_MS = 10 * 60_000;
const MAX_ACTIONS = 300;
const MAX_CARD_BYTES = 20_000;
const CARD_TYPES = ["confirm", "leads", "audit", "link", "whatsapp", "pipeline", "funnel"] as const;

export type Card = { type: (typeof CARD_TYPES)[number]; [k: string]: unknown };
export interface Thread { id: string; user: string; title: string; language: Language; createdAt: number; updatedAt: number }
export interface Message { id: string; threadId: string; role: "user" | "assistant"; body: string; cards: Card[]; at: number }
export type ActionStatus = "pending" | "running" | "done" | "failed" | "cancelled" | "expired";
export interface PendingAction {
  id: string; threadId: string; user: string; tool: string; args: Record<string, unknown>; summary: string; credits: number;
  status: ActionStatus; createdAt: number; expiresAt: number; ranAt?: number; result?: string;
  /** find_leads: how many businesses the search found. */
  count?: number;
}
interface Usage { user: string; day: string; messages: number }
interface Db { version: 1; threads: Thread[]; messages: Message[]; actions: PendingAction[]; usage: Usage[] }

const id = (p: string) => `${p}_${randomBytes(5).toString("hex")}`;
const text = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").trim().slice(0, max) : "");

export function cleanCards(raw: unknown): Card[] {
  if (!Array.isArray(raw)) return [];
  const out: Card[] = [];
  for (const c of raw.slice(0, 6)) {
    if (!c || typeof c !== "object" || !(CARD_TYPES as readonly string[]).includes((c as Card).type)) continue;
    try {
      const json = JSON.stringify(c);
      if (json.length <= MAX_CARD_BYTES) out.push(JSON.parse(json) as Card);
    } catch { /* not plain data: left out */ }
  }
  return out;
}

function load(): Db {
  const r = (io.read() ?? {}) as Partial<Db>;
  const threads = (Array.isArray(r.threads) ? r.threads : []).filter((t): t is Thread => !!t && THREAD_ID.test(String(t.id)) && typeof t.user === "string")
    .map((t) => ({ ...t, title: text(t.title, 80) || "New chat", language: isLanguage(t.language) ? t.language : "en" as Language, createdAt: Number(t.createdAt) || 0, updatedAt: Number(t.updatedAt) || 0 }));
  const ids = new Set(threads.map((t) => t.id));
  const messages = (Array.isArray(r.messages) ? r.messages : []).filter((m): m is Message => !!m && ids.has(String(m.threadId)) && (m.role === "user" || m.role === "assistant") && typeof m.body === "string")
    .map((m) => ({ ...m, body: m.body.slice(0, MAX_BODY), cards: cleanCards(m.cards), at: Number(m.at) || 0 }));
  const actions = (Array.isArray(r.actions) ? r.actions : []).filter((a): a is PendingAction => !!a && ACTION_ID.test(String(a.id)) && ids.has(String(a.threadId)));
  const usage = (Array.isArray(r.usage) ? r.usage : []).filter((u): u is Usage => !!u && typeof u.user === "string" && typeof u.day === "string" && Number.isFinite(u.messages));
  return { version: 1, threads, messages, actions, usage };
}

function save(db: Db, now: number): void {
  const cutoff = now - RETENTION_DAYS * 86_400_000;
  const threads = db.threads.filter((t) => t.updatedAt >= cutoff);
  const ids = new Set(threads.map((t) => t.id));
  const days = new Set([indiaDay(now), indiaDay(now - 86_400_000)]);
  let actions = db.actions.filter((a) => ids.has(a.threadId));
  if (actions.length > MAX_ACTIONS) actions = [...actions.filter((a) => a.status === "pending" || a.status === "running"), ...actions.filter((a) => a.status !== "pending" && a.status !== "running").sort((a, b) => b.createdAt - a.createdAt)].slice(0, MAX_ACTIONS);
  io.write({ version: 1, threads, messages: db.messages.filter((m) => ids.has(m.threadId)), actions, usage: db.usage.filter((u) => days.has(u.day)) });
}

// ─── chats ───────────────────────────────────────────────────────────────────────────

export function createThread(user: string, language: Language, firstMessage: string, now = Date.now()): Thread {
  const db = load();
  const t: Thread = { id: id("th"), user, title: text(firstMessage.replace(/\s+/g, " "), 40) || "New chat", language, createdAt: now, updatedAt: now };
  db.threads.push(t);
  const mine = db.threads.filter((x) => x.user === user).sort((a, b) => b.updatedAt - a.updatedAt);
  const drop = new Set(mine.slice(MAX_THREADS_PER_USER).map((x) => x.id));
  if (drop.size) { db.threads = db.threads.filter((x) => !drop.has(x.id)); db.messages = db.messages.filter((m) => !drop.has(m.threadId)); }
  save(db, now);
  return t;
}

export interface ThreadSummary { id: string; title: string; language: Language; updatedAt: number; messages: number }
export function listThreads(user: string): ThreadSummary[] {
  const db = load();
  const counts = new Map<string, number>();
  for (const m of db.messages) counts.set(m.threadId, (counts.get(m.threadId) ?? 0) + 1);
  return db.threads.filter((t) => t.user === user).sort((a, b) => b.updatedAt - a.updatedAt)
    .map((t) => ({ id: t.id, title: t.title, language: t.language, updatedAt: t.updatedAt, messages: counts.get(t.id) ?? 0 }));
}

/** A chat with its messages; each confirm card carries the action's current status so a reload shows what happened. */
export function getThread(threadId: string, user: string): { thread: Thread; messages: Message[] } | null {
  if (!THREAD_ID.test(threadId)) return null;
  const db = load();
  const thread = db.threads.find((t) => t.id === threadId && t.user === user);
  if (!thread) return null;
  const byId = new Map(db.actions.map((a) => [a.id, a]));
  const messages = db.messages.filter((m) => m.threadId === threadId).sort((a, b) => a.at - b.at).map((m) => ({
    ...m,
    cards: m.cards.map((c) => {
      if (c.type !== "confirm") return c;
      const a = byId.get(String(c.actionId));
      return a ? { ...c, status: a.status === "pending" && a.expiresAt < Date.now() ? "expired" : a.status, result: a.result ?? "" } : { ...c, status: "expired", result: "" };
    }),
  }));
  return { thread, messages };
}

export function renameThread(threadId: string, user: string, title: string, now = Date.now()): boolean {
  const db = load();
  const t = db.threads.find((x) => x.id === threadId && x.user === user);
  const name = text(title, 80);
  if (!t || !name) return false;
  t.title = name;
  save(db, now);
  return true;
}

export function deleteThread(threadId: string, user: string): boolean {
  const db = load();
  const t = db.threads.find((x) => x.id === threadId && x.user === user);
  if (!t) return false;
  db.threads = db.threads.filter((x) => x.id !== threadId);
  db.messages = db.messages.filter((m) => m.threadId !== threadId);
  db.actions = db.actions.filter((a) => a.threadId !== threadId);
  save(db, Date.now());
  return true;
}

/** Deletes every chat of one person (their request to clear their history). Returns how many chats went. */
export function clearUser(user: string): number {
  const db = load();
  const mine = new Set(db.threads.filter((t) => t.user === user).map((t) => t.id));
  db.threads = db.threads.filter((t) => !mine.has(t.id));
  db.messages = db.messages.filter((m) => !mine.has(m.threadId));
  db.actions = db.actions.filter((a) => !mine.has(a.threadId));
  save(db, Date.now());
  return mine.size;
}

export function addMessage(threadId: string, role: Message["role"], body: string, cards: Card[] = [], now = Date.now()): Message | null {
  const db = load();
  const t = db.threads.find((x) => x.id === threadId);
  if (!t) return null;
  const m: Message = { id: id("ms"), threadId, role, body: text(body, MAX_BODY), cards: cleanCards(cards), at: now };
  db.messages.push(m);
  const mine = db.messages.filter((x) => x.threadId === threadId);
  if (mine.length > MAX_MESSAGES_PER_THREAD) { const drop = new Set(mine.slice(0, mine.length - MAX_MESSAGES_PER_THREAD).map((x) => x.id)); db.messages = db.messages.filter((x) => !drop.has(x.id)); }
  t.updatedAt = now;
  save(db, now);
  return m;
}

/** The last few turns of a chat, oldest first, as plain text for the model. */
export function recentTurns(threadId: string, n = 12): { role: "user" | "assistant"; content: string }[] {
  return load().messages.filter((m) => m.threadId === threadId && m.body.trim()).sort((a, b) => a.at - b.at).slice(-n).map((m) => ({ role: m.role, content: m.body }));
}

// ─── actions waiting for a tap ────────────────────────────────────────────────────────

export function addAction(a: { threadId: string; user: string; tool: string; args: Record<string, unknown>; summary: string; credits: number }, now = Date.now()): PendingAction | null {
  const db = load();
  if (!db.threads.some((t) => t.id === a.threadId && t.user === a.user)) return null;
  const row: PendingAction = { id: id("ac"), ...a, summary: text(a.summary, 300), status: "pending", createdAt: now, expiresAt: now + ACTION_TTL_MS };
  db.actions.push(row);
  save(db, now);
  return row;
}

export function getAction(actionId: string, user: string): PendingAction | null {
  if (!ACTION_ID.test(actionId)) return null;
  return load().actions.find((a) => a.id === actionId && a.user === user) ?? null;
}

/** Changes an action's status in one step. `from` must match the current status, so two taps can never both win. */
export function moveAction(actionId: string, from: ActionStatus, to: ActionStatus, extra: { result?: string; ranAt?: number; count?: number } = {}): PendingAction | null {
  const db = load();
  const a = db.actions.find((x) => x.id === actionId);
  if (!a || a.status !== from) return null;
  a.status = to;
  if (extra.result !== undefined) a.result = text(extra.result, 600);
  if (extra.ranAt) a.ranAt = extra.ranAt;
  if (typeof extra.count === "number" && Number.isFinite(extra.count) && extra.count >= 0) a.count = Math.floor(extra.count);
  save(db, Date.now());
  return a;
}

export const actionsRanOn = (day: string): number => load().actions.filter((a) => a.status === "done" && a.ranAt && indiaDay(a.ranAt) === day).length;

// ─── this month, for the stats card ────────────────────────────────────────────────────

/** Minutes a reseller would have spent by hand: an estimate shown as such, not a measurement. */
export const MINUTES_SAVED = { search: 15, audit: 30, whatsapp: 5 } as const;
export interface MonthStats { searches: number; leads: number; audits: number; whatsapps: number; minutesSaved: number }

/** What one person did through the assistant this India month: confirmed searches, leads found, audits started and WhatsApp drafts made. */
export function monthStats(user: string, now = Date.now()): MonthStats {
  const month = indiaDay(now).slice(0, 7);
  const db = load();
  const mine = new Set(db.threads.filter((t) => t.user === user).map((t) => t.id));
  let searches = 0, leads = 0, audits = 0, whatsapps = 0;
  for (const a of db.actions) {
    if (!mine.has(a.threadId) || a.status !== "done" || !a.ranAt || indiaDay(a.ranAt).slice(0, 7) !== month) continue;
    if (a.tool === "find_leads") { searches++; leads += a.count ?? 0; } else if (a.tool === "run_audit") audits++;
  }
  for (const m of db.messages) {
    if (!mine.has(m.threadId) || m.role !== "assistant" || indiaDay(m.at).slice(0, 7) !== month) continue;
    whatsapps += m.cards.filter((c) => c.type === "whatsapp").length;
  }
  return { searches, leads, audits, whatsapps, minutesSaved: searches * MINUTES_SAVED.search + audits * MINUTES_SAVED.audit + whatsapps * MINUTES_SAVED.whatsapp };
}

// ─── the daily count ─────────────────────────────────────────────────────────────────

export function usedToday(user: string, now = Date.now()): number {
  const day = indiaDay(now);
  return load().usage.find((u) => u.user === user && u.day === day)?.messages ?? 0;
}

/** Give back one message (the turn failed before any answer). Never below zero. */
export function refundUsed(user: string, now = Date.now()): void {
  const db = load();
  const u = db.usage.find((x) => x.user === user && x.day === indiaDay(now));
  if (u && u.messages > 0) { u.messages -= 1; save(db, now); }
}

export function bumpUsed(user: string, now = Date.now()): number {
  const db = load();
  const day = indiaDay(now);
  let u = db.usage.find((x) => x.user === user && x.day === day);
  if (!u) { u = { user, day, messages: 0 }; db.usage.push(u); }
  u.messages += 1;
  save(db, now);
  return u.messages;
}
