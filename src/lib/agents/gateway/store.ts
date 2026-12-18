// Conversation store (document "agent-conversations"; falls back to .data/agent-conversations.json). One thread per agent per admin. Server only.

import { docIO } from "@/lib/insforge/doc-store";
import { newId } from "../long-tasks/ids";
import { MAX_THREAD_MESSAGES, type Channel, type GatewayMessage, type Thread } from "./types";

/** A job that came from a conversation, whose thread it belongs to, and the approval its result was put up as (once). */
export interface ConversationJob { agent: string; adminId: string; reviewId: string }
interface Doc { threads: Record<string, Thread>; /** When the background worker last read each thread. */ workedAt: Record<string, number>; jobs: Record<string, ConversationJob> }
const io = docIO("agent-conversations", "AGENT_CONVERSATIONS_PATH", "agent-conversations.json");
const load = (): Doc => { const raw = io.read() as Partial<Doc> | null; return { threads: raw?.threads ?? {}, workedAt: raw?.workedAt ?? {}, jobs: raw?.jobs ?? {} }; };
const key = (agent: string, adminId: string) => `${agent}::${adminId}`;

export const getThread = (agent: string, adminId: string): Thread => load().threads[key(agent, adminId)] ?? { agent, adminId, messages: [], updatedAt: 0 };

export function addMessage(agent: string, adminId: string, m: Omit<GatewayMessage, "id" | "channel" | "about" | "jobId" | "costUsd" | "by"> & Partial<Pick<GatewayMessage, "channel" | "about" | "jobId" | "costUsd" | "by">>): GatewayMessage {
  const d = load();
  const k = key(agent, adminId);
  const t = d.threads[k] ?? { agent, adminId, messages: [], updatedAt: 0 };
  const msg: GatewayMessage = { channel: "app" as Channel, about: "", jobId: "", costUsd: 0, by: "", ...m, id: newId("msg", m.at, (x) => t.messages.some((i) => i.id === x)) };
  t.messages.push(msg);
  if (t.messages.length > MAX_THREAD_MESSAGES) t.messages = t.messages.slice(-MAX_THREAD_MESSAGES);
  t.updatedAt = m.at;
  d.threads[k] = t;
  io.write(d);
  return msg;
}

/** How many messages this admin sent this agent since `since`: the rate limit looks at it. */
export const sentSince = (agent: string, adminId: string, since: number): number => getThread(agent, adminId).messages.filter((m) => m.from === "admin" && m.at >= since).length;

/** One line per agent the admin has talked to, newest first. */
export const threadsOf = (adminId: string): { agent: string; last: string; at: number; count: number }[] =>
  Object.values(load().threads).filter((t) => t.adminId === adminId && t.messages.length).map((t) => ({ agent: t.agent, last: t.messages[t.messages.length - 1].text.slice(0, 120), at: t.updatedAt, count: t.messages.length })).sort((a, b) => b.at - a.at);

export function clearThread(agent: string, adminId: string): void {
  const d = load();
  delete d.threads[key(agent, adminId)];
  delete d.workedAt[key(agent, adminId)];
  io.write(d);
}

// ---- what the background worker reads and writes ----

/** The admin's messages the worker has not read yet (a "/task" message is already handled by the gateway itself). */
export function unreadByWorker(agent: string, adminId: string): GatewayMessage[] {
  const d = load();
  const since = d.workedAt[key(agent, adminId)] ?? 0;
  return (d.threads[key(agent, adminId)]?.messages ?? []).filter((m) => m.from === "admin" && m.at > since && !/^\/task\s/i.test(m.text));
}
export function markWorked(agent: string, adminId: string, at: number): void {
  const d = load();
  d.workedAt[key(agent, adminId)] = at;
  io.write(d);
}
/** Every thread that has an admin message the worker has not read. */
export function threadsToWork(): { agent: string; adminId: string }[] {
  const d = load();
  return Object.values(d.threads).filter((t) => t.messages.some((m) => m.from === "admin" && m.at > (d.workedAt[key(t.agent, t.adminId)] ?? 0) && !/^\/task\s/i.test(m.text))).map((t) => ({ agent: t.agent, adminId: t.adminId }));
}

export function rememberJob(jobId: string, agent: string, adminId: string): void {
  const d = load();
  d.jobs[jobId] = { agent, adminId, reviewId: "" };
  const ids = Object.keys(d.jobs);
  if (ids.length > 2000) for (const k of ids.slice(0, ids.length - 2000)) delete d.jobs[k];
  io.write(d);
}
export const conversationJobs = (): Record<string, ConversationJob> => load().jobs;
export function setReview(jobId: string, reviewId: string): void {
  const d = load();
  if (d.jobs[jobId]) { d.jobs[jobId].reviewId = reviewId; io.write(d); }
}
