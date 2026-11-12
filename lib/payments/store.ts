// Payments — file-backed persistence (.data/payments-store.json, override with PAYMENTS_STORE_PATH).
// Holds the gateway secrets: they are only ever read server-side and never returned to the browser.

import { ambientDoc, collectElsewhere } from "@/lib/workspace-context";
import {
  defaultGatewaySettings, newId, slugify,
  type GatewayId, type GatewaySettings, type PayLink, type Transaction,
} from "./shared";

interface PaymentsDb { version: 1; settings: GatewaySettings; links: PayLink[]; transactions: Transaction[] }

const io = ambientDoc("payments", "PAYMENTS_STORE_PATH", "payments-store.json");
const emptyDb = (): PaymentsDb => ({ version: 1, settings: defaultGatewaySettings(), links: [], transactions: [] });

function read(): PaymentsDb {
  try {
    const raw = io.read();
    if (raw == null) return emptyDb();
    const p = raw as Partial<PaymentsDb>;
    const d = defaultGatewaySettings();
    return {
      version: 1,
      settings: {
        razorpay: { ...d.razorpay, ...(p.settings?.razorpay ?? {}) },
        stripe: { ...d.stripe, ...(p.settings?.stripe ?? {}) },
        paypal: { ...d.paypal, ...(p.settings?.paypal ?? {}) },
        cod: { ...d.cod, ...(p.settings?.cod ?? {}) },
        defaultGateway: p.settings?.defaultGateway === "stripe" || p.settings?.defaultGateway === "paypal" ? p.settings.defaultGateway : "razorpay",
      },
      links: Array.isArray(p.links) ? p.links : [],
      transactions: Array.isArray(p.transactions) ? p.transactions : [],
    };
  } catch { return emptyDb(); }
}

function write(db: PaymentsDb): void {
  io.write(db);
}

function mutate<T>(fn: (db: PaymentsDb) => T): T {
  const db = read();
  const before = JSON.stringify(db);
  const r = fn(db);
  if (JSON.stringify(db) !== before) write(db); // no-op writes would make dev recompile in a loop
  return r;
}

// ─── Gateways ────────────────────────────────────────────────────────────────

export const getGatewaySettings = (): GatewaySettings => read().settings;

/** Merges a validated patch. Saving new keys switches that gateway on (unless `enabled` says otherwise). */
export function saveGatewaySettings(patch: { razorpay?: Partial<GatewaySettings["razorpay"]>; stripe?: Partial<GatewaySettings["stripe"]>; paypal?: Partial<GatewaySettings["paypal"]>; cod?: Partial<GatewaySettings["cod"]>; defaultGateway?: GatewayId }): GatewaySettings {
  return mutate((db) => {
    const s = db.settings;
    if (patch.razorpay) {
      const hadKeys = Boolean(s.razorpay.keyId && s.razorpay.keySecret);
      Object.assign(s.razorpay, patch.razorpay);
      if (!hadKeys && s.razorpay.keyId && s.razorpay.keySecret && patch.razorpay.enabled === undefined) s.razorpay.enabled = true;
    }
    if (patch.stripe) {
      const hadKeys = Boolean(s.stripe.secretKey);
      Object.assign(s.stripe, patch.stripe);
      if (!hadKeys && s.stripe.secretKey && patch.stripe.enabled === undefined) s.stripe.enabled = true;
    }
    if (patch.paypal) {
      const hadKeys = Boolean(s.paypal.clientId && s.paypal.clientSecret);
      Object.assign(s.paypal, patch.paypal);
      if (!hadKeys && s.paypal.clientId && s.paypal.clientSecret && patch.paypal.enabled === undefined) s.paypal.enabled = true;
    }
    if (patch.cod) Object.assign(s.cod, patch.cod);
    if (patch.defaultGateway) s.defaultGateway = patch.defaultGateway;
    return { ...s, razorpay: { ...s.razorpay }, stripe: { ...s.stripe }, paypal: { ...s.paypal }, cod: { ...s.cod } };
  });
}

export function disconnectGateway(g: GatewayId): GatewaySettings {
  return mutate((db) => {
    const d = defaultGatewaySettings();
    if (g === "razorpay") db.settings.razorpay = d.razorpay; else if (g === "paypal") db.settings.paypal = d.paypal; else db.settings.stripe = d.stripe;
    return db.settings;
  });
}

