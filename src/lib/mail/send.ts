// Transactional email through InsForge's email API, for customer-facing messages (booking confirmations and
// reminders, portal links). Account emails (password reset) use lib/auth/mail.ts, which shares the same switch.
// Never throws: callers record the outcome and retry later.

import { createAdminClient } from "@insforge/sdk";
import { emailConfigured, escapeHtml } from "@/lib/auth/mail";
import { sendViaSmtp, smtpConfigured } from "./smtp";

export { emailConfigured };

export interface OutgoingEmail { to: string; subject: string; text: string; /** Where a reply goes. */ replyTo?: string; /** Sender name shown to the reader (SMTP). */ fromName?: string }
export type SendOutcome = { ok: true; id: string | null } | { ok: false; error: string };
export type EmailSender = (mail: OutgoingEmail) => Promise<SendOutcome>;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** Plain-text template body -> safe HTML that keeps line breaks. */
export const textToHtml = (text: string): string =>
  `<div style="font-family:system-ui,-apple-system,Segoe UI,sans-serif;font-size:15px;line-height:1.5;white-space:pre-wrap">${escapeHtml(text)}</div>`;

export const sendEmail: EmailSender = async ({ to, subject, text, replyTo, fromName }) => {
  if (!EMAIL_RE.test(to)) return { ok: false, error: "Recipient is not a valid email address." };
  if (!emailConfigured()) return { ok: false, error: "Email is not configured." };
  // SMTP first (Gmail etc.); the InsForge email API is the fallback when SMTP isn't set up.
  if (smtpConfigured()) {
    const out = await sendViaSmtp({ to, subject, text, html: textToHtml(text), ...(replyTo && EMAIL_RE.test(replyTo) ? { replyTo } : {}), ...(fromName ? { fromName } : {}) });
    return out.ok ? { ok: true, id: out.id } : { ok: false, error: out.error };
  }
  try {
    const client = createAdminClient({ baseUrl: process.env.INSFORGE_URL!, apiKey: process.env.INSFORGE_API_KEY! });
    // Subject lines come from user-editable templates: strip line breaks so they can't inject headers.
    const { data, error } = await client.emails.send({ to, subject: subject.replace(/[\r\n]+/g, " ").slice(0, 200), html: textToHtml(text) });
    if (error) return { ok: false, error: String(error.message ?? error).slice(0, 300) };
    const id = (data as { id?: string } | null | undefined)?.id;
    return { ok: true, id: typeof id === "string" ? id : null };
  } catch (e) {
    return { ok: false, error: (e instanceof Error ? e.message : String(e)).slice(0, 300) };
  }
};

export const MAX_EMAIL_ATTEMPTS = 3;
