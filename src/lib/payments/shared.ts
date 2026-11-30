// Payments — client-safe types, validation and helpers. No Node imports.
// Account-level gateways (Razorpay + Stripe) are configured once under Settings and used by courses,
// payment links (landing pages, webinars, products, services) and anything else that collects money.

import { newId, slugify } from "../webinars/shared";
export { newId, slugify };

export type GatewayId = "razorpay" | "stripe" | "paypal";
export const GATEWAYS: GatewayId[] = ["razorpay", "stripe", "paypal"];
/** What a customer can pick at checkout: an online gateway, or the manual "COD" method. */
export type PayMethod = GatewayId | "cod";
export type PaypalMode = "sandbox" | "live";

export interface GatewaySettings {
  razorpay: { keyId: string; keySecret: string; enabled: boolean };
  stripe: { publishableKey: string; secretKey: string; enabled: boolean };
  paypal: { clientId: string; clientSecret: string; mode: PaypalMode; enabled: boolean };
  /** Manual payment (Cash on Delivery / bank transfer / UPI): the order is recorded as pending until you mark it paid. */
  cod: { enabled: boolean; label: string; instructions: string };
  defaultGateway: GatewayId;
}

/** What the browser may see: secrets are replaced by `hasSecret` + a short hint. */
export interface GatewayView {
  razorpay: { keyId: string; hasSecret: boolean; secretHint: string; enabled: boolean; connected: boolean; mode: "test" | "live" | "" };
  stripe: { publishableKey: string; hasSecret: boolean; secretHint: string; enabled: boolean; connected: boolean; mode: "test" | "live" | "" };
  paypal: { clientId: string; hasSecret: boolean; secretHint: string; enabled: boolean; connected: boolean; mode: PaypalMode };
  cod: { enabled: boolean; label: string; instructions: string };
  defaultGateway: GatewayId;
}

export type PaymentKind = "course" | "webinar" | "product" | "service" | "landing" | "other";
export const PAYMENT_KINDS: { id: PaymentKind; label: string }[] = [
  { id: "service", label: "Service" },
  { id: "product", label: "Product" },
  { id: "webinar", label: "Webinar" },
  { id: "landing", label: "Landing page" },
  { id: "course", label: "Course" },
  { id: "other", label: "Other" },
];

/**
 * Who a payment is paid TO. A reseller's own gateway ("reseller" scope) takes landing-page payments only. Everything a reseller owes
 * the platform (the membership, a client-portal subscription, Build Credits) is paid to the platform's own account ("platform" scope).
 * The server picks the scope from the purpose; the browser never says which account to use.
 */
export type PaymentScope = "reseller" | "platform";
export type PlatformPurpose = "reseller_subscription" | "portal_subscription" | "credits";
export const PLATFORM_PURPOSES: PlatformPurpose[] = ["reseller_subscription", "portal_subscription", "credits"];
export const scopeOf = (purpose: "landing" | PlatformPurpose): PaymentScope => (purpose === "landing" ? "reseller" : "platform");

export const LANDING_ONLY_MESSAGE = "Your payment gateways collect payments made on your landing pages only. Choose “Landing page”. (Your membership and client-portal subscriptions are paid to the platform, not here.)";
export const isLandingLink = (l: Pick<PayLink, "kind">): boolean => l.kind === "landing";

/**
 * Can this public pay link take a payment? A reseller workspace (`ws` set) takes landing-page payments only, so a link of any other
 * kind (made before the rule) is unavailable and never reaches a gateway. The platform's own workspace (`ws` null) is not restricted.
 */
export const payLinkUnavailable = (link: Pick<PayLink, "kind" | "active"> | null, ws: string | null): boolean => !link || !link.active || (ws !== null && !isLandingLink(link));

export const CURRENCIES = ["INR", "USD", "EUR", "GBP", "AED", "AUD", "CAD", "SGD"] as const;
export type Currency = (typeof CURRENCIES)[number];
export const CURRENCY_SYMBOL: Record<string, string> = { INR: "₹", USD: "$", EUR: "€", GBP: "£", AED: "AED ", AUD: "A$", CAD: "C$", SGD: "S$" };

