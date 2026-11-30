// Digital Products — file-backed persistence per workspace (.data/digital-products-store.json, override with
// DIGITAL_PRODUCTS_STORE_PATH). Holds a seller's products and the orders buyers place on landing pages.
// Deliverable files are stored under private names (see ./files.ts); nothing here is ever sent to a browser as-is.

import { createHmac, timingSafeEqual } from "node:crypto";
import { sessionSecret } from "@/lib/security/secrets";
import { ambientDoc, collectElsewhere } from "@/lib/workspace-context";
import { recordTransaction } from "@/lib/payments/store";
import { applyGatewayPatch, defaultGatewaySettings, resetGateway, type GatewayId, type GatewaySettings } from "@/lib/payments/shared";
import { newId, slugify } from "../webinars/shared";
import {
  DEFAULT_STORE_ACCENT, DEFAULT_STORE_TEMPLATE, MAX_STORE_VIEWS, blankProduct, isBuyable, sanitizeProductPatch, sanitizeStorePatch, toHandle,
  type DeliverableFile, type DigitalOrder, type DigitalProduct, type ProductPatchResult, type PublicUpi, type StoreProfile,
} from "./shared";

/** A store as saved: with its own gateway keys, which never leave the server. */
type StoredStore = StoreProfile & { payments?: GatewaySettings };
interface Db { version: 1; products: DigitalProduct[]; orders: DigitalOrder[]; stores: StoredStore[] }
/** What any caller outside this file gets: no keys. */
const clean = (s: StoredStore | null): StoreProfile | null => { if (!s) return null; const { payments, ...rest } = s; void payments; return rest; };

const io = ambientDoc("digital-products", "DIGITAL_PRODUCTS_STORE_PATH", "digital-products-store.json");
const emptyDb = (): Db => ({ version: 1, products: [], orders: [], stores: [] });
const MAX_PRODUCTS = 200;
const MAX_STORES = 20;
const MAX_ORDERS = 20000;
const DAY = 86_400_000;

function read(): Db {
  try {
    const raw = io.read() as Partial<Db> | null | undefined;
    if (!raw) return emptyDb();
    const r = raw as Partial<Db> & { store?: StoredStore | null };
    // Before there were several stores a workspace had one (`store`): it keeps its address, and products made before stores belong to the first store.
    const stores: StoredStore[] = Array.isArray(r.stores) ? r.stores : r.store && typeof r.store === "object" ? [{ ...r.store, id: "ds_main" }] : [];
    const products = (Array.isArray(r.products) ? r.products : []).map((p) => (p.storeId || !stores.length ? p : { ...p, storeId: stores[0].id }));
    return { version: 1, products, orders: Array.isArray(r.orders) ? r.orders : [], stores };
  } catch { return emptyDb(); }
}

function mutate<T>(fn: (db: Db) => T): T {
  const db = read();
  const before = JSON.stringify(db);
  const r = fn(db);
  if (JSON.stringify(db) !== before) io.write(db);
  return r;
}

const copy = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

// ─── Products ────────────────────────────────────────────────────────────────

export const listProducts = (): DigitalProduct[] => copy(read().products).sort((a, b) => b.updatedAt - a.updatedAt);
export const getProduct = (id: string): DigitalProduct | null => copy(read().products.find((p) => p.id === id) ?? null);
export const getProductBySlug = (slug: string): DigitalProduct | null => copy(read().products.find((p) => p.slug === slug) ?? null);

/** Several products by id, in the order asked, for the public landing page (live ones only). */
export const liveProductsByIds = (ids: string[]): DigitalProduct[] => {
  const db = read();
  return ids.map((id) => db.products.find((p) => p.id === id)).filter((p): p is DigitalProduct => !!p && p.status === "live").map(copy);
};

/** A product web address that is free in every workspace (a public name must be unique). */
function uniqueSlug(db: Db, base: string, selfId?: string): string {
  const root = toHandle(slugify(base)) || "product";
  const taken = new Set([...db.products.filter((p) => p.id !== selfId).map((p) => p.slug), ...collectElsewhere(() => read().products.map((p) => p.slug))]);
  let slug = root;
  for (let i = 2; taken.has(slug); i++) slug = `${root}-${i}`;
  return slug;
}

