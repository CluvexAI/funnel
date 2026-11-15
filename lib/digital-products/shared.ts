// Digital Products — types and validators shared by the server stores and the browser (no Node-only imports).
// A seller's digital product (an eBook, a template pack…) is sold from a Lead Magnet landing page. The page only
// holds a product id: price, title and files are always read from the server record, never from the page.

import { CURRENCIES, type Currency } from "../payments/shared";

export const PRODUCT_KINDS = [
  { id: "ebook", label: "eBook" },
  { id: "template", label: "Template / pack" },
  { id: "software", label: "Software / licence" },
  { id: "course", label: "Course material" },
  { id: "other", label: "Other download" },
] as const;
export type ProductKind = (typeof PRODUCT_KINDS)[number]["id"];

export const MAX_FILES_PER_PRODUCT = 5;
export const MAX_DELIVERABLE_BYTES = 50 * 1024 * 1024;
export const MAX_DOWNLOADS_LIMIT = 50;
export const MAX_VALID_DAYS = 365;
/** Active content (html, svg, js, exe…) is deliberately not allowed. */
export const DELIVERABLE_EXTS = ["pdf", "epub", "mobi", "zip", "docx", "xlsx", "pptx", "csv", "txt", "mp3", "mp4"] as const;
export const DELIVERABLE_MIME: Record<string, string> = {
  pdf: "application/pdf", epub: "application/epub+zip", mobi: "application/x-mobipocket-ebook", zip: "application/zip",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  csv: "text/csv; charset=utf-8", txt: "text/plain; charset=utf-8", mp3: "audio/mpeg", mp4: "video/mp4",
};

export interface DeliverableFile {
  id: string;
  /** The name the buyer sees, e.g. "Growth-Playbook.pdf". */
  name: string;
  size: number;
  ext: string;
  /** Server-only: the stored object name. Never sent to a browser. */
  storedName: string;
}

export interface DigitalProduct {
  id: string;
  slug: string;
  title: string;
  /** Plain text; line breaks are kept. */
  description: string;
  kind: ProductKind;
  coverUrl: string;
  badge: string;
  /** Major units (₹499.00 → 499). */
  price: number;
  compareAtPrice: number | null;
  currency: Currency;
  files: DeliverableFile[];
  delivery: { maxDownloads: number; validDays: number };
  successMessage: string;
  status: "draft" | "live";
  seo: { title: string; description: string; handle: string };
  createdAt: number;
  updatedAt: number;
}

export type OrderStatus = "pending" | "paid" | "failed" | "refunded";

export interface DigitalOrder {
  id: string;
  productId: string;
  titleSnapshot: string;
  amount: number;
  currency: string;
  gateway: "razorpay" | "stripe" | "paypal";
  status: OrderStatus;
  buyerName: string;
  buyerEmail: string;
  providerOrderId: string;
  providerPaymentId: string;
  /** The landing page (builder key) the buyer came from, for the seller's reports. */
  pageKey: string;
  /** Downloads used per file id. */
  downloads: Record<string, number>;
  expiresAt: number;
  emailSent: boolean;
  createdAt: number;
  paidAt: number | null;
}

const str = (v: unknown, n: number): string => (typeof v === "string" ? v.trim().slice(0, n) : "");

export const toHandle = (s: string): string =>
  s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);

export const isCurrency = (v: unknown): v is Currency => typeof v === "string" && (CURRENCIES as readonly string[]).includes(v);

/** A price is a number from 0 up (two decimals). Zero is allowed only as "free"; checkout refuses it. */
export function cleanPrice(v: unknown): number | null {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  if (!Number.isFinite(n) || n < 0 || n > 10_000_000) return null;
  return Math.round(n * 100) / 100;
}

export const safeImageUrl = (v: unknown): string => {
  const s = str(v, 500);
  return /^\/api\/uploads\/[A-Za-z0-9][A-Za-z0-9._-]*$/.test(s) || /^https:\/\/[^\s"'<>]+$/.test(s) ? s : "";
};

export function extOf(name: string): string {
  const m = /\.([A-Za-z0-9]{1,5})$/.exec(name.trim());
  return m ? m[1].toLowerCase() : "";
}

/** The name a buyer sees: no path, no odd characters. */
export function cleanFileName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? "";
  const cleaned = base.replace(/[^\w.\- ()]+/g, "_").replace(/\s+/g, " ").trim().slice(0, 120);
  return cleaned || "download";
}

/** Leading bytes a real file of that type starts with (the browser's label is not trusted). */
export function matchesSignature(ext: string, b: Uint8Array): boolean {
  const ascii = (from: number, to: number) => String.fromCharCode(...Array.from(b.subarray(from, to)));
  switch (ext) {
    case "pdf": return ascii(0, 5) === "%PDF-";
    case "zip": case "epub": case "docx": case "xlsx": case "pptx": return b[0] === 0x50 && b[1] === 0x4b;
    case "mobi": return b.length > 68 && ascii(60, 68) === "BOOKMOBI";
    case "mp3": return ascii(0, 3) === "ID3" || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0);
    case "mp4": return b.length > 12 && ascii(4, 8) === "ftyp";
    case "csv": case "txt": return !Array.from(b.subarray(0, 512)).includes(0); // plain text has no NUL bytes
    default: return false;
  }
}

export type ProductPatchResult = { patch: Partial<Omit<DigitalProduct, "id" | "files" | "createdAt" | "updatedAt">>; error?: string };

