// sendToAgent: the one door to an AI agent or AI employee. A person's message comes in, the agent answers, both are kept in the thread.
//  - An agent with a model answers as itself: its own prompt, memory and skills, its own key and spend cap, and its enabled tools (every tool call still goes through
//    its approval tiers). It sees the recent thread, and the notification being answered when the message is a reply to one.
//  - A rules agent has no model: it replies with what it is set to do and what it has been doing, and says plainly that it cannot hold a conversation.
//  - "/task <what to do>" queues a long task for an agent with a model, whether or not it may queue its own (the admin is the one asking).
// Server only.

import { recordAudit } from "@/lib/admin/audit";
import { getAgent, listApprovals } from "../store";
import { agentModel, NeedsAdmin } from "../long-tasks/agent-model";
import { createTask } from "../long-tasks/store";
import { getConfig, listWakes } from "../proactivity/store";
import { EVENT_CATALOG } from "../proactivity/types";
import { describe as describeCondition } from "../proactivity/decide";
import { inboxOf } from "../notify/store";
import { addMessage, getThread, rememberJob, sentSince } from "./store";
import { HISTORY_MESSAGES, MAX_MESSAGE_CHARS, RATE_LIMIT, type GatewayMessage } from "./types";
import type { ModelFn } from "../long-tasks/graph";

export interface SendInput { agent: string; adminId: string; adminEmail: string; text: unknown; about?: unknown; channel?: "app" }
export type SendResult = { ok: true; reply: GatewayMessage; sent: GatewayMessage } | { ok: false; error: string; status: number };
export interface GatewayDeps { now?: () => number; model?: ModelFn }

const fail = (error: string, status = 400): SendResult => ({ ok: false, error, status });

/** What a rules agent tells a person who writes to it: it has no model, so this is a status report, not a conversation. */
export function rulesReply(slug: string): string {
  const agent = getAgent(slug);
  const cfg = getConfig(slug);
  const lines = [`I run on fixed rules and have no model, so I can't hold a conversation or take instructions in words. Here is where I stand:`];
  const on = cfg.events.filter((e) => e.enabled);
  if (!cfg.enabled || !on.length) lines.push("- Events: none switched on, so nothing in the application wakes me.");
  else for (const e of on) lines.push(`- Wakes for "${EVENT_CATALOG[e.type].label}"${e.conditions?.length ? ` when ${e.conditions.map(describeCondition).join(" and ")}` : " every time"}.`);
  const last = listWakes(slug)[0];
  lines.push(last ? `- Last wake-up: ${last.decision}${last.reason ? ` (${last.reason.slice(0, 140)})` : ""}.` : "- I have not woken up on my own yet.");
  const waiting = listApprovals(slug, "pending").length;
  lines.push(`- Waiting for your approval: ${waiting}.`);
  if (agent?.status === "paused") lines.push("- I am paused.");
  lines.push("To change what I do, edit my rules on my Rules tab.");
  return lines.join("\n");
}

/** What the agent is given: the recent conversation, the notification being answered, then the new message. */
export function conversationPrompt(slug: string, adminEmail: string, history: GatewayMessage[], text: string, about?: { title: string; body: string }): string {
  const past = history.slice(-HISTORY_MESSAGES).map((m) => `${m.from === "admin" ? "Admin" : m.from === "agent" ? "You" : "Platform"}: ${m.text}`).join("\n");
  return [
    `An admin (${adminEmail}) is writing to you in the admin console. Answer them directly and briefly, as yourself. If they ask you to do something, say what you will do; actions that change data still need approval as usual. If you need a person to decide, say so.`,
    past ? `The conversation so far:\n${past}` : "",
    about ? `They are replying to a notification you sent: "${about.title}"${about.body ? ` — ${about.body}` : ""}` : "",
    `Their new message:\n${text}`,
  ].filter(Boolean).join("\n\n");
}

export async function sendToAgent(input: SendInput, deps: GatewayDeps = {}): Promise<SendResult> {
  const now = (deps.now ?? Date.now)();
  const agent = getAgent(input.agent);
  if (!agent) return fail("No such agent.", 404);
  const text = typeof input.text === "string" ? input.text.replace(/\r\n/g, "\n").trim() : "";
  if (!text) return fail("Write a message first.");
  if (text.length > MAX_MESSAGE_CHARS) return fail(`Messages can be up to ${MAX_MESSAGE_CHARS} characters.`);
  if (sentSince(input.agent, input.adminId, now - RATE_LIMIT.windowMs) >= RATE_LIMIT.messages) return fail(`That is ${RATE_LIMIT.messages} messages in ${RATE_LIMIT.windowMs / 60_000} minutes. Wait a little, then carry on.`, 429);
  const aboutId = typeof input.about === "string" ? input.about : "";
  const about = aboutId ? inboxOf(input.agent, 100).find((n) => n.id === aboutId) : undefined;

  const history = getThread(input.agent, input.adminId).messages;
  const sent = addMessage(input.agent, input.adminId, { from: "admin", text, at: now, by: input.adminEmail, about: about?.id ?? "" });
  recordAudit({ actorId: input.adminId, actorEmail: input.adminEmail, action: "agent.message", targetType: "agent", targetId: input.agent, reason: text.slice(0, 120) });
  const reply = (r: Parameters<typeof addMessage>[2]) => addMessage(input.agent, input.adminId, r);

  // "/task …": the admin asks for a long task. Only an agent with a model can work on one.
  const task = /^\/task\s+([\s\S]+)$/i.exec(text);
  if (task) {
    const made = createTask(input.agent, { title: task[1].split("\n")[0].slice(0, 100), goal: task[1] }, input.adminEmail, now, { source: "conversation", idempotencyKey: `msg:${sent.id}` });
    if (made.ok) rememberJob(made.task.id, input.agent, input.adminId);
    return { ok: true, sent, reply: reply(made.ok ? { from: "system", text: `Queued as job ${made.task.id}. A background worker will work on it step by step, then put the result up for your approval (Approvals).`, at: now, jobId: made.task.id } : { from: "system", text: made.error, at: now }) };
  }

  if (agent.cls === "C") return { ok: true, sent, reply: reply({ from: "agent", text: rulesReply(input.agent), at: now }) };

  const ask = deps.model ?? agentModel(input.agent, "Conversation", () => now, { outcome: "conversation" });
  try {
    const a = await ask(conversationPrompt(input.agent, input.adminEmail, history, text, about ? { title: about.title, body: about.body } : undefined), { maxTokens: 900 });
    return { ok: true, sent, reply: reply({ from: "agent", text: a.text, at: now, costUsd: a.costUsd }) };
  } catch (e) {
    const msg = e instanceof NeedsAdmin ? e.message : e instanceof Error ? e.message : "The agent could not answer.";
    return { ok: true, sent, reply: reply({ from: "system", text: `${agent.name} could not answer: ${msg}`, at: now }) };
  }
}