export function createProduct(input: unknown, now = Date.now()): { ok: true; product: DigitalProduct } | { ok: false; error: string } {
  const r: ProductPatchResult = sanitizeProductPatch(input, { creating: true });
  if (r.error) return { ok: false, error: r.error };
  return mutate((db) => {
    if (db.products.length >= MAX_PRODUCTS) return { ok: false as const, error: `You can have up to ${MAX_PRODUCTS} products.` };
    const storeId = typeof (input as { storeId?: unknown } | null)?.storeId === "string" ? (input as { storeId: string }).storeId : "";
    if (storeId && !db.stores.some((s) => s.id === storeId)) return { ok: false as const, error: "That store doesn't exist." };
    const base = blankProduct();
    const product: DigitalProduct = { ...base, ...r.patch, id: newId("dp"), slug: "", ...(storeId ? { storeId } : {}), createdAt: now, updatedAt: now };
    product.slug = uniqueSlug(db, product.seo.handle || product.title);
    product.seo = { ...product.seo, handle: product.slug };
    db.products.push(product);
    return { ok: true as const, product: copy(product) };
  });
}

export function updateProduct(id: string, input: unknown, now = Date.now()): { ok: true; product: DigitalProduct } | { ok: false; error: string; status: 400 | 404 } {
  const r = sanitizeProductPatch(input);
  if (r.error) return { ok: false, error: r.error, status: 400 };
  return mutate((db) => {
    const p = db.products.find((x) => x.id === id);
    if (!p) return { ok: false as const, error: "Product not found.", status: 404 as const };
    const next = { ...p, ...r.patch };
    // Going live needs something to sell and something to deliver.
    if (next.status === "live" && p.status !== "live") {
      if (!(next.price > 0)) return { ok: false as const, error: "Set a price above 0 before publishing.", status: 400 as const };
      if (!next.files.length) return { ok: false as const, error: "Upload at least one file before publishing.", status: 400 as const };
    }
    if (r.patch.seo) {
      const wanted = r.patch.seo.handle || next.slug;
      next.slug = uniqueSlug(db, wanted, id);
      next.seo = { ...r.patch.seo, handle: next.slug };
    }
    Object.assign(p, next, { updatedAt: now });
    return { ok: true as const, product: copy(p) };
  });
}

/** Removes the product and returns the stored file names so the caller can delete the objects. Orders stay (their history matters). */
export function deleteProduct(id: string): string[] | null {
  return mutate((db) => {
    const i = db.products.findIndex((p) => p.id === id);
    if (i < 0) return null;
    const [p] = db.products.splice(i, 1);
    return p.files.map((f) => f.storedName);
  });
}

export function addFile(productId: string, file: Omit<DeliverableFile, "id">, max: number): { ok: true; file: DeliverableFile } | { ok: false; error: string } {
  return mutate((db) => {
    const p = db.products.find((x) => x.id === productId);
    if (!p) return { ok: false as const, error: "Product not found." };
    if (p.files.length >= max) return { ok: false as const, error: `A product can have up to ${max} files.` };
    const f: DeliverableFile = { ...file, id: newId("dpf") };
    p.files.push(f);
    p.updatedAt = Date.now();
    return { ok: true as const, file: copy(f) };
  });
}

export function removeFile(productId: string, fileId: string): string | null {
  return mutate((db) => {
    const p = db.products.find((x) => x.id === productId);
    const i = p ? p.files.findIndex((f) => f.id === fileId) : -1;
    if (!p || i < 0) return null;
    const [f] = p.files.splice(i, 1);
    if (!p.files.length && p.status === "live") p.status = "draft"; // nothing left to deliver
    p.updatedAt = Date.now();
    return f.storedName;
  });
}

/** Counts one visitor opening a product (best effort). */
export function recordProductView(id: string): void {
  mutate((db) => { const p = db.products.find((x) => x.id === id && x.status === "live"); if (p) p.views = Math.min(MAX_STORE_VIEWS, (p.views ?? 0) + 1); });
}

/** Paid orders per product, for the "sold" count on the seller's Products tab. */
export function soldCounts(): Map<string, number> {
  const m = new Map<string, number>();
  for (const o of read().orders) if (o.status === "paid") m.set(o.productId, (m.get(o.productId) ?? 0) + 1);
  return m;
}

