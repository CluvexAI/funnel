// Notifications from the admin to resellers. One InsForge document (`app_documents`, key "notifications"). An admin
// sends a notification to every reseller or to chosen ones; each reseller sees only theirs and keeps their own
// read state. Pure data functions: the routes decide who may call them.

import { randomBytes } from "node:crypto";
import { docIO } from "@/lib/insforge/doc-store";

export const LEVELS = ["info", "success", "warning", "urgent"] as const;
export type NotificationLevel = (typeof LEVELS)[number];

export interface AdminNotification {
  id: string;
  title: string;
  body: string;
  level: NotificationLevel;
  /** "all" resellers, or the reseller ids it was sent to. */
  audience: "all" | string[];
  /** Optional in-app path ("/reselling") or https link the notification opens. */
  link: string;
  createdAt: number;
  createdBy: string;
  /** Reseller ids that have read it. */
  readBy: string[];
}
interface Db { version: 1; items: AdminNotification[] }

export const MAX_ITEMS = 500;
export const MAX_AUDIENCE = 1000;
const io = docIO("notifications", "NOTIFICATIONS_STORE_PATH", "notifications-store.json");

const load = (): Db => {
  const raw = io.read() as Partial<Db> | null;
  return { version: 1, items: Array.isArray(raw?.items) ? raw!.items : [] };
};
const save = (db: Db) => io.write(db);
const clip = (v: unknown, n: number) => (typeof v === "string" ? v.replace(/\r\n/g, "\n").trim().slice(0, n) : "");

/** Only an in-app path ("/reselling") or an https address may be a link; anything else is dropped. */
export function cleanLink(v: unknown): string {
  const s = clip(v, 300);
  if (/^\/(?!\/)[\w\-./?=&%#]*$/.test(s)) return s;
  if (/^https:\/\/[^\s]+$/i.test(s)) return s;
  return "";
}

export type SendResult = { ok: true; item: AdminNotification } | { ok: false; error: string };

export function sendNotification(input: { title: unknown; body: unknown; level?: unknown; audience?: unknown; link?: unknown }, createdBy: string, now = Date.now()): SendResult {
  const title = clip(input.title, 120);
  const body = clip(input.body, 2000);
  if (!title) return { ok: false, error: "Enter a title." };
  if (!body) return { ok: false, error: "Enter the message." };
  const level = (LEVELS as readonly string[]).includes(input.level as string) ? (input.level as NotificationLevel) : "info";
  let audience: AdminNotification["audience"] = "all";
  if (Array.isArray(input.audience)) {
    const ids = [...new Set(input.audience.filter((x): x is string => typeof x === "string" && x.length > 0 && x.length < 80))].slice(0, MAX_AUDIENCE);
    if (ids.length === 0) return { ok: false, error: "Pick at least one reseller, or send to everyone." };
    audience = ids;
  }
  const db = load();
  const item: AdminNotification = { id: `n_${randomBytes(6).toString("hex")}`, title, body, level, audience, link: cleanLink(input.link), createdAt: now, createdBy, readBy: [] };
  db.items.unshift(item);
  if (db.items.length > MAX_ITEMS) db.items.length = MAX_ITEMS;
  save(db);
  return { ok: true, item };
}

const reaches = (n: AdminNotification, resellerId: string) => n.audience === "all" || n.audience.includes(resellerId);

export interface ResellerNotification { id: string; title: string; body: string; level: NotificationLevel; link: string; createdAt: number; read: boolean }

/** What one reseller sees, newest first. */
export function listForReseller(resellerId: string): ResellerNotification[] {
  return load().items
    .filter((n) => reaches(n, resellerId))
    .map((n) => ({ id: n.id, title: n.title, body: n.body, level: n.level, link: n.link, createdAt: n.createdAt, read: n.readBy.includes(resellerId) }));
}

export const unreadCount = (resellerId: string): number => listForReseller(resellerId).filter((n) => !n.read).length;

/** Marks the given notifications (or all of them) read for one reseller. Returns how many changed. */
export function markRead(resellerId: string, ids: string[] | "all"): number {
  const db = load();
  let changed = 0;
  for (const n of db.items) {
    if (!reaches(n, resellerId) || n.readBy.includes(resellerId)) continue;
    if (ids !== "all" && !ids.includes(n.id)) continue;
    n.readBy.push(resellerId);
    changed += 1;
  }
  if (changed) save(db);
  return changed;
}

export interface SentRow extends Omit<AdminNotification, "readBy"> { readCount: number }

export const listSent = (): SentRow[] => load().items.map(({ readBy, ...n }) => ({ ...n, readCount: readBy.length }));

export function removeNotification(id: string): boolean {
  const db = load();
  const next = db.items.filter((n) => n.id !== id);
  if (next.length === db.items.length) return false;
  save({ version: 1, items: next });
  return true;
}
