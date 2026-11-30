// @vitest-environment jsdom
// "Claim This Offer": the payment starts from the offer page. The price and gateway come from the server; Razorpay's window opens; a verified payment is reported.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { startOfferCheckout, type Post } from "../offer-checkout";

type Handler = (p: { razorpay_payment_id: string; razorpay_order_id: string; razorpay_signature: string }) => Promise<void>;
let opened: { options: Record<string, unknown>; handlers: Record<string, (r: { error?: { description?: string } }) => void> } | null;

beforeEach(() => {
  opened = null;
  (window as unknown as { Razorpay: unknown }).Razorpay = class {
    handlers: Record<string, (r: { error?: { description?: string } }) => void> = {};
    constructor(public options: Record<string, unknown>) {}
    on(e: string, cb: (r: { error?: { description?: string } }) => void) { this.handlers[e] = cb; }
    open() { opened = { options: this.options, handlers: this.handlers }; }
  };
});
afterEach(() => { delete (window as unknown as { Razorpay?: unknown }).Razorpay; vi.restoreAllMocks(); });

const hooks = () => ({ paid: [] as string[], upi: 0, errors: [] as string[], busy: [] as boolean[] });
const wire = (h: ReturnType<typeof hooks>) => ({ onPaid: (id: string) => h.paid.push(id), onUpi: () => { h.upi++; }, onError: (m: string) => h.errors.push(m), onBusy: (b: boolean) => h.busy.push(b) });
const posts = (script: Record<string, unknown>) => { const sent: Record<string, unknown>[] = []; const post: Post = async (body) => { sent.push(body as Record<string, unknown>); return (script[(body as { action: string }).action] ?? null) as never; }; return { post, sent }; };
const razorpayQuote = { ok: true, gateways: [{ id: "stripe" }, { id: "razorpay" }] };
const order = { ok: true, orderId: "sub_1", checkout: { gateway: "razorpay", keyId: "rzp_test_x", orderId: "order_9", amount: 6962000, currency: "INR", label: "Offer" } };

describe("starting the payment", () => {
  it("quotes, creates the order on the server's Razorpay, opens the window with the server's amount, and reports a verified payment with our order id", async () => {
    const h = hooks();
    const { post, sent } = posts({ quote: razorpayQuote, order, verify: { ok: true } });
    await startOfferCheckout("batch", wire(h), post);
    expect(sent.map((b) => b.action)).toEqual(["quote", "order"]);
    expect(sent[1]).toMatchObject({ gateway: "razorpay", returnTo: "offer" }); // Razorpay is preferred over the other gateway
    expect(opened?.options).toMatchObject({ key: "rzp_test_x", order_id: "order_9", amount: 6962000, currency: "INR" });
    expect(h.paid).toEqual([]); // not yet: the buyer has not paid
    await (opened!.options.handler as Handler)({ razorpay_payment_id: "pay_1", razorpay_order_id: "order_9", razorpay_signature: "sig" });
    expect(sent[2]).toMatchObject({ action: "verify", orderId: "order_9", paymentId: "pay_1", signature: "sig" });
    expect(h.paid).toEqual(["sub_1"]);
    expect(h.busy.at(-1)).toBe(false);
  });

  it("nothing in the request can set an amount or an account: only the action, the gateway and where to return", async () => {
    const { post, sent } = posts({ quote: razorpayQuote, order });
    await startOfferCheckout("batch", wire(hooks()), post);
    for (const b of sent) expect(Object.keys(b).sort().every((k) => ["action", "gateway", "returnTo"].includes(k))).toBe(true);
  });

  it("sends the buyer to the UPI page when no online gateway is set up", async () => {
    const h = hooks();
    const { post, sent } = posts({ quote: { ok: true, gateways: [] } });
    await startOfferCheckout("batch", wire(h), post);
    expect(h.upi).toBe(1);
    expect(sent.map((b) => b.action)).toEqual(["quote"]);
    expect(h.errors).toEqual([]);
  });

  it("says why when the server refuses (not eligible, closed, no price), and when it cannot be reached", async () => {
    const h = hooks();
    await startOfferCheckout("batch", wire(h), posts({ quote: { ok: false, error: "You have already claimed this offer." } }).post);
    expect(h.errors).toEqual(["You have already claimed this offer."]);
    const h2 = hooks();
    await startOfferCheckout("batch", wire(h2), posts({}).post);
    expect(h2.errors[0]).toMatch(/Could not load the price/);
    const h3 = hooks();
    await startOfferCheckout("batch", wire(h3), posts({ quote: razorpayQuote, order: { ok: false, error: "No payment account is set up." } }).post);
    expect(h3.errors).toEqual(["No payment account is set up."]);
    expect(h3.busy.at(-1)).toBe(false);
  });

  it("does not call it paid when the payment cannot be verified, and reports a failed payment and a closed window", async () => {
    const h = hooks();
    const { post } = posts({ quote: razorpayQuote, order, verify: { ok: false, error: "Payment could not be verified." } });
    await startOfferCheckout("batch", wire(h), post);
    await (opened!.options.handler as Handler)({ razorpay_payment_id: "p", razorpay_order_id: "order_9", razorpay_signature: "bad" });
    expect(h.paid).toEqual([]);
    expect(h.errors).toEqual(["Payment could not be verified."]);

    const f = hooks();
    await startOfferCheckout("batch", wire(f), posts({ quote: razorpayQuote, order }).post);
    opened!.handlers["payment.failed"]({ error: { description: "Card declined" } });
    expect(f.errors).toEqual(["Card declined"]);

    const d = hooks();
    await startOfferCheckout("batch", wire(d), posts({ quote: razorpayQuote, order }).post);
    (opened!.options.modal as { ondismiss: () => void }).ondismiss(); // the buyer closed the window
    expect(d.busy.at(-1)).toBe(false);
    expect(d.paid).toEqual([]);
  });
});
