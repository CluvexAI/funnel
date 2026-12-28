// Cluvex AI Assistant: what the ADMIN controls. One platform document with
//   limits    a plan's message limits (trial / active) and per-reseller overrides (resolved: override, then plan, then default),
//   access    which Apps, Tool Library entries and assistant tools the assistant may use or open,
//   usage     counts per India day per reseller (messages, tool runs, refusals, errors, tokens, estimated cost; never chat text).
// Server only. Nothing here sees what a reseller wrote.

import { docIO } from "@/lib/insforge/doc-store";
import { dailyLimit, indiaDay } from "./limits";

export type Plan = "trial" | "active";
export const PLANS: readonly Plan[] = ["trial", "active"];
export interface LimitSet { daily: number; monthly: number; enabled: boolean } // monthly 0 = no monthly cap
export interface Override { daily?: number; monthly?: number; paused?: boolean; expiresAt: number | null; reason: string; setBy: string; setAt: number }
export interface Counts { chat: number; tool: number; refused: number; errors: number; tokensIn: number; tokensOut: number; costUsd: number }
export type AccessKind = "apps" | "library" | "tools";

interface Db {
  version: 1;
  enabled: boolean;
  plans: Partial<Record<Plan, LimitSet>>;
  overrides: Record<string, Override>;
  apps: Record<string, boolean>;
  library: Record<string, boolean>;
  tools: Record<string, boolean>;
  usage: Record<string, Record<string, Counts>>;
}

const io = docIO("assistant-admin", "ASSISTANT_ADMIN_PATH", "assistant-admin-store.json");
export const KEEP_DAYS = 62;
export const COMPANY = "company";
const EMPTY = (): Counts => ({ chat: 0, tool: 0, refused: 0, errors: 0, tokensIn: 0, tokensOut: 0, costUsd: 0 });
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const flags = (v: unknown): Record<string, boolean> => Object.fromEntries(Object.entries(obj(v)).filter(([, x]) => typeof x === "boolean")) as Record<string, boolean>;

function load(): Db {
  const raw = obj(io.read());
  return {
    version: 1,
    enabled: raw.enabled !== false,
    plans: obj(raw.plans) as Db["plans"],
    overrides: obj(raw.overrides) as Db["overrides"],
    apps: flags(raw.apps), library: flags(raw.library), tools: flags(raw.tools),
    usage: obj(raw.usage) as Db["usage"],
  };
}
function save(db: Db, now = Date.now()): void {
  const cutoff = indiaDay(now - KEEP_DAYS * 86_400_000);
  for (const day of Object.keys(db.usage)) if (day < cutoff) delete db.usage[day];
  io.write(db);
}

const wsKey = (ws: string | null): string => ws || COMPANY;
const wholeIn = (v: unknown, min: number, max: number): number | null => (typeof v === "number" && Number.isInteger(v) && v >= min && v <= max ? v : null);

// ─── switches and limits ───────────────────────────────────────────────────────────────

export const assistantOn = (): boolean => load().enabled;
export function setAssistantOn(on: boolean): void { const db = load(); db.enabled = on; save(db); }

export const DAILY_MAX = 1000;
export const MONTHLY_MAX = 100_000;

export function planLimits(env: NodeJS.ProcessEnv = process.env): Record<Plan, LimitSet & { custom: boolean }> {
  const db = load(); const base = dailyLimit("x", env);
  const one = (p: Plan) => ({ ...(db.plans[p] ?? { daily: base, monthly: 0, enabled: true }), custom: !!db.plans[p] });
  return { trial: one("trial"), active: one("active") };
}

export function setPlanLimit(plan: Plan, input: { daily: unknown; monthly: unknown; enabled: unknown }): LimitSet | null {
  const daily = wholeIn(input.daily, 1, DAILY_MAX), monthly = wholeIn(input.monthly, 0, MONTHLY_MAX);
  if (daily === null || monthly === null || typeof input.enabled !== "boolean") return null;
  const db = load(); db.plans[plan] = { daily, monthly, enabled: input.enabled }; save(db);
  return db.plans[plan]!;
}

export const getOverride = (ws: string, now = Date.now()): Override | null => {
  const o = load().overrides[ws];
  return o && (o.expiresAt === null || o.expiresAt > now) ? o : null;
};
export function listOverrides(now = Date.now()): Record<string, Override> {
  return Object.fromEntries(Object.entries(load().overrides).filter(([, o]) => o.expiresAt === null || o.expiresAt > now));
}
export function setOverride(ws: string, input: { daily?: unknown; monthly?: unknown; paused?: unknown; expiresAt?: unknown; reason: string; setBy: string }, now = Date.now()): Override | string {
  const o: Override = { expiresAt: null, reason: input.reason.trim().slice(0, 300), setBy: input.setBy, setAt: now };
  if (input.daily !== undefined && input.daily !== null) { const d = wholeIn(input.daily, 1, DAILY_MAX); if (d === null) return `Daily messages must be a whole number from 1 to ${DAILY_MAX}.`; o.daily = d; }
  if (input.monthly !== undefined && input.monthly !== null) { const m = wholeIn(input.monthly, 0, MONTHLY_MAX); if (m === null) return `Monthly messages must be a whole number from 0 to ${MONTHLY_MAX}.`; o.monthly = m; }
  if (input.paused === true) o.paused = true;
  if (input.expiresAt !== undefined && input.expiresAt !== null) { if (typeof input.expiresAt !== "number" || input.expiresAt <= now) return "The end date must be in the future."; o.expiresAt = input.expiresAt; }
  if (o.daily === undefined && o.monthly === undefined && !o.paused) return "Set a daily or monthly limit, or pause this account.";
  const db = load(); db.overrides[ws] = o; save(db, now);
  return o;
}
export function clearOverride(ws: string): boolean { const db = load(); if (!db.overrides[ws]) return false; delete db.overrides[ws]; save(db); return true; }

