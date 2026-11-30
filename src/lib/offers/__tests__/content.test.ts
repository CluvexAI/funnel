// The offer page copy: placeholders from the real price and dates (Indian time), the **bold** reader, cleaning, and reading an older flat copy. Pure.
import { describe, expect, it } from "vitest";
import { cleanOfferContent, defaultContent, fillPlaceholders, ordinal, parseRich, placeholderValues, referenceContent, renderOfferContent, strayAmounts, upgradeContent } from "../content";

const pricing = { basePriceInr: 59000, gstPercent: 18, creditsGrant: 75000, accessDays: 365 };
// 18 Nov 2026 00:00 IST to 22 Nov 2026 00:00 IST (the offer closes at midnight of the 21st).
const startsAt = Date.UTC(2026, 10, 17, 18, 30);
const endsAt = Date.UTC(2026, 10, 21, 18, 30);

describe("placeholders", () => {
  it("fill the price, the total with GST, the grant and the dates in Indian time", () => {
    const v = placeholderValues({ pricing, startsAt, endsAt });
    expect(v).toMatchObject({ price: "₹59,000", total: "₹69,620", gst: "18%", credits: "₹75,000", accessDays: "365", startsOn: "18th Nov", endsOn: "21st Nov", days: "4", endsShort: "21 NOV", rangeShort: "18-21 NOV", dateRange: "18th, 19th, 20th & 21st November" });
  });
  it("count the day the server clock calls a different date: midnight in India is not midnight in UTC", () => {
    // 21 Nov 00:30 IST is still 20 Nov in UTC; the offer must still say it ends on the 21st.
    const v = placeholderValues({ pricing, startsAt: Date.UTC(2026, 10, 20, 0, 0), endsAt: Date.UTC(2026, 10, 20, 19, 0) });
    expect(v.endsOn).toBe("21st Nov");
  });
  it("write long and cross-month ranges short, and a one-day offer as one date", () => {
    expect(placeholderValues({ pricing, startsAt: Date.UTC(2026, 10, 9, 18, 30), endsAt: Date.UTC(2026, 10, 30, 18, 30) }).dateRange).toBe("10th Nov to 30th Nov");
    expect(placeholderValues({ pricing, startsAt: Date.UTC(2026, 9, 29, 18, 30), endsAt: Date.UTC(2026, 10, 2, 18, 30) }).dateRange).toBe("30th Oct to 2nd Nov");
    expect(placeholderValues({ pricing, startsAt: Date.UTC(2026, 10, 17, 18, 30), endsAt: Date.UTC(2026, 10, 18, 18, 30) })).toMatchObject({ days: "1", dateRange: "18th November" });
  });
  it("use the batch tag, the seats left and the buyer name when there are some", () => {
    const v = placeholderValues({ pricing, startsAt, endsAt, audience: { type: "tags", tags: ["16 OCT"], accountIds: [] }, seatsLeft: 7, buyerName: " Asha " });
    expect(v).toMatchObject({ batch: "16 OCT", seatsLeft: "7", buyerName: "Asha" });
    expect(placeholderValues({ pricing, startsAt, endsAt }).buyerName).toBe("there");
  });
  it("leave an unknown name as written so a typo shows, and fill the whole copy", () => {
    expect(fillPlaceholders("Pay {price} {pricee}", { price: "₹1" })).toBe("Pay ₹1 {pricee}");
    const r = renderOfferContent(defaultContent(), { pricing, startsAt, endsAt });
    expect(r.hero.headline[0]).toBe("PAY ₹59,000.");
    expect(r.final.cta).toBe("Pay ₹69,620 Now");
    expect(JSON.stringify(r)).not.toMatch(/\{(price|total|days|dateRange|endsShort|credits|accessDays|gst)\}/);
  });
  it("write ordinals right at the edges: 1st 2nd 3rd 4th 11th 12th 13th 21st 22nd 23rd", () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 31].map(ordinal)).toEqual(["1st", "2nd", "3rd", "4th", "11th", "12th", "13th", "21st", "22nd", "23rd", "31st"]);
  });
  it("warn about a typed amount that is not the real price", () => {
    expect(strayAmounts("Pay ₹59,000 or ₹75,000 or ₹49,999", pricing)).toEqual(["₹49,999"]);
    expect(strayAmounts("Pay {price}", pricing)).toEqual([]);
  });
});

