// Outreach storage: one document per reseller workspace (ambientDoc). Tests point OUTREACH_STORE_PATH at a temp file.
import { ambientDoc } from "@/lib/workspace-context";
import { emptyDb, type Db } from "./engine";

const io = ambientDoc("outreach", "OUTREACH_STORE_PATH", "outreach-store.json");

export function load(): Db {
  const raw = io.read() as Partial<Db> | null;
  const d = emptyDb();
  if (!raw || typeof raw !== "object") return d;
  const arr = <T,>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);
  return {
    version: 1,
    lists: arr(raw.lists), prospects: arr(raw.prospects), senders: arr(raw.senders), campaigns: arr(raw.campaigns),
    enrollments: arr(raw.enrollments), events: arr(raw.events), tasks: arr(raw.tasks), suppressions: arr(raw.suppressions), deals: arr(raw.deals), crmTasks: arr(raw.crmTasks), team: arr(raw.team), liAccounts: arr(raw.liAccounts), folders: arr(raw.folders), searches: arr(raw.searches), linkedin: arr(raw.linkedin), aiSearch: { day: typeof raw.aiSearch?.day === "string" ? raw.aiSearch.day : "", n: Number(raw.aiSearch?.n) || 0 }, googleSearch: { day: typeof raw.googleSearch?.day === "string" ? raw.googleSearch.day : "", n: Number(raw.googleSearch?.n) || 0 }, network: arr(raw.network), searchLog: arr(raw.searchLog), icps: arr(raw.icps), schedules: arr(raw.schedules), domains: arr(raw.domains),
    capture: { tokenHash: typeof raw.capture?.tokenHash === "string" ? raw.capture.tokenHash : "", listId: typeof raw.capture?.listId === "string" ? raw.capture.listId : "", basis: (["legitimate-interest", "consent", "existing-customer", "unknown"] as const).find((b) => b === raw.capture?.basis) ?? "unknown" },
    identity: { company: typeof raw.identity?.company === "string" ? raw.identity.company : "", address: typeof raw.identity?.address === "string" ? raw.identity.address : "" },
  };
}

/** Read, change, and save only when something changed (a no-op write would make dev recompile in a loop). */
export function mutate<T>(fn: (db: Db) => T): T {
  const db = load();
  const before = JSON.stringify(db);
  const r = fn(db);
  if (JSON.stringify(db) !== before) io.write(db);
  return r;
}

export async function mutateAsync<T>(fn: (db: Db) => Promise<T>): Promise<T> {
  const db = load();
  const before = JSON.stringify(db);
  const r = await fn(db);
  // Re-read just before saving would be safer under concurrency, but a tick is the only async writer and ticks don't overlap per workspace.
  if (JSON.stringify(db) !== before) io.write(db);
  return r;
}
