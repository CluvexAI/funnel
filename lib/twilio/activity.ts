// Twilio actions — activity log + rate limits (.data/twilio-activity.json, override with TWILIO_ACTIVITY_PATH).
// Every attempt that reached Twilio is recorded, so the owner can see what was bought / called / sent and when.
// The log holds numbers and Twilio ids only — never credentials or message text beyond a short preview.

import { ambientDoc } from "@/lib/workspace-context";
import { LIMITS } from "./validate";

export type ActivityKind = "buy" | "release" | "call" | "sms" | "whatsapp";

export interface Activity {
  id: string;
  kind: ActivityKind;
  ok: boolean;
  /** Counterparty (recipient / number bought). */
  to: string;
  from: string;
  /** Twilio SID of the call / message / number. */
  sid: string;
  /** Short human text: the status, or Twilio's error. */
  detail: string;
  at: number;
}

const io = ambientDoc("twilio-activity", "TWILIO_ACTIVITY_PATH", "twilio-activity.json");

function read(): Activity[] {
  try {
    const raw = io.read();
    if (raw == null) return [];
    const p = raw as { items?: Activity[] };
    return Array.isArray(p.items) ? p.items : [];
  } catch { return []; }
}

function write(items: Activity[]): void {
  io.write({ version: 1, items });
}

export function recordActivity(a: Omit<Activity, "id" | "at">, now = Date.now()): Activity {
  const items = read();
  const entry: Activity = { ...a, detail: a.detail.slice(0, 240), id: `act_${now.toString(36)}${Math.random().toString(36).slice(2, 7)}`, at: now };
  items.push(entry);
  write(items.slice(-1000));
  return entry;
}

export const listActivity = (limit = 100): Activity[] => read().slice().sort((a, b) => b.at - a.at).slice(0, limit);

/** Has this kind of action hit its limit in the current window? */
export function checkLimit(kind: ActivityKind, now = Date.now()): { ok: true } | { ok: false; error: string } {
  const lim = LIMITS[kind];
  const recent = read().filter((a) => a.kind === kind && now - a.at < lim.windowMs);
  if (recent.length < lim.max) return { ok: true };
  const oldest = Math.min(...recent.map((a) => a.at));
  const mins = Math.max(1, Math.ceil((oldest + lim.windowMs - now) / 60_000));
  return { ok: false, error: `Safety limit reached: ${lim.max} ${lim.label}. Try again in about ${mins >= 90 ? `${Math.round(mins / 60)} hours` : `${mins} minutes`}.` };
}