// ─── The online stores (/s/<slug>) ───────────────────────────────────────────
// A workspace can have several stores, each with its own public address, look and products. An address is unique across all workspaces.

export const listStores = (): StoreProfile[] => copy(read().stores).sort((x, y) => y.createdAt - x.createdAt).map((s) => clean(s)!);
export const getStoreById = (id: string): StoreProfile | null => clean(copy(read().stores.find((s) => s.id === id) ?? null));
export const getStoreBySlug = (slug: string): StoreProfile | null => clean(copy(read().stores.find((s) => s.slug === slug) ?? null));
/** The products a visitor sees in a store: its live ones, newest first. */
export const storeProducts = (storeId: string): DigitalProduct[] => copy(read().products.filter((p) => p.status === "live" && p.storeId === storeId)).sort((a, b) => b.updatedAt - a.updatedAt);

const takenElsewhere = (): string[] => collectElsewhere(() => read().stores.map((s) => s.slug));

function uniqueStoreSlug(db: Db, base: string): string {
  const taken = new Set([...db.stores.map((s) => s.slug), ...takenElsewhere()]);
  const root = toHandle(base) || "store";
  let slug = root;
  for (let i = 2; taken.has(slug); i++) slug = `${root}-${i}`;
  return slug;
}

export type StoreResult = { ok: true; store: StoreProfile } | { ok: false; error: string; status?: 404 };

/** Creates a store (a name is needed): an unpublished draft with a free address. */
export function createStore(input: unknown, now = Date.now()): StoreResult {
  const r = sanitizeStorePatch(input);
  if (r.error) return { ok: false, error: r.error };
  if (!r.patch.name) return { ok: false, error: "Give your store a name." };
  const name = r.patch.name;
  return mutate((db): StoreResult => {
    if (db.stores.length >= MAX_STORES) return { ok: false, error: `You can have up to ${MAX_STORES} stores.` };
    const store: StoredStore = {
      id: newId("ds"), slug: uniqueStoreSlug(db, r.patch.slug ?? name), name, headline: `${name}'s Store`, tagline: "Digital products made with love. Instant delivery.",
      logoUrl: r.patch.logoUrl ?? "", font: r.patch.font ?? "poppins", layout: r.patch.layout ?? "grid", accent: r.patch.accent ?? DEFAULT_STORE_ACCENT, template: r.patch.template ?? DEFAULT_STORE_TEMPLATE, published: false, views: 0, createdAt: now, updatedAt: now,
    };
    db.stores.push(store);
    return { ok: true, store: clean(copy(store))! };
  });
}

export function updateStore(id: string, input: unknown, now = Date.now()): StoreResult {
  const r = sanitizeStorePatch(input);
  if (r.error) return { ok: false, error: r.error };
  return mutate((db): StoreResult => {
    const store = db.stores.find((s) => s.id === id);
    if (!store) return { ok: false, error: "Store not found.", status: 404 };
    const { slug, ...rest } = r.patch;
    if (slug && slug !== store.slug) {
      if (db.stores.some((s) => s.slug === slug) || takenElsewhere().includes(slug)) return { ok: false, error: "That address is already taken." };
      store.slug = slug;
    }
    Object.assign(store, rest, { updatedAt: now });
    return { ok: true, store: clean(copy(store))! };
  });
}

/** Removes the store and its products; returns the stored file names so the caller can delete the objects. Orders stay. */
export function deleteStore(id: string): string[] | null {
  return mutate((db) => {
    const i = db.stores.findIndex((s) => s.id === id);
    if (i < 0) return null;
    db.stores.splice(i, 1);
    const gone = db.products.filter((p) => p.storeId === id);
    db.products = db.products.filter((p) => p.storeId !== id);
    return gone.flatMap((p) => p.files.map((f) => f.storedName));
  });
}

// ─── Payments of one store ───────────────────────────────────────────────────
// Every store takes payments with its OWN gateway accounts (Razorpay / Stripe / PayPal): the money goes to the account its seller
// connects for that store, never to an account-wide one. The keys are saved with the store, are only read on the server, and the
// browser only ever sees a masked view (see lib/payments/shared.ts viewOf).