/** A shareable "pay me" link — the amount is fixed server-side, so a visitor can't change the price. */
export interface PayLink {
  id: string;
  slug: string;
  title: string;
  description: string;
  /** Major units (₹499.00 → 499). */
  amount: number;
  currency: Currency;
  kind: PaymentKind;
  /** "auto" = the default gateway; otherwise force one. */
  gateway: "auto" | GatewayId;
  active: boolean;
  /** Shown after a successful payment. */
  successMessage: string;
  /** Optional redirect after payment (https only). */
  redirectUrl: string;
  createdAt: number;
  updatedAt: number;
}

export interface Transaction {
  id: string;
  /** Pay link id, or the course id for course payments. */
  refId: string;
  kind: PaymentKind;
  title: string;
  gateway: GatewayId | "cod" | "upi";
  /** Undefined means paid. Manual (COD) orders start as "pending" until the owner marks them paid. */
  status?: "paid" | "pending";
  /** Server-only: the course access token a manual order will unlock once marked paid. */
  claimToken?: string;
  /** Server-only: owning academy for course orders. */
  academyId?: string;
  amount: number;
  currency: string;
  customerName: string;
  customerEmail: string;
  /** Razorpay payment id / Stripe payment intent (or session) id. */
  providerPaymentId: string;
  createdAt: number;
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

export function maskSecret(s: string): string {
  const t = (s ?? "").trim();
  return t ? `••••${t.slice(-4)}` : "";
}

/** ₹499.00 → 49900. All supported currencies have 2 decimals. */
export const toMinor = (amount: number): number => Math.round(amount * 100);

export function formatMoney(amount: number, currency: string): string {
  const sym = CURRENCY_SYMBOL[currency] ?? `${currency} `;
  return `${sym}${amount.toLocaleString(currency === "INR" ? "en-IN" : "en-US", { minimumFractionDigits: Number.isInteger(amount) ? 0 : 2, maximumFractionDigits: 2 })}`;
}

export function keyMode(key: string): "test" | "live" | "" {
  const k = (key ?? "").trim();
  if (/^(rzp_test_|pk_test_|sk_test_|rk_test_)/.test(k)) return "test";
  if (/^(rzp_live_|pk_live_|sk_live_|rk_live_)/.test(k)) return "live";
  return "";
}

export const isConfigured = (s: GatewaySettings, g: GatewayId): boolean =>
  g === "razorpay" ? Boolean(s.razorpay.keyId && s.razorpay.keySecret)
    : g === "paypal" ? Boolean(s.paypal.clientId && s.paypal.clientSecret)
    : Boolean(s.stripe.secretKey);

/** Gateways that can take a payment right now (configured AND switched on). */
export function availableGateways(s: GatewaySettings): GatewayId[] {
  return GATEWAYS.filter((g) => s[g].enabled && isConfigured(s, g));
}

/** Every method a customer can choose right now: online gateways plus manual COD when switched on. */
export function availableMethods(s: GatewaySettings): PayMethod[] {
  return [...availableGateways(s), ...(s.cod.enabled ? (["cod"] as PayMethod[]) : [])];
}

export const PAY_METHOD_LABEL: Record<PayMethod, string> = {
  razorpay: "UPI / Cards / Netbanking (Razorpay)",
  stripe: "Credit / Debit card (Stripe)",
  paypal: "PayPal",
  cod: "Cash on Delivery / manual payment",
};

/** Which gateway to use: the preferred one if available, else the default, else any available one. */
export function pickGateway(s: GatewaySettings, preferred?: string): GatewayId | null {
  const ok = availableGateways(s);
  if (preferred && (ok as string[]).includes(preferred)) return preferred as GatewayId;
  if (ok.includes(s.defaultGateway)) return s.defaultGateway;
  return ok[0] ?? null;
}

export function viewOf(s: GatewaySettings): GatewayView {
  return {
    razorpay: { keyId: s.razorpay.keyId, hasSecret: Boolean(s.razorpay.keySecret), secretHint: maskSecret(s.razorpay.keySecret), enabled: s.razorpay.enabled, connected: isConfigured(s, "razorpay"), mode: keyMode(s.razorpay.keyId) },
    stripe: { publishableKey: s.stripe.publishableKey, hasSecret: Boolean(s.stripe.secretKey), secretHint: maskSecret(s.stripe.secretKey), enabled: s.stripe.enabled, connected: isConfigured(s, "stripe"), mode: keyMode(s.stripe.secretKey) },
    paypal: { clientId: s.paypal.clientId, hasSecret: Boolean(s.paypal.clientSecret), secretHint: maskSecret(s.paypal.clientSecret), enabled: s.paypal.enabled, connected: isConfigured(s, "paypal"), mode: s.paypal.mode },
    cod: { ...s.cod },
    defaultGateway: s.defaultGateway,
  };
}

// ─── Sanitisers ──────────────────────────────────────────────────────────────

const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : undefined);

