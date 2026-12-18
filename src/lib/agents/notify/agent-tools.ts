// flag_attention: how an agent with a model says "this needs a person". Built in (no connector). The agent picks low, normal or high; only the platform itself
// sends urgent. Each agent may flag a few times an hour, so a confused agent cannot flood the admins. The notification settings then decide who is interrupted.

import { addNotification, flagsInLastHour } from "./store";
import type { Priority } from "./types";

export const MAX_FLAGS_PER_HOUR = 6;
const str = (v: unknown, max: number): string => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");

export function runAttentionTool(slug: string, args: Record<string, unknown>, now: number = Date.now()): { ok: boolean; text: string } {
  const title = str(args.title, 100);
  const why = str(args.why, 500);
  if (!title || !why) return { ok: false, text: "Say what needs attention (title) and why (why)." };
  const priority: Priority = args.priority === "high" ? "high" : args.priority === "low" ? "low" : "normal";
  if (flagsInLastHour(slug, now) >= MAX_FLAGS_PER_HOUR) return { ok: false, text: `You have already flagged ${MAX_FLAGS_PER_HOUR} things in the last hour. Keep going and put the rest in your answer.` };
  const n = addNotification(slug, "agent.flagged", { title, body: why, priority }, now);
  return n ? { ok: true, text: `The admins have been told (${priority}). Whether it interrupts them depends on their notification settings. Carry on with what you can do without them.` } : { ok: false, text: "Could not record that." };
}
