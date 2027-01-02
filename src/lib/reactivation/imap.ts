// Reads replies from the mailbox a reactivation sends from. The mailbox is opened read-only: nothing is marked, moved or
// deleted. The login is the same one Outreach sends with (an app password works for both).

import { ImapFlow } from "imapflow";
import type { Sender } from "@/lib/outreach/model";
import { load as loadOutreach } from "@/lib/outreach/store";
import { receiveEmail, type Email } from "./replies";
import { mutate, read } from "./store";

const MAX_PER_CHECK = 100;
const MAX_TEXT_BYTES = 20_000;

export function imapHost(smtpHost: string): string {
  const h = smtpHost.trim().toLowerCase();
  if (h === "smtp.office365.com" || h === "smtp-mail.outlook.com") return "outlook.office365.com";
  return h.replace(/^smtp[-.]?(mail\.)?/, "imap.");
}

/** Our own footer and the quoted message they are answering are not part of what they said. */
export function replyText(raw: string): string {
  const lines = raw.replace(/\r/g, "").split("\n");
  const cut = lines.findIndex((l) => /^\s*>/.test(l) || /^\s*On .+wrote:\s*$/.test(l) || /^-{2,}\s*Original Message/i.test(l) || /^From: .+@/.test(l));
  return (cut < 0 ? lines : lines.slice(0, cut)).join("\n").trim();
}

export interface RawMail { uid: number; from: string; subject: string; messageId: string; headers: string; text: string }

export function toEmail(m: RawMail): Email {
  const head = m.headers.replace(/\r?\n[ \t]+/g, " "); // folded header lines
  const header = (name: string) => new RegExp(`^${name}:\\s*(.*)$`, "im").exec(head)?.[1]?.trim() ?? "";
  const autoSubmitted = header("auto-submitted").toLowerCase();
  const bounce = /^(mailer-daemon|postmaster)@/i.test(m.from) || /report-type="?delivery-status/i.test(header("content-type"));
  const auto = (autoSubmitted !== "" && autoSubmitted !== "no") || /bulk|list|junk|auto_reply/i.test(header("precedence"))
    || header("x-autoreply") !== "" || /^(automatic reply|auto[- ]?reply|out of (the )?office)/i.test(m.subject);
  return { from: m.from, subject: m.subject, text: replyText(m.text), messageId: m.messageId, refersTo: `${header("in-reply-to")} ${header("references")}`.match(/<[^<>\s]+>/g) ?? [], bounce, auto };
}

export interface Fetched { uidValidity: string; lastUid: number; mails: RawMail[] }
export type Fetcher = (sender: Sender, after: { uidValidity: string; lastUid: number } | null, since: Date) => Promise<Fetched>;

const client = (s: Sender) => new ImapFlow({ host: imapHost(s.host), port: 993, secure: true, auth: { user: s.user, pass: s.pass.replace(/\s+/g, "") }, logger: false, connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 25_000 });

function textPart(node: { type?: string; part?: string; childNodes?: unknown[] } | undefined): string | null {
  if (!node) return null;
  if (node.type === "text/plain") return node.part ?? "1";
  for (const child of (node.childNodes ?? []) as (typeof node)[]) { const found = textPart(child); if (found) return found; }
  return node.type === "text/html" ? node.part ?? "1" : null;
}

export const fetchMail: Fetcher = async (sender, after, since) => {
  if (process.env.VITEST || process.env.NODE_ENV === "test") throw new Error("Reading mail is off under test.");
  const c = client(sender);
  c.on("error", () => undefined); // a dropped connection must not crash the server
  await c.connect();
  try {
    const lock = await c.getMailboxLock("INBOX", { readOnly: true });
    try {
      const box = c.mailbox as { uidValidity: bigint; uidNext: number };
      const uidValidity = String(box.uidValidity);
      const known = after && after.uidValidity === uidValidity ? after.lastUid : null;
      const found = (await c.search(known !== null ? { uid: `${known + 1}:*` } : { since }, { uid: true })) || [];
      const uids = found.filter((u) => u > (known ?? 0)).sort((a, b) => a - b).slice(0, MAX_PER_CHECK);
      const mails: RawMail[] = [];
      const list = uids.length ? await c.fetchAll(uids.join(","), { envelope: true, bodyStructure: true, headers: ["in-reply-to", "references", "auto-submitted", "precedence", "x-autoreply", "content-type"] }, { uid: true }) : [];
      for (const msg of list) {
        const part = textPart(msg.bodyStructure as Parameters<typeof textPart>[0]);
        let text = "";
        const dl = part ? await c.download(String(msg.uid), part, { uid: true, maxBytes: MAX_TEXT_BYTES }) : null;
        if (dl?.content) {
          const chunks: Buffer[] = [];
          for await (const chunk of dl.content) chunks.push(Buffer.from(chunk as Buffer));
          text = Buffer.concat(chunks).toString("utf8").replace(/<(br|\/p|\/div)[^>]*>/gi, "\n").replace(/<[^>]+>/g, "");
        }
        mails.push({ uid: msg.uid, from: msg.envelope?.from?.[0]?.address ?? "", subject: msg.envelope?.subject ?? "", messageId: msg.envelope?.messageId ?? `uid-${uidValidity}-${msg.uid}`, headers: msg.headers?.toString("utf8") ?? "", text });
      }
      // With nothing found, remember where the mailbox ends so the next check starts there.
      return { uidValidity, lastUid: uids.at(-1) ?? known ?? Math.max(0, box.uidNext - 1), mails };
    } finally { lock.release(); }
  } finally { await c.logout().catch(() => undefined); }
};

const DAY = 86_400_000;

/** Reads new mail and acts on it. False when the mailbox could not be read: the caller must then hold its follow-ups. */
export async function checkMailbox(senderId: string, now = Date.now(), fetch: Fetcher = fetchMail): Promise<{ ok: true } | { ok: false; error: string }> {
  const sender = loadOutreach().senders.find((s) => s.id === senderId);
  if (!sender) return { ok: false, error: "The chosen mailbox no longer exists." };
  const state = read().mailboxes[senderId];
  try {
    const out = await fetch(sender, state?.uidValidity ? state : null, new Date(now - DAY));
    for (const mail of out.mails) receiveEmail(toEmail(mail), now);
    mutate((db) => { db.mailboxes[senderId] = { uidValidity: out.uidValidity, lastUid: out.lastUid, checkedAt: now, error: "" }; });
    return { ok: true };
  } catch (e) {
    const error = `Replies cannot be read from ${sender.fromEmail}: ${(e instanceof Error ? e.message : String(e)).slice(0, 160)}. Check that IMAP is switched on for this mailbox.`;
    mutate((db) => { db.mailboxes[senderId] = { uidValidity: state?.uidValidity ?? "", lastUid: state?.lastUid ?? 0, checkedAt: now, error }; });
    return { ok: false, error };
  }
}
