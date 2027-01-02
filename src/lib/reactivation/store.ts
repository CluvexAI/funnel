// Reactivation drafts: one document per reseller workspace (ambientDoc). Tests point REACTIVATION_STORE_PATH at a temp file.
// Everything the browser sends is cleaned here; a draft may be unfinished, but never oversized or oddly shaped.

import { randomUUID } from "node:crypto";
import { ambientDoc } from "@/lib/workspace-context";
import {
  LIMITS, OPERATORS, defaultDraft, fieldKind,
  type Audience, type Condition, type Draft, type Enrollment, type Goal, type GoalKind, type Inbound, type LogEntry, type MailboxState, type Reactivation, type Step, type Suppressed,
} from "./types";

export interface Db { version: 1; items: Reactivation[]; enrollments: Enrollment[]; suppressions: Suppressed[]; log: LogEntry[]; inbound: Inbound[]; mailboxes: Record<string, MailboxState> }

const io = ambientDoc("reactivation", "REACTIVATION_STORE_PATH", "reactivation-store.json");

export function read(): Db {
  const raw = io.read() as Partial<Db> | null;
  const arr = <T,>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);
  // A copy, so a change that is abandoned part way never leaks into the cached document.
  return structuredClone({ version: 1 as const, items: arr<Reactivation>(raw?.items), enrollments: arr<Enrollment>(raw?.enrollments), suppressions: arr<Suppressed>(raw?.suppressions), log: arr<LogEntry>(raw?.log), inbound: arr<Inbound>(raw?.inbound), mailboxes: raw?.mailboxes && typeof raw.mailboxes === "object" ? raw.mailboxes : {} });
}

/** Read, change and save in one go, with no await in between. Saves only when something changed. */
export function mutate<T>(fn: (db: Db) => T): T {
  const db = read();
  const before = JSON.stringify(db);
  const out = fn(db);
  if (JSON.stringify(db) !== before) io.write(db);
  return out;
}

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : {});
const list = (v: unknown, max: number): unknown[] => (Array.isArray(v) ? v.slice(0, max) : []);
const text = (v: unknown, max: number): string => (typeof v === "string" ? v.slice(0, max) : "");
const int = (v: unknown, min: number, max: number, or: number): number =>
  typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : or;

function cleanCondition(raw: unknown): Condition | null {
  const c = obj(raw);
  const kind = fieldKind(text(c.field, 40));
  if (!kind) return null;
  const op = OPERATORS[kind].find((o) => o.key === c.op) ?? OPERATORS[kind][0];
  return { field: c.field as Condition["field"], op: op.key, value: op.needsValue ? text(c.value, LIMITS.value) : "" };
}

const cleanAudience = (raw: unknown): Audience => ({
  any: list(obj(raw).any, LIMITS.groups)
    .map((g) => list(g, LIMITS.conditions).map(cleanCondition).filter((c): c is Condition => c !== null))
    .filter((g) => g.length > 0),
});

function cleanStep(raw: unknown, i: number): Step {
  const s = obj(raw);
  const channel = s.channel === "email" ? "email" : "sms";
  return {
    id: `s${i + 1}`, // positions are the identity while nothing has been sent
    channel,
    delayMin: i === 0 ? 0 : int(s.delayMin, 60, LIMITS.delayMin, 24 * 60),
    subject: channel === "email" ? text(s.subject, LIMITS.subject).replace(/[\r\n]+/g, " ") : "",
    body: text(s.body, channel === "email" ? LIMITS.emailBody : LIMITS.smsBody),
  };
}

function cleanGoal(raw: unknown, base: Goal): Goal {
  const g = obj(raw);
  const kind: GoalKind = g.kind === "collect" || g.kind === "interest" ? g.kind : "book";
  return {
    kind,
    calendarId: text(g.calendarId, 80),
    questions: Array.isArray(g.questions) ? list(g.questions, LIMITS.questions).map((q) => ({ text: text(obj(q).text, LIMITS.value), field: text(obj(q).field, 40) })) : base.questions,
    outcomes: Array.isArray(g.outcomes)
      ? list(g.outcomes, LIMITS.outcomes).map((o) => ({ label: text(obj(o).label, 40), tag: text(obj(o).tag, 40), description: text(obj(o).description, LIMITS.value) }))
      : base.outcomes,
  };
}

