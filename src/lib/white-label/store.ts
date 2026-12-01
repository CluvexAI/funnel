// Tool Library data: each reseller's white-label brand, their client accounts, and the payments they note for their own books.
// One platform document (InsForge `app_documents`, key "white-label"); every read and write is keyed by the reseller's workspace id,
// and the services below never take that id from a request.

import { randomBytes } from "node:crypto";
import { docIO } from "@/lib/insforge/doc-store";

export const WL = {
  TRIAL_DAYS: 30,
  /** What the reseller pays the platform to keep one client live for a year. */
  YEAR_CREDITS: 1500,
  GRACE_DAYS: 7,
  RENEWAL_SOON_DAYS: 30,
  DAY: 86_400_000,
} as const;

export interface WlBrand {
  slug: string;
  name: string;
  logoUrl: string;
  /** #RRGGBB, or "" for the platform default. */
  accent: string;
  tagline: string;
  bullets: string[];
  whatsapp: string;
  phone: string;
  email: string;
  website: string;
  /** The reseller's postal address, shown in "Powered by" on a client's dashboard. */
  address: string;
}

export type WlState = "trial" | "paid" | "paused" | "archived" | "deleted";

export interface WlClient {
  id: string;
  /** In the portal link (`?c=`): a hint, never a credential. */
  publicId: string;
  /** The reseller workspace that sold it. */
  resellerWs: string;
  /** The client's own workspace (its data silo). */
  workspaceId: string;
  userId: string;
  clientName: string;
  businessName: string;
  loginEmail: string;
  phone: string;
  city: string;
  category: string;
  /** What the reseller charges the client: informational. */
  pricePerYear: number | null;
  /** "" = the reseller's brand accent. */
  accent: string;
  /** The dashboard's inside colours (a scheme id from lib/theme/schemes.ts: page, panels, text); "" = the platform's own look. */
  internal?: string;
  /** Show "Powered by" (the reseller's name, address and contact details) on this client's dashboard. On unless switched off. */
  poweredBy?: boolean;
  /** Set by a platform admin: the account is switched off whatever its dates say, until an admin unblocks it. The reseller cannot lift it. */
  adminBlocked?: boolean;
  /** Set by a platform admin: access runs at least until this time (more days after the trial or paid year ended, or an unblock). */
  adminUntil?: number;
  notes: string;
  tools: string[];
  state: WlState;
  trialEndsAt: number;
  termStart: number | null;
  termEnd: number | null;
  /** Reseller-set end of access; null = none. */
  accessExpiresAt: number | null;
  createdAt: number;
  firstSignedInAt: number | null;
  welcomeSentAt: number | null;
}

export interface WlPayment { id: string; clientId: string; resellerWs: string; amount: number; paidOn: string; method: string; note: string; createdAt: number }

interface Db { version: 1; brands: Record<string, WlBrand>; clients: WlClient[]; payments: WlPayment[] }

const io = docIO("white-label", "WHITE_LABEL_STORE_PATH", "white-label-store.json");

const arr = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);
export function loadWl(): Db {
  let raw: Partial<Db> | null = null;
  try { raw = io.read() as Partial<Db> | null; } catch { /* empty */ }
  return {
    version: 1,
    brands: raw?.brands && typeof raw.brands === "object" ? raw.brands : {},
    clients: arr<WlClient>(raw?.clients),
    payments: arr<WlPayment>(raw?.payments),
  };
}
export const saveWl = (db: Db): void => io.write(db);
export function mutateWl<T>(fn: (db: Db) => T): T { const db = loadWl(); const out = fn(db); saveWl(db); return out; }

export const newWlId = (prefix: string): string => `${prefix}_${randomBytes(7).toString("base64url")}`;
