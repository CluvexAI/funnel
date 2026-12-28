// VSL, Agent 3 (delivery): drafts the email and the WhatsApp message and sends the video link together with the audit report link.
// Guard rails that run on the server whoever asks (nothing here waits for a person, so these are what keep a send safe):
//   - the reseller must say the person agreed to be contacted;
//   - a person who pressed "don't send me more" is never written to again;
//   - a daily cap per workspace, and the agent's pause switch / approval tier (Configuration Center);
//   - every message says the presenter is AI and carries a link to stop.
// The wording is built from facts. A model may only write one short opening line; it is checked like the script and dropped when it fails.

import { getAudit, markSent } from "@/lib/ai-audit/store";
import { gateAction, recordAgentRun } from "@/lib/agents/runtime";
import { sendEmail, type EmailSender } from "@/lib/mail/send";
import { message as twilioMessage } from "@/lib/twilio/actions";
import { runInWorkspace } from "@/lib/workspace-context";
import { auditNumbers } from "./issues";
import { isOptedOut, normEmail, normPhone } from "./optout";
import { checkText } from "./script";
import { getProject, listProjects, patchProject, type VslDelivery, type VslProject } from "./store";

export const AGENT = "vsl-outreach";
export const DAILY_CAP = 50;
export const REMIND_AFTER_MS = 3 * 24 * 3_600_000;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export const publicOrigin = (): string =>
  (process.env.APP_ORIGIN || process.env.NEXT_PUBLIC_APP_ORIGIN || process.env.APP_BASE_URL || "http://localhost:3000").replace(/\/+$/, "");

export const videoLink = (slug: string, origin = publicOrigin()): string => `${origin}/audit/${encodeURIComponent(slug)}/video`;
export const reportLink = (slug: string, origin = publicOrigin()): string => `${origin}/audit/${encodeURIComponent(slug)}`;
export const stopLink = (slug: string, origin = publicOrigin()): string => `${videoLink(slug, origin)}?stop=1`;

export interface Draft { subject: string; email: string; whatsapp: string; reminderSubject: string; reminder: string }

export interface DraftInput { business: string; from: string; person: string; minutes: number; problems: number; slug: string; origin: string; intro?: string }

/** The messages, from facts only. `intro` is an optional checked opening line from the writer. */
export function draftMessages(raw: DraftInput): Draft {
  // Names come from the audit (typed by people or read from the web): no line breaks or control characters may reach an email header or a message.
  const one = (v: string): string => v.replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, " ").replace(/\s+/g, " ").trim();
  const i: DraftInput = { ...raw, business: one(raw.business), from: one(raw.from), person: one(raw.person) };
  const watch = videoLink(i.slug, i.origin), report = reportLink(i.slug, i.origin), stop = stopLink(i.slug, i.origin);
  const mins = i.minutes <= 1 ? "about a minute" : `about ${i.minutes} minutes`;
  const sign = i.from || "Your digital consultant";
  const hello = i.person ? `Hi ${i.person.split(" ")[0]},` : "Hello,";
  const found = i.problems > 0 ? `It walks through ${i.problems === 1 ? "the problem" : `the ${i.problems} problems`} the audit found for ${i.business}, how each can be fixed, and what you get.` : `It walks through what the audit found for ${i.business}.`;
  const open = i.intro ? `${i.intro}\n\n` : "";
  const foot = `\n\nThe presenter in the video is an AI. If you would rather not get messages like this, tell us here: ${stop}`;
  return {
    subject: `${i.business}: a short video about what your online audit found`,
    email: `${hello}\n\n${open}I ran an online audit of ${i.business} and made a short video for you. ${found}\n\nWatch it (${mins}): ${watch}\n\nThe full audit report is here: ${report}\n\nThank you,\n${sign}${foot}`,
    whatsapp: `${hello} ${sign} here. I made a short video (${mins}) about what the online audit found for ${i.business}: ${watch}\nFull report: ${report}\nThe presenter is an AI. Don't want these? ${stop}`,
    reminderSubject: `Did you get a chance to watch the video about ${i.business}?`,
    reminder: `${hello}\n\nA few days ago I sent you a short video about what the online audit found for ${i.business}. In case it got buried, it is here (${mins}): ${watch}\n\nThe full report: ${report}\n\nThank you,\n${sign}\n\nThe presenter is an AI. This is the only reminder we will send. To stop messages: ${stop}`,
  };
}

