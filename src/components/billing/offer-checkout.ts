// Pay for a reseller offer online straight from the offer page: price and gateway come from the server, Razorpay's window opens, the payment is verified,
// and the caller is told it is paid. Nothing here picks an amount or an account. Stripe and PayPal leave the page and come back to it (SubscriptionPay
// finishes those). If no online gateway is set up, the caller is sent to the UPI page instead.

interface RzpInstance { open: () => void; on: (e: string, cb: (r: { error?: { description?: string } }) => void) => void }
type RzpWindow = Window & { Razorpay?: new (o: Record<string, unknown>) => RzpInstance };

export const loadRazorpay = (): Promise<boolean> =>
  new Promise((resolve) => {
    if ((window as RzpWindow).Razorpay) return resolve(true);
    const s = document.createElement("script");
    s.src = "https://checkout.razorpay.com/v1/checkout.js";
    s.onload = () => resolve(true);
    s.onerror = () => resolve(false);
    document.body.appendChild(s);
  });

type Reply = Record<string, any> | null; // eslint-disable-line @typescript-eslint/no-explicit-any
export type Post = (body: object) => Promise<Reply>;

const URL_RESELLER = "/api/billing/reseller-subscription";
export const postSubscription = (offerSlug: string): Post => (body) =>
  fetch(URL_RESELLER, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...body, offerSlug }) }).then((r) => r.json()).catch(() => null) as Promise<Reply>;

export interface CheckoutHooks {
  /** The payment is verified. `orderId` is our order, for the page after paying. */
  onPaid: (orderId: string) => void;
  /** No online gateway is set up: the buyer pays by UPI on the payment page. */
  onUpi: () => void;
  onError: (message: string) => void;
  onBusy: (busy: boolean) => void;
}

export async function startOfferCheckout(slug: string, hooks: CheckoutHooks, post: Post = postSubscription(slug)): Promise<void> {
  const { onPaid, onUpi, onError, onBusy } = hooks;
  onBusy(true);
  const q = await post({ action: "quote" });
  if (!q?.ok) { onBusy(false); onError(q?.error ?? "Could not load the price. Try again in a moment."); return; }
  const gateways = (q.gateways ?? []) as { id: string }[];
  if (!gateways.length) { onBusy(false); onUpi(); return; }
  const gateway = (gateways.find((g) => g.id === "razorpay") ?? gateways[0]).id;

  const o = await post({ action: "order", gateway, returnTo: "offer" });
  if (!o?.ok) { onBusy(false); onError(o?.error ?? "Could not start the payment."); return; }
  const c = o.checkout as { gateway: string; url?: string; keyId?: string; orderId?: string; amount?: number; currency?: string; label?: string };
  const ourOrder = String(o.orderId ?? "");
  if (c.url) { window.location.href = c.url; return; } // Stripe / PayPal: the offer page finishes the payment when they come back
  if (!(await loadRazorpay())) { onBusy(false); onError("Could not load the payment window. Check your internet connection."); return; }

  const Rzp = (window as RzpWindow).Razorpay!;
  const rz = new Rzp({
    key: c.keyId, order_id: c.orderId, amount: c.amount, currency: c.currency, name: "Cluvex", description: c.label,
    modal: { ondismiss: () => onBusy(false) },
    handler: async (p: { razorpay_payment_id: string; razorpay_order_id: string; razorpay_signature: string }) => {
      const v = await post({ action: "verify", orderId: p.razorpay_order_id, paymentId: p.razorpay_payment_id, signature: p.razorpay_signature });
      if (v?.ok) { onBusy(false); onPaid(ourOrder || String(v.order?.id ?? "")); }
      else { onBusy(false); onError(v?.error ?? "Payment received, but we could not confirm it yet. It will be applied shortly. If you were charged, contact support."); }
    },
  });
  rz.on("payment.failed", (r) => { onBusy(false); onError(r.error?.description ?? "The payment failed. You have not been charged."); });
  rz.open();
}