// ─── Pay links ───────────────────────────────────────────────────────────────

const uniqueSlug = (db: PaymentsDb, wanted: string, selfId?: string): string => {
  const taken = new Set([...db.links.filter((l) => l.id !== selfId).map((l) => l.slug), ...collectElsewhere(() => read().links.map((l) => l.slug))]);
  const base = slugify(wanted) || "pay";
  if (!taken.has(base)) return base;
  let i = 2;
  while (taken.has(`${base}-${i}`)) i++;
  return `${base}-${i}`;
};

export const listLinks = (): PayLink[] => read().links.slice().sort((a, b) => b.createdAt - a.createdAt);
export const getLink = (id: string): PayLink | null => read().links.find((l) => l.id === id) ?? null;
export const getLinkBySlug = (slug: string): PayLink | null => read().links.find((l) => l.slug === slug) ?? null;

export function createLink(input: Omit<PayLink, "id" | "slug" | "createdAt" | "updatedAt"> & { slug?: string }): PayLink {
  return mutate((db) => {
    const now = Date.now();
    const { slug, ...rest } = input;
    const link: PayLink = { ...rest, id: newId("pay"), slug: uniqueSlug(db, slug || rest.title), createdAt: now, updatedAt: now };
    db.links.push(link);
    return { ...link };
  });
}

export function updateLink(id: string, patch: Partial<PayLink>): PayLink | null {
  return mutate((db) => {
    const l = db.links.find((x) => x.id === id);
    if (!l) return null;
    const { slug, ...rest } = patch;
    Object.assign(l, rest);
    if (slug) l.slug = uniqueSlug(db, slug, id);
    l.updatedAt = Date.now();
    return { ...l };
  });
}

export function deleteLink(id: string): boolean {
  return mutate((db) => { const n = db.links.length; db.links = db.links.filter((l) => l.id !== id); return db.links.length < n; });
}

// ─── Transactions ────────────────────────────────────────────────────────────

/** Records a verified payment. Idempotent on (gateway, providerPaymentId) so a page refresh never double-counts. */
export function recordTransaction(t: Omit<Transaction, "id" | "createdAt">): Transaction {
  return mutate((db) => {
    const dup = t.providerPaymentId ? db.transactions.find((x) => x.gateway === t.gateway && x.providerPaymentId === t.providerPaymentId) : undefined;
    if (dup) return { ...dup };
    const tx: Transaction = { ...t, id: newId("txn"), createdAt: Date.now() };
    db.transactions.push(tx);
    if (db.transactions.length > 20000) db.transactions.shift();
    return { ...tx };
  });
}

export const getTransaction = (id: string): Transaction | null => read().transactions.find((t) => t.id === id) ?? null;

/** An open manual order for the same buyer + item, so pressing "Place order" twice doesn't create duplicates. */
export const findPendingManual = (refId: string, email: string): Transaction | null =>
  read().transactions.find((t) => t.gateway === "cod" && t.status === "pending" && t.refId === refId && t.customerEmail.toLowerCase() === email.toLowerCase()) ?? null;

/** Marks a pending manual order as paid. Returns the updated transaction (or null if it isn't pending). */
export function markTransactionPaid(id: string): Transaction | null {
  return mutate((db) => {
    const t = db.transactions.find((x) => x.id === id);
    if (!t || t.status !== "pending") return null;
    t.status = "paid";
    return { ...t };
  });
}

/** Cancels (removes) a pending manual order. Paid transactions are never deleted. */
export function cancelPendingTransaction(id: string): Transaction | null {
  return mutate((db) => {
    const i = db.transactions.findIndex((x) => x.id === id && x.status === "pending");
    if (i < 0) return null;
    return db.transactions.splice(i, 1)[0];
  });
}

export const listTransactions = (limit = 200): Transaction[] => read().transactions.slice().sort((a, b) => b.createdAt - a.createdAt).slice(0, limit);

export function paymentTotals(): { count: number; byCurrency: Record<string, number> } {
  const byCurrency: Record<string, number> = {};
  const tx = read().transactions;
  for (const t of tx) if (t.status !== "pending") byCurrency[t.currency] = Math.round(((byCurrency[t.currency] ?? 0) + t.amount) * 100) / 100;
  return { count: tx.filter((t) => t.status !== "pending").length, byCurrency };
}