/** The payment settings a product's checkout uses: its store's own. A store with no keys yet has nothing switched on, so nobody can pay. */
export function gatewaySettingsForStore(storeId: string | undefined): GatewaySettings {
  const st = storeId ? read().stores.find((x) => x.id === storeId) : undefined;
  return st?.payments ?? defaultGatewaySettings();
}

/** A store's own settings (defaults until it has any). null = no such store. */
export function getStorePayments(id: string): { settings: GatewaySettings } | null {
  const st = read().stores.find((x) => x.id === id);
  return st ? { settings: copy(st.payments ?? defaultGatewaySettings()) } : null;
}

/** Saves keys (or disconnects one gateway) for a store. */
export function saveStorePayments(id: string, change: { patch?: Parameters<typeof applyGatewayPatch>[1]; disconnect?: GatewayId }): { ok: true; settings: GatewaySettings } | { ok: false; error: string; status: 404 } {
  return mutate((db) => {
    const st = db.stores.find((x) => x.id === id);
    if (!st) return { ok: false as const, error: "Store not found.", status: 404 as const };
    st.payments ??= defaultGatewaySettings();
    if (change.disconnect) resetGateway(st.payments, change.disconnect); else applyGatewayPatch(st.payments, change.patch ?? {});
    return { ok: true as const, settings: copy(st.payments) };
  });
}

/** How a buyer can pay this product's store by UPI (INR products only), or null. */
export function upiForStore(storeId: string | undefined): PublicUpi | null {
  const st = storeId ? read().stores.find((x) => x.id === storeId) : undefined;
  return st?.upiId ? { id: st.upiId, qrUrl: st.upiQrUrl ?? "", name: st.name } : null;
}

/** An open UPI order of this buyer for this product, so a second tap on "I've paid" doesn't pile up duplicates. */
export function findPendingUpi(productId: string, email: string): DigitalOrder | null {
  const e = email.trim().toLowerCase();
  return copy(read().orders.find((o) => o.gateway === "upi" && o.status === "pending" && o.productId === productId && o.buyerEmail.toLowerCase() === e) ?? null);
}

/** The seller rejects a UPI order whose payment never arrived. */
export function markUpiRejected(orderId: string): DigitalOrder | null {
  return mutate((db) => {
    const o = db.orders.find((x) => x.id === orderId);
    if (!o || o.gateway !== "upi" || o.status !== "pending") return null;
    o.status = "failed";
    return copy(o);
  });
}

/** Counts one visit to a published public store (best effort). */
export function recordStoreView(slug: string): void {
  mutate((db) => { const s = db.stores.find((x) => x.slug === slug && x.published); if (s) s.views = Math.min(MAX_STORE_VIEWS, s.views + 1); });
}

// ─── Orders ──────────────────────────────────────────────────────────────────

export const listOrders = (): DigitalOrder[] => copy(read().orders).sort((a, b) => b.createdAt - a.createdAt);
export const getOrder = (id: string): DigitalOrder | null => copy(read().orders.find((o) => o.id === id) ?? null);

/** Starts an order for a buyable product. The amount and currency come from the server's product, never from the request. */
export function createPendingOrder(product: DigitalProduct, o: { gateway: DigitalOrder["gateway"]; buyerName: string; buyerEmail: string; buyerPhone?: string; buyerRef?: string; pageKey: string; providerOrderId?: string }, now = Date.now()): DigitalOrder | null {
  if (!isBuyable(product)) return null;
  return mutate((db) => {
    const order: DigitalOrder = {
      id: newId("dpo"), productId: product.id, titleSnapshot: product.title, amount: product.price, currency: product.currency, gateway: o.gateway,
      status: "pending", buyerName: o.buyerName, buyerEmail: o.buyerEmail, buyerPhone: o.buyerPhone ?? "", buyerRef: o.buyerRef ?? "", providerOrderId: o.providerOrderId ?? "", providerPaymentId: "", pageKey: o.pageKey.slice(0, 120),
      downloads: {}, expiresAt: now + product.delivery.validDays * DAY, emailSent: false, createdAt: now, paidAt: null,
    };
    db.orders.push(order);
    if (db.orders.length > MAX_ORDERS) db.orders.shift();
    return copy(order);
  });
}

