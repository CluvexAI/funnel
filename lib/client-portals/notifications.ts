// Client Portals — notifications (CP-10, §13). Email + WhatsApp with the access code
// always in a **separate message** from the links (§9). Email is sent through InsForge when
// configured (flushEmailNotifications); WhatsApp and in-app are still simulated in `deliver()`. Every message lands in notification_log with delivery status.

import { emailConfigured, MAX_EMAIL_ATTEMPTS, sendEmail, type EmailSender } from "@/lib/mail/send";
import { randomToken } from "./crypto";
import { getPortalsDb, mutatePortalsDb, portalLinks, uid } from "./store";
import type { ClientPortal, NotificationChannel, NotificationLogEntry, PortalsDb } from "./types";

export const RESEND_RATE_LIMIT = 5;
export const RESEND_WINDOW_MS = 60 * 60_000;

export function emailLinksTemplate(portal: ClientPortal, origin: string): { subject: string; body: string } {
  const links = portalLinks(portal.slug, origin);
  return {
    subject: `${portal.businessName} — your client portal is ready`,
    body: [
      `Hi ${portal.firstName},`,
      "",
      `Your client portal for ${portal.businessName} is live.`,
      "",
      `Customer shop (give to buyers): ${links.shopUrl}`,
      `Owner dashboard (private): ${links.ownerUrl}`,
      "",
      "Your access code arrives in a separate message. Buyers only see the shop and checkout — never your orders, customers or business data.",
      "",
      "— Cluvex Business Suite",
    ].join("\n"),
  };
}

export function emailCodeTemplate(portal: ClientPortal): { subject: string; body: string } {
  return {
    subject: `${portal.businessName} — your private access code`,
    body: [
      `Hi ${portal.firstName},`,
      "",
      `Your owner dashboard access code is: ${"•".repeat(portal.codeDigits)}`,
      "(The code itself is sent separately and is never included in links.)",
      "",
      "You'll be asked to set your own code on first login.",
      "",
      "— Cluvex Business Suite",
    ].join("\n"),
  };
}

export function whatsappLinksTemplate(portal: ClientPortal, origin: string): string {
  const links = portalLinks(portal.slug, origin);
  return `✅ ${portal.businessName} is live!\nShop for your buyers: ${links.shopUrl}\nYour private dashboard: ${links.ownerUrl}\n(Your access code comes in a separate message.)`;
}

export function whatsappCodeTemplate(portal: ClientPortal): string {
  return `🔐 ${portal.businessName} — access code for your dashboard (sent separately, never share in links). You'll set your own code on first login.`;
}

export interface NotificationInput {
  portalId: string | null;
  agencyId: string;
  channel: NotificationChannel;
  template: string;
  recipient: string;
  subject: string;
  body: string;
  now?: number;
}

/** Append a queued message inside an open mutation. */
export function pushNotification(db: PortalsDb, input: NotificationInput): NotificationLogEntry {
  const entry: NotificationLogEntry = {
    id: uid("ntf"),
    portalId: input.portalId,
    agencyId: input.agencyId,
    channel: input.channel,
    template: input.template,
    recipient: input.recipient,
    subject: input.subject,
    body: input.body,
    status: "queued",
    providerMessageId: null,
    error: null,
    createdAt: input.now ?? Date.now(),
    deliveredAt: null,
  };
  db.notifications.push(entry);
  return entry;
}

/** Portal-created burst: links message + separate code message, email + WhatsApp (CP-10). */
export function queuePortalNotifications(db: PortalsDb, portal: ClientPortal, now: number, origin: string): void {
  const links = emailLinksTemplate(portal, origin);
  const code = emailCodeTemplate(portal);
  if (portal.email) {
    pushNotification(db, {
      portalId: portal.id,
      agencyId: portal.agencyId,
      channel: "email",
      template: "portal_ready_links",
      recipient: portal.email,
      subject: links.subject,
      body: links.body,
      now,
    });
    pushNotification(db, {
      portalId: portal.id,
      agencyId: portal.agencyId,
      channel: "email",
      template: "portal_ready_code",
      recipient: portal.email,
      subject: code.subject,
      body: code.body,
      now,
    });
  }
  if (portal.phone) {
    pushNotification(db, {
      portalId: portal.id,
      agencyId: portal.agencyId,
      channel: "whatsapp",
      template: "portal_ready_links",
      recipient: portal.phone,
      subject: "Portal ready — links",
      body: whatsappLinksTemplate(portal, origin),
      now,
    });
    pushNotification(db, {
      portalId: portal.id,
      agencyId: portal.agencyId,
      channel: "whatsapp",
      template: "portal_ready_code",
      recipient: portal.phone,
      subject: "Portal ready — access code",
      body: whatsappCodeTemplate(portal),
      now,
    });
  }
}

