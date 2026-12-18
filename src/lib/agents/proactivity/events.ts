// Events from the application. Code where something happens calls emitAgentEvent(); every agent that asked to be woken for that kind of event gets it in its
// inbox, and the next tick wakes the agent to decide. The call is cheap and never throws or waits, so it can sit inside a request without any risk to it.
// Only a short list of named fields is kept, each cleaned of emails, phone numbers and keys: an event is a pointer ("a lead from Pune arrived"), not a copy of the data.
// Server only.

import { redact } from "../redact";
import { proactiveAgents, pushEvent } from "./store";
import { EVENT_FIELDS, type EventType, type PendingEvent } from "./types";

const FIELDS = EVENT_FIELDS;

/** The whitelisted fields of an event, as short clean values. */
export function cleanEvent(type: EventType, raw: Record<string, unknown>): PendingEvent["data"] {
  const out: PendingEvent["data"] = {};
  for (const k of FIELDS[type] ?? []) {
    const v = raw[k];
    if (typeof v === "number" && Number.isFinite(v)) out[k] = v;
    else if (typeof v === "string" && v.trim()) out[k] = redact(v).replace(/\s+/g, " ").trim().slice(0, 120);
  }
  return out;
}

/** Tells the agents that asked for this kind of event. Returns how many inboxes it reached. Never throws. */
export function emitAgentEvent(type: EventType, raw: Record<string, unknown>, workspace: string | null = null, now: number = Date.now()): number {
  try {
    const data = cleanEvent(type, raw);
    let reached = 0;
    for (const slug of proactiveAgents()) if (pushEvent(slug, { type, at: now, workspace, data }, now)) reached++;
    return reached;
  } catch {
    return 0; // the application's own work must never fail because an agent could not be told
  }
}
