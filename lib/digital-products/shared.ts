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
  /** A short line under the title in the store (e.g. "Plan your whole year"). */
  tagline?: string;
  /** Up to 6 short selling points, shown with check marks in the store. */
  highlights?: string[];
  /** Major units (₹499.00 → 499). */
  price: number;
  compareAtPrice: number | null;
  currency: Currency;
  files: DeliverableFile[];
  delivery: { maxDownloads: number; validDays: number };
  successMessage: string;
  status: "draft" | "live";
  seo: { title: string; description: string; handle: string };
  /** The store this product belongs to. */
  storeId?: string;
  /** Times the product was opened by a visitor. */
  views?: number;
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
  gateway: "razorpay" | "stripe" | "paypal" | "upi";
  status: OrderStatus;
  buyerName: string;
  buyerEmail: string;
  /** "+<country code><number>"; empty on orders placed before the number was asked for. */
  buyerPhone?: string;
  /** UPI orders: the transaction / reference number the buyer typed, for the seller to match against their bank. */
  buyerRef?: string;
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
  if (r.tagline !== undefined) patch.tagline = str(r.tagline, 80);
  if (r.highlights !== undefined) patch.highlights = Array.isArray(r.highlights) ? r.highlights.map((x) => str(x, 60)).filter(Boolean).slice(0, 6) : [];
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
export type PublicProduct = Pick<DigitalProduct, "id" | "slug" | "title" | "description" | "kind" | "coverUrl" | "badge" | "price" | "compareAtPrice" | "currency" | "successMessage"> & { fileCount: number; tagline: string; highlights: string[]; sold: number };
/** `sold` = paid orders, shown as social proof in the store (pass it only where the page shows it). */
export const toPublicProduct = (p: DigitalProduct, sold = 0): PublicProduct => ({
  id: p.id, slug: p.slug, title: p.title, description: p.description, kind: p.kind, coverUrl: p.coverUrl, badge: p.badge, tagline: p.tagline ?? "", highlights: p.highlights ?? [], sold,
  price: p.price, compareAtPrice: p.compareAtPrice, currency: p.currency, successMessage: p.successMessage, fileCount: p.files.length,
});

/** May this product be bought right now? */
export const isBuyable = (p: DigitalProduct | null | undefined): p is DigitalProduct => !!p && p.status === "live" && p.price > 0 && p.files.length > 0;

/** What the seller's own screens get: everything except the stored object names. */
export type SellerFile = Omit<DeliverableFile, "storedName">;
export type SellerProduct = Omit<DigitalProduct, "files"> & { files: SellerFile[] };
export const toSellerProduct = (p: DigitalProduct): SellerProduct => ({ ...p, files: p.files.map(({ storedName: _s, ...f }) => { void _s; return f; }) });

/** An order as the seller sees it (no provider ids beyond the payment reference). */
export type SellerOrder = Pick<DigitalOrder, "id" | "productId" | "titleSnapshot" | "amount" | "currency" | "gateway" | "status" | "buyerName" | "buyerEmail" | "buyerPhone" | "buyerRef" | "providerPaymentId" | "pageKey" | "expiresAt" | "emailSent" | "createdAt" | "paidAt"> & { downloads: number };
export const toSellerOrder = (o: DigitalOrder): SellerOrder => ({
  id: o.id, productId: o.productId, titleSnapshot: o.titleSnapshot, amount: o.amount, currency: o.currency, gateway: o.gateway, status: o.status,
  buyerName: o.buyerName, buyerEmail: o.buyerEmail, buyerPhone: o.buyerPhone ?? "", buyerRef: o.buyerRef ?? "", providerPaymentId: o.providerPaymentId, pageKey: o.pageKey, expiresAt: o.expiresAt, emailSent: o.emailSent,
  createdAt: o.createdAt, paidAt: o.paidAt, downloads: Object.values(o.downloads).reduce((a, b) => a + b, 0),
});

// ─── The seller's online store (/s/<slug>) ───────────────────────────────────

