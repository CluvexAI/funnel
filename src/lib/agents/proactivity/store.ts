// Proactivity settings, the inbox of application events waiting for an agent, and the log of its wake-ups. One InsForge document through docIO
// (falls back to .data/agent-proactivity.json). Synchronous, one process: a read-change-write is atomic, which is what makes "claim the heartbeat" safe.

import { docIO } from "@/lib/insforge/doc-store";
import { recordAudit } from "@/lib/admin/audit";
import type { Actor } from "@/lib/admin/workspaces";
import { getAgent } from "../store";
import { newId } from "../long-tasks/ids";
import {
  CONDITION_OPS, DEFAULT_CONFIG, DEFAULT_HEARTBEAT_MIN, EVENT_FIELDS, EVENT_TYPES, MAX_CONDITIONS, MAX_HEARTBEAT_MIN, MAX_INBOX, MAX_MODEL_WAKES_PER_DAY, MAX_STANDING_CHARS, MAX_WAKES_KEPT, MIN_HEARTBEAT_MIN,
  type Condition, type ConditionOp, type EventType, type PendingEvent, type ProactiveConfig, type Wake,
} from "./types";

interface Doc { config: Record<string, ProactiveConfig>; inbox: Record<string, PendingEvent[]>; wakes: Record<string, Wake[]> }
const io = docIO("agent-proactivity", "AGENT_PROACTIVITY_PATH", "agent-proactivity.json");
const load = (): Doc => { const d = io.read() as Partial<Doc> | null; return { config: d?.config ?? {}, inbox: d?.inbox ?? {}, wakes: d?.wakes ?? {} }; };
const save = (d: Doc): void => io.write(d);

const IST = 5.5 * 3_600_000;
export const istHour = (at: number): number => Math.floor(((at + IST) % 86_400_000) / 3_600_000);
export const istDay = (at: number): number => Math.floor((at + IST) / 86_400_000);
/** True when `at` falls inside the quiet hours (which may wrap past midnight, for example 22 to 7). */
export const inQuiet = (q: { from: number; to: number } | null, at: number): boolean => {
  if (!q || q.from === q.to) return false;
  const h = istHour(at);
  return q.from < q.to ? h >= q.from && h < q.to : h >= q.from || h < q.to;
};

/** The saved settings merged over the defaults, so a setting added later is always present. */
export function getConfig(slug: string): ProactiveConfig {
  const saved = load().config[slug];
  const base = DEFAULT_CONFIG();
  if (!saved) return base;
  return {
    ...base, ...saved,
    heartbeat: { ...base.heartbeat, ...saved.heartbeat },
    events: EVENT_TYPES.map((type) => ({ ...base.events.find((e) => e.type === type)!, ...(saved.events ?? []).find((e) => e.type === type) })),
  };
}

export type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string; status: number };
const fail = (error: string, status = 400): { ok: false; error: string; status: number } => ({ ok: false, error, status });
const clip = (v: unknown, n: number): string => (typeof v === "string" ? v.replace(/\r\n/g, "\n").trim().slice(0, n) : "");
const hour = (v: unknown): number | null => (typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= 23 ? v : null);

export interface ConfigInput { enabled?: unknown; standing?: unknown; heartbeat?: { enabled?: unknown; everyMin?: unknown; quiet?: unknown } | null; events?: { type?: unknown; enabled?: unknown; instruction?: unknown; cooldownMin?: unknown; conditions?: unknown }[] }

