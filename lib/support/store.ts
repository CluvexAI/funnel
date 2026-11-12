// Technical Support chat between resellers and the admin technical team. One conversation ("thread") per reseller,
// stored as a single InsForge document (`app_documents`, key "support-chat"). Pure data functions: the routes decide who
// may call them (a reseller only ever touches their own thread; admins see all).

import { randomBytes } from "node:crypto";
import { docIO } from "@/lib/insforge/doc-store";

export type SupportSide = "reseller" | "admin";
export type ThreadStatus = "open" | "resolved";

export interface SupportMessage { id: string; from: SupportSide; author: string; text: string; at: number }
export interface SupportThread {
  resellerId: string;
  name: string;
  email: string;
  status: ThreadStatus;
  messages: SupportMessage[];
  /** Messages the admin team has not opened yet / the reseller has not opened yet. */
  adminUnread: number;
  resellerUnread: number;
  createdAt: number;
  updatedAt: number;
}
interface Db { version: 1; threads: SupportThread[] }

export const MAX_TEXT = 2000;
export const MAX_MESSAGES = 500;
export const MAX_THREADS = 5000;

const io = docIO("support-chat", "SUPPORT_STORE_PATH", "support-store.json");

function load(): Db {
  const raw = io.read() as Partial<Db> | null;
  return { version: 1, threads: Array.isArray(raw?.threads) ? raw!.threads : [] };
}
const save = (db: Db) => io.write(db);

export const cleanText = (v: unknown): string => (typeof v === "string" ? v.replace(/\r\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim().slice(0, MAX_TEXT) : "");
const newId = () => `m_${randomBytes(6).toString("hex")}`;

function append(t: SupportThread, from: SupportSide, author: string, text: string, now: number): SupportMessage {
  const m: SupportMessage = { id: newId(), from, author, text, at: now };
  t.messages.push(m);
  if (t.messages.length > MAX_MESSAGES) t.messages.splice(0, t.messages.length - MAX_MESSAGES);
  t.updatedAt = now;
  return m;
}

export function getThread(resellerId: string): SupportThread | null {
  return load().threads.find((t) => t.resellerId === resellerId) ?? null;
}

export type PostResult = { ok: true; message: SupportMessage; thread: SupportThread } | { ok: false; error: string; code: "empty" | "full" | "missing" };

/** A reseller writes to the technical team. Creates their thread on first use and reopens a resolved one. */
export function postFromReseller(who: { resellerId: string; name: string; email: string }, rawText: unknown, now = Date.now()): PostResult {
  const text = cleanText(rawText);
  if (!text) return { ok: false, error: "Type a message first.", code: "empty" };
  const db = load();
  let t = db.threads.find((x) => x.resellerId === who.resellerId);
  if (!t) {
    if (db.threads.length >= MAX_THREADS) return { ok: false, error: "Support is busy right now. Please try again later.", code: "full" };
    t = { resellerId: who.resellerId, name: who.name, email: who.email, status: "open", messages: [], adminUnread: 0, resellerUnread: 0, createdAt: now, updatedAt: now };
    db.threads.push(t);
  }
  t.name = who.name || t.name;
  t.email = who.email || t.email;
  t.status = "open";
  const message = append(t, "reseller", t.name || "Reseller", text, now);
  t.adminUnread += 1;
  save(db);
  return { ok: true, message, thread: t };
}

/** The technical team answers a reseller. */
export function postFromAdmin(resellerId: string, author: string, rawText: unknown, now = Date.now()): PostResult {
  const text = cleanText(rawText);
  if (!text) return { ok: false, error: "Type a reply first.", code: "empty" };
  const db = load();
  const t = db.threads.find((x) => x.resellerId === resellerId);
  if (!t) return { ok: false, error: "That conversation doesn't exist.", code: "missing" };
  const message = append(t, "admin", author || "Cluvex Support", text, now);
  t.resellerUnread += 1;
  t.adminUnread = 0;
  save(db);
  return { ok: true, message, thread: t };
}

/** Marks everything the given side was waiting to read as read. Writes only when something changed. */
export function markRead(resellerId: string, side: SupportSide): void {
  const db = load();
  const t = db.threads.find((x) => x.resellerId === resellerId);
  if (!t) return;
  const key = side === "admin" ? "adminUnread" : "resellerUnread";
  if (t[key] === 0) return;
  t[key] = 0;
  save(db);
}

export function setStatus(resellerId: string, status: ThreadStatus): boolean {
  const db = load();
  const t = db.threads.find((x) => x.resellerId === resellerId);
  if (!t) return false;
  t.status = status;
  save(db);
  return true;
}

export interface ThreadSummary { resellerId: string; name: string; email: string; status: ThreadStatus; adminUnread: number; updatedAt: number; last: { from: SupportSide; text: string; at: number } | null; count: number }

/** Inbox order: conversations waiting for the team first, then newest activity. */
export function listThreads(): ThreadSummary[] {
  return load().threads
    .map((t) => {
      const l = t.messages[t.messages.length - 1];
      return { resellerId: t.resellerId, name: t.name, email: t.email, status: t.status, adminUnread: t.adminUnread, updatedAt: t.updatedAt, last: l ? { from: l.from, text: l.text.slice(0, 140), at: l.at } : null, count: t.messages.length };
    })
    .sort((a, b) => Number(b.adminUnread > 0) - Number(a.adminUnread > 0) || b.updatedAt - a.updatedAt);
}

export const unreadForAdmin = (): number => load().threads.reduce((n, t) => n + (t.adminUnread > 0 ? 1 : 0), 0);