function validTimezone(tz: string): boolean {
  try { new Intl.DateTimeFormat("en", { timeZone: tz }); return true; } catch { return false; }
}

/** The draft as it will be stored. Missing parts fall back to `base`. */
export function cleanDraft(raw: unknown, base: Draft = defaultDraft()): Draft {
  const r = obj(raw);
  const w = obj(r.window);
  const a = obj(r.assistant);
  const tz = text(w.timezone, 60);
  const start = int(w.start, 0, 23 * 60 + 30, base.window.start);
  return {
    name: text(r.name, LIMITS.name).trim() || base.name,
    audience: r.audience === undefined ? base.audience : cleanAudience(r.audience),
    smsFrom: r.smsFrom === undefined ? base.smsFrom : text(r.smsFrom, 40),
    emailSenderId: r.emailSenderId === undefined ? base.emailSenderId : text(r.emailSenderId, 80),
    steps: Array.isArray(r.steps) ? list(r.steps, LIMITS.steps).map(cleanStep) : base.steps,
    window: r.window === undefined ? base.window : {
      on: w.on !== false,
      start,
      end: Math.max(start + 30, int(w.end, 30, 24 * 60, base.window.end)),
      days: Array.isArray(w.days) ? [...new Set(w.days.filter((d): d is number => Number.isInteger(d) && d >= 0 && d <= 6))].sort() : base.window.days,
      timezone: tz && validTimezone(tz) ? tz : base.window.timezone,
    },
    perHour: int(r.perHour, 1, LIMITS.perHour, base.perHour),
    goal: r.goal === undefined ? base.goal : cleanGoal(r.goal, base.goal),
    assistant: r.assistant === undefined ? base.assistant : {
      instructions: text(a.instructions, LIMITS.instructions),
      lookUp: a.lookUp !== false,
      knowledge: text(a.knowledge, LIMITS.knowledge),
    },
  };
}

export const listReactivations = (): Reactivation[] => read().items.slice().sort((a, b) => b.createdAt - a.createdAt);
export const getReactivation = (id: string): Reactivation | null => read().items.find((x) => x.id === id) ?? null;

export type Saved = { ok: true; item: Reactivation } | { ok: false; status: number; code: string; error: string };
const missing: Saved = { ok: false, status: 404, code: "missing", error: "Reactivation not found." };

export function createReactivation(raw: unknown, now = Date.now()): Saved {
  const db = read();
  if (db.items.length >= LIMITS.reactivations) return { ok: false, status: 409, code: "limit", error: `You can keep up to ${LIMITS.reactivations} reactivations. Delete one first.` };
  const item: Reactivation = { ...cleanDraft(raw), id: `re_${randomUUID()}`, status: "draft", createdAt: now, updatedAt: now };
  io.write({ ...db, items: [...db.items, item] } satisfies Db);
  return { ok: true, item };
}

export function updateReactivation(id: string, raw: unknown, now = Date.now()): Saved {
  const db = read();
  const old = db.items.find((x) => x.id === id);
  if (!old) return missing;
  if (old.status !== "draft" && old.status !== "paused") return { ok: false, status: 409, code: "state", error: "Pause this reactivation before you change it." };
  const item: Reactivation = { ...old, ...cleanDraft(raw, old), updatedAt: now };
  io.write({ ...db, items: db.items.map((x) => (x.id === id ? item : x)) } satisfies Db);
  return { ok: true, item };
}

export function deleteReactivation(id: string): { ok: true } | Extract<Saved, { ok: false }> {
  const db = read();
  const old = db.items.find((x) => x.id === id);
  if (!old) return missing as Extract<Saved, { ok: false }>;
  if (old.status === "running") return { ok: false, status: 409, code: "state", error: "Pause this reactivation before you delete it." };
  // People who opted out stay on the list; the rest of its history goes with it.
  io.write({ ...db, items: db.items.filter((x) => x.id !== id), enrollments: db.enrollments.filter((e) => e.reactivationId !== id) } satisfies Db);
  return { ok: true };
}
