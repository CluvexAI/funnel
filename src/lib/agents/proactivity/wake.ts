// A wake-up: the agent opens its eyes, sees what there is to see, and decides whether any of it is worth its attention.
//
//   1. Look.     The heartbeat reads the calendar; an event brings its own facts. Reading costs nothing: no model is called.
//   2. Nothing?  No items (or the same items it already decided about) = it goes back to sleep. Most heartbeats end here, which is what keeps a
//                30-minute heartbeat across every agent cheap.
//   3. Judge.    Only with something new in front of it does the agent call its model, once, with the owner's standing instructions, and answer
//                "worth acting on?" in one line of JSON. "Not worth it" is a normal answer and does nothing.
//   4. Act.      If it is worth it, the work goes into the agent's task queue as a job (idempotent: the same trigger never queues the same job twice);
//                a background worker does it step by step, saved and resumable like any other job.
// Every wake-up is logged with what it saw, what it decided and why. Server only.

import { notifyAdmins } from "../notify/emit";
import { decideByRules } from "./decide";
import { masterPaused, capStatus, getAgent } from "../store";
import { runtimeEnabled } from "../runtime";
import { agentCanCall } from "../keys";
import { agentModel, NeedsAdmin } from "../long-tasks/agent-model";
import type { ModelAnswer } from "../long-tasks/graph";
import { createTask } from "../long-tasks/store";
import { calendarSignals, signature } from "./signals";
import { canWakeModel, claimHeartbeat, getConfig, listWakes, proactiveAgents, recordWake, takeEvents, updateLastWake } from "./store";
import { EVENTS_PER_TICK, EVENT_CATALOG, type PendingEvent, type Signal, type Wake, type WakeTrigger } from "./types";

export interface WakeDeps {
  /** Replaces the agent's model call (tests). */
  triage?: (slug: string, user: string) => Promise<ModelAnswer>;
  now?: number;
  /** Replaces the calendar (tests). */
  signals?: (now: number) => Signal[];
}

/** The model's answer as a decision. Anything that is not clearly "act" is "do not act": a garbled answer must never start work. */
export function parseDecision(text: string): { ok: true; act: boolean; reason: string; goal: string } | { ok: false } {
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) return { ok: false };
  try {
    const o = JSON.parse(m[0]) as { act?: unknown; reason?: unknown; goal?: unknown };
    if (typeof o.act !== "boolean") return { ok: false };
    const reason = typeof o.reason === "string" ? o.reason.replace(/\s+/g, " ").trim().slice(0, 300) : "";
    const goal = typeof o.goal === "string" ? o.goal.trim().slice(0, 3000) : "";
    return { ok: true, act: o.act && goal.length > 0, reason: reason || (o.act ? "Worth acting on." : "Nothing needs doing."), goal };
  } catch { return { ok: false }; }
}

const fmt = (at: number | null): string => (at == null ? "" : ` (${new Date(at + 5.5 * 3_600_000).toISOString().slice(0, 16).replace("T", " ")} IST)`);

export function triagePrompt(standing: string, trigger: WakeTrigger, signals: Signal[], eventInstruction = ""): string {
  const why = trigger === "event" ? "Something happened in the application." : trigger === "manual" ? "You were woken by an admin to check." : "This is your regular check-in (heartbeat).";
  return [
    "You have woken up on your own. Decide whether anything in front of you is worth your attention right now.",
    `Standing instructions from the owner:\n${standing}`,
    eventInstruction ? `For this kind of event the owner said:\n${eventInstruction}` : "",
    why,
    `In front of you:\n${signals.map((s) => `- [${s.state}] ${s.title}${fmt(s.at)}`).join("\n")}`,
    "Follow the standing instructions. If nothing needs you, say so: doing nothing is a good answer. If something does, say what to do as a goal a worker can carry out step by step.",
    'Reply with only JSON: {"act": true or false, "reason": "one sentence", "goal": "what to do, only when act is true"}',
  ].filter(Boolean).join("\n\n");
}

