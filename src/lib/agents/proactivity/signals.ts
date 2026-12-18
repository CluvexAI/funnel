// What the heartbeat looks at: the application's calendar, read without the model, so a wake-up with nothing due costs nothing.
// Sources (the agency's own workspace only, never a reseller's): follow-up tasks in the Sales Pipeline, bookings, and scheduled AI meetings.
// Each item is a short line with its time; emails and phone numbers are removed before anything can reach a prompt. Server only.

import { createHash } from "node:crypto";
import { readCrm } from "@/lib/crm/store";
import { listBookings } from "@/lib/booking/store";
import { listMeetings } from "@/lib/ai-meeting/store";
import { runInWorkspace } from "@/lib/workspace-context";
import { redact } from "../redact";
import { HORIZON_HOURS, type Signal } from "./types";

const HOUR = 3_600_000;
const line = (s: unknown, n = 120): string => redact(String(s ?? "")).replace(/\s+/g, " ").trim().slice(0, n);
const stateOf = (at: number, now: number): Signal["state"] => (at < now ? "overdue" : at - now <= 2 * HOUR ? "due" : "upcoming");

interface RawTask { id?: string; leadId?: string; title?: string; dueAt?: number | null; status?: string }
interface RawLead { id?: string; name?: string }

/** Calendar items that are overdue, or due within the horizon, soonest first. */
export function calendarSignals(now: number, horizonHours: number = HORIZON_HOURS): Signal[] {
  const end = now + horizonHours * HOUR;
  const out: Signal[] = [];
  runInWorkspace(null, () => {
    try {
      const doc = readCrm(null).doc as { tasks?: RawTask[]; leads?: RawLead[] };
      const names = new Map((doc.leads ?? []).map((l) => [l.id, l.name]));
      for (const t of doc.tasks ?? []) {
        if (t.status !== "open" || typeof t.dueAt !== "number" || t.dueAt > end || !t.id) continue;
        out.push({ source: "crm-task", id: t.id, title: `Follow-up: ${line(t.title)}${names.get(t.leadId) ? ` (${line(names.get(t.leadId), 60)})` : ""}`, at: t.dueAt, state: stateOf(t.dueAt, now) });
      }
    } catch { /* a source that cannot be read adds nothing */ }
    try {
      for (const b of listBookings()) {
        if ((b.status !== "confirmed" && b.status !== "pending") || b.startAt < now - HOUR || b.startAt > end) continue;
        out.push({ source: "booking", id: b.id, title: `Booking ${b.status === "pending" ? "waiting for approval" : "confirmed"}: ${line(b.name, 60)}`, at: b.startAt, state: stateOf(b.startAt, now) });
      }
    } catch { /* ditto */ }
    try {
      for (const m of listMeetings()) {
        if (m.state !== "scheduled" || m.scheduledFor == null || m.scheduledFor > end) continue;
        out.push({ source: "meeting", id: m.id, title: `AI meeting: ${line(m.title, 80)}`, at: m.scheduledFor, state: stateOf(m.scheduledFor, now) });
      }
    } catch { /* ditto */ }
  });
  return out.sort((a, b) => (a.at ?? 0) - (b.at ?? 0));
}

/** The same list gives the same signature: used so an unchanged calendar does not wake the agent to the same decision over and over. The state is part of it (a task that turns overdue is news). */
export const signature = (signals: Signal[]): string =>
  createHash("sha256").update(signals.map((s) => `${s.source}:${s.id}:${s.state}`).sort().join("|")).digest("hex").slice(0, 20);