/** Validates what the Create Product form sends. Only fields that are present are returned. */
export function sanitizeProductPatch(input: unknown, opts: { creating?: boolean } = {}): ProductPatchResult {
  const r = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const patch: ProductPatchResult["patch"] = {};
  if (r.title !== undefined || opts.creating) {
    const title = str(r.title, 120);
    if (!title) return { patch, error: "Give the product a title." };
    patch.title = title;
  }
  if (r.description !== undefined) patch.description = str(r.description, 5000);
  if (r.kind !== undefined) patch.kind = PRODUCT_KINDS.some((k) => k.id === r.kind) ? (r.kind as ProductKind) : "ebook";
  if (r.coverUrl !== undefined) patch.coverUrl = safeImageUrl(r.coverUrl);
  if (r.badge !== undefined) patch.badge = str(r.badge, 30);
  if (r.price !== undefined || opts.creating) {
    const p = cleanPrice(r.price);
    if (p === null) return { patch, error: "Enter a valid price." };
    patch.price = p;
  }
  if (r.compareAtPrice !== undefined) {
    if (r.compareAtPrice === null || r.compareAtPrice === "") patch.compareAtPrice = null;
    else {
      const c = cleanPrice(r.compareAtPrice);
      if (c === null) return { patch, error: "Enter a valid compare-at price." };
      patch.compareAtPrice = c;
    }
  }
  if (r.currency !== undefined) {
    if (!isCurrency(r.currency)) return { patch, error: "That currency isn't supported." };
    patch.currency = r.currency;
  }
  if (r.delivery !== undefined && r.delivery && typeof r.delivery === "object") {
    const d = r.delivery as Record<string, unknown>;
    const md = Math.floor(Number(d.maxDownloads));
    const vd = Math.floor(Number(d.validDays));
    patch.delivery = {
      maxDownloads: Number.isFinite(md) ? Math.min(MAX_DOWNLOADS_LIMIT, Math.max(1, md)) : 5,
      validDays: Number.isFinite(vd) ? Math.min(MAX_VALID_DAYS, Math.max(1, vd)) : 7,
    };
  }
  if (r.successMessage !== undefined) patch.successMessage = str(r.successMessage, 300);
  if (r.status !== undefined) patch.status = r.status === "live" ? "live" : "draft";
  if (r.seo !== undefined && r.seo && typeof r.seo === "object") {
    const s = r.seo as Record<string, unknown>;
    patch.seo = { title: str(s.title, 70), description: str(s.description, 155), handle: toHandle(str(s.handle, 80)) };
  }
  if (patch.compareAtPrice != null && patch.price != null && patch.compareAtPrice <= patch.price) patch.compareAtPrice = null;
  return { patch };
}

export const blankProduct = (): Omit<DigitalProduct, "id" | "slug" | "createdAt" | "updatedAt"> => ({
  title: "", description: "", kind: "ebook", coverUrl: "", badge: "", price: 0, compareAtPrice: null, currency: "INR", files: [],
  delivery: { maxDownloads: 5, validDays: 7 }, successMessage: "Thank you! Your download is ready.", status: "draft", seo: { title: "", description: "", handle: "" },
});

/** What a visitor may see. No stored file names, no file ids beyond what the download page needs after payment. */
export type PublicProduct = Pick<DigitalProduct, "id" | "slug" | "title" | "description" | "kind" | "coverUrl" | "badge" | "price" | "compareAtPrice" | "currency" | "successMessage"> & { fileCount: number };
export const toPublicProduct = (p: DigitalProduct): PublicProduct => ({
  id: p.id, slug: p.slug, title: p.title, description: p.description, kind: p.kind, coverUrl: p.coverUrl, badge: p.badge,
  price: p.price, compareAtPrice: p.compareAtPrice, currency: p.currency, successMessage: p.successMessage, fileCount: p.files.length,
});

/** May this product be bought right now? */
export const isBuyable = (p: DigitalProduct | null | undefined): p is DigitalProduct => !!p && p.status === "live" && p.price > 0 && p.files.length > 0;

/** What the seller's own screens get: everything except the stored object names. */
export type SellerFile = Omit<DeliverableFile, "storedName">;
export type SellerProduct = Omit<DigitalProduct, "files"> & { files: SellerFile[] };
export const toSellerProduct = (p: DigitalProduct): SellerProduct => ({ ...p, files: p.files.map(({ storedName: _s, ...f }) => { void _s; return f; }) });

/** An order as the seller sees it (no provider ids beyond the payment reference). */
export type SellerOrder = Pick<DigitalOrder, "id" | "productId" | "titleSnapshot" | "amount" | "currency" | "gateway" | "status" | "buyerName" | "buyerEmail" | "providerPaymentId" | "pageKey" | "expiresAt" | "emailSent" | "createdAt" | "paidAt"> & { downloads: number };
export const toSellerOrder = (o: DigitalOrder): SellerOrder => ({
  id: o.id, productId: o.productId, titleSnapshot: o.titleSnapshot, amount: o.amount, currency: o.currency, gateway: o.gateway, status: o.status,
  buyerName: o.buyerName, buyerEmail: o.buyerEmail, providerPaymentId: o.providerPaymentId, pageKey: o.pageKey, expiresAt: o.expiresAt, emailSent: o.emailSent,
  createdAt: o.createdAt, paidAt: o.paidAt, downloads: Object.values(o.downloads).reduce((a, b) => a + b, 0),
});