export interface Deps {
  email: EmailSender;
  whatsapp: (to: string, body: string) => Promise<{ ok: true } | { ok: false; error: string }>;
  /** One optional opening line from the writer, or null. */
  intro: (input: DraftInput, facts: { allowed: Set<string> }) => Promise<string | null>;
  origin: () => string;
  now: () => number;
}

export const realDeps: Deps = {
  email: sendEmail,
  whatsapp: async (to, body) => {
    const r = await twilioMessage({ channel: "whatsapp", to: to.startsWith("+") ? to : `+${to}`, body, consent: true });
    return r.ok ? { ok: true } : { ok: false, error: r.error };
  },
  intro: async () => null,
  origin: publicOrigin,
  now: () => Date.now(),
};

export type SendInput = { email?: unknown; phone?: unknown; consent?: unknown };
export type Sent = { ok: true; project: VslProject; sentEmail: boolean; sentWhatsapp: boolean } | { ok: false; status: 400 | 402 | 404 | 409 | 429; code: string; error: string };

const sentToday = (now: number): number => listProjects().filter((p) => (p.delivery?.sentAt ?? 0) > now - 24 * 3_600_000).length;

function factsOf(p: VslProject, origin: string): { draft: DraftInput; slug: string; audit: NonNullable<ReturnType<typeof getAudit>> } | { error: string } {
  const audit = getAudit(p.auditId);
  if (!audit?.slug || audit.status !== "ready") return { error: "The audit has no public link, so there is nothing to send." };
  return { slug: audit.slug, audit, draft: { business: audit.business.name, from: audit.contact?.company || audit.preparedBy || "", person: audit.contact?.person || "", minutes: Math.max(1, Math.round((p.video?.durationSec ?? 60) / 60)), problems: p.script?.segments.length ?? 0, slug: audit.slug, origin } };
}

