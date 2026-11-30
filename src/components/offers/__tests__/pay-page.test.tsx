// The offer payment page: the UPI link in the QR, and the first paint.
import { describe, expect, it, vi } from "vitest";

// The online payment form has its own tests (lib/payments); here it is a stand-in that says what it is.
vi.mock("@/components/billing/subscription-pay", () => ({ SubscriptionPay: (p: { buttonLabel?: string }) => <p>[online payment: {p.buttonLabel}]</p> }));
import { renderToStaticMarkup } from "react-dom/server";
import { OfferPayPage, upiLink, type OfferData, type PaidOrder, type Quote } from "../pay-page";
import { defaultContent, renderOfferContent } from "@/lib/offers/content";
import { defaultDesign } from "@/lib/offers/design";

describe("the UPI link in the QR", () => {
  it("holds the UPI id, the payee, the amount with two decimals, rupees and a short note", () => {
    const u = new URL(upiLink("shop@upi", "Cluvex Platform", 69620, "16 Oct batch"));
    expect(u.protocol).toBe("upi:");
    expect(Object.fromEntries(u.searchParams)).toEqual({ pa: "shop@upi", pn: "Cluvex Platform", am: "69620.00", cu: "INR", tn: "16 Oct batch" });
  });
  it("falls back to a payee name, and cuts a long note", () => {
    const u = new URL(upiLink("a@b", "", 1, "x".repeat(100)));
    expect(u.searchParams.get("pn")).toBe("Cluvex");
    expect(u.searchParams.get("tn")).toHaveLength(40);
  });
});

describe("the page", () => {
  it("starts with a loading line and shows nothing about a price before it is known", () => {
    const h = renderToStaticMarkup(<OfferPayPage slug="batch" />);
    expect(h).toContain("Loading");
    expect(h).not.toContain("₹");
  });
});

