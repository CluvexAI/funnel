// The two ways out: a text through the workspace's Twilio number, an email through one of its Outreach mailboxes. Nothing is
// sent unless this server is explicitly told to (REACTIVATION_SENDING=1): a local copy shares the live data.

import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { sendCampaignMail } from "@/lib/outreach/mailer";
import { isConnected } from "@/lib/outreach/model";
import { load as loadOutreach, mutate as mutateOutreach } from "@/lib/outreach/store";
import { toHtml, withUnsubscribe } from "@/lib/outreach/template";
import { originOf } from "@/lib/outreach/tokens";
import { allowedToday } from "@/lib/outreach/warmup";
import { sessionSecret } from "@/lib/security/secrets";
import { checkLimit } from "@/lib/twilio/activity";
import { message, twilioAccess } from "@/lib/twilio/actions";
import type { Job, SendResult } from "./engine";
import { trackLinks } from "./links";
import type { Channel, Reactivation } from "./types";

export const sendingOn = (env: NodeJS.ProcessEnv = process.env): boolean => env.REACTIVATION_SENDING === "1";

const sig = (id: string) => createHmac("sha256", sessionSecret(["SESSION_SECRET", "TOKEN_ENC_KEY"])).update(`reactivation:u:${id}`).digest("base64url").slice(0, 24);
export const unsubToken = (enrollmentId: string): string => `${enrollmentId}.${sig(enrollmentId)}`;
export function readUnsubToken(token: string): string | null {
  const i = token.lastIndexOf(".");
  if (i < 1) return null;
  const id = token.slice(0, i), a = Buffer.from(token.slice(i + 1)), b = Buffer.from(sig(id));
  return a.length === b.length && timingSafeEqual(a, b) ? id : null;
}

/** Why this channel cannot be used at all, or "". */
export function channelProblem(item: Reactivation, channel: Channel): string {
  if (channel === "sms") {
    const a = twilioAccess();
    return !a ? "Connect Twilio first." : a.config.phoneNumber !== item.smsFrom ? "The chosen number is no longer your Twilio number." : "";
  }
  const db = loadOutreach();
  const s = db.senders.find((x) => x.id === item.emailSenderId);
  if (!s) return "The chosen mailbox no longer exists.";
  if (s.paused || !isConnected(s)) return "The chosen mailbox is paused or its login has not been checked. Fix it in Outreach.";
  if (process.env.NODE_ENV === "production" && /\/\/(localhost|127\.0\.0\.1)/.test(originOf())) return "Set APP_ORIGIN to this site's public address first: the unsubscribe link needs it.";
  return db.identity.address ? "" : "Add your business postal address in Outreach: every marketing email must carry it.";
}

/** False while a limit is reached. These people simply wait. */
export function channelReady(item: Reactivation, channel: Channel, now: number): boolean {
  if (!(channel === "sms" ? item.smsFrom : item.emailSenderId) || channelProblem(item, channel)) return false;
  if (channel === "sms") return checkLimit("sms", now).ok;
  const s = loadOutreach().senders.find((x) => x.id === item.emailSenderId)!;
  return (s.sentToday.day === new Date(now).toISOString().slice(0, 10) ? s.sentToday.n : 0) < allowedToday(s, now);
}

export type Sender = (item: Reactivation, job: Job, now: number) => Promise<SendResult>;

export const deliver: Sender = async (item, job, now) => {
  if (!sendingOn()) return { ok: false, error: "Sending is off on this server.", permanent: false };
  const problem = channelProblem(item, job.channel);
  if (problem) return { ok: false, error: problem, permanent: false };

  if (job.channel === "sms") {
    // `consent` was confirmed by the owner when they launched.
    const r = await message({ channel: "sms", to: job.to, from: item.smsFrom, body: trackLinks(job.enrollmentId, job.body), consent: true });
    if (r.ok) return { ok: true, id: r.sid };
    const optedOut = /unsubscribed recipient|21610/i.test(r.error);
    return { ok: false, error: r.error, optedOut, permanent: optedOut || /not a (valid|mobile)|invalid 'to'/i.test(r.error) };
  }

  const db = loadOutreach();
  const sender = db.senders.find((x) => x.id === item.emailSenderId)!;
  const url = `${originOf()}/api/unsub/${encodeURIComponent(unsubToken(job.enrollmentId))}`;
  const text = withUnsubscribe(trackLinks(job.enrollmentId, job.body), url, [db.identity.company, db.identity.address].filter(Boolean).join(", "));
  const messageId = `<${randomUUID()}@${sender.fromEmail.split("@")[1] ?? "localhost"}>`;
  const r = await sendCampaignMail({ to: job.to, subject: job.subject, text, html: toHtml(text), messageId, unsubscribeUrl: url, sender });
  if (!r.ok) return { ok: false, error: r.error, permanent: r.permanent };
  const day = new Date(now).toISOString().slice(0, 10);
  mutateOutreach((d) => { const s = d.senders.find((x) => x.id === sender.id); if (s) s.sentToday = { day, n: (s.sentToday.day === day ? s.sentToday.n : 0) + 1 }; });
  return { ok: true, id: messageId };
};
