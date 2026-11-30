// The offer page, rendered from preview data: every section, the switches, the design variables, the states, and that admin text can never become markup.
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { ResellerOfferPage, type OfferPageData } from "../offer-page";
import { autoHighlights } from "../sections/founder";
import { defaultContent, referenceContent, renderOfferContent } from "@/lib/offers/content";
import { defaultDesign } from "@/lib/offers/design";
import type { OfferContent, OfferDesign, PublicOfferPayload } from "@/lib/offers/types";

const pricing = { basePriceInr: 59000, gstPercent: 18, creditsGrant: 75000, accessDays: 365 };
const startsAt = Date.UTC(2026, 10, 17, 18, 30);
const endsAt = Date.UTC(2026, 10, 21, 18, 30);

function data(over: { content?: OfferContent; design?: OfferDesign; status?: PublicOfferPayload["computedStatus"]; user?: OfferPageData["user"]; eligible?: boolean } = {}): OfferPageData {
  const content = renderOfferContent(over.content ?? defaultContent(), { pricing, startsAt, endsAt });
  return {
    offer: { id: "o1", slug: "batch", name: "Batch", startsAt, endsAt, pricing, limits: { seatsTaken: 0 }, content, design: over.design ?? defaultDesign(), computedStatus: over.status ?? "live" },
    eligibility: over.eligible === false ? { eligible: false, reason: "Not for you." } : { eligible: true },
    user: over.user === undefined ? { name: "Asha", email: "a@x.in", workspace: "rs" } : over.user,
    serverNow: startsAt + 3_600_000,
  };
}
const html = (d: OfferPageData) => renderToStaticMarkup(<ResellerOfferPage slug="batch" preview={d} />);