describe("the bold reader", () => {
  it("splits on ** and never produces markup", () => {
    expect(parseRich("a **b** c")).toEqual([{ text: "a ", bold: false }, { text: "b", bold: true }, { text: " c", bold: false }]);
    expect(parseRich("<b>x</b>")).toEqual([{ text: "<b>x</b>", bold: false }]); // plain text: the page puts it in a text node
    expect(parseRich("")).toEqual([]);
  });
});

describe("cleaning", () => {
  it("gives every field its shape and length, keeps good text, and fills what is missing from the defaults", () => {
    const d = defaultContent();
    const c = cleanOfferContent({ hero: { headline: ["X".repeat(100), 5], sub: "S".repeat(500), pill: "<b>hi</b>" }, priceCard: { bullets: Array.from({ length: 30 }, (_, i) => ({ icon: "✓", text: `b${i}` })) }, topBar: { enabled: "yes" }, calculator: { perSaleInr: -5, defaultSales: "x" } });
    expect(c.hero.headline[0]).toHaveLength(40);
    expect(c.hero.headline[1]).toBe(d.hero.headline[1]); // not a string: the default
    expect(c.hero.sub).toHaveLength(220);
    expect(c.hero.pill).toBe("bhi/b"); // angle brackets are dropped
    expect(c.priceCard.bullets).toHaveLength(12);
    expect(c.topBar.enabled).toBe(d.topBar.enabled);
    expect(c.calculator.perSaleInr).toBe(0);
    expect(c.calculator.defaultSales).toBe(d.calculator.defaultSales);
    expect(c.footer).toEqual(d.footer);
    expect(cleanOfferContent(null)).toEqual(d);
    expect(cleanOfferContent("x")).toEqual(d);
  });
  it("lets an admin empty a list and switch a section off", () => {
    const c = cleanOfferContent({ chips: { enabled: false, items: [] }, marquee: { items: [] } });
    expect(c.chips).toEqual({ enabled: false, items: [] });
    expect(c.marquee.items).toEqual([]);
  });
});

describe("an older flat copy", () => {
  it("is read into the sections so what was written is not lost", () => {
    const old = {
      badgeText: "OLD BADGE", topBannerText: "OLD BANNER", headline: "OLD HEADLINE", subheadline: "old sub", ctaText: "Buy now", ticketDateText: "16 OCT", ticketLabel: "TICKET", ticketSubtitle: "valid soon",
      highlights: ["One", "Two"], urgencyNote: "Hurry",
      founderCommitment: { enabled: true, title: "Founder help", subtitle: "We help", items: [{ title: "WA", description: "chat", icon: "phone" }] },
      calculator: { enabled: false, heading: "Pay back?", defaultClients: 5, avgPricePerClient: 20000, subtext: "sub" },
    };
    const c = upgradeContent(old);
    expect(c.topBar.text).toBe("OLD BANNER");
    expect(c.hero).toMatchObject({ pill: "OLD BADGE", sub: "old sub" });
    expect(c.hero.headline[0]).toBe("OLD HEADLINE");
    expect(c.priceCard.cta).toBe("Buy now");
    expect(c.priceCard.bullets.map((b) => b.text)).toEqual(["One", "Two"]);
    expect(c.founder).toMatchObject({ title: "Founder help", body: "We help", cards: [{ title: "WA", text: "chat", icon: "📱" }] });
    expect(c.calculator).toMatchObject({ enabled: false, heading: "Pay back?", defaultSales: 5, perSaleInr: 20000 });
    expect(c.closing.body).toBe("Hurry");
    expect(upgradeContent(defaultContent())).toEqual(defaultContent()); // today's shape passes through
    expect(upgradeContent(undefined)).toEqual(defaultContent());
  });
});

describe("the default copy", () => {
  it("has every section with its switch, within the length limits", () => {
    const d = defaultContent();
    expect(Object.keys(d)).toEqual(["topBar", "marquee", "stamps", "hero", "priceCard", "chips", "divider", "founder", "calculator", "closing", "final", "footer", "terms", "upload", "thanks"]);
    expect(d.hero.headline.every((l) => l.length <= 40)).toBe(true);
    expect(d.hero.sub.length).toBeLessThanOrEqual(220);
    expect(cleanOfferContent(d)).toEqual(d); // already clean
  });
});