/** Tells the admins about a wake-up that did something (or hit the spend cap). Quiet ones (nothing to look at, not worth it) tell nobody. */
function tellAdmins(slug: string, w: Omit<Wake, "id">): void {
  if (w.decision === "acted") notifyAdmins(slug, "wake.acted", w.trigger === "event" ? w.detail || "an event" : w.trigger, w.reason, undefined, undefined, w.at);
  else if (w.decision === "noted") notifyAdmins(slug, "wake.noted", w.detail || "an event", w.reason, undefined, undefined, w.at);
  else if (w.decision === "skipped" && /spend cap/.test(w.reason)) notifyAdmins(slug, "agent.stopped", "spend cap reached", w.reason, undefined, undefined, w.at);
}

function logWake(slug: string, w: Omit<Wake, "id">): Wake {
  tellAdmins(slug, w);
  // A heartbeat that finds nothing again is one line that moves forward, not one more line every half hour.
  const last = listWakes(slug)[0];
  if (w.decision === "nothing-to-look-at" && last && last.decision === "nothing-to-look-at" && last.trigger === w.trigger) {
    const n = Number(last.detail.match(/×(\d+)/)?.[1] ?? 1) + 1;
    return updateLastWake(slug, { at: w.at, detail: `×${n}` }) ?? recordWake(slug, w);
  }
  return recordWake(slug, w);
}

/** One wake-up of one agent. `events` are the application events that woke it (for trigger "event"). */
export async function wakeAgent(slug: string, trigger: WakeTrigger, events: PendingEvent[] = [], deps: WakeDeps = {}): Promise<Wake | null> {
  const now = deps.now ?? Date.now();
  const agent = getAgent(slug);
  const base = { at: now, trigger, detail: "", signals: 0, jobId: "", costUsd: 0, usedModel: false, sig: "" };
  const done = (decision: Wake["decision"], reason: string, extra: Partial<Wake> = {}): Wake => logWake(slug, { ...base, decision, reason, ...extra });
  if (!agent) return done("skipped", "No such agent.");
  const cfg0 = getConfig(slug);
  if (agent.cls === "C") {
    // A rules agent has no model: an event still wakes it, it is told what happened and that is written to its log. Nothing is judged and no job is queued.
    if (trigger !== "event" || !events.length) return done("skipped", "This agent has no model, so it cannot judge what is worth its attention.");
    // The decision engine for a rules agent: its standing conditions, checked against what the event carries. No model.
    const ev = events[0];
    const verdict = decideByRules(cfg0.events.find((x) => x.type === ev.type)?.conditions ?? [], ev.data);
    const what = events.map((e) => `${EVENT_CATALOG[e.type].label}${Object.keys(e.data).length ? ` (${Object.entries(e.data).map(([k, v]) => `${k} ${v}`).join(", ")})` : ""}`).join("; ");
    const detail = events.map((e) => e.type).join(", ");
    if (!verdict.act) return done("not-worth-it", `${verdict.reason} (${what})`, { signals: events.length, detail });
    return done("noted", `${verdict.reason} Told that this happened: ${what}. It follows its rules; there is no model to start a job.`, { signals: events.length, detail });
  }
  const real = !deps.triage;
  if (real && (!runtimeEnabled() || masterPaused() || agent.status === "paused")) return null; // paused: sleeps without a line in the log
  const cfg = getConfig(slug);

  // 1 + 2: look, and go back to sleep when there is nothing
  const signals: Signal[] = trigger === "event"
    ? events.map((e) => ({ source: "event" as const, id: e.id, title: `${EVENT_CATALOG[e.type].label}${Object.keys(e.data).length ? `: ${Object.entries(e.data).map(([k, v]) => `${k} ${v}`).join(", ")}` : ""}`, at: e.at, state: "new" as const }))
    : (deps.signals ?? calendarSignals)(now);
  const sig = signature(signals);
  const detail = trigger === "event" ? events.map((e) => e.type).join(", ") : "calendar";
  if (!signals.length) return done("nothing-to-look-at", "Nothing is due or overdue in the calendar.", { detail: "×1" });
  const last = listWakes(slug).find((w) => w.trigger === trigger && w.usedModel);
  if (trigger !== "event" && last && last.sig === sig && now - last.at < 6 * 3_600_000) return done("nothing-to-look-at", "The same items as last time, which it already decided about.", { signals: signals.length, sig, detail: "×1" });

  // 3: judge, within the agent's limits
  if (capStatus(slug, now).stoppedBy) return done("skipped", "The agent's monthly spend cap has been reached.", { signals: signals.length, sig, detail });
  if (!canWakeModel(slug, now)) return done("skipped", "The agent has used its wake-ups with the model for today.", { signals: signals.length, sig, detail });
  if (real && !agentCanCall(slug)) return done("skipped", "No model key is set for this agent.", { signals: signals.length, sig, detail });
  const instruction = trigger === "event" ? cfg.events.find((e) => e.type === events[0]?.type)?.instruction ?? "" : "";
  const ask = deps.triage ?? ((s: string, user: string) => agentModel(s, "Wake-up", () => now, { noTools: true, outcome: "proactive check" })(user, { maxTokens: 400 }));
  let answer: ModelAnswer;
  try {
    answer = await ask(slug, triagePrompt(cfg.standing, trigger, signals, instruction));
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return done(e instanceof NeedsAdmin ? "skipped" : "failed", msg, { signals: signals.length, sig, detail });
  }
  const used = { signals: signals.length, sig, detail, costUsd: answer.costUsd, usedModel: true };
  const d = parseDecision(answer.text);
  if (!d.ok) return done("failed", "Could not read the agent's answer, so it did nothing.", used);
  if (!d.act) return done("not-worth-it", d.reason, used);

  // 4: act: a job in the agent's queue, once per trigger
  const ws = trigger === "event" ? events[0]?.workspace ?? null : null;
  const job = createTask(slug, { title: d.goal.split("\n")[0].slice(0, 100), goal: `${d.goal}\n\nStanding instructions you are working under:\n${cfg.standing}` }, `proactive:${trigger}`, now, {
    source: "proactive", priority: trigger === "event" ? 1 : 0, workspace: ws, idempotencyKey: `wake:${slug}:${trigger}:${sig}`,
  });
  if (!job.ok) return done("skipped", job.error, used);
  return done("acted", job.duplicate ? `${d.reason} (the job for this was already queued)` : d.reason, { ...used, jobId: job.task.id });
}

