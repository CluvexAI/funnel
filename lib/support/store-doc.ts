// Fallback backend: the whole support chat as ONE document (InsForge `app_documents` key "support-chat", or a local file when there
// are no InsForge keys). Used only when the InsForge tables aren't reachable (store-db.ts is the real one).

import { docIO } from "@/lib/insforge/doc-store";
import {
  MAX_MESSAGES, MAX_THREADS, cleanText, inboxOrder, newMessageId,
  type PostResult, type SupportBackend, type SupportMessage, type SupportSide, type SupportThread, type ThreadStatus, type ThreadSummary,
} from "./common";

interface Db { version: 1; threads: SupportThread[] }

const io = docIO("support-chat", "SUPPORT_STORE_PATH", "support-store.json");

function load(): Db {
  const raw = io.read() as Partial<Db> | null;
  return { version: 1, threads: Array.isArray(raw?.threads) ? raw!.threads : [] };
}
const save = (db: Db) => io.write(db);

function append(t: SupportThread, from: SupportSide, author: string, text: string, now: number): SupportMessage {
  const m: SupportMessage = { id: newMessageId(), from, author, text, at: now };
  t.messages.push(m);
  if (t.messages.length > MAX_MESSAGES) t.messages.splice(0, t.messages.length - MAX_MESSAGES);
  t.updatedAt = now;
  return m;
}

/** Everything in the document, for the one-time move into the InsForge tables. */
export async function exportDocThreads(): Promise<SupportThread[]> {
  return load().threads;
}

/** Empties the document once its conversations are safely in the tables. */
export async function clearDocThreads(): Promise<void> {
  save({ version: 1, threads: [] });
}

export const docBackend: SupportBackend = {
  async getThread(resellerId) {
    return load().threads.find((t) => t.resellerId === resellerId) ?? null;
  },

  async postFromReseller(who, rawText, now): Promise<PostResult> {
    const text = cleanText(rawText);
    if (!text) return { ok: false, error: "Type a message first.", code: "empty" };
    const db = load();
    let t = db.threads.find((x) => x.resellerId === who.resellerId);
    if (!t) {
      if (db.threads.length >= MAX_THREADS) return { ok: false, error: "Support is busy right now. Please try again later.", code: "full" };
      t = { resellerId: who.resellerId, name: who.name, email: who.email, status: "open", messages: [], adminUnread: 0, resellerUnread: 0, createdAt: now, updatedAt: now };
      db.threads.push(t);
    }
    t.name = who.name || t.name;
    t.email = who.email || t.email;
    t.status = "open";
    const message = append(t, "reseller", t.name || "Reseller", text, now);
    t.adminUnread += 1;
    save(db);
    return { ok: true, message };
  },

  async postFromAdmin(resellerId, author, rawText, now): Promise<PostResult> {
    const text = cleanText(rawText);
    if (!text) return { ok: false, error: "Type a reply first.", code: "empty" };
    const db = load();
    const t = db.threads.find((x) => x.resellerId === resellerId);
    if (!t) return { ok: false, error: "That conversation doesn't exist.", code: "missing" };
    const message = append(t, "admin", author || "Cluvex Support", text, now);
    t.resellerUnread += 1;
    t.adminUnread = 0;
    save(db);
    return { ok: true, message };
  },

  async markRead(resellerId, side) {
    const db = load();
    const t = db.threads.find((x) => x.resellerId === resellerId);
    if (!t) return;
    const key = side === "admin" ? "adminUnread" : "resellerUnread";
    if (t[key] === 0) return;
    t[key] = 0;
    save(db);
  },

  async setStatus(resellerId, status: ThreadStatus) {
    const db = load();
    const t = db.threads.find((x) => x.resellerId === resellerId);
    if (!t) return false;
    t.status = status;
    save(db);
    return true;
  },

  async listThreads() {
    return load().threads
      .map((t): ThreadSummary => {
        const l = t.messages[t.messages.length - 1];
        return { resellerId: t.resellerId, name: t.name, email: t.email, status: t.status, adminUnread: t.adminUnread, updatedAt: t.updatedAt, last: l ? { from: l.from, text: l.text.slice(0, 140), at: l.at } : null, count: t.messages.length };
      })
      .sort(inboxOrder);
  },

  async unreadForAdmin() {
    return load().threads.reduce((n, t) => n + (t.adminUnread > 0 ? 1 : 0), 0);
  },
};