describe("the reference copy", () => {
  it("is the 16 OCT batch page: every amount and date is a placeholder, and it is already clean", () => {
    const r = referenceContent();
    expect(r.hero.headline).toEqual(["PAY {price}.", "GET 2 ACCOUNTS."]);
    expect(r.stamps.items[0]).toMatchObject({ line1: "BATCH", line2: "16 OCT", line3: "ONLY" });
    expect(r.hero.ticket).toMatchObject({ big: "16 OCT", label: "MEMBERS-ONLY PASS", footer: "BATCH EXCLUSIVE" });
    expect(r.founder.titleHighlights).toEqual(["Mr. Kalki", "First 3 Sales"]);
    expect(cleanOfferContent(r)).toEqual(r);
    const shown = renderOfferContent(r, { pricing, startsAt, endsAt });
    expect(shown.hero.pill).toBe("16 OCT BATCH EXCLUSIVE · 4 DAYS ONLY · 18-21 NOV");
    expect(shown.hero.headline[0]).toBe("PAY ₹59,000.");
    expect(shown.final.cta).toBe("Pay ₹59,000 + GST Now");
    expect(strayAmounts(JSON.stringify(r), pricing)).toEqual([]); // no hand-typed amount
  });
  it("leaves the calculator's own words {sales}, {month} and {perSale} for the page to fill", () => {
    const shown = renderOfferContent(defaultContent(), { pricing, startsAt, endsAt });
    expect(shown.calculator.recoverText).toContain("{sales}");
    expect(shown.calculator.recoverText).toContain("{month}");
    expect(shown.calculator.recoverText).toContain("₹59,000"); // the price was filled
    expect(shown.calculator.sub).toBe("Resell marketplace apps at {perSale}/sale");
  });
});

describe("the funnel pages: screenshot page and thank-you page", () => {
  it("have words of their own, filled from the real price and the buyer's name", () => {
    const r = renderOfferContent(defaultContent(), { pricing, startsAt, endsAt, buyerName: "Asha" });
    expect(r.upload).toMatchObject({ heading: "Upload your payment screenshot", sendLabel: "Send screenshot", skipLabel: "Skip for now" });
    expect(r.thanks.heading).toBe("You are in, Asha!");
    expect(r.thanks.sub).toContain("₹69,620");
    expect(r.thanks.sub).toContain("₹75,000 of credits");
    expect(r.thanks.steps).toHaveLength(3);
    expect(r.thanks.steps[0].text).toContain("₹69,620");
    expect(renderOfferContent(defaultContent(), { pricing, startsAt, endsAt }).thanks.heading).toBe("You are in, there!"); // not signed in
  });
  it("the thank-you button can only lead to a page on this site", () => {
    const go = (href: unknown) => cleanOfferContent({ thanks: { ctaHref: href } }).thanks.ctaHref;
    expect(go("/apps")).toBe("/apps");
    expect(go("/offer/batch-nov-20?x=1")).toBe("/offer/batch-nov-20?x=1");
    for (const bad of ["https://evil.example.com", "//evil.example.com", "javascript:alert(1)", "apps", "/a b", 5, ""]) expect(go(bad)).toBe("/apps");
    expect(go("/ok<script>")).toBe("/okscript"); // angle brackets are dropped like in every text, so nothing can carry markup
  });
  it("are limited in length, can be emptied of steps, and an older copy gets them from the defaults", () => {
    const c = cleanOfferContent({ thanks: { heading: "H".repeat(300), steps: [] }, upload: { sub: "S".repeat(900) } });
    expect(c.thanks.heading).toHaveLength(160);
    expect(c.upload.sub).toHaveLength(400);
    expect(c.thanks.steps).toEqual([]);
    const old = defaultContent() as unknown as Record<string, unknown>;
    delete old.upload; delete old.thanks;
    expect(cleanOfferContent(old).thanks).toEqual(defaultContent().thanks);
    expect(upgradeContent(old).upload).toEqual(defaultContent().upload);
  });
});