export interface Resolved { daily: number; monthly: number; enabled: boolean; paused: boolean; source: "override" | "plan" | "default" }

/** One reseller's limits: their own override first, then their plan, then the default (ASSISTANT_DAILY_LIMIT). */
export function resolveLimits(ws: string | null, plan: Plan, now = Date.now(), env: NodeJS.ProcessEnv = process.env): Resolved {
  const db = load();
  const base = dailyLimit(ws, env);
  if (!ws) return { daily: base, monthly: 0, enabled: true, paused: false, source: "default" }; // the agency's own team is never capped by a plan
  const p = db.plans[plan];
  const o = getOverride(ws, now);
  const daily = o?.daily ?? p?.daily ?? base;
  const monthly = o?.monthly ?? p?.monthly ?? 0;
  return { daily, monthly, enabled: p?.enabled !== false, paused: o?.paused === true, source: o && (o.daily !== undefined || o.monthly !== undefined || o.paused) ? "override" : p ? "plan" : "default" };
}

// ─── access: Apps, Tool Library, assistant tools ───────────────────────────────────────

/** Apps are on unless the admin turns them off; Tool Library entries are OFF until the admin turns them on; assistant tools are on unless turned off. */
export const appOn = (key: string): boolean => load().apps[key] !== false;
export const libraryOn = (key: string): boolean => load().library[key] === true;
export const toolOn = (name: string): boolean => load().tools[name] !== false;
export function accessFlags(): { apps: Record<string, boolean>; library: Record<string, boolean>; tools: Record<string, boolean> } {
  const db = load(); return { apps: db.apps, library: db.library, tools: db.tools };
}
export function setAccess(kind: AccessKind, key: string, on: boolean): void {
  const db = load(); db[kind][key] = on; save(db);
}

// ─── usage ─────────────────────────────────────────────────────────────────────────────

export function record(ws: string | null, patch: Partial<Counts>, now = Date.now()): void {
  const db = load(); const day = indiaDay(now);
  const c = ((db.usage[day] ??= {})[wsKey(ws)] ??= EMPTY());
  for (const k of Object.keys(patch) as (keyof Counts)[]) c[k] = Math.round(((c[k] ?? 0) + (patch[k] ?? 0)) * 1e6) / 1e6;
  save(db, now);
}
/** A refund: take back the message counted at the start. */
export function unrecordChat(ws: string | null, now = Date.now()): void {
  const db = load(); const c = db.usage[indiaDay(now)]?.[wsKey(ws)]; if (c && c.chat > 0) { c.chat -= 1; save(db, now); }
}

const sum = (rows: Counts[]): Counts => rows.reduce((a, r) => { for (const k of Object.keys(a) as (keyof Counts)[]) a[k] += r[k] ?? 0; return a; }, EMPTY());
const month = (day: string): string => day.slice(0, 7);

/** Messages this reseller has used in this India month. */
export function monthChats(ws: string | null, now = Date.now()): number {
  const m = month(indiaDay(now)); const k = wsKey(ws); const db = load();
  return Object.entries(db.usage).filter(([d]) => month(d) === m).reduce((n, [, byWs]) => n + (byWs[k]?.chat ?? 0), 0);
}

export interface ResellerUsage extends Counts { ws: string; today: number; lastDay: string | null }
export function usageSummary(now = Date.now()) {
  const db = load(); const today = indiaDay(now); const m = month(today);
  const days = Object.keys(db.usage).sort();
  const perWs = new Map<string, ResellerUsage>();
  for (const d of days) {
    for (const [k, c] of Object.entries(db.usage[d])) {
      if (month(d) !== m) continue;
      const row = perWs.get(k) ?? { ...EMPTY(), ws: k, today: 0, lastDay: null };
      for (const f of Object.keys(EMPTY()) as (keyof Counts)[]) row[f] += c[f] ?? 0;
      row.lastDay = d;
      if (d === today) row.today = c.chat;
      perWs.set(k, row);
    }
  }
  const todayRows = Object.values(db.usage[today] ?? {});
  return {
    today: sum(todayRows),
    month: sum([...perWs.values()]),
    activeToday: Object.entries(db.usage[today] ?? {}).filter(([, c]) => c.chat > 0).length,
    resellers: [...perWs.values()].sort((a, b) => b.chat - a.chat),
  };
}
/** Daily totals for one reseller over the kept days, oldest first. */
export function dailySeries(ws: string, now = Date.now(), days = 30): { day: string; counts: Counts }[] {
  const db = load(); const k = wsKey(ws || null); const from = indiaDay(now - days * 86_400_000);
  return Object.keys(db.usage).filter((d) => d >= from && db.usage[d][k]).sort().map((day) => ({ day, counts: db.usage[day][k] }));
}
