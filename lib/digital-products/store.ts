// Digital Products — file-backed persistence per workspace (.data/digital-products-store.json, override with
// DIGITAL_PRODUCTS_STORE_PATH). Holds a seller's products and the orders buyers place on landing pages.
// Deliverable files are stored under private names (see ./files.ts); nothing here is ever sent to a browser as-is.

import { createHmac, timingSafeEqual } from "node:crypto";
import { sessionSecret } from "@/lib/security/secrets";
import { ambientDoc, collectElsewhere } from "@/lib/workspace-context";
import { recordTransaction } from "@/lib/payments/store";
import { newId, slugify } from "../webinars/shared";
import {
  blankProduct, isBuyable, sanitizeProductPatch, toHandle,
  type DeliverableFile, type DigitalOrder, type DigitalProduct, type ProductPatchResult,
} from "./shared";

interface Db { version: 1; products: DigitalProduct[]; orders: DigitalOrder[] }

const io = ambientDoc("digital-products", "DIGITAL_PRODUCTS_STORE_PATH", "digital-products-store.json");
const emptyDb = (): Db => ({ version: 1, products: [], orders: [] });
const MAX_PRODUCTS = 200;
const MAX_ORDERS = 20000;
const DAY = 86_400_000;

function read(): Db {
  try {
    const raw = io.read() as Partial<Db> | null | undefined;
    if (!raw) return emptyDb();
    return { version: 1, products: Array.isArray(raw.products) ? raw.products : [], orders: Array.isArray(raw.orders) ? raw.orders : [] };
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
    const base = blankProduct();
    const product: DigitalProduct = { ...base, ...r.patch, id: newId("dp"), slug: "", createdAt: now, updatedAt: now };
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

// ─── Orders ──────────────────────────────────────────────────────────────────

export const listOrders = (): DigitalOrder[] => copy(read().orders).sort((a, b) => b.createdAt - a.createdAt);
export const getOrder = (id: string): DigitalOrder | null => copy(read().orders.find((o) => o.id === id) ?? null);

/** Starts an order for a buyable product. The amount and currency come from the server's product, never from the request. */
export function createPendingOrder(product: DigitalProduct, o: { gateway: DigitalOrder["gateway"]; buyerName: string; buyerEmail: string; pageKey: string; providerOrderId?: string }, now = Date.now()): DigitalOrder | null {
  if (!isBuyable(product)) return null;
  return mutate((db) => {
    const order: DigitalOrder = {
      id: newId("dpo"), productId: product.id, titleSnapshot: product.title, amount: product.price, currency: product.currency, gateway: o.gateway,
      status: "pending", buyerName: o.buyerName, buyerEmail: o.buyerEmail, providerOrderId: o.providerOrderId ?? "", providerPaymentId: "", pageKey: o.pageKey.slice(0, 120),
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