describe("the page, from data", () => {
  const pricing = { basePriceInr: 50000, gstPercent: 18, creditsGrant: 75000, accessDays: 365 };
  const startsAt = Date.UTC(2026, 10, 17, 18, 30), endsAt = Date.UTC(2026, 10, 21, 18, 30);
  const base = (over: Partial<OfferData["offer"]> = {}, elig: OfferData["eligibility"] = { eligible: true }): OfferData => ({
    offer: { id: "o", slug: "x", name: "Batch", startsAt, endsAt, pricing, limits: { seatsTaken: 0 }, content: renderOfferContent(defaultContent(), { pricing, startsAt, endsAt }), design: defaultDesign(), computedStatus: "live", ...over },
    eligibility: elig, user: { name: "Asha", email: "a@x.in", workspace: "rs" },
  });
  const quote = (over: Partial<Quote> = {}): Quote => ({ ok: true, label: "x", amountMinor: 5900000, termMonths: 12, gateways: [], manual: { upiId: "shop@upi", name: "Cluvex", bank: "" }, orders: [], ...over });
  const html = (d: OfferData, q: Quote, step: 1 | 2 = 1) => renderToStaticMarkup(<OfferPayPage slug="x" preview={{ data: d, quote: q, step }} />);

  it("step 1 shows the price with GST, what is included, who to pay, the UPI id and the button to go on", () => {
    const h = html(base(), quote());
    for (const t of ["GET STARTED", "Reserve", "₹59,000", "GST included", "365 days", "1. Pay via UPI", "2. Upload Proof", "Pay to Cluvex", "shop@upi", "I&#x27;ve Paid → Upload Proof"]) expect(h).toContain(t);
    expect(h).not.toContain("Payment reference (UTR)");
  });
  it("step 2 asks for the UTR and a screenshot, and sends for approval", () => {
    const h = html(base(), quote(), 2);
    for (const t of ["Upload your payment proof", "Paid to Cluvex", "₹59,000", "GST included", "Tap to add a screenshot of the payment", "PAYMENT REFERENCE (UTR)", "Send for approval"]) expect(h).toContain(t);
    expect(h).toContain('aria-label="Screenshot of the payment"'); // the file picker is the box itself
    expect(h).toMatch(/<button[^>]*disabled[^>]*>Send for approval/); // not until a reference is typed
  });
  it("shows the bank details when there is no UPI id, and says a payment of theirs is waiting", () => {
    const h = html(base(), quote({ manual: { upiId: "", name: "Cluvex", bank: "HDFC A/c 1234" }, orders: [{ id: "a", status: "pending_review", method: "manual", amountMinor: 1 }] }));
    expect(h).toContain("QR not available");
    expect(h).toContain("HDFC A/c 1234");
    expect(h).toContain("1 payment of yours waiting to be checked");
  });
  it("is closed with the reason when the offer is not live", () => {
    expect(html(base({ computedStatus: "ended" }), quote())).toContain("This offer has closed");
    expect(html(base({ computedStatus: "scheduled" }), quote())).toContain("has not opened yet");
  });
  it("a reseller the offer is not for still sees the page (price, what is included) with the reason in place of the payment, and no payment details", () => {
    const h = renderToStaticMarkup(<OfferPayPage slug="x" preview={{ data: base({}, { eligible: false, reason: "This offer is for accounts whose access has ended." }), quote: null as never }} />);
    for (const t of ["GET STARTED", "Reserve", "₹59,000", "GST included", "NOT AVAILABLE FOR YOUR ACCOUNT", "This offer is for accounts whose access has ended.", "Back to the offer"]) expect(h).toContain(t);
    expect(h).not.toContain("Pay to Cluvex");
    expect(h).not.toContain("shop@upi");
    expect(h).not.toContain("1. Pay via UPI");
  });
  it("an admin sees the page as a reseller does, with the payment details, a note that it is a preview, and sending switched off", () => {
    const d = { ...base({}, { eligible: false, reason: "x" }), user: { name: "Tanmoy", email: "t@x.in", workspace: "u1", kind: "admin" as const } };
    const one = renderToStaticMarkup(<OfferPayPage slug="x" preview={{ data: d, quote: quote(), step: 1 }} />);
    expect(one).toContain("Admin preview.");
    expect(one).toContain("shop@upi");
    expect(one).not.toContain("NOT AVAILABLE FOR YOUR ACCOUNT"); // an admin is not turned away
    const two = renderToStaticMarkup(<OfferPayPage slug="x" preview={{ data: d, quote: quote(), step: 2 }} />);
    expect(two).toMatch(/<button[^>]*disabled[^>]*>Send for approval/);
    expect(two).toContain("Admin accounts cannot send a payment");
  });
  it("puts online payment and UPI together when both are set up, and online alone when there is no UPI", () => {
    const both = html(base(), quote({ gateways: [{ id: "razorpay", label: "Razorpay" }] }));
    expect(both).toContain("Pay online instead");
    expect(both).not.toContain("[online payment"); // folded away until chosen
    const only = html(base(), quote({ manual: null, gateways: [{ id: "razorpay", label: "Razorpay" }] }));
    expect(only).not.toContain("1. Pay via UPI");
    expect(only).not.toContain("Pay online instead"); // no choice to make: the online payment is simply there (it loads in the browser)
    expect(only).toContain("[online payment: Pay ₹59,000 online]");
    expect(html(base(), quote({ manual: null }))).toContain("isn&#x27;t set up yet");
  });
});