/** Saves an agent's proactivity settings. Only an agent with a model can wake up to judge things, and the heartbeat and events need standing instructions to judge by. */
export function saveConfig(slug: string, input: ConfigInput, actor: Actor, now: number = Date.now()): Result<{ config: ProactiveConfig }> {
  const agent = getAgent(slug);
  if (!agent) return fail("That agent doesn't exist.", 404);
  const cur = getConfig(slug);
  const next: ProactiveConfig = structuredClone(cur);
  if (input.enabled !== undefined) next.enabled = input.enabled === true;
  if (input.standing !== undefined) {
    const t = typeof input.standing === "string" ? input.standing.replace(/\r\n/g, "\n").trim() : "";
    if (t.length > MAX_STANDING_CHARS) return fail(`Keep the standing instructions under ${MAX_STANDING_CHARS} characters.`);
    next.standing = t;
  }
  const hb = input.heartbeat;
  if (hb) {
    if (hb.enabled !== undefined) next.heartbeat.enabled = hb.enabled === true;
    if (hb.everyMin !== undefined) {
      const n = Math.round(Number(hb.everyMin));
      if (!Number.isFinite(n) || n < MIN_HEARTBEAT_MIN || n > MAX_HEARTBEAT_MIN) return fail(`The heartbeat can wake the agent every ${MIN_HEARTBEAT_MIN} to ${MAX_HEARTBEAT_MIN} minutes.`);
      next.heartbeat.everyMin = n;
    }
    if (hb.quiet !== undefined) {
      if (hb.quiet === null) next.heartbeat.quiet = null;
      else {
        const q = hb.quiet as { from?: unknown; to?: unknown };
        const f = hour(q.from), t = hour(q.to);
        if (f == null || t == null) return fail("Quiet hours are two whole hours from 0 to 23 (India time).");
        next.heartbeat.quiet = { from: f, to: t };
      }
    }
  }
  for (const e of input.events ?? []) {
    const slot = next.events.find((x) => x.type === e.type);
    if (!slot) return fail("Unknown event.");
    if (e.enabled !== undefined) slot.enabled = e.enabled === true;
    if (e.instruction !== undefined) slot.instruction = clip(e.instruction, 1000);
    if (e.conditions !== undefined) {
      if (agent.cls !== "C") return fail("Conditions are for agents that run on rules. An agent with a model is told what to do in words.");
      const list = Array.isArray(e.conditions) ? e.conditions : null;
      if (!list || list.length > MAX_CONDITIONS) return fail(`An event can have up to ${MAX_CONDITIONS} conditions.`);
      const out: Condition[] = [];
      for (const raw of list) {
        const r = (raw ?? {}) as Record<string, unknown>;
        const field = typeof r.field === "string" ? r.field : "";
        const op = typeof r.op === "string" && r.op in CONDITION_OPS ? (r.op as ConditionOp) : null;
        const value = clip(r.value, 80);
        if (!EVENT_FIELDS[slot.type].includes(field)) return fail(`"${field}" is not something this event carries.`);
        if (!op) return fail("Unknown condition.");
        if (!value) return fail("Each condition needs a value to compare with.");
        if ((op === "at-least" || op === "at-most") && !Number.isFinite(Number(value))) return fail("\"is at least\" and \"is at most\" need a number.");
        out.push({ field, op, value });
      }
      slot.conditions = out;
    }
    if (e.cooldownMin !== undefined) {
      const n = Math.round(Number(e.cooldownMin));
      if (!Number.isFinite(n) || n < 1 || n > 1440) return fail("Wait between 1 and 1440 minutes before waking for the same event again.");
      slot.cooldownMin = n;
    }
  }
  const rulesAgent = agent.cls === "C";
  // An agent that runs on rules has no model to judge with: it cannot do a heartbeat, but an event can still wake it (it is told, and the wake-up is logged).
  if (rulesAgent && next.heartbeat.enabled) return fail("This agent runs on rules and has no model, so it cannot do a heartbeat check-in. Events and scheduled tasks can still wake it.");
  const wantsJudging = !rulesAgent && (next.heartbeat.enabled || next.events.some((e) => e.enabled));
  if (wantsJudging && !next.standing) return fail("Write the standing instructions first: the agent needs to know what to watch for and when to act.");
  // The next wake-up is a full interval from now when the heartbeat is turned on or its interval changes.
  if (next.heartbeat.enabled && (!cur.heartbeat.enabled || cur.heartbeat.everyMin !== next.heartbeat.everyMin || next.heartbeat.nextAt == null)) next.heartbeat.nextAt = now + next.heartbeat.everyMin * 60_000;
  if (!next.heartbeat.enabled) next.heartbeat.nextAt = null;
  next.updatedAt = now;
  const d = load();
  d.config[slug] = next;
  save(d);
  recordAudit({ actorId: actor.id, actorEmail: actor.email, action: "agent.proactivity", targetType: "agent", targetId: slug, reason: `Proactivity ${next.enabled ? "on" : "off"}; heartbeat ${next.heartbeat.enabled ? `every ${next.heartbeat.everyMin} min` : "off"}; events: ${next.events.filter((e) => e.enabled).map((e) => e.type).join(", ") || "none"}` });
  return { ok: true, config: next };
}

