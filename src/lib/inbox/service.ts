// Inbox services: send an email reply to a lead, mark a conversation read, list what the Inbox holds. The recipient is ALWAYS the address of a
// lead in this workspace's pipeline (never a free-form address, so this can't be used to mail strangers), a lead that opted out is never mailed,
// and each workspace has a daily limit. Server only.

import { randomBytes } from "node:crypto";
import { sendEmail, type EmailSender } from "@/lib/mail/send";
import { currentWorkspace } from "@/lib/workspace-context";
import { readCrm } from "@/lib/crm/store";
import { hasRead, load, save, type InboxMessage } from "./store";

export const DAILY_LIMIT = 100;
export const MAX_SUBJECT = 150;
export const MAX_BODY = 5000;

export type Fail = { ok: false; status: number; code: string; error: string };
const fail = (status: number, code: string, error: string): Fail => ({ ok: false, status, code, error });
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const text = (v: unknown, max: number): string => (typeof v === "string" ? v.replace(/\r\n/g, "\n").trim().slice(0, max) : "");
const dayOf = (t: number): string => new Date(t).toISOString().slice(0, 10);

interface CrmLeadLite { id?: unknown; email?: unknown; name?: unknown; doNotContact?: unknown }
interface SuppressionLite { channel?: unknown; value?: unknown }

export function inboxView(): { messages: InboxMessage[]; reads: Record<string, number> } {
  const db = load();
  return { messages: db.messages, reads: db.reads };
}

export function markRead(leadIdRaw: unknown, now = Date.now()): { ok: true } | Fail {
  const leadId = text(leadIdRaw, 80);
  if (!leadId) return fail(400, "lead", "Which conversation?");
  const db = load();
  if (hasRead(db, leadId) >= now) return { ok: true };
  db.reads[leadId] = now;
  save(db);
  return { ok: true };
}

export interface Sender { name: string; email: string; fromName: string }

export async function sendReply(input: Record<string, unknown>, who: Sender, now = Date.now(), send: EmailSender = sendEmail): Promise<{ ok: true; message: InboxMessage } | Fail> {
  const leadId = text(input.leadId, 80);
  const subject = text(input.subject, MAX_SUBJECT).replace(/\n+/g, " ");
  const body = text(input.body, MAX_BODY);
  if (!leadId) return fail(400, "lead", "Which conversation?");
  if (!subject) return fail(400, "subject", "Write a subject.");
  if (!body) return fail(400, "body", "Write a message.");

  // The recipient comes from the lead record in this workspace, never from the request.
  const doc = readCrm(currentWorkspace()).doc as { leads?: CrmLeadLite[]; suppression?: SuppressionLite[] } | null;
  if (!doc || !Array.isArray(doc.leads)) return fail(409, "no_leads", "Your leads haven't reached the server yet. Open Pipeline once, then try again.");
  const lead = doc.leads.find((l) => l?.id === leadId);
  if (!lead) return fail(404, "lead", "That lead no longer exists.");
  const to = typeof lead.email === "string" ? lead.email.trim().toLowerCase() : "";
  if (!EMAIL_RE.test(to)) return fail(422, "no_email", "This lead has no email address.");
  const optedOut = lead.doNotContact === true || (Array.isArray(doc.suppression) ? doc.suppression : []).some((s) => s?.channel === "email" && typeof s.value === "string" && s.value.trim().toLowerCase() === to);
  if (optedOut) return fail(409, "do_not_contact", "This person asked not to be contacted by email.");

  const db = load();
  const day = dayOf(now);
  const used = db.sent.day === day ? db.sent.n : 0;
  if (used >= DAILY_LIMIT) return fail(429, "daily_limit", `You've sent ${DAILY_LIMIT} emails today. The limit resets tomorrow.`);

  const out = await send({ to, subject, text: body, replyTo: who.email, fromName: who.fromName });
  const message: InboxMessage = {
    id: `im_${randomBytes(9).toString("base64url")}`, leadId, at: now, direction: "out", channel: "email", to, subject, body, by: who.name.slice(0, 80),
    status: out.ok ? "sent" : "failed", ...(out.ok ? {} : { error: out.error.slice(0, 200) }),
  };
  db.messages.push(message);
  if (out.ok) db.sent = { day, n: used + 1 };
  db.reads[leadId] = now; // writing in a conversation reads it
  save(db);
  return out.ok ? { ok: true, message } : fail(502, "send_failed", out.error === "Email is not configured." ? "Email isn't set up on this server yet, so nothing was sent." : "The email could not be sent. Try again in a moment.");
}
