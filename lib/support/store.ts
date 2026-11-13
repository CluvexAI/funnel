// Technical Support chat between resellers and the admin technical team, one conversation per reseller. The conversations live
// in the InsForge database: tables `support_threads` / `support_messages` (store-db.ts, created by migrations/010_support_chat.sql).
// Until those tables exist on the project — and on a machine with no InsForge keys at all — a JSON document is used instead
// (store-doc.ts; on InsForge that is the `app_documents` row "support-chat"). The moment the tables appear, the document's
// conversations are moved into them and the tables take over. The routes decide who may call what: a reseller only ever
// touches their own thread, admins see all.

import { dbBackend, importThreads, tablesReady } from "./store-db";
import { clearDocThreads, docBackend, exportDocThreads } from "./store-doc";
import type { PostResult, SupportBackend, SupportSide, SupportThread, ThreadStatus, ThreadSummary } from "./common";

export * from "./common";

const configured = (): boolean => !!(process.env.INSFORGE_URL && process.env.INSFORGE_API_KEY) && !process.env.VITEST && process.env.NODE_ENV !== "test";

const RECHECK_MS = 5 * 60_000;
let probe: { ok: boolean; at: number } | null = null;

/** Where conversations are kept right now: the InsForge tables when they exist, the document otherwise. */
async function backend(): Promise<SupportBackend> {
  if (!configured()) return docBackend;
  if (probe?.ok) return dbBackend;
  if (probe && Date.now() - probe.at < RECHECK_MS) return docBackend;
  const ok = await tablesReady();
  if (!ok) {
    probe = { ok: false, at: Date.now() };
    console.warn("[support] The InsForge tables support_threads / support_messages don't exist yet — run migrations/010_support_chat.sql. Using the document store meanwhile.");
    return docBackend;
  }
  // Tables are there: bring over anything written to the document while they weren't, then switch.
  const legacy = await exportDocThreads();
  if (legacy.length > 0) {
    await importThreads(legacy);
    await clearDocThreads();
  }
  probe = { ok: true, at: Date.now() };
  return dbBackend;
}

/** Which store is in use — "database" (InsForge tables), "document" (fallback), for diagnostics. */
export async function supportStorage(): Promise<"database" | "document"> {
  return (await backend()) === dbBackend ? "database" : "document";
}

export const getThread = async (resellerId: string): Promise<SupportThread | null> => (await backend()).getThread(resellerId);

/** A reseller writes to the technical team. Creates their thread on first use and reopens a resolved one. */
export const postFromReseller = async (who: { resellerId: string; name: string; email: string }, rawText: unknown, now = Date.now()): Promise<PostResult> => (await backend()).postFromReseller(who, rawText, now);

/** The technical team answers a reseller. */
export const postFromAdmin = async (resellerId: string, author: string, rawText: unknown, now = Date.now()): Promise<PostResult> => (await backend()).postFromAdmin(resellerId, author, rawText, now);

/** Marks everything the given side was waiting to read as read. Writes only when something changed. */
export const markRead = async (resellerId: string, side: SupportSide): Promise<void> => (await backend()).markRead(resellerId, side);

export const setStatus = async (resellerId: string, status: ThreadStatus): Promise<boolean> => (await backend()).setStatus(resellerId, status);

/** Inbox order: conversations waiting for the team first, then newest activity. */
export const listThreads = async (): Promise<ThreadSummary[]> => (await backend()).listThreads();

export const unreadForAdmin = async (): Promise<number> => (await backend()).unreadForAdmin();