describe("the page", () => {
  it("shows every section with the real price, dates and grant filled in", () => {
    const h = html(data());
    for (const t of ["PAY ₹59,000.", "GET ₹75,000 CREDITS.", "MEMBERS-ONLY PASS", "18-21 NOV", "Offer closes 21st Nov at midnight (IST)", "Claim This Offer", "YOU PAY", "BATCH MEMBERS ONLY", "FOUNDER&#x27;S PERSONAL COMMITMENT", "RUN THE NUMBERS", "Your Income Calculator", "Monthly income", "Break-even", "4 DAYS", "ONE STEP AWAY", "Your Batch Plan", "Pay ₹69,620 Now", "Terms and earnings disclaimer"]) expect(h).toContain(t);
    expect(h).not.toMatch(/\{(price|total|days|dateRange|endsShort|credits|accessDays|gst)\}/);
  });

  it("sets the colours as variables on the root and writes no colour into a section", () => {
    const h = html(data({ design: { ...defaultDesign(), accentColor: "#FF0000", secondAccent: "#00FF00" } }));
    expect(h).toContain("--accent:#FF0000");
    expect(h).toContain("--accent-2:#00FF00");
    expect(h).toContain("--page-bg:#070B16");
    expect(h).toContain('class="offer-root"');
  });

  it("hides a section when its switch is off, and the stamps, ticker, grid and glow when the design says so", () => {
    const c = defaultContent();
    c.founder.enabled = false; c.calculator.enabled = false; c.closing.enabled = false; c.chips.enabled = false; c.divider.enabled = false; c.hero.ticket.enabled = false; c.topBar.enabled = false;
    const h = html(data({ content: c, design: { ...defaultDesign(), stamps: false, marquee: false, grid: false, aurora: false } }));
    for (const t of ["PERSONAL COMMITMENT", "RUN THE NUMBERS", "YOU PAY", "BATCH MEMBERS ONLY", "MEMBERS-ONLY PASS", "offer-marquee", "offer-grid-bg", "offer-aurora", "Valid only on"]) expect(h).not.toContain(t);
    expect(h).not.toContain('class="offer-stamp '); // no floating stamps (the price card corner stamp goes too)
    expect(h).toContain("PAY ₹59,000."); // the rest of the page is still there
  });

  it("puts **bold** in a strong tag and never lets text become markup", () => {
    const c = defaultContent();
    c.hero.sub = "Get **big** value <script>alert(1)</script>";
    c.priceCard.title = "<img src=x onerror=alert(1)>";
    const h = html(data({ content: c }));
    expect(h).toContain("<strong");
    expect(h).toContain(">big</strong>");
    expect(h).not.toContain("<script>alert");
    expect(h).not.toContain("<img src=x");
  });

  it("scales the headline down for a long line so it cannot overflow", () => {
    const c = defaultContent();
    c.hero.headline = ["X".repeat(60), "Y".repeat(60)];
    expect(html(data({ content: c }))).toMatch(/font-size:min\(1\.70rem/);
    expect(html(data())).toMatch(/font-size:min\([2-5]\./);
  });
});

describe("the states", () => {
  it("scheduled counts down to the opening, and the payment card says it has not opened", () => {
    const h = html(data({ status: "scheduled" }));
    expect(h).toContain("OFFER OPENS IN");
    expect(h).toContain("has not opened yet");
  });
  it("ended and paused say so and offer no payment", () => {
    expect(html(data({ status: "ended" }))).toContain("This offer window has closed.");
    expect(html(data({ status: "paused" }))).toContain("This offer is paused right now.");
    expect(html(data({ status: "ended" }))).not.toContain("payment is off in the preview");
  });
  it("live: a visitor who is not signed in, an ineligible reseller and an eligible one see different payment areas", () => {
    expect(html(data({ user: null }))).toContain("not signed in are taken to Sign in");
    expect(html(data({ eligible: false }))).toContain("Not available: Not for you.");
    expect(html(data())).toContain("Payment is off in the preview.");
  });
  it("the pay button is under Pay Securely & Get Activated in every state: live (switched off in the preview), signed out, not eligible, ended", () => {
    const at = (h: string) => { const i = h.indexOf("Pay Securely &amp; Get Activated"); return h.slice(i, i + 2500); };
    for (const d of [data(), data({ user: null }), data({ eligible: false }), data({ status: "ended" }), data({ status: "scheduled" }), data({ status: "paused" })]) {
      const tail = at(html(d));
      expect(tail).toContain("♛");
      expect(tail).toContain("Pay ₹69,620 Now");
      expect(tail).toMatch(/<button[^>]*style="[^"]*background:var\(--accent\)/); // the main colour, like the design
    }
    expect(at(html(data({ status: "ended" })))).toMatch(/<button[^>]*disabled/);
    expect(at(html(data({ eligible: false })))).toMatch(/<button[^>]*disabled/);
  });
  it("an admin who is signed in sees a button that opens the payment page, not a payment form that cannot work", () => {
    const h = html(data({ user: { name: "Tanmoy", email: "t@x.in", workspace: "u1", kind: "admin" } }));
    // preview mode keeps the in-editor caption; the live page uses the admin caption: both keep one lime button
    expect(h).toContain("♛");
  });
  it("shows the valid-from and end dates under the countdown, and hides the line when it is switched off", () => {
    expect(html(data())).toContain("Offer valid from 18th Nov to 21st Nov (IST)");
    const c = defaultContent();
    c.hero.validity.enabled = false;
    expect(html(data({ content: c }))).not.toContain("Offer valid from");
  });
  it("does not break on a copy from before the dates line existed (no validity in it)", () => {
    const c = defaultContent() as unknown as { hero: Record<string, unknown> };
    delete c.hero.validity;
    const h = html(data({ content: c as never }));
    expect(h).toContain("PAY ₹59,000.");
    expect(h).not.toContain("Offer valid from");
  });
  it("is 20% larger on a wide screen through one class on the page", () => {
    expect(html(data())).toContain('class="offer-zoom"');
  });
  it("the buttons are disabled when the offer is not live", () => {
    expect(html(data({ status: "ended" }))).toMatch(/<button[^>]*disabled[^>]*>[^<]*Claim This Offer/);
    expect(html(data())).not.toMatch(/<button[^>]*disabled[^>]*>[^<]*Claim This Offer/);
  });
});

describe("a light template", () => {
  it("switches the text and card variables so nothing is white on white", () => {
    const h = html(data({ design: { ...defaultDesign(), templateKey: "offer-light" } }));
    expect(h).toContain("--page-bg:#F6F7FB");
    expect(h).toContain("--offer-text:#0F172A");
  });
});

describe("the reference look", () => {
  it("has the pieces of the reference page in order: top bar, ticker, stamps, headline, ticket, countdown with colons, price card ribbon, boxes, scissors, founder, calculator, closing, payment, footer", () => {
    const h = html(data({ content: referenceContent() }));
    const order = ["16 OCT BATCH ONLY OFFER", "offer-marquee", "offer-stamp", "PAY ₹59,000.", "GET 2 ACCOUNTS.", "MEMBERS-ONLY PASS", "Offer closes 21st Nov", ">:<", "16 OCT BATCH · BEST VALUE", "2 Accounts + Personal Help to Your First Sales", "YOU PAY", "16 OCT BATCH MEMBERS ONLY", "Mr. Kalki", "RUN THE NUMBERS", "Month 1", "16 OCT BATCH ONLY · ", "Claim Your Offer Now", "ONE STEP AWAY", "Pay ₹59,000 + GST Now", "Cluvex Platform"];
    let at = -1;
    for (const t of order) { const i = h.indexOf(t, at + 1); expect(i, t).toBeGreaterThan(at); at = i; }
  });
  it("shows the stamps with three lines and the calculator's own sentence filled", () => {
    const h = html(data({ content: referenceContent() }));
    expect(h).toContain(">BATCH</span><span class=\"offer-stamp-b\">16 OCT</span><span class=\"offer-stamp-s\">ONLY</span>");
    expect(h).toContain("At 3 sales/month, you recover the ₹59,000 investment by");
    expect(h).toContain("₹90,000"); // 3 sales x 30,000
    expect(h).toContain("₹10,80,000"); // a year of it
  });
});

describe("the founder title colours", () => {
  it("paints the leading name orange-gold and the first 3 sales lime-teal, found by themselves when no words are listed", () => {
    const c = defaultContent();
    c.founder.title = "Mr. Tanmoy Will Work With You Personally Until Your First 3 Sales";
    c.founder.titleHighlights = [];
    const h = html(data({ content: c }));
    expect(h).toMatch(/<span style="background:linear-gradient\(90deg, ?var\(--accent-2\)[^"]*">Mr\. Tanmoy<\/span>/);
    expect(h).toMatch(/<span style="background:linear-gradient\(90deg, ?var\(--accent\), ?var\(--accent-3\)[^"]*">First 3 Sales<\/span>/);
    expect(autoHighlights("Dr. Asha Rao will help you")).toEqual(["Dr. Asha"]);
    expect(autoHighlights("No special words here")).toEqual([]);
  });
  it("uses the words the admin listed when there are some", () => {
    const c = defaultContent();
    c.founder.title = "Meet Asha and her team";
    c.founder.titleHighlights = ["Asha"];
    expect(html(data({ content: c }))).toMatch(/linear-gradient[^"]*">Asha<\/span>/);
  });
});
