// Inbox: the emails sent to leads from the Inbox, and which conversations have been opened. One document per workspace (ambientDoc), so a
// client's Inbox never holds anything of its provider's. Leads, notes and calls themselves stay in the pipeline; this keeps only what the
// Inbox adds. Server only.

import { ambientDoc } from "@/lib/workspace-context";

export interface InboxMessage {
  id: string;
  leadId: string;
  at: number;
  direction: "out";
  channel: "email";
  to: string;
  subject: string;
  body: string;
  /** Who in the account wrote it. */
  by: string;
  status: "sent" | "failed";
  error?: string;
}
export interface InboxDb { version: 1; messages: InboxMessage[]; reads: Record<string, number>; sent: { day: string; n: number } }

export const MAX_MESSAGES = 5000;
export const MAX_READS = 5000;
const io = ambientDoc("inbox", "INBOX_STORE_PATH", "inbox-store.json");
const own = (o: object, k: string): boolean => Object.prototype.hasOwnProperty.call(o, k);

export function load(): InboxDb {
  const raw = io.read() as Partial<InboxDb> | null;
  const messages = (Array.isArray(raw?.messages) ? raw!.messages : []).filter((m): m is InboxMessage => !!m && typeof m.id === "string" && typeof m.leadId === "string" && Number.isFinite(m.at));
  const reads: Record<string, number> = {};
  if (raw?.reads && typeof raw.reads === "object") for (const [k, v] of Object.entries(raw.reads)) if (Number.isFinite(v) && k.length <= 80) reads[k] = v as number;
  const sent = raw?.sent && typeof raw.sent.day === "string" && Number.isFinite(raw.sent.n) ? { day: raw.sent.day, n: Math.max(0, Math.floor(raw.sent.n)) } : { day: "", n: 0 };
  return { version: 1, messages, reads, sent };
}

export function save(db: InboxDb): void {
  if (db.messages.length > MAX_MESSAGES) db.messages = db.messages.slice(-MAX_MESSAGES);
  const keys = Object.keys(db.reads);
  if (keys.length > MAX_READS) for (const k of keys.sort((a, b) => db.reads[a] - db.reads[b]).slice(0, keys.length - MAX_READS)) delete db.reads[k];
  io.write(db);
}

export const hasRead = (db: InboxDb, leadId: string): number => (own(db.reads, leadId) ? db.reads[leadId] : 0);