describe("the page after paying online", () => {
  const pricing = { basePriceInr: 50000, gstPercent: 18, creditsGrant: 75000, accessDays: 365 };
  const startsAt = Date.UTC(2026, 10, 17, 18, 30), endsAt = Date.UTC(2026, 10, 21, 18, 30);
  const data = (status: "live" | "ended" = "live"): OfferData => ({
    offer: { id: "o", slug: "x", name: "Batch", startsAt, endsAt, pricing, limits: { seatsTaken: 0 }, content: renderOfferContent(defaultContent(), { pricing, startsAt, endsAt }), design: defaultDesign(), computedStatus: status },
    eligibility: { eligible: false, reason: "You have already claimed this offer." }, user: { name: "Asha", email: "a@x.in", workspace: "rs", kind: "reseller" },
  });
  const order = (over: Partial<PaidOrder> = {}): PaidOrder => ({ id: "sub_1", status: "paid", amountMinor: 5900000, gateway: "razorpay", ...over });
  const html = (d: OfferData, o: PaidOrder) => renderToStaticMarkup(<OfferPayPage slug="x" preview={{ data: d, quote: null, paidOrder: o }} />);

  it("says the payment was received, shows the amount, and offers the screenshot upload with a way to skip, even though the offer cannot be taken again", () => {
    const h = html(data(), order());
    for (const t of ["PAYMENT RECEIVED", "A screenshot of it helps us match it quickly", "Upload payment screenshot", "Paid online via Razorpay", "₹59,000", "Tap to add a screenshot of the payment", "Send screenshot", "Skip for now"]) expect(h).toContain(t);
    expect(h).toMatch(/<button[^>]*disabled[^>]*>Send screenshot/); // until a picture is added
    expect(h).not.toContain("NOT AVAILABLE FOR YOUR ACCOUNT");
    expect(h).not.toContain("1. Pay via UPI");
  });
  it("says the offer is active once it has been applied, and still shows when the offer has since ended", () => {
    expect(html(data(), order({ applied: true }))).toContain("Your offer is active.");
    expect(html(data("ended"), order())).toContain("PAYMENT RECEIVED"); // paying used the last seat
  });
});

describe("the screenshot page reads its words from the offer, and leads on to the thank-you page", () => {
  const pricing = { basePriceInr: 50000, gstPercent: 18, creditsGrant: 75000, accessDays: 365 };
  const startsAt = Date.UTC(2026, 10, 17, 18, 30), endsAt = Date.UTC(2026, 10, 21, 18, 30);
  const mk = (edit: (c: ReturnType<typeof defaultContent>) => void): OfferData => {
    const c = defaultContent(); edit(c);
    return { offer: { id: "o", slug: "x", name: "B", startsAt, endsAt, pricing, limits: { seatsTaken: 0 }, content: renderOfferContent(c, { pricing, startsAt, endsAt }), design: defaultDesign(), computedStatus: "live" }, eligibility: { eligible: false, reason: "r" }, user: { name: "Asha", email: "a@x.in", workspace: "rs", kind: "reseller" } };
  };
  const paid: PaidOrder = { id: "sub_1", status: "paid", amountMinor: 5900000, gateway: "razorpay" };
  const html = (d: OfferData) => renderToStaticMarkup(<OfferPayPage slug="x" preview={{ data: d, quote: null, paidOrder: paid }} />);

  it("shows the edited words", () => {
    const h = html(mk((c) => { c.upload.heading = "Add your receipt"; c.upload.cardTitle = "Receipt upload"; c.upload.boxHint = "Drop the receipt here"; c.upload.sendLabel = "Send it"; c.upload.skipLabel = "Later"; c.upload.eyebrow = "PAID"; }));
    for (const t of ["Add your receipt", "Receipt upload", "Drop the receipt here", "Send it", "Later →", "PAID"]) expect(h).toContain(t);
  });
  it("skip and continue lead to the thank-you page, or to the button's address when that page is switched off", () => {
    expect(html(mk(() => {}))).toContain('href="/offer/x/thank-you"');
    const off = html(mk((c) => { c.thanks.enabled = false; c.thanks.ctaHref = "/reselling"; }));
    expect(off).toContain('href="/reselling"');
    expect(off).not.toContain("/offer/x/thank-you");
  });
});