export interface GatewayPatchResult { patch: Partial<{ razorpay: Partial<GatewaySettings["razorpay"]>; stripe: Partial<GatewaySettings["stripe"]>; paypal: Partial<GatewaySettings["paypal"]>; cod: Partial<GatewaySettings["cod"]>; defaultGateway: GatewayId }>; disconnect?: GatewayId; error?: string }

/** Validates a Settings → Integrations save. A blank secret means "keep the saved one". */
export function sanitizeGatewayPatch(input: unknown): GatewayPatchResult {
  const o = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const patch: GatewayPatchResult["patch"] = {};
  const dis = o.disconnect;
  if (dis === "razorpay" || dis === "stripe" || dis === "paypal") return { patch, disconnect: dis };

  const rz = o.razorpay && typeof o.razorpay === "object" ? (o.razorpay as Record<string, unknown>) : null;
  if (rz) {
    const r: Partial<GatewaySettings["razorpay"]> = {};
    const keyId = str(rz.keyId, 80);
    if (keyId !== undefined) {
      if (keyId && !/^rzp_(test|live)_[A-Za-z0-9]{6,}$/.test(keyId)) return { patch, error: "That doesn't look like a Razorpay Key ID (it starts with rzp_test_ or rzp_live_)." };
      r.keyId = keyId;
    }
    const secret = str(rz.keySecret, 120);
    if (secret) r.keySecret = secret;
    if (typeof rz.enabled === "boolean") r.enabled = rz.enabled;
    patch.razorpay = r;
  }
  const st = o.stripe && typeof o.stripe === "object" ? (o.stripe as Record<string, unknown>) : null;
  if (st) {
    const s: Partial<GatewaySettings["stripe"]> = {};
    const pk = str(st.publishableKey, 160);
    if (pk !== undefined) {
      if (pk && !/^pk_(test|live)_[A-Za-z0-9]{10,}$/.test(pk)) return { patch, error: "That doesn't look like a Stripe publishable key (it starts with pk_test_ or pk_live_)." };
      s.publishableKey = pk;
    }
    const sk = str(st.secretKey, 200);
    if (sk) {
      if (!/^(sk|rk)_(test|live)_[A-Za-z0-9]{10,}$/.test(sk)) return { patch, error: "That doesn't look like a Stripe secret key (it starts with sk_test_ or sk_live_)." };
      s.secretKey = sk;
    }
    if (typeof st.enabled === "boolean") s.enabled = st.enabled;
    patch.stripe = s;
  }
  const pp = o.paypal && typeof o.paypal === "object" ? (o.paypal as Record<string, unknown>) : null;
  if (pp) {
    const p: Partial<GatewaySettings["paypal"]> = {};
    const cid = str(pp.clientId, 160);
    if (cid !== undefined) {
      if (cid && !/^[A-Za-z0-9_-]{20,}$/.test(cid)) return { patch, error: "That doesn't look like a PayPal Client ID (a long string of letters and numbers — copy it from developer.paypal.com → Apps & Credentials)." };
      p.clientId = cid;
    }
    const sec = str(pp.clientSecret, 200);
    if (sec) {
      if (!/^[A-Za-z0-9_-]{20,}$/.test(sec)) return { patch, error: "That doesn't look like a PayPal Client Secret. Copy it again from Apps & Credentials." };
      p.clientSecret = sec;
    }
    if (pp.mode === "sandbox" || pp.mode === "live") p.mode = pp.mode;
    if (typeof pp.enabled === "boolean") p.enabled = pp.enabled;
    patch.paypal = p;
  }
  const cd = o.cod && typeof o.cod === "object" ? (o.cod as Record<string, unknown>) : null;
  if (cd) {
    const c: Partial<GatewaySettings["cod"]> = {};
    if (typeof cd.enabled === "boolean") c.enabled = cd.enabled;
    const label = str(cd.label, 40); if (label !== undefined) c.label = label || "Cash on Delivery";
    const ins = typeof cd.instructions === "string" ? cd.instructions.trim().slice(0, 800) : undefined; if (ins !== undefined) c.instructions = ins;
    patch.cod = c;
  }
  if (o.defaultGateway === "razorpay" || o.defaultGateway === "stripe" || o.defaultGateway === "paypal") patch.defaultGateway = o.defaultGateway;
  return { patch };
}

