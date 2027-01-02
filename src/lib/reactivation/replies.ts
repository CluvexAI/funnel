// What happens when someone answers: by text, by email or by tapping a link. Each stops the remaining follow-ups. An opt-out
// is recognised from the words alone, with no AI. Everything runs in the current workspace.

import { randomUUID } from "node:crypto";
import { normalizeE164 } from "@/lib/twilio/validate";
import { finishIfEmpty, optOut } from "./engine";
import { mutate, type Db } from "./store";
import { LIMITS, type Channel, type Enrollment } from "./types";

const STOP_WORDS = /^\s*(stop|stopall|stop all|unsubscribe|cancel|end|quit|opt ?out|remove me)\s*[.!]*\s*$/i;
export const isOptOutText = (text: string): boolean => STOP_WORDS.test(text.split(/\r?\n/).find((l) => l.trim()) ?? "");

const OPEN = new Set(["waiting", "active"]);
/** A reply counts against everyone who was messaged, including those whose messages have all gone out. */
const ANSWERABLE = new Set(["active", "done", "clicked", "replied", "failed"]);

function stopFollowUps(db: Db, e: Enrollment, status: "replied" | "clicked"): void {
  if (e.status === "opted_out" || e.status === "stopped") return;
  // A reply outranks a tap: a later tap never hides that they wrote back.
  if (!(status === "clicked" && e.status === "replied")) e.status = status;
  e.nextAt = null;
  delete e.sending;
  // Any other reactivation still writing to this person stops too.
  for (const other of db.enrollments) if (other !== e && other.leadId === e.leadId && OPEN.has(other.status)) { other.status = "stopped"; other.nextAt = null; delete other.sending; other.note = "They answered another reactivation."; }
}

const finishAll = (db: Db): void => { for (const item of db.items) finishIfEmpty(db, item); };

function record(db: Db, e: Enrollment, channel: Channel, text: string, providerId: string, now: number): void {
  db.inbound.push({ id: `in_${randomUUID()}`, enrollmentId: e.id, channel, text: text.slice(0, LIMITS.inboundText), at: now, providerId });
  db.inbound.splice(0, Math.max(0, db.inbound.length - LIMITS.inbound));
}

export type Received = "replied" | "opted_out" | "ignored";

function receive(db: Db, mine: Enrollment[], channel: Channel, address: string, text: string, providerId: string, now: number): Received {
  if (!mine.length || (providerId && db.inbound.some((m) => m.providerId === providerId))) return "ignored"; // unknown sender, or delivered twice
  const latest = [...mine].sort((a, b) => (b.lastContactedAt ?? b.createdAt) - (a.lastContactedAt ?? a.createdAt))[0];
  record(db, latest, channel, text, providerId, now);
  if (isOptOutText(text)) {
    const addresses = (["sms", "email"] as const).flatMap((c) => { const value = latest.sent?.[c] ?? (c === channel ? address : ""); return value ? [{ channel: c, value }] : []; });
    optOut(db, latest.leadId, addresses, "Replied STOP", now);
    latest.status = "opted_out";
    finishAll(db);
    return "opted_out";
  }
  latest.repliedAt = now;
  if (!latest.handover) { latest.answerDue = now; latest.answerTries = 0; }
  stopFollowUps(db, latest, "replied");
  finishAll(db);
  return "replied";
}

export function receiveSms(from: string, text: string, providerId: string, now = Date.now()): Received {
  const number = normalizeE164(from);
  if (!number) return "ignored";
  return mutate((db) => receive(db, db.enrollments.filter((e) => e.sent?.sms === number && (ANSWERABLE.has(e.status) || isOptOutText(text))), "sms", number, text, providerId, now));
}

export interface Email {
  from: string;
  subject: string;
  text: string;
  messageId: string;
  /** Ids from In-Reply-To and References. */
  refersTo: string[];
  /** A delivery failure notice. */
  bounce: boolean;
  /** Out of office and other machine replies. */
  auto: boolean;
}

export function receiveEmail(mail: Email, now = Date.now()): Received | "bounced" {
  if (mail.auto && !mail.bounce) return "ignored";
  return mutate((db) => {
    const ours = db.log.filter((l) => l.ok && l.channel === "email" && mail.refersTo.includes(l.providerId)).map((l) => l.enrollmentId);
    if (mail.bounce) {
      let hit = false;
      for (const e of db.enrollments) if (ours.includes(e.id) && e.status !== "replied" && e.status !== "opted_out") { e.status = "failed"; e.nextAt = null; delete e.sending; e.note = "The email bounced."; hit = true; }
      finishAll(db);
      return hit ? "bounced" as const : "ignored" as const;
    }
    const from = mail.from.trim().toLowerCase();
    // By the message they answered when the mail says which; by their address when they wrote a new one.
    const mine = db.enrollments.filter((e) => (ours.length ? ours.includes(e.id) : e.sent?.email?.toLowerCase() === from) && (ANSWERABLE.has(e.status) || isOptOutText(mail.text)));
    return receive(db, mine, "email", from, mail.text, mail.messageId, now);
  });
}

const SCANNERS = /bot\b|crawler|spider|preview|scanner|monitor|facebookexternalhit|whatsapp|slack|discord|telegram|curl|wget|python|headless|proofpoint|mimecast|barracuda|safelinks/i;
/** Mail security tools open every link the moment it arrives. */
export const SCAN_MS = 60_000;

export interface Tap { method: string; userAgent: string; purpose: string }

/** The address behind a tracked link, or null. A real person's tap also stops the follow-ups. */
export function receiveTap(enrollmentId: string, link: number, tap: Tap, now = Date.now()): string | null {
  return mutate((db) => {
    const e = db.enrollments.find((x) => x.id === enrollmentId);
    const url = e?.links?.[link];
    if (!e || !url || !/^https?:\/\//i.test(url)) return null;
    const machine = tap.method !== "GET" || !tap.userAgent || SCANNERS.test(tap.userAgent) || /prefetch|preview/i.test(tap.purpose)
      || (!e.sent?.sms && (e.lastContactedAt ?? 0) > now - SCAN_MS);
    if (!machine) { e.clickedAt ??= now; stopFollowUps(db, e, "clicked"); finishAll(db); }
    return url;
  });
}