// ─── Simulated provider delivery ────────────────────────────────────────────

interface DeliveryResult {
  ok: boolean;
  providerMessageId: string | null;
  error: string | null;
}

/** Adapter seam — replace with SES/SendGrid + WhatsApp Cloud API sends. */
function deliver(entry: NotificationLogEntry): DeliveryResult {
  if (!entry.recipient) return { ok: false, providerMessageId: null, error: "No recipient" };
  if (entry.channel === "whatsapp" && !/^\+?[\d\s-]{7,}$/.test(entry.recipient)) {
    return { ok: false, providerMessageId: null, error: "WhatsApp recipient is not a phone number" };
  }
  const prefix = entry.channel === "email" ? "sim-email" : entry.channel === "whatsapp" ? "sim-wa" : "sim-inapp";
  return { ok: true, providerMessageId: `${prefix}-${randomToken(8)}`, error: null };
}

/**
 * Move queued messages through the provider (called after commits and lazily by routes).
 * Email goes out through InsForge when it is configured: those entries stay queued here and are sent by
 * `flushEmailNotifications` (started in the background now, retried by the cron tick). WhatsApp and in-app
 * messages are still simulated; with email unconfigured (local dev, tests) email is simulated as before.
 */
export function flushNotificationQueue(now: number = Date.now()): number {
  let sent = 0;
  let emailPending = false;
  mutatePortalsDb((db) => {
    for (const entry of db.notifications) {
      if (entry.status !== "queued") continue;
      if (entry.channel === "email" && emailConfigured()) { emailPending = true; continue; }
      const result = deliver(entry);
      entry.status = result.ok ? "delivered" : "failed";
      entry.providerMessageId = result.providerMessageId;
      entry.error = result.error;
      entry.deliveredAt = result.ok ? now : null;
      sent++;
    }
  });
  if (emailPending) void flushEmailNotifications(sendEmail, now).catch(() => { /* retried by the cron tick */ });
  return sent;
}

const emailSending = ((globalThis as { __portalEmailSending?: Set<string> }).__portalEmailSending ??= new Set<string>());

/** Sends queued portal emails for real. A failure keeps the entry queued for retry until the attempt limit. */
export async function flushEmailNotifications(send: EmailSender = sendEmail, now: number = Date.now()): Promise<{ sent: number; failed: number }> {
  const todo = getPortalsDb().notifications
    .filter((n) => n.status === "queued" && n.channel === "email" && !emailSending.has(n.id))
    .map((n) => ({ id: n.id, to: n.recipient, subject: n.subject, body: n.body }));
  for (const t of todo) emailSending.add(t.id);
  const results: { id: string; r: Awaited<ReturnType<EmailSender>> }[] = [];
  try {
    for (const t of todo) results.push({ id: t.id, r: await send({ to: t.to, subject: t.subject, text: t.body }) });
  } finally {
    if (results.length) {
      mutatePortalsDb((db) => {
        for (const { id, r } of results) {
          const n = db.notifications.find((x) => x.id === id);
          if (!n) continue;
          n.attempts = (n.attempts ?? 0) + 1;
          if (r.ok) { n.status = "delivered"; n.providerMessageId = r.id ?? "insforge-email"; n.error = null; n.deliveredAt = now; }
          else { n.error = r.error; if (n.attempts >= MAX_EMAIL_ATTEMPTS) n.status = "failed"; }
        }
      });
    }
    for (const t of todo) emailSending.delete(t.id);
  }
  return { sent: results.filter((x) => x.r.ok).length, failed: results.filter((x) => !x.r.ok).length };
}

/** Resend is rate limited (5 resends per portal per hour) and always re-queues fresh messages. */
export function resendPortalNotifications(portalId: string, now: number = Date.now()): { ok: boolean; reason?: string } {
  const state = { ok: false as boolean, reason: undefined as string | undefined };
  mutatePortalsDb((db) => {
    const portal = db.portals.find((p) => p.id === portalId);
    if (!portal) {
      state.reason = "Portal not found.";
      return;
    }
    const recent = db.resendEvents.filter((e) => e.portalId === portalId && now - e.at < RESEND_WINDOW_MS);
    if (recent.length >= RESEND_RATE_LIMIT) {
      state.reason = `Resend limit reached (${RESEND_RATE_LIMIT} per hour). Try again later.`;
      return;
    }
    db.resendEvents.push({ portalId, at: now });
    queuePortalNotifications(db, portal, now, process.env.APP_ORIGIN || "http://localhost:3000");
    state.ok = true;
  });
  return state;
}

export function listNotifications(db: PortalsDb, portalId: string): NotificationLogEntry[] {
  return db.notifications
    .filter((n) => n.portalId === portalId)
    .sort((a, b) => b.createdAt - a.createdAt);
}
