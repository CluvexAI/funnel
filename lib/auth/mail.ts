// Outgoing account email (email verification codes, password reset links). Sent over SMTP when it is configured
// (lib/mail/smtp.ts), otherwise through InsForge's email API.
//
// Never throws: a mail failure must not change what the "forgot password" form answers (that would reveal which
// addresses have accounts). Outside production, when email isn't configured, the message is printed to the server
// log instead so the flow can be tried locally.

import { createAdminClient } from "@insforge/sdk";
import { sendViaSmtp, smtpConfigured } from "@/lib/mail/smtp";

const insforgeMailConfigured = (): boolean => !!(process.env.INSFORGE_URL && process.env.INSFORGE_API_KEY) && !process.env.VITEST && process.env.NODE_ENV !== "test";

/** True when some way of sending email exists: SMTP, or the InsForge email API. */
export const emailConfigured = (): boolean => smtpConfigured() || insforgeMailConfigured();

/** Public address of this app, used for links in emails. Never taken from request headers. */
export function appBaseUrl(): string | null {
  const v = (process.env.APP_BASE_URL || process.env.PUBLIC_BASE_URL || process.env.CS_PUBLIC_BASE_URL || "").trim().replace(/\/+$/, "");
  if (v) return v;
  return process.env.NODE_ENV === "production" ? null : "http://localhost:3000";
}

export const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export async function sendAccountEmail(to: string, subject: string, html: string, devText: string): Promise<boolean> {
  if (!emailConfigured()) {
    if (process.env.NODE_ENV !== "production" && !process.env.VITEST) console.log(`[auth mail → ${to}] ${subject}\n${devText}`);
    return false;
  }
  try {
    if (smtpConfigured()) {
      const out = await sendViaSmtp({ to, subject, html, text: devText });
      if (!out.ok) { console.error("[auth mail] SMTP send failed:", out.error); return false; }
      return true;
    }
    const client = createAdminClient({ baseUrl: process.env.INSFORGE_URL!, apiKey: process.env.INSFORGE_API_KEY! });
    const { error } = await client.emails.send({ to, subject, html });
    if (error) { console.error("[auth mail] send failed:", error.message ?? error); return false; }
    return true;
  } catch (e) {
    console.error("[auth mail] send failed:", e instanceof Error ? e.message : e);
    return false;
  }
}