export interface StoreTemplate { key: string; name: string; dark: boolean; bg: string; card: string; text: string; muted: string; /** The accent that suits this look; picking the template offers it. */ accent: string }
const dark = (key: string, name: string, h: number, s: number, l1: number, l2: number, accent: string): StoreTemplate => ({
  key, name, dark: true, accent, bg: `linear-gradient(160deg, hsl(${h} ${s}% ${l1}%), hsl(${h} ${s}% ${l2}%))`,
  card: `hsl(${h} ${Math.min(s, 40)}% ${l2 + 6}% / 0.78)`, text: "#f6f5ff", muted: `hsl(${h} ${Math.min(s, 22)}% 74%)`,
});
const light = (key: string, name: string, h: number, s: number, l1: number, l2: number, accent: string): StoreTemplate => ({
  key, name, dark: false, accent, bg: `linear-gradient(160deg, hsl(${h} ${s}% ${l1}%), hsl(${h} ${s}% ${l2}%))`, card: "#ffffff", text: "#17172b", muted: "#5d5d78",
});
/** 24 colour looks, dark and light. Colours only; nothing a seller types ever reaches CSS. */
export const STORE_TEMPLATES: StoreTemplate[] = [
  dark("violet-night", "Violet Night", 262, 55, 9, 17, "#8b5cf6"), dark("ocean-night", "Ocean Night", 215, 60, 9, 17, "#3b82f6"), dark("black", "Black", 0, 0, 4, 10, "#f5f5f5"),
  dark("charcoal", "Charcoal", 200, 12, 8, 15, "#06b6d4"), dark("forest", "Forest", 150, 45, 7, 14, "#10b981"), dark("ruby-night", "Ruby Night", 350, 55, 10, 18, "#fb7185"),
  light("peach", "Peach", 25, 100, 96, 91, "#f97316"), light("ivory", "Ivory", 40, 40, 97, 94, "#374151"), light("indigo-white", "Indigo White", 230, 60, 98, 95, "#6366f1"),
  light("sky", "Sky", 205, 100, 96, 91, "#0ea5e9"), light("mint", "Mint", 150, 60, 96, 91, "#10b981"), light("blush", "Blush", 335, 100, 97, 93, "#ec4899"),
  dark("royal-purple", "Royal Purple", 270, 70, 16, 26, "#a855f7"), dark("midnight", "Midnight", 220, 50, 5, 10, "#06b6d4"), dark("plum", "Plum", 300, 45, 10, 18, "#ec4899"),
  dark("gold-black", "Gold & Black", 40, 30, 6, 11, "#eab308"), light("coral", "Coral", 10, 100, 96, 92, "#f43f5e"), light("teal-white", "Teal White", 170, 25, 97, 94, "#0f766e"),
  light("sand", "Sand", 35, 45, 94, 88, "#b45309"), dark("deep-teal", "Deep Teal", 185, 60, 8, 15, "#0891b2"), light("rose-white", "Rose White", 340, 60, 98, 95, "#db2777"),
  dark("moss", "Moss", 90, 45, 7, 13, "#84cc16"), light("paper", "Paper", 0, 0, 98, 95, "#27272a"), dark("indigo-night", "Indigo Night", 255, 65, 8, 16, "#7c3aed"),
];
/** How the products are laid out on the store page. */
export const STORE_LAYOUTS = [
  { key: "grid", label: "Grid", note: "Cards, three to a row" },
  { key: "list", label: "List", note: "One wide row per product" },
  { key: "spotlight", label: "Spotlight", note: "First product large, then a grid" },
  { key: "compact", label: "Compact", note: "Small cards, four to a row" },
] as const;
export type StoreLayout = (typeof STORE_LAYOUTS)[number]["key"];
export const DEFAULT_STORE_LAYOUT: StoreLayout = "grid";
export const safeStoreLayout = (v: unknown): StoreLayout => (STORE_LAYOUTS.some((l) => l.key === v) ? (v as StoreLayout) : DEFAULT_STORE_LAYOUT);
export const DEFAULT_STORE_TEMPLATE = STORE_TEMPLATES[0].key;
export const templateOf = (key: string): StoreTemplate => STORE_TEMPLATES.find((t) => t.key === key) ?? STORE_TEMPLATES[0];
export const STORE_ACCENTS = ["#f59e0b", "#f97316", "#ec4899", "#ef4444", "#8b5cf6", "#10b981", "#06b6d4", "#3b82f6", "#a855f7", "#eab308"] as const;
export const DEFAULT_STORE_ACCENT = "#8b5cf6";
export const MAX_STORE_VIEWS = 1_000_000_000;

