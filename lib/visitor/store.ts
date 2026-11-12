// Anonymous per-browser state in InsForge (`public.visitor_state`, one row per visitor + key). A visitor is a
// random id in an HttpOnly cookie; no account, no name. Without InsForge (tests, local dev with no keys) it falls
// back to memory, which is fine because everything stored here is a convenience, never the source of truth.

import { createHash, randomBytes } from "node:crypto";
import { createAdminClient } from "@insforge/sdk";

const TABLE = "visitor_state";
export const VISITOR_COOKIE = "cx_vid";
export const MAX_KEYS_PER_VISITOR = 200;
export const MAX_VALUE_LENGTH = 4000;
export const MAX_AGE_DAYS = 365;

/** Which keys a visitor may read/write. Anything else is rejected, so the table can't be used as free storage. */
const KEY_RE = /^(course-token|student|fav|webinar-session|exit|banner):[A-Za-z0-9:_./-]{1,100}$/;
export const isVisitorKey = (key: unknown): key is string => typeof key === "string" && key.length <= 120 && KEY_RE.test(key);

const VID_RE = /^[A-Za-z0-9_-]{22}$/;
export const isVisitorId = (v: unknown): v is string => typeof v === "string" && VID_RE.test(v);
export const newVisitorId = (): string => randomBytes(16).toString("base64url");

/** Stable public identifier derived from the cookie value (safe to send to analytics; the cookie itself never leaves the cookie). */
export const publicVisitorId = (vid: string): string => createHash("sha256").update(`visitor|${vid}`).digest("hex").slice(0, 16);

const remote = (): boolean => !!(process.env.INSFORGE_URL && process.env.INSFORGE_API_KEY) && !process.env.VITEST && process.env.NODE_ENV !== "test";
const db = () => createAdminClient({ baseUrl: process.env.INSFORGE_URL!, apiKey: process.env.INSFORGE_API_KEY! }).database;

const mem = new Map<string, Map<string, { value: string; at: number }>>();

export async function getValues(vid: string, keys: string[]): Promise<Record<string, string>> {
  const wanted = keys.filter(isVisitorKey).slice(0, 50);
  if (wanted.length === 0) return {};
  if (!remote()) {
    const m = mem.get(vid);
    return Object.fromEntries(wanted.filter((k) => m?.has(k)).map((k) => [k, m!.get(k)!.value]));
  }
  const { data, error } = await db().from(TABLE).select("key,value").eq("vid", vid).in("key", wanted);
  if (error) throw new Error(String(error.message ?? error));
  return Object.fromEntries(((data ?? []) as { key: string; value: string }[]).map((r) => [r.key, r.value]));
}

export type SetResult = { ok: true } | { ok: false; error: string };

/** Save (or, with `null`, delete) one value. */
export async function setValue(vid: string, key: string, value: string | null, now = Date.now()): Promise<SetResult> {
  if (!isVisitorKey(key)) return { ok: false, error: "That key is not allowed." };
  if (value !== null && value.length > MAX_VALUE_LENGTH) return { ok: false, error: "That value is too large." };

  if (!remote()) {
    const m = mem.get(vid) ?? new Map();
    mem.set(vid, m);
    if (value === null) { m.delete(key); return { ok: true }; }
    if (!m.has(key) && m.size >= MAX_KEYS_PER_VISITOR) return { ok: false, error: "Too much saved for this browser." };
    m.set(key, { value, at: now });
    return { ok: true };
  }
  if (value === null) {
    const { error } = await db().from(TABLE).delete().eq("vid", vid).eq("key", key);
    return error ? { ok: false, error: String(error.message ?? error) } : { ok: true };
  }
  // Cap rows per visitor (only when adding a new key, so updates always work).
  const existing = await db().from(TABLE).select("key").eq("vid", vid).limit(MAX_KEYS_PER_VISITOR + 1);
  const rows = (existing.data ?? []) as { key: string }[];
  if (!rows.some((r) => r.key === key) && rows.length >= MAX_KEYS_PER_VISITOR) return { ok: false, error: "Too much saved for this browser." };
  const { error } = await db().from(TABLE).upsert([{ vid, key, value, updated_at: new Date(now).toISOString() }], { onConflict: "vid,key" });
  return error ? { ok: false, error: String(error.message ?? error) } : { ok: true };
}

/** Delete state nobody has touched for a year. Called by the platform cron. */
export async function cleanupVisitorState(now = Date.now()): Promise<number> {
  const cutoff = now - MAX_AGE_DAYS * 86_400_000;
  if (!remote()) {
    let n = 0;
    for (const m of mem.values()) for (const [k, v] of m) if (v.at < cutoff) { m.delete(k); n++; }
    return n;
  }
  const { data, error } = await db().from(TABLE).delete().lt("updated_at", new Date(cutoff).toISOString()).select("vid");
  if (error) throw new Error(String(error.message ?? error));
  return (data ?? []).length;
}
