// Which payment gateways can take a course payment right now (server-only).
// An academy's own Razorpay keys (the older per-academy setting) still win for Razorpay; otherwise the
// account-level gateways from Settings → Integrations are used. Stripe is account-level only.

import { availableGateways, pickGateway, type GatewayId, type GatewaySettings, type PayMethod } from "../payments/shared";
import { getGatewaySettings } from "../payments/store";
import type { Academy } from "./shared";

export interface CourseGateways {
  choices: PayMethod[];
  defaultGateway: GatewayId | null;
  razorpay: GatewaySettings["razorpay"] | null;
  stripeSecret: string | null;
  paypal: GatewaySettings["paypal"] | null;
  cod: { label: string; instructions: string } | null;
}

export function courseGateways(a: Pick<Academy, "razorpayKeyId" | "razorpayKeySecret">): CourseGateways {
  const s = getGatewaySettings();
  const own = a.razorpayKeyId && a.razorpayKeySecret ? { keyId: a.razorpayKeyId, keySecret: a.razorpayKeySecret, enabled: true } : null;
  // Merge the academy's own keys in as an enabled Razorpay so the shared helpers treat it uniformly.
  const merged: GatewaySettings = { ...s, razorpay: own ?? s.razorpay };
  const choices = availableGateways(merged);
  const def = pickGateway(merged);
  const cod = s.cod.enabled ? { label: s.cod.label, instructions: s.cod.instructions } : null;
  const online: PayMethod[] = def ? [def, ...choices.filter((g) => g !== def)] : choices;
  return {
    choices: cod ? [...online, "cod"] : online,
    defaultGateway: def,
    razorpay: choices.includes("razorpay") ? merged.razorpay : null,
    stripeSecret: choices.includes("stripe") ? s.stripe.secretKey : null,
    paypal: choices.includes("paypal") ? s.paypal : null,
    cod,
  };
}
