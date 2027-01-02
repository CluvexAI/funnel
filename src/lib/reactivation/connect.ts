// Before a launch: make sure answers can reach us. Without that, follow-ups would go on after someone replies.

import { originOf } from "@/lib/outreach/tokens";
import { twilioAccess } from "@/lib/twilio/actions";
import { listOwned, setSmsWebhook, type Fetch } from "@/lib/twilio/client";
import { currentWorkspace } from "@/lib/workspace-context";
import { checkMailbox, type Fetcher } from "./imap";
import { smsWebhookUrl } from "./links";
import { read } from "./store";

export const publicOrigin = (origin = originOf()): boolean => /^https:\/\//i.test(origin) && !/\/\/(localhost|127\.|\[::1\])/i.test(origin);

/** "" when replies will arrive, otherwise what to fix. Points the Twilio number's incoming texts here. */
export async function connectReplies(id: string, now = Date.now(), deps: { fetch?: Fetch; mail?: Fetcher } = {}): Promise<string> {
  const item = read().items.find((x) => x.id === id);
  if (!item) return ""; // launch() answers for a missing one
  if (item.emailSenderId) {
    const box = await checkMailbox(item.emailSenderId, now, deps.mail);
    if (!box.ok) return box.error;
  }
  if (item.smsFrom) {
    if (!publicOrigin()) return "Set APP_ORIGIN to this site's public https address: Twilio has to reach it to deliver replies.";
    const a = twilioAccess();
    if (!a) return "Connect Twilio first.";
    try {
      const number = (await listOwned(a.creds, deps.fetch)).find((n) => n.phoneNumber === item.smsFrom);
      if (!number) return "The chosen number is not one of your Twilio numbers.";
      await setSmsWebhook(a.creds, number.sid, smsWebhookUrl(currentWorkspace()), deps.fetch);
    } catch (e) {
      return `Twilio could not be set up to deliver replies: ${e instanceof Error ? e.message : "unknown error"}`;
    }
  }
  return "";
}