export function cleanAmount(v: unknown): number | undefined {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  if (!Number.isFinite(n)) return undefined;
  return Math.round(n * 100) / 100;
}

const httpsOnly = (u: string) => (/^https:\/\/[^\s]+$/i.test(u) ? u : "");

export function sanitizeLinkPatch(input: unknown, opts: { landingOnly?: boolean } = {}): { patch: Partial<PayLink>; error?: string } {
  const o = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const p: Partial<PayLink> = {};
  const title = str(o.title, 120);
  if (title !== undefined) { if (!title) return { patch: p, error: "Give the payment a title." }; p.title = title; }
  const desc = str(o.description, 600); if (desc !== undefined) p.description = desc;
  if (o.amount !== undefined) {
    const a = cleanAmount(o.amount);
    if (a === undefined || a < 1 || a > 10_000_000) return { patch: p, error: "Enter an amount between 1 and 10,000,000." };
    p.amount = a;
  }
  if ((CURRENCIES as readonly string[]).includes(o.currency as string)) p.currency = o.currency as Currency;
  if (PAYMENT_KINDS.some((k) => k.id === o.kind)) p.kind = o.kind as PaymentKind;
  // A reseller's gateway collects landing-page payments only: any other purpose is refused, and a new link defaults to landing.
  if (opts.landingOnly) {
    if (o.kind !== undefined && o.kind !== "landing") return { patch: p, error: LANDING_ONLY_MESSAGE };
    p.kind = "landing";
  }
  if (o.gateway === "auto" || o.gateway === "razorpay" || o.gateway === "stripe" || o.gateway === "paypal") p.gateway = o.gateway;
  if (typeof o.active === "boolean") p.active = o.active;
  const msg = str(o.successMessage, 300); if (msg !== undefined) p.successMessage = msg;
  const red = str(o.redirectUrl, 500); if (red !== undefined) p.redirectUrl = httpsOnly(red);
  if (typeof o.slug === "string") { const s = slugify(o.slug); if (s) p.slug = s; }
  return { patch: p };
}

export function blankLink(): Omit<PayLink, "id" | "slug" | "createdAt" | "updatedAt"> {
  return { title: "", description: "", amount: 0, currency: "INR", kind: "service", gateway: "auto", active: true, successMessage: "Thank you! Your payment was received.", redirectUrl: "" };
}

export type PublicPayLink = Pick<PayLink, "slug" | "title" | "description" | "amount" | "currency" | "kind" | "successMessage" | "redirectUrl">;
export const toPublicLink = (l: PayLink): PublicPayLink => ({ slug: l.slug, title: l.title, description: l.description, amount: l.amount, currency: l.currency, kind: l.kind, successMessage: l.successMessage, redirectUrl: l.redirectUrl });

type GatewayChange = GatewayPatchResult["patch"];
/** Merges a validated patch into settings (in place). Saving new keys switches that gateway on, unless `enabled` says otherwise. */
export function applyGatewayPatch(s: GatewaySettings, patch: GatewayChange): GatewaySettings {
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
  return s;
}
/** Clears one gateway's keys (in place). */
export function resetGateway(s: GatewaySettings, g: GatewayId): GatewaySettings {
  const d = defaultGatewaySettings();
  if (g === "razorpay") s.razorpay = d.razorpay; else if (g === "paypal") s.paypal = d.paypal; else s.stripe = d.stripe;
  return s;
}

export const defaultGatewaySettings = (): GatewaySettings => ({
  razorpay: { keyId: "", keySecret: "", enabled: false },
  stripe: { publishableKey: "", secretKey: "", enabled: false },
  paypal: { clientId: "", clientSecret: "", mode: "sandbox", enabled: false },
  cod: { enabled: false, label: "Cash on Delivery", instructions: "" },
  defaultGateway: "razorpay",
});
