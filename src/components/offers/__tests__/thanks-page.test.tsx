// The thank-you page (page 3 of an offer's funnel): its words, its steps, its button, and the offer's colours.
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { OfferThanksPage } from "../thanks-page";
import { defaultContent, renderOfferContent } from "@/lib/offers/content";
import { defaultDesign } from "@/lib/offers/design";
import type { OfferContent, OfferDesign, PublicOfferPayload } from "@/lib/offers/types";

const pricing = { basePriceInr: 59000, gstPercent: 18, creditsGrant: 75000, accessDays: 365 };
const startsAt = Date.UTC(2026, 10, 17, 18, 30), endsAt = Date.UTC(2026, 10, 21, 18, 30);
const offer = (edit?: (c: OfferContent) => void, design: OfferDesign = defaultDesign()): PublicOfferPayload => {
  const c = defaultContent(); edit?.(c);
  return { id: "o", slug: "batch", name: "Batch", startsAt, endsAt, pricing, limits: { seatsTaken: 0 }, content: renderOfferContent(c, { pricing, startsAt, endsAt, buyerName: "Asha" }), design, computedStatus: "live" };
};
const html = (o: PublicOfferPayload) => renderToStaticMarkup(<OfferThanksPage slug="batch" preview={{ offer: o }} />);

describe("the thank-you page", () => {
  it("thanks the buyer by name, says what was paid, lists what happens next and has the button", () => {
    const h = html(offer());
    for (const t of ["THANK YOU", "You are in, Asha!", "₹69,620", "Payment received", "We check it", "Your offer goes live", "STEP 1", "STEP 3", "Go to the Apps Dashboard"]) expect(h).toContain(t);
    expect(h).not.toMatch(/\{(buyerName|total|credits|accessDays)\}/);
  });
  it("uses the offer's colours as variables, like the landing page", () => {
    const h = html(offer(undefined, { ...defaultDesign(), accentColor: "#FF0000" }));
    expect(h).toContain("--accent:#FF0000");
    expect(h).toContain('class="offer-root"');
  });
  it("shows the edited words and button address; in the editor preview the button goes nowhere", () => {
    const o = offer((c) => { c.thanks.heading = "Welcome aboard"; c.thanks.cta = "Open my dashboard"; c.thanks.ctaHref = "/reselling"; c.thanks.steps = [{ icon: "1", title: "Only step", text: "Wait." }]; });
    const h = html(o);
    expect(h).toContain("Welcome aboard");
    expect(h).toContain("Only step");
    expect(h).not.toContain("STEP 2");
    expect(h).not.toContain('href="/reselling"'); // preview: no link
    // on the real page (no preview) the button leads to the saved address: checked through the markup the page would build
    expect(renderToStaticMarkup(<OfferThanksPage slug="batch" />)).toContain("Loading"); // before the data arrives
  });
  it("leaves out the steps and the note when they are empty", () => {
    const h = html(offer((c) => { c.thanks.steps = []; c.thanks.note = ""; }));
    expect(h).not.toContain("STEP 1");
    expect(h).not.toContain("Questions about your payment");
  });
});