export function setProviderOrderId(orderId: string, providerOrderId: string): void {
  mutate((db) => { const o = db.orders.find((x) => x.id === orderId); if (o && o.status === "pending") o.providerOrderId = providerOrderId; });
}

/**
 * Marks an order paid. Safe to call twice (the browser's confirm and a gateway webhook can both arrive): the second call changes
 * nothing. A refunded order is never re-opened. The access window starts when the payment is confirmed.
 */
export function completeOrder(orderId: string, paymentId: string, now = Date.now()): { order: DigitalOrder; first: boolean } | null {
  const done = mutate((db) => {
    const o = db.orders.find((x) => x.id === orderId);
    if (!o) return null;
    if (o.status === "paid" || o.status === "refunded") return { order: copy(o), first: false };
    const product = db.products.find((p) => p.id === o.productId);
    o.status = "paid";
    o.providerPaymentId = paymentId;
    o.paidAt = now;
    o.expiresAt = now + (product?.delivery.validDays ?? 7) * DAY;
    return { order: copy(o), first: true };
  });
  if (done?.first) {
    recordTransaction({ refId: done.order.productId, kind: "product", title: done.order.titleSnapshot, gateway: done.order.gateway, amount: done.order.amount, currency: done.order.currency, customerName: done.order.buyerName, customerEmail: done.order.buyerEmail, providerPaymentId: paymentId });
  }
  return done;
}

export function markEmailSent(orderId: string): void {
  mutate((db) => { const o = db.orders.find((x) => x.id === orderId); if (o) o.emailSent = true; });
}

/** Revokes access at once. */
export function markRefunded(orderId: string): DigitalOrder | null {
  return mutate((db) => {
    const o = db.orders.find((x) => x.id === orderId);
    if (!o || o.status !== "paid") return o ? copy(o) : null;
    o.status = "refunded";
    return copy(o);
  });
}

// ─── Download access ─────────────────────────────────────────────────────────
// The access token is `<orderId>.<signature>`: a signature of the order id. Nothing secret is stored, the same link can be emailed
// again, and a refund or expiry cuts it off because the order is checked on every use.

const secret = () => sessionSecret(["SESSION_SECRET", "TOKEN_ENC_KEY"]);
const sign = (orderId: string) => createHmac("sha256", secret()).update(`dp-access:${orderId}`).digest("base64url").slice(0, 32);

export const accessToken = (orderId: string): string => `${orderId}.${sign(orderId)}`;
export const orderIdOfToken = (token: unknown): string => (typeof token === "string" && /^[A-Za-z0-9_]{6,40}\.[A-Za-z0-9_-]{32}$/.test(token) ? token.split(".")[0] : "");

export type AccessCheck =
  | { ok: true; order: DigitalOrder; product: DigitalProduct }
  | { ok: false; reason: "invalid" | "refunded" | "expired" | "unpaid" };

export function checkAccess(token: unknown, now = Date.now()): AccessCheck {
  const orderId = orderIdOfToken(token);
  if (!orderId) return { ok: false, reason: "invalid" };
  const given = Buffer.from((token as string).split(".")[1]);
  const want = Buffer.from(sign(orderId));
  if (given.length !== want.length || !timingSafeEqual(given, want)) return { ok: false, reason: "invalid" };
  const db = read();
  const order = db.orders.find((o) => o.id === orderId);
  if (!order) return { ok: false, reason: "invalid" };
  if (order.status === "refunded") return { ok: false, reason: "refunded" };
  if (order.status !== "paid") return { ok: false, reason: "unpaid" };
  if (now > order.expiresAt) return { ok: false, reason: "expired" };
  const product = db.products.find((p) => p.id === order.productId);
  if (!product) return { ok: false, reason: "invalid" };
  return { ok: true, order: copy(order), product: copy(product) };
}

/** Counts one download of one file. False when the limit for that file is used up (the count is not changed then). */
export function useDownload(orderId: string, fileId: string, max: number): boolean {
  return mutate((db) => {
    const o = db.orders.find((x) => x.id === orderId);
    if (!o) return false;
    const n = o.downloads[fileId] ?? 0;
    if (n >= max) return false;
    o.downloads[fileId] = n + 1;
    return true;
  });
}