/** Sends the video and the report link by email and/or WhatsApp. Records what happened on the project. */
export async function sendVsl(id: string, input: SendInput, deps: Deps = realDeps): Promise<Sent> {
  const p = getProject(id);
  if (!p) return { ok: false, status: 404, code: "missing", error: "Video sales letter not found." };
  if (p.video?.status !== "done" || !p.video.url) return { ok: false, status: 409, code: "state", error: "Make the video first." };
  if (input.consent !== true) return { ok: false, status: 400, code: "consent", error: "Tick the box to confirm this person has agreed to be contacted." };
  const email = typeof input.email === "string" ? normEmail(input.email) : "";
  const phone = typeof input.phone === "string" ? normPhone(input.phone) : "";
  if (!email && !phone) return { ok: false, status: 400, code: "invalid", error: "Enter an email address or a WhatsApp number." };
  if (email && !EMAIL_RE.test(email)) return { ok: false, status: 400, code: "invalid", error: "That email address is not valid." };
  if (phone && (phone.length < 8 || phone.length > 15)) return { ok: false, status: 400, code: "invalid", error: "Enter the WhatsApp number with its country code, for example +91 98765 43210." };
  if (isOptedOut({ email, phone })) return { ok: false, status: 409, code: "optout", error: "This person asked not to get these messages, so nothing was sent." };
  const now = deps.now();
  if (sentToday(now) >= DAILY_CAP) return { ok: false, status: 429, code: "cap", error: `You have reached today's limit of ${DAILY_CAP} video sales letters. Try again tomorrow.` };
  const gate = gateAction(AGENT, "send_vsl", { detail: `Send the video to ${p.businessName}` });
  if (!gate.allowed) return { ok: false, status: 409, code: "gated", error: gate.outcome === "queued" ? "Sending needs your admin's approval. It has been queued for them." : `Sending is switched off by your admin. ${gate.reason}` };
  const f = factsOf(p, deps.origin());
  if ("error" in f) return { ok: false, status: 409, code: "state", error: f.error };

  const allowed = auditNumbers(f.audit);
  let intro: string | null = null;
  try { intro = await deps.intro(f.draft, { allowed }); } catch { intro = null; }
  if (intro && !(intro.length <= 300 && !/https?:\/\//i.test(intro) && checkText(intro, allowed).ok)) intro = null;
  const draft = draftMessages({ ...f.draft, ...(intro ? { intro } : {}) });

  const d: VslDelivery = { ...(email ? { email } : {}), ...(phone ? { phone } : {}), sentAt: now, subject: draft.subject, consent: true };
  if (email) {
    const r = await deps.email({ to: email, subject: draft.subject, text: draft.email, ...(f.draft.from ? { fromName: f.draft.from } : {}) }).catch((e) => ({ ok: false as const, error: e instanceof Error ? e.message : "The email could not be sent." }));
    d.emailOk = r.ok;
    if (!r.ok) d.emailError = r.error.slice(0, 200);
  }
  if (phone) {
    const r = await deps.whatsapp(phone, draft.whatsapp).catch((e) => ({ ok: false as const, error: e instanceof Error ? e.message : "The WhatsApp message could not be sent." }));
    d.whatsappOk = r.ok;
    if (!r.ok) d.whatsappError = r.error.slice(0, 200);
  }
  const any = d.emailOk === true || d.whatsappOk === true;
  recordAgentRun(AGENT, { input: `Send the video to ${p.businessName}`, output: `email ${d.emailOk ?? "n/a"}, whatsapp ${d.whatsappOk ?? "n/a"}`, ok: any, engine: "rules", outcome: any ? "video sent" : "send failed", tierOutcome: "automated" });
  if (!any) {
    // Nothing went out: keep the reason on the project but do not count it as sent (it must not use up the daily cap).
    const kept = patchProject(id, { delivery: { ...d, sentAt: 0 } });
    return { ok: false, status: 409, code: "failed", error: [d.emailError, d.whatsappError].filter(Boolean).join(" ") || "Nothing could be sent.", ...(kept ? {} : {}) };
  }
  const saved = patchProject(id, { delivery: d });
  markSent(f.audit.id, phone || email, now);
  return saved ? { ok: true, project: saved, sentEmail: d.emailOk === true, sentWhatsapp: d.whatsappOk === true } : { ok: false, status: 404, code: "missing", error: "Video sales letter not found." };
}

/** The one reminder: three days after sending, when the video was never opened, the person did not opt out and there is an email address. */
export async function sendReminders(deps: Deps = realDeps): Promise<{ sent: number; skipped: number }> {
  const now = deps.now();
  let sent = 0, skipped = 0;
  for (const p of listProjects()) {
    const d = p.delivery;
    if (!d || !d.sentAt || d.reminderAt || d.optedOutAt || !d.email || d.emailOk !== true) continue;
    if (now - d.sentAt < REMIND_AFTER_MS || (p.watch?.views ?? 0) > 0 || (p.watch?.plays ?? 0) > 0) continue;
    if (isOptedOut({ email: d.email, phone: d.phone }) || !gateAction(AGENT, "send_vsl", { detail: `Reminder for ${p.businessName}` }).allowed) { skipped++; continue; }
    const f = factsOf(p, deps.origin());
    if ("error" in f) { skipped++; continue; }
    const draft = draftMessages(f.draft);
    const r = await deps.email({ to: d.email, subject: draft.reminderSubject, text: draft.reminder, ...(f.draft.from ? { fromName: f.draft.from } : {}) }).catch(() => ({ ok: false as const, error: "failed" }));
    // Marked either way: a reminder is tried once, never repeated every tick.
    patchProject(p.id, { delivery: { ...d, reminderAt: now } });
    if (r.ok) sent++; else skipped++;
  }
  return { sent, skipped };
}

/** For the cron tick: reminders in one workspace. */
export const runVslTick = (ws: string | null, deps?: Deps) => runInWorkspace(ws, () => sendReminders(deps));