export interface ProactivityReport { agents: number; heartbeats: number; events: number; acted: number; skipped: number }

/** The tick: every agent whose heartbeat is due wakes; every agent with events in its inbox wakes for them. A time limit keeps one tick from running long. */
export async function runProactivityTick(now: number = Date.now(), deps: WakeDeps = {}, budgetMs = 45_000): Promise<ProactivityReport> {
  const r: ProactivityReport = { agents: 0, heartbeats: 0, events: 0, acted: 0, skipped: 0 };
  if (!deps.triage && (!runtimeEnabled() || masterPaused())) return r;
  const stop = Date.now() + budgetMs;
  const count = (w: Wake | null) => { if (w?.decision === "acted") r.acted++; else if (w) r.skipped++; };
  for (const slug of proactiveAgents()) {
    if (Date.now() > stop) break;
    r.agents++;
    if (claimHeartbeat(slug, now) === "due") { r.heartbeats++; count(await wakeAgent(slug, "heartbeat", [], { ...deps, now })); }
    for (const ev of takeEvents(slug, EVENTS_PER_TICK)) {
      if (Date.now() > stop) break;
      r.events++;
      count(await wakeAgent(slug, "event", [ev], { ...deps, now }));
    }
  }
  return r;
}

/** An admin pressing "Wake now": the same wake-up as a heartbeat, right away. */
export const wakeNow = (slug: string, deps: WakeDeps = {}): Promise<Wake | null> => wakeAgent(slug, "manual", [], deps);
