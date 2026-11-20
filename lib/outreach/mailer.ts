// Sends one campaign email through the sender's own SMTP mailbox (Gmail app password, Microsoft 365, any provider), with the
// one-click unsubscribe headers mailbox providers now expect from bulk senders. Never throws.
import nodemailer, { type Transporter } from "nodemailer";
import type { Mail, MailResult } from "./engine";
import type { Sender } from "./model";

const pool = new Map<string, { key: string; t: Transporter }>();

export function transporterFor(s: Sender): Transporter {
  const key = `${s.host}|${s.port}|${s.secure}|${s.user}|${s.pass.length}`;
  const hit = pool.get(s.id);
  if (hit?.key === key) return hit.t;
  hit?.t.close();
  const t = nodemailer.createTransport({ host: s.host, port: s.port, secure: s.secure, requireTLS: !s.secure, auth: { user: s.user, pass: s.pass.replace(/\s+/g, "") }, connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 25_000 });
  pool.set(s.id, { key, t });
  return t;
}

/** 5xx replies about the recipient mean the address will never work; everything else may be retried. */
export const isPermanent = (err: unknown): boolean => {
  const code = Number((err as { responseCode?: number })?.responseCode);
  const msg = String((err as Error)?.message ?? "");
  if (/auth|login|credential|535|534/i.test(msg)) return false; // our account is the problem, not the recipient
  return code === 550 || code === 551 || code === 553 || code === 554 || /user unknown|no such user|mailbox unavailable|does not exist/i.test(msg);
};

export async function sendCampaignMail(m: Mail): Promise<MailResult> {
  if (process.env.VITEST || process.env.NODE_ENV === "test") return { ok: false, error: "Sending is off under test.", permanent: false };
  const s = m.sender;
  try {
    await transporterFor(s).sendMail({
      from: { name: s.fromName || s.fromEmail, address: s.fromEmail },
      to: m.to,
      subject: m.subject,
      text: m.text,
      html: m.html,
      messageId: m.messageId,
      headers: m.unsubscribeUrl ? { "List-Unsubscribe": `<${m.unsubscribeUrl}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" } : {},
    });
    return { ok: true };
  } catch (e) {
    return { ok: false, error: (e instanceof Error ? e.message : String(e)).slice(0, 300), permanent: isPermanent(e) };
  }
}

/** Log in to the mailbox without sending anything. */
export async function testSender(s: Sender): Promise<{ ok: true } | { ok: false; error: string }> {
  if (process.env.VITEST || process.env.NODE_ENV === "test") return { ok: false, error: "Not available under test." };
  try { await transporterFor(s).verify(); return { ok: true }; }
  catch (e) { return { ok: false, error: (e instanceof Error ? e.message : String(e)).slice(0, 200) }; }
}
