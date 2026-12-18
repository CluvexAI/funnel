// Agent notification store (document "agent-notifications"; falls back to .data/agent-notifications.json). Server only.

import { docIO } from "@/lib/insforge/doc-store";
import { newId } from "../long-tasks/ids";
import {
  DEFAULT_AGENT_NOTIFY, DEFAULT_PREFS, KINDS, PRIORITIES, visibleTo,
  type AgentNotification, type AgentNotifyConfig, type Kind, type Priority, type UserPrefs,
} from "./types";

interface Doc { items: AgentNotification[]; agents: Record<string, AgentNotifyConfig>; prefs: Record<string, UserPrefs> }
const io = docIO("agent-notifications", "AGENT_NOTIFICATIONS_PATH", "agent-notifications.json");
export const MAX_KEPT = 1000;
export const MAX_PER_AGENT = 100;
/** The same kind of thing from the same agent inside this window is folded into one line instead of a new one. */
export const FOLD_MS = 10 * 60_000;

const load = (): Doc => {
  const raw = io.read() as Partial<Doc> | null;
  return { items: Array.isArray(raw?.items) ? raw!.items : [], agents: raw?.agents ?? {}, prefs: raw?.prefs ?? {} };
};
const save = (d: Doc) => io.write(d);
const clip = (v: unknown, n: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, n) : "");
const isPriority = (v: unknown): v is Priority => (PRIORITIES as readonly string[]).includes(v as string);
const hour = (v: unknown): number | null => (typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= 23 ? v : null);

export const getAgentNotify = (slug: string): AgentNotifyConfig => ({ ...DEFAULT_AGENT_NOTIFY, ...load().agents[slug] });
export const getPrefs = (adminId: string): UserPrefs => ({ ...DEFAULT_PREFS, ...load().prefs[adminId] });

export function saveAgentNotify(slug: string, input: { enabled?: unknown; minPriority?: unknown }): { ok: true; config: AgentNotifyConfig } | { ok: false; error: string; status: number } {
  const d = load();
  const next = { ...DEFAULT_AGENT_NOTIFY, ...d.agents[slug] };
  if (input.enabled !== undefined) next.enabled = input.enabled === true;
  if (input.minPriority !== undefined) {
    if (!isPriority(input.minPriority)) return { ok: false, error: "Pick low, normal, high or urgent.", status: 400 };
    next.minPriority = input.minPriority;
  }
  d.agents[slug] = next;
  save(d);
  return { ok: true, config: next };
}

export function savePrefs(adminId: string, input: { minPriority?: unknown; quiet?: unknown; muted?: unknown; popup?: unknown }, knownAgents: string[]): { ok: true; prefs: UserPrefs } | { ok: false; error: string } {
  const d = load();
  const next = { ...DEFAULT_PREFS, ...d.prefs[adminId] };
  if (input.minPriority !== undefined) {
    if (!isPriority(input.minPriority)) return { ok: false, error: "Pick low, normal, high or urgent." };
    next.minPriority = input.minPriority;
  }
  if (input.popup !== undefined) {
    if (input.popup !== "off" && !isPriority(input.popup)) return { ok: false, error: "Pop-ups can be off, low, normal, high or urgent." };
    next.popup = input.popup;
  }
  if (input.quiet !== undefined) {
    if (input.quiet === null) next.quiet = null;
    else {
      const q = input.quiet as { from?: unknown; to?: unknown };
      const f = hour(q?.from), t = hour(q?.to);
      if (f == null || t == null) return { ok: false, error: "Quiet hours are two whole hours from 0 to 23 (India time)." };
      next.quiet = { from: f, to: t };
    }
  }
  if (input.muted !== undefined) {
    if (!Array.isArray(input.muted)) return { ok: false, error: "Muted agents must be a list." };
    next.muted = [...new Set(input.muted.filter((s): s is string => typeof s === "string" && knownAgents.includes(s)))];
  }
  d.prefs[adminId] = next;
  save(d);
  return { ok: true, prefs: next };
}

/** Records a notification in the agent's inbox. Always kept; whether it reaches anyone is decided when it is read. Repeats are folded. Never throws. */
export function addNotification(agent: string, kind: Kind, input: { title: string; body?: string; link?: string; priority?: Priority }, now = Date.now()): AgentNotification | null {
  try {
    const d = load();
    const priority = input.priority && isPriority(input.priority) ? input.priority : KINDS[kind].priority;
    const title = clip(input.title, 120);
    if (!title) return null;
    const same = d.items.find((n) => n.agent === agent && n.kind === kind && n.title === title && now - n.at < FOLD_MS);
    if (same) { same.count += 1; same.at = now; same.readBy = []; save(d); return same; }
    const n: AgentNotification = { id: newId("ntf", now, (x) => d.items.some((i) => i.id === x)), agent, kind, priority, title, body: clip(input.body, 600), link: /^\/[\w\-./?=&%#]*$/.test(input.link ?? "") ? input.link! : "", at: now, readBy: [], count: 1 };
    d.items.unshift(n);
    // keep the newest per agent, then the newest overall
    const seen: Record<string, number> = {};
    d.items = d.items.filter((i) => (seen[i.agent] = (seen[i.agent] ?? 0) + 1) <= MAX_PER_AGENT).slice(0, MAX_KEPT);
    save(d);
    return n;
  } catch {
    return null; // an agent's work must never fail because a notification could not be saved
  }
}

/** How many times this agent has flagged something itself in the last hour (the system's own notifications do not count). */
export const flagsInLastHour = (agent: string, now: number): number => load().items.filter((n) => n.agent === agent && n.kind === "agent.flagged" && now - n.at < 3_600_000).reduce((s, n) => s + n.count, 0);

/** The agent's own inbox: everything it sent, whatever its priority. */
export const inboxOf = (agent: string, limit = 30): AgentNotification[] => load().items.filter((n) => n.agent === agent).slice(0, limit);

export interface Delivered extends AgentNotification { read: boolean }
/** What one admin should see now: the settings of the agent and of the admin applied to every notification. */
export function deliveredTo(adminId: string, now = Date.now(), limit = 100): Delivered[] {
  const d = load();
  const prefs = { ...DEFAULT_PREFS, ...d.prefs[adminId] };
  return d.items
    .filter((n) => visibleTo(n, { ...DEFAULT_AGENT_NOTIFY, ...d.agents[n.agent] }, prefs, now))
    .slice(0, limit)
    .map((n) => ({ ...n, read: n.readBy.includes(adminId) }));
}
export const unreadFor = (adminId: string, now = Date.now()): number => deliveredTo(adminId, now, MAX_KEPT).filter((n) => !n.read).length;

export function markRead(adminId: string, ids: string[] | "all", now = Date.now()): number {
  const d = load();
  const visible = new Set(deliveredTo(adminId, now, MAX_KEPT).map((n) => n.id));
  let changed = 0;
  for (const n of d.items) {
    if (!visible.has(n.id) || n.readBy.includes(adminId)) continue;
    if (ids === "all" || ids.includes(n.id)) { n.readBy.push(adminId); changed++; }
  }
  if (changed) save(d);
  return changed;
}
