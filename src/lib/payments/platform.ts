// The PLATFORM's own payment accounts: where the reseller membership, client-portal subscriptions and Build Credits are paid.
// These are never the reseller's gateways and nothing under a reseller workspace can name or change them.
//
// Where the keys come from (environment first, so a deployment can pin them):
//   PLATFORM_RAZORPAY_KEY_ID / PLATFORM_RAZORPAY_KEY_SECRET / PLATFORM_RAZORPAY_WEBHOOK_SECRET
//   PLATFORM_STRIPE_SECRET_KEY / PLATFORM_STRIPE_PUBLISHABLE_KEY / PLATFORM_STRIPE_WEBHOOK_SECRET
//   PLATFORM_PAYPAL_CLIENT_ID / PLATFORM_PAYPAL_CLIENT_SECRET / PLATFORM_PAYPAL_MODE (sandbox | live)
// Anything the environment does not set can be saved by an admin (Control → Payments). Saved secrets are encrypted at rest, live in a
// document that is NOT inside any reseller workspace, and are never sent to the browser (only a masked hint).

import { docIO } from "@/lib/insforge/doc-store";
import { makeCipher } from "@/lib/security/secrets";
import { runInWorkspace } from "@/lib/workspace-context";
import { getGatewaySettings } from "./store";
import { GATEWAYS, defaultGatewaySettings, isConfigured, maskSecret, viewOf, type GatewayId, type GatewaySettings, type GatewayView } from "./shared";

const cipher = makeCipher("cluvex-platform-payments-v1", ["PAYMENTS_ENC_KEY", "PORTAL_ENC_KEY", "TOKEN_ENC_KEY"]);

// ─── Stored document (global: not per workspace) ─────────────────────────────

interface Saved {
  razorpay: { keyId: string; secretEnc: string; webhookSecretEnc: string; enabled: boolean };
  stripe: { publishableKey: string; secretEnc: string; webhookSecretEnc: string; enabled: boolean };
  paypal: { clientId: string; secretEnc: string; mode: "sandbox" | "live"; enabled: boolean };
  defaultGateway: GatewayId;
  /** What the reseller membership costs and how long it lasts. null amount = not set: membership checkout stays closed. */
  membership: { amountInr: number | null; termMonths: number };
  /** The reseller offer (Control → Reseller Offers) whose price and term the "Renew your reseller account" window uses. "" = none: the membership price above is used. */
  renewalOfferId: string;
  updatedAt: number;
}
const io = docIO("platform-payments", "PLATFORM_PAYMENTS_STORE_PATH", "platform-payments-store.json");

const blank = (): Saved => ({
  razorpay: { keyId: "", secretEnc: "", webhookSecretEnc: "", enabled: false },
  stripe: { publishableKey: "", secretEnc: "", webhookSecretEnc: "", enabled: false },
  paypal: { clientId: "", secretEnc: "", mode: "sandbox", enabled: false },
  defaultGateway: "razorpay",
  membership: { amountInr: null, termMonths: 12 },
  renewalOfferId: "",
  updatedAt: 0,
});

function load(): Saved {
  const raw = io.read() as Partial<Saved> | null;
  const d = blank();
  if (!raw || typeof raw !== "object") return d;
  return {
    razorpay: { ...d.razorpay, ...(raw.razorpay ?? {}) },
    stripe: { ...d.stripe, ...(raw.stripe ?? {}) },
    paypal: { ...d.paypal, ...(raw.paypal ?? {}) },
    defaultGateway: raw.defaultGateway === "stripe" || raw.defaultGateway === "paypal" ? raw.defaultGateway : "razorpay",
    membership: {
      amountInr: typeof raw.membership?.amountInr === "number" && raw.membership.amountInr > 0 ? raw.membership.amountInr : null,
      termMonths: Number.isInteger(raw.membership?.termMonths) && (raw.membership!.termMonths as number) >= 1 && (raw.membership!.termMonths as number) <= 60 ? (raw.membership!.termMonths as number) : 12,
    },
    renewalOfferId: typeof raw.renewalOfferId === "string" ? raw.renewalOfferId.slice(0, 80) : "",
    updatedAt: typeof raw.updatedAt === "number" ? raw.updatedAt : 0,
  };
}
const save = (s: Saved): void => io.write({ ...s, updatedAt: Date.now() });
const dec = (enc: string): string => { if (!enc) return ""; try { return cipher.decrypt(enc); } catch { return ""; } };
const env = (e: NodeJS.ProcessEnv, k: string): string => (e[k] ?? "").trim();

// ─── What the platform can charge with ───────────────────────────────────────

export type KeySource = "env" | "saved" | "company" | "";

/** The Company's own gateways (the admin's Settings → Integrations → Payment Gateways). Never a reseller's. */
function companyGateways(): GatewaySettings {
  try { return runInWorkspace(null, () => getGatewaySettings()); } catch { return defaultGatewaySettings(); }
}
const ready = (s: GatewaySettings, g: GatewayId): boolean => s[g].enabled && isConfigured(s, g);

