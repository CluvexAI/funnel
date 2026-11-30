// The real home of the Technical Support chat: InsForge tables `support_threads` (one row per reseller conversation, with the
// unread counters and a preview of the last message) and `support_messages` (one row per message). Every message is its own
// INSERT, so two people writing at the same moment can never overwrite each other's messages (the old single-document store
// rewrote the whole chat on every write). Accessed only with the server-side admin key; RLS is on with no policies.
// See migrations/010_support_chat.sql.

import { createAdminClient } from "@insforge/sdk";
import {
  MAX_MESSAGES, cleanText, inboxOrder, newMessageId,
  type PostResult, type SupportBackend, type SupportMessage, type SupportSide, type SupportThread, type ThreadStatus, type ThreadSummary,
} from "./common";

const THREADS = "support_threads";
const MESSAGES = "support_messages";

interface ThreadRow {
  reseller_id: string;
  name: string;
  email: string;
  status: ThreadStatus;
  admin_unread: number;
  reseller_unread: number;
  last_from: SupportSide | null;
  last_text: string;
  last_at: number;
  message_count: number;
  created_at: number;
  updated_at: number;
}
interface MessageRow { id: string; reseller_id: string; from_side: SupportSide; author: string; body: string; at: number }

const db = () => createAdminClient({ baseUrl: process.env.INSFORGE_URL!, apiKey: process.env.INSFORGE_API_KEY! }).database;

const num = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

function fail(error: unknown): never {
  throw new Error(String((error as { message?: unknown } | null)?.message ?? error));
}

async function threadRow(resellerId: string): Promise<ThreadRow | null> {
  const { data, error } = await db().from(THREADS).select("*").eq("reseller_id", resellerId).limit(1);
  if (error) fail(error);
  const r = ((data ?? []) as ThreadRow[])[0];
  return r ? { ...r, admin_unread: num(r.admin_unread), reseller_unread: num(r.reseller_unread), last_at: num(r.last_at), message_count: num(r.message_count), created_at: num(r.created_at), updated_at: num(r.updated_at) } : null;
}

const toMessage = (m: MessageRow): SupportMessage => ({ id: m.id, from: m.from_side, author: m.author, text: m.body, at: num(m.at) });

/** What the thread row says after a message: preview, count and time. */
const afterMessage = (m: SupportMessage, count: number) => ({ last_from: m.from, last_text: m.text.slice(0, 140), last_at: m.at, message_count: count, updated_at: m.at });

async function insertMessage(resellerId: string, from: SupportSide, author: string, text: string, now: number): Promise<SupportMessage> {
  const message: SupportMessage = { id: newMessageId(), from, author, text, at: now };
  const { error } = await db().from(MESSAGES).insert([{ id: message.id, reseller_id: resellerId, from_side: from, author, body: text, at: now }]);
  if (error) fail(error);
  return message;
}

/** Are the tables there? (False until migrations/010_support_chat.sql has been run on the InsForge project.) */
export async function tablesReady(): Promise<boolean> {
  try {
    const t = await db().from(THREADS).select("reseller_id").limit(1);
    const m = await db().from(MESSAGES).select("id").limit(1);
    return !t.error && !m.error;
  } catch {
    return false;
  }
}

/**
 * One-time move of conversations kept in the fallback document into the tables. Safe to repeat: a message already in the table
 * (same id) is skipped, so nothing is ever duplicated or lost.
 */
export async function importThreads(threads: SupportThread[]): Promise<void> {
  for (const t of threads) {
    if (t.messages.length === 0) continue;
    const newest = t.messages[t.messages.length - 1];
    const existing = await threadRow(t.resellerId);
    if (!existing) {
      const { error } = await db().from(THREADS).insert([{
        reseller_id: t.resellerId, name: t.name, email: t.email, status: t.status, admin_unread: t.adminUnread, reseller_unread: t.resellerUnread,
        last_from: newest.from, last_text: newest.text.slice(0, 140), last_at: newest.at, message_count: 0, created_at: t.createdAt, updated_at: t.updatedAt,
      }]);
      if (error && !(await threadRow(t.resellerId))) fail(error);
    }
    const { data, error: idsError } = await db().from(MESSAGES).select("id").eq("reseller_id", t.resellerId).limit(100000);
    if (idsError) fail(idsError);
    const have = new Set(((data ?? []) as { id: string }[]).map((r) => r.id));
    const missing = t.messages.filter((m) => !have.has(m.id));
    if (missing.length === 0) continue;
    const { error } = await db().from(MESSAGES).insert(missing.map((m) => ({ id: m.id, reseller_id: t.resellerId, from_side: m.from, author: m.author, body: m.text, at: m.at })));
    if (error) fail(error);
    const row = await threadRow(t.resellerId);
    const count = (row?.message_count ?? 0) + missing.length;
    const patch: Record<string, unknown> = { message_count: count };
    if (existing) {
      // The table already had this conversation: the moved messages that nobody has read yet are added to its counters.
      patch.admin_unread = (row?.admin_unread ?? 0) + missing.filter((m) => m.from === "reseller").length;
      patch.reseller_unread = (row?.reseller_unread ?? 0) + missing.filter((m) => m.from === "admin").length;
    }
    if (!row || newest.at >= row.last_at) Object.assign(patch, { last_from: newest.from, last_text: newest.text.slice(0, 140), last_at: newest.at, updated_at: Math.max(newest.at, row?.updated_at ?? 0) });
    const { error: upError } = await db().from(THREADS).update(patch).eq("reseller_id", t.resellerId);
    if (upError) fail(upError);
  }
}