export const STORE_FONTS = [
  { key: "poppins", label: "Poppins", note: "Modern and friendly" },
  { key: "grotesk", label: "Space Grotesk", note: "Clean and techy" },
  { key: "serif", label: "Playfair", note: "Elegant" },
] as const;
export type StoreFont = (typeof STORE_FONTS)[number]["key"];
export const DEFAULT_STORE_FONT: StoreFont = "poppins";
export const safeStoreFont = (v: unknown): StoreFont => (STORE_FONTS.some((f) => f.key === v) ? (v as StoreFont) : DEFAULT_STORE_FONT);

export interface StoreProfile {
  id: string; slug: string;
  /** The typeface of the public store. */
  font?: StoreFont;
  /** How the products are laid out. */
  layout?: StoreLayout;
  /** The seller's UPI ID and QR code: buyers can pay them directly (INR products only). */
  upiId?: string;
  upiQrUrl?: string;
  name: string; headline: string; tagline: string; logoUrl: string; accent: string; template: string;
  published: boolean; views: number; createdAt: number; updatedAt: number;
}
/** What a visitor may see of the store (no counters). */
export type PublicStore = Pick<StoreProfile, "slug" | "name" | "headline" | "tagline" | "logoUrl" | "accent" | "template"> & { font: StoreFont; layout: StoreLayout };
export const toPublicStore = (s: StoreProfile): PublicStore => ({ slug: s.slug, name: s.name, headline: s.headline, tagline: s.tagline, logoUrl: s.logoUrl, accent: s.accent, template: s.template, font: safeStoreFont(s.font), layout: safeStoreLayout(s.layout) });

/** A UPI ID (virtual payment address): letters, digits, dots, dashes, underscores, then @ and the bank handle. */
export const UPI_ID = /^[a-z0-9][a-z0-9._-]{1,79}@[a-z][a-z0-9]{1,30}$/i;
/** What a buyer needs to pay a store by UPI. */
export interface PublicUpi { id: string; qrUrl: string; name: string }

export const safeStoreAccent = (v: unknown): string => (typeof v === "string" && /^#[0-9a-fA-F]{6}$/.test(v.trim()) ? v.trim().toLowerCase() : DEFAULT_STORE_ACCENT);

/** Everything a store can have changed from the Storefront tab. */
export type StorePatchResult = { patch: Partial<Pick<StoreProfile, "name" | "headline" | "tagline" | "logoUrl" | "accent" | "template" | "published" | "font" | "layout" | "upiId" | "upiQrUrl">> & { slug?: string }; error?: string };
/** Validates what the Storefront tab sends. Only fields that are present are returned. */
export function sanitizeStorePatch(input: unknown): StorePatchResult {
  const r = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const patch: StorePatchResult["patch"] = {};
  if (r.name !== undefined) {
    const name = str(r.name, 60);
    if (!name) return { patch, error: "Give your store a name." };
    patch.name = name;
  }
  if (r.headline !== undefined) patch.headline = str(r.headline, 80);
  if (r.tagline !== undefined) patch.tagline = str(r.tagline, 160);
  if (r.logoUrl !== undefined) patch.logoUrl = safeImageUrl(r.logoUrl);
  if (r.accent !== undefined) patch.accent = safeStoreAccent(r.accent);
  if (r.template !== undefined) {
    if (!STORE_TEMPLATES.some((t) => t.key === r.template)) return { patch, error: "That template doesn't exist." };
    patch.template = r.template as string;
  }
  if (r.published !== undefined) patch.published = r.published === true;
  if (r.font !== undefined) patch.font = safeStoreFont(r.font);
  if (r.layout !== undefined) patch.layout = safeStoreLayout(r.layout);
  if (r.upiId !== undefined) {
    const upi = str(r.upiId, 80);
    if (upi && !UPI_ID.test(upi)) return { patch, error: "That doesn't look like a UPI ID. It looks like yourname@bank." };
    patch.upiId = upi;
  }
  if (r.upiQrUrl !== undefined) patch.upiQrUrl = safeImageUrl(r.upiQrUrl);
  if (r.slug !== undefined) {
    const slug = toHandle(str(r.slug, 60));
    if (slug.length < 3) return { patch, error: "The store address needs at least 3 letters or numbers." };
    patch.slug = slug;
  }
  return { patch };
}

/** A product row in the seller's Products tab: the product plus how many were sold. */
export type SellerProductRow = SellerProduct & { sold: number };

// Buyer mobile numbers (country code list, validation) live in lib/phone.ts, shared with Online Store.
export { COUNTRY_DIAL, cleanPhone, defaultDialFor, joinPhone } from "../phone";
