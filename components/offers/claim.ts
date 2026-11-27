// What "Claim This Offer" and "Claim Your Offer Now" do. They open the Razorpay payment window and nothing else: they never send the buyer to another page by
// themselves. After a verified payment the buyer is taken to the page where a screenshot of the payment is uploaded. When the payment cannot start, the reason
// is shown, with a link only where there is a real alternative.

import { startOfferCheckout } from "@/components/billing/offer-checkout";

export interface ClaimEnv {
  slug: string;
  user: { kind?: "admin" | "reseller" } | null;
  navigate: (url: string) => void;
  showError: (message: string, link?: { href: string; label: string }) => void;
  clearError: () => void;
  setBusy: (busy: boolean) => void;
  start?: typeof startOfferCheckout;
}

export const payPageUrl = (slug: string): string => `/offer/${encodeURIComponent(slug)}/pay`;
export const afterPaymentUrl = (slug: string, orderId?: string): string => `${payPageUrl(slug)}?paid=${encodeURIComponent(orderId || "1")}`;

export function claimOffer(env: ClaimEnv): void {
  const { slug, user, navigate, showError, clearError, setBusy } = env;
  clearError();
  if (!user) { navigate(`/reseller/login?next=${encodeURIComponent(`/offer/${slug}`)}`); return; }
  if (user.kind === "admin") {
    showError("You are signed in as an admin, and an admin account cannot pay. Sign in with a reseller account to pay for this offer.", { href: payPageUrl(slug), label: "Preview the payment page" });
    return;
  }
  void (env.start ?? startOfferCheckout)(slug, {
    onPaid: (id) => navigate(afterPaymentUrl(slug, id)),
    onUpi: () => showError("Online payment (Razorpay) is not set up for the platform yet, so the payment window cannot open. An admin needs to connect Razorpay under Settings → Integrations → Payment Gateways, or add the keys under Control → Payments.", { href: payPageUrl(slug), label: "Pay by UPI instead" }),
    onError: (m) => showError(m),
    onBusy: setBusy,
  });
}

/** The three pages of an offer's funnel. */
export const funnelPages = (slug: string): { key: "landing" | "upload" | "thanks"; label: string; url: string }[] => [
  { key: "landing", label: "Landing page", url: `/offer/${encodeURIComponent(slug)}` },
  { key: "upload", label: "Screenshot page", url: `/offer/${encodeURIComponent(slug)}/pay` },
  { key: "thanks", label: "Thank-you page", url: `/offer/${encodeURIComponent(slug)}/thank-you` },
];
export const thanksUrl = (slug: string): string => `/offer/${encodeURIComponent(slug)}/thank-you`;