/** Platform gateways: the environment wins; the admin-saved values (Control → Payments) fill whatever the environment leaves empty; a gateway that is still
 *  missing falls back to the one the Company connected in its own Settings, so connecting Razorpay there is enough to take offer and membership payments. */
export function getPlatformGateways(e: NodeJS.ProcessEnv = process.env): GatewaySettings {
  const out = ownPlatformGateways(e);
  const company = companyGateways();
  for (const g of GATEWAYS) if (!ready(out, g) && ready(company, g)) (out as unknown as Record<string, unknown>)[g] = { ...company[g] };
  return out;
}

/** Which gateways are taken from the Company's own Settings because Control → Payments and the environment have none. */
export function companyFallbacks(e: NodeJS.ProcessEnv = process.env): GatewayId[] {
  const own = ownPlatformGateways(e), company = companyGateways();
  return GATEWAYS.filter((g) => !ready(own, g) && ready(company, g));
}

function ownPlatformGateways(e: NodeJS.ProcessEnv): GatewaySettings {
  const s = load();
  const out = defaultGatewaySettings();
  out.defaultGateway = s.defaultGateway;

  const rzId = env(e, "PLATFORM_RAZORPAY_KEY_ID"), rzSec = env(e, "PLATFORM_RAZORPAY_KEY_SECRET");
  out.razorpay = rzId && rzSec ? { keyId: rzId, keySecret: rzSec, enabled: true } : { keyId: s.razorpay.keyId, keySecret: dec(s.razorpay.secretEnc), enabled: s.razorpay.enabled };

  const stSec = env(e, "PLATFORM_STRIPE_SECRET_KEY");
  out.stripe = stSec ? { publishableKey: env(e, "PLATFORM_STRIPE_PUBLISHABLE_KEY"), secretKey: stSec, enabled: true } : { publishableKey: s.stripe.publishableKey, secretKey: dec(s.stripe.secretEnc), enabled: s.stripe.enabled };

  const ppId = env(e, "PLATFORM_PAYPAL_CLIENT_ID"), ppSec = env(e, "PLATFORM_PAYPAL_CLIENT_SECRET");
  const ppMode = env(e, "PLATFORM_PAYPAL_MODE") === "live" ? "live" : "sandbox";
  out.paypal = ppId && ppSec ? { clientId: ppId, clientSecret: ppSec, mode: ppMode, enabled: true } : { clientId: s.paypal.clientId, clientSecret: dec(s.paypal.secretEnc), mode: s.paypal.mode, enabled: s.paypal.enabled };

  out.cod = { enabled: false, label: "", instructions: "" }; // the platform's manual path is the UPI / bank request in Build Credits
  return out;
}

/** Webhook signing secrets (Razorpay: the webhook secret; Stripe: the endpoint signing secret). */
export function platformWebhookSecrets(e: NodeJS.ProcessEnv = process.env): { razorpay: string; stripe: string } {
  const s = load();
  return { razorpay: env(e, "PLATFORM_RAZORPAY_WEBHOOK_SECRET") || dec(s.razorpay.webhookSecretEnc), stripe: env(e, "PLATFORM_STRIPE_WEBHOOK_SECRET") || dec(s.stripe.webhookSecretEnc) };
}

export const getRenewalOfferId = (): string => load().renewalOfferId;
export function setRenewalOfferId(id: string): void { const s = load(); s.renewalOfferId = id.trim().slice(0, 80); save(s); }

export interface MembershipPricing { amountInr: number | null; termMonths: number }
export const getMembershipPricing = (): MembershipPricing => ({ ...load().membership });

// ─── Admin view and saves ────────────────────────────────────────────────────

export interface PlatformPaymentsView {
  gateways: GatewayView;
  /** Where each gateway's keys come from: the environment (cannot be changed here) or saved by an admin. */
  source: { razorpay: KeySource; stripe: KeySource; paypal: KeySource };
  webhook: { razorpay: boolean; stripe: boolean; razorpayHint: string; stripeHint: string };
  membership: MembershipPricing;
  /** The paths to enter in each gateway's dashboard. */
  webhookPaths: { razorpay: string; stripe: string };
}

