// SMTP delivery (Gmail, or any SMTP server) for every outgoing email: account verification, password reset, booking and
// portal messages. Configured only through environment variables, server-side:
//
//   SMTP_HOST       smtp.gmail.com
//   SMTP_PORT       465
//   SMTP_SECURE     true for port 465 (SSL); false for 587 (STARTTLS)
//   SMTP_USER       the mailbox login
//   SMTP_PASS       for Gmail an App Password, not the account password (spaces are ignored)
//   MAIL_FROM       sender address (Gmail only lets you send as the account itself or a verified alias)
//   MAIL_FROM_NAME  optional display name
//
// When these are set SMTP is used; otherwise the InsForge email API is tried (see lib/mail/send.ts, lib/auth/mail.ts).

import nodemailer, { type Transporter } from "nodemailer";

export interface SmtpConfig {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
  from: string;
  fromName: string;
}

/** Settings from the environment, or null when SMTP isn't configured (or under test). */
export function smtpConfig(env: NodeJS.ProcessEnv = process.env): SmtpConfig | null {
  if (env.VITEST || env.NODE_ENV === "test") return null;
  const host = env.SMTP_HOST?.trim();
  const user = env.SMTP_USER?.trim();
  const pass = env.SMTP_PASS?.replace(/\s+/g, ""); // app passwords are shown in groups of four with spaces
  if (!host || !user || !pass) return null;
  const port = Number(env.SMTP_PORT) > 0 ? Number(env.SMTP_PORT) : 465;
  const secure = env.SMTP_SECURE ? env.SMTP_SECURE !== "false" : port === 465;
  return { host, port, secure, user, pass, from: env.MAIL_FROM?.trim() || user, fromName: env.MAIL_FROM_NAME?.trim() || "" };
}

export const smtpConfigured = (): boolean => smtpConfig() !== null;

let cached: { key: string; transporter: Transporter } | null = null;

export function transporterFor(cfg: SmtpConfig): Transporter {
  const key = `${cfg.host}|${cfg.port}|${cfg.secure}|${cfg.user}|${cfg.pass.length}`;
  if (cached?.key === key) return cached.transporter;
  const transporter = nodemailer.createTransport({
    host: cfg.host,
    port: cfg.port,
    secure: cfg.secure,
    auth: { user: cfg.user, pass: cfg.pass },
    pool: true,
    maxConnections: 2,
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
  });
  cached = { key, transporter };
  return transporter;
}

export interface SmtpMessage { to: string; subject: string; html?: string; text: string; /** Where a reply goes (one address). */ replyTo?: string; /** Shown as the sender name instead of MAIL_FROM_NAME. The address stays the mailbox's own. */ fromName?: string }
export type SmtpResult = { ok: true; id: string | null } | { ok: false; error: string };

/** One header line only: a subject or name from user-editable text can never inject extra headers. */
const oneLine = (s: string, max: number) => s.replace(/[\r\n]+/g, " ").replace(/\p{Zl}|\p{Zp}/gu, " ").trim().slice(0, max);

/** Send one message. Never throws. `transport` is for tests. */
export async function sendViaSmtp(msg: SmtpMessage, cfg: SmtpConfig | null = smtpConfig(), transport?: Pick<Transporter, "sendMail">): Promise<SmtpResult> {
  if (!cfg) return { ok: false, error: "SMTP is not configured." };
  try {
    const info = await (transport ?? transporterFor(cfg)).sendMail({
      from: (msg.fromName || cfg.fromName) ? { name: oneLine(msg.fromName || cfg.fromName, 80), address: cfg.from } : cfg.from,
      ...(msg.replyTo ? { replyTo: oneLine(msg.replyTo, 200) } : {}),
      to: msg.to,
      subject: oneLine(msg.subject, 200),
      text: msg.text,
      ...(msg.html ? { html: msg.html } : {}),
    });
    return { ok: true, id: typeof info?.messageId === "string" ? info.messageId : null };
  } catch (e) {
    return { ok: false, error: (e instanceof Error ? e.message : String(e)).slice(0, 300) };
  }
}

/** Connect and sign in without sending anything: for `npm run mail:check`. */
export async function verifySmtp(cfg: SmtpConfig | null = smtpConfig()): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!cfg) return { ok: false, error: "SMTP is not configured (set SMTP_HOST, SMTP_USER, SMTP_PASS)." };
  try {
    await transporterFor(cfg).verify();
    return { ok: true };
  } catch (e) {
    return { ok: false, error: (e instanceof Error ? e.message : String(e)).slice(0, 300) };
  }
}