export const dbBackend: SupportBackend = {
  async getThread(resellerId) {
    const row = await threadRow(resellerId);
    if (!row) return null;
    // The newest MAX_MESSAGES, oldest first (older ones stay in the table).
    const { data, error } = await db().from(MESSAGES).select("*").eq("reseller_id", resellerId).order("at", { ascending: false }).limit(MAX_MESSAGES);
    if (error) fail(error);
    const messages = ((data ?? []) as MessageRow[]).map(toMessage).reverse();
    return {
      resellerId: row.reseller_id, name: row.name, email: row.email, status: row.status, messages,
      adminUnread: row.admin_unread, resellerUnread: row.reseller_unread, createdAt: row.created_at, updatedAt: row.updated_at,
    } satisfies SupportThread;
  },

  async postFromReseller(who, rawText, now): Promise<PostResult> {
    const text = cleanText(rawText);
    if (!text) return { ok: false, error: "Type a message first.", code: "empty" };

    let row = await threadRow(who.resellerId);
    if (!row) {
      const fresh = { reseller_id: who.resellerId, name: who.name, email: who.email, status: "open", admin_unread: 0, reseller_unread: 0, last_from: null, last_text: "", last_at: 0, message_count: 0, created_at: now, updated_at: now };
      const { error } = await db().from(THREADS).insert([fresh]);
      // Two first messages at the same instant: the other one created the row, which is all we needed.
      if (error) {
        row = await threadRow(who.resellerId);
        if (!row) fail(error);
      } else {
        row = fresh as ThreadRow;
      }
    }
    const message = await insertMessage(who.resellerId, "reseller", who.name || row.name || "Reseller", text, now);
    const { error } = await db().from(THREADS).update({
      name: who.name || row.name, email: who.email || row.email, status: "open",
      admin_unread: row.admin_unread + 1, ...afterMessage(message, row.message_count + 1),
    }).eq("reseller_id", who.resellerId);
    if (error) fail(error);
    return { ok: true, message };
  },

  async postFromAdmin(resellerId, author, rawText, now): Promise<PostResult> {
    const text = cleanText(rawText);
    if (!text) return { ok: false, error: "Type a reply first.", code: "empty" };
    const row = await threadRow(resellerId);
    if (!row) return { ok: false, error: "That conversation doesn't exist.", code: "missing" };
    const message = await insertMessage(resellerId, "admin", author || "Cluvex Support", text, now);
    const { error } = await db().from(THREADS).update({ reseller_unread: row.reseller_unread + 1, admin_unread: 0, ...afterMessage(message, row.message_count + 1) }).eq("reseller_id", resellerId);
    if (error) fail(error);
    return { ok: true, message };
  },

  async markRead(resellerId, side) {
    const row = await threadRow(resellerId);
    if (!row) return;
    const key = side === "admin" ? "admin_unread" : "reseller_unread";
    if (row[key] === 0) return;
    const { error } = await db().from(THREADS).update({ [key]: 0 }).eq("reseller_id", resellerId);
    if (error) fail(error);
  },

  async setStatus(resellerId, status) {
    const { data, error } = await db().from(THREADS).update({ status }).eq("reseller_id", resellerId).select("reseller_id");
    if (error) fail(error);
    return (data ?? []).length > 0;
  },

  async listThreads() {
    const { data, error } = await db().from(THREADS).select("*").order("updated_at", { ascending: false }).limit(5000);
    if (error) fail(error);
    return ((data ?? []) as ThreadRow[])
      .map((r): ThreadSummary => ({
        resellerId: r.reseller_id, name: r.name, email: r.email, status: r.status, adminUnread: num(r.admin_unread), updatedAt: num(r.updated_at),
        last: r.last_from ? { from: r.last_from, text: r.last_text, at: num(r.last_at) } : null, count: num(r.message_count),
      }))
      .sort(inboxOrder);
  },

  async unreadForAdmin() {
    const { data, error } = await db().from(THREADS).select("reseller_id").gt("admin_unread", 0).limit(5000);
    if (error) fail(error);
    return (data ?? []).length;
  },
};