export function platformView(e: NodeJS.ProcessEnv = process.env): PlatformPaymentsView {
  const s = load();
  const g = getPlatformGateways(e);
  const hooks = platformWebhookSecrets(e);
  const fb = companyFallbacks(e);
  return {
    gateways: viewOf(g),
    source: {
      razorpay: env(e, "PLATFORM_RAZORPAY_KEY_ID") && env(e, "PLATFORM_RAZORPAY_KEY_SECRET") ? "env" : s.razorpay.keyId || s.razorpay.secretEnc ? "saved" : fb.includes("razorpay") ? "company" : "",
      stripe: env(e, "PLATFORM_STRIPE_SECRET_KEY") ? "env" : s.stripe.secretEnc ? "saved" : fb.includes("stripe") ? "company" : "",
      paypal: env(e, "PLATFORM_PAYPAL_CLIENT_ID") && env(e, "PLATFORM_PAYPAL_CLIENT_SECRET") ? "env" : s.paypal.clientId || s.paypal.secretEnc ? "saved" : fb.includes("paypal") ? "company" : "",
    },
    webhook: { razorpay: !!hooks.razorpay, stripe: !!hooks.stripe, razorpayHint: maskSecret(hooks.razorpay), stripeHint: maskSecret(hooks.stripe) },
    membership: s.membership,
    webhookPaths: { razorpay: "/api/billing/webhook/razorpay", stripe: "/api/billing/webhook/stripe" },
  };
}

export interface PlatformPatch {
  razorpay?: { keyId?: string; keySecret?: string; webhookSecret?: string; enabled?: boolean };
  stripe?: { publishableKey?: string; secretKey?: string; webhookSecret?: string; enabled?: boolean };
  paypal?: { clientId?: string; clientSecret?: string; mode?: "sandbox" | "live"; enabled?: boolean };
  defaultGateway?: GatewayId;
  disconnect?: GatewayId;
}

/** Saves what the admin entered (already validated by sanitizeGatewayPatch). A blank secret keeps the saved one. Secrets are encrypted. */
export function savePlatformGateways(p: PlatformPatch): void {
  const s = load();
  if (p.disconnect) {
    const d = blank();
    if (p.disconnect === "razorpay") s.razorpay = d.razorpay; else if (p.disconnect === "stripe") s.stripe = d.stripe; else s.paypal = d.paypal;
    save(s);
    return;
  }
  if (p.razorpay) {
    const had = Boolean(s.razorpay.keyId && s.razorpay.secretEnc);
    if (p.razorpay.keyId !== undefined) s.razorpay.keyId = p.razorpay.keyId;
    if (p.razorpay.keySecret) s.razorpay.secretEnc = cipher.encrypt(p.razorpay.keySecret);
    if (p.razorpay.webhookSecret) s.razorpay.webhookSecretEnc = cipher.encrypt(p.razorpay.webhookSecret);
    if (typeof p.razorpay.enabled === "boolean") s.razorpay.enabled = p.razorpay.enabled; else if (!had && s.razorpay.keyId && s.razorpay.secretEnc) s.razorpay.enabled = true;
  }
  if (p.stripe) {
    const had = Boolean(s.stripe.secretEnc);
    if (p.stripe.publishableKey !== undefined) s.stripe.publishableKey = p.stripe.publishableKey;
    if (p.stripe.secretKey) s.stripe.secretEnc = cipher.encrypt(p.stripe.secretKey);
    if (p.stripe.webhookSecret) s.stripe.webhookSecretEnc = cipher.encrypt(p.stripe.webhookSecret);
    if (typeof p.stripe.enabled === "boolean") s.stripe.enabled = p.stripe.enabled; else if (!had && s.stripe.secretEnc) s.stripe.enabled = true;
  }
  if (p.paypal) {
    const had = Boolean(s.paypal.clientId && s.paypal.secretEnc);
    if (p.paypal.clientId !== undefined) s.paypal.clientId = p.paypal.clientId;
    if (p.paypal.clientSecret) s.paypal.secretEnc = cipher.encrypt(p.paypal.clientSecret);
    if (p.paypal.mode) s.paypal.mode = p.paypal.mode;
    if (typeof p.paypal.enabled === "boolean") s.paypal.enabled = p.paypal.enabled; else if (!had && s.paypal.clientId && s.paypal.secretEnc) s.paypal.enabled = true;
  }
  if (p.defaultGateway) s.defaultGateway = p.defaultGateway;
  save(s);
}

/** The membership price and term. Amount in rupees (whole), term in months (1 to 60). null amount closes membership checkout. */
export function saveMembershipPricing(input: { amountInr?: unknown; termMonths?: unknown }): { ok: true } | { ok: false; error: string } {
  const s = load();
  if (input.amountInr !== undefined) {
    if (input.amountInr === null || input.amountInr === "") s.membership.amountInr = null;
    else {
      const n = Number(input.amountInr);
      if (!Number.isFinite(n) || n < 1 || n > 10_000_000) return { ok: false, error: "Enter the membership price in rupees (1 to 10,000,000), or leave it empty to close membership checkout." };
      s.membership.amountInr = Math.round(n * 100) / 100;
    }
  }
  if (input.termMonths !== undefined) {
    const n = Number(input.termMonths);
    if (!Number.isInteger(n) || n < 1 || n > 60) return { ok: false, error: "The membership term must be a whole number of months from 1 to 60." };
    s.membership.termMonths = n;
  }
  save(s);
  return { ok: true };
}