/** Slugs of agents whose proactivity is switched on. */
export const proactiveAgents = (): string[] => Object.entries(load().config).filter(([, c]) => c.enabled).map(([s]) => s);

/** Takes the heartbeat for this wake-up, once: "due" when it is time (and the next one is set), "quiet" when it is time but inside quiet hours (the next one is set, nobody wakes), null when it is not time. */
export function claimHeartbeat(slug: string, now: number): "due" | "quiet" | null {
  const d = load();
  const c = d.config[slug];
  if (!c?.enabled || !c.heartbeat?.enabled || c.heartbeat.nextAt == null || now < c.heartbeat.nextAt) return null;
  c.heartbeat.lastAt = now;
  c.heartbeat.nextAt = now + (c.heartbeat.everyMin || DEFAULT_HEARTBEAT_MIN) * 60_000;
  save(d);
  return inQuiet(c.heartbeat.quiet, now) ? "quiet" : "due";
}

// ---- events waiting for an agent ----
export function pushEvent(slug: string, e: Omit<PendingEvent, "id">, now: number): PendingEvent | null {
  const d = load();
  const c = d.config[slug];
  const trig = c?.events?.find((x) => x.type === e.type);
  if (!c?.enabled || !trig?.enabled) return null;
  if (trig.lastAt != null && now - trig.lastAt < trig.cooldownMin * 60_000) return null; // the same kind of event within its cooldown does not wake the agent again
  trig.lastAt = now;
  const ev: PendingEvent = { ...e, id: newId("evt", now) };
  const box = (d.inbox[slug] ??= []);
  box.push(ev);
  if (box.length > MAX_INBOX) box.splice(0, box.length - MAX_INBOX);
  save(d);
  return ev;
}
export const peekEvents = (slug: string): PendingEvent[] => [...(load().inbox[slug] ?? [])];
export function takeEvents(slug: string, n: number): PendingEvent[] {
  const d = load();
  const box = d.inbox[slug] ?? [];
  const out = box.splice(0, n);
  if (out.length) { d.inbox[slug] = box; save(d); }
  return out;
}

// ---- the wake-up log ----
export function recordWake(slug: string, w: Omit<Wake, "id">): Wake {
  const d = load();
  const wake: Wake = { ...w, id: newId("wke", w.at), detail: w.detail.slice(0, 200), reason: w.reason.slice(0, 400) };
  const list = (d.wakes[slug] ??= []);
  list.push(wake);
  if (list.length > MAX_WAKES_KEPT) list.splice(0, list.length - MAX_WAKES_KEPT);
  save(d);
  return wake;
}
/** Moves the newest log line forward instead of adding another (a run of identical "nothing to look at" wake-ups is one line). */
export function updateLastWake(slug: string, patch: Partial<Pick<Wake, "at" | "detail">>): Wake | null {
  const d = load();
  const w = d.wakes[slug]?.[d.wakes[slug].length - 1];
  if (!w) return null;
  Object.assign(w, patch);
  save(d);
  return { ...w };
}
export const listWakes = (slug: string): Wake[] => [...(load().wakes[slug] ?? [])].reverse();
export const modelWakesToday = (slug: string, now: number): number => (load().wakes[slug] ?? []).filter((w) => w.usedModel && istDay(w.at) === istDay(now)).length;
export const canWakeModel = (slug: string, now: number): boolean => modelWakesToday(slug, now) < MAX_MODEL_WAKES_PER_DAY;

export type { EventType };
