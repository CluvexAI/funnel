// Buying Build Credits with the platform's own Razorpay account (not the reseller's: theirs is for landing-page sales to their clients).
// Keys come from the environment (or the admin's saved platform settings): PLATFORM_RAZORPAY_KEY_ID and PLATFORM_RAZORPAY_KEY_SECRET (+ PLATFORM_RAZORPAY_WEBHOOK_SECRET
// for the optional webhook that credits a payment even if the buyer closes the tab). Price: CREDIT_PRICE_INR rupees per credit.

import { getPlatformGateways, platformWebhookSecrets } from "@/lib/payments/platform";
import type { GatewaySettings } from "@/lib/payments/shared";

export const CREDIT_PACKS = [500, 1000, 2500, 5000] as const;
export const MIN_TOPUP = 100;
export const MAX_TOPUP = 100_000;

export interface PlatformRazorpay { keyId: string; keySecret: string; webhookSecret: string }

/** The platform's Razorpay account: the environment first, then what an admin saved under Control > Payments (lib/payments/platform.ts). */
export function platformRazorpay(env: NodeJS.ProcessEnv = process.env): PlatformRazorpay | null {
  const g = getPlatformGateways(env).razorpay;
  if (!g.keyId || !g.keySecret || !g.enabled) return null;
  return { keyId: g.keyId, keySecret: g.keySecret, webhookSecret: platformWebhookSecrets(env).razorpay };
}

/** The shape lib/payments/gateways.ts expects. */
export const asGateway = (p: PlatformRazorpay): GatewaySettings["razorpay"] => ({ keyId: p.keyId, keySecret: p.keySecret, enabled: true });

/** Rupees one credit costs (default 1). */
export function rupeesPerCredit(env: NodeJS.ProcessEnv = process.env): number {
  const n = Number(env.CREDIT_PRICE_INR);
  return Number.isFinite(n) && n > 0 ? n : 1;
}

/** Whole credits only, within the allowed range; null when the number is not acceptable. */
export function validCredits(v: unknown): number | null {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isInteger(n) && n >= MIN_TOPUP && n <= MAX_TOPUP ? n : null;
}

/** Paise to charge for that many credits. */
export const amountMinorFor = (credits: number, env: NodeJS.ProcessEnv = process.env): number => Math.round(credits * rupeesPerCredit(env) * 100);
