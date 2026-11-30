// The ranking copy kit: lengths, the search phrase, nothing invented, and the pick sheet.
import { describe, expect, it } from "vitest";
import { buildRankKit, kitMarkdown, type KitInput } from "../build";

const BASE: KitInput = { keyword: "Root Canal Treatment", business: "Smile Dental Clinic", city: "Pune", audience: "families", kind: "local", facts: ["price: from 4,500 rupees for front teeth", "proof: Treated over 2,000 patients since 2012", "step: Book by phone", "step: X-ray and plan", "include: X-ray and one follow-up visit"], phone: "+91 20 5555 0101", email: "", questions: ["Does a root canal hurt"] };
const f = (k: ReturnType<typeof buildRankKit>, id: string) => k.fields.find((x) => x.id === id)!;

describe("the kit", () => {
  it("gives every field options that fit their limits, best first, and names the search phrase", () => {
    const k = buildRankKit(BASE);
    expect(k.fields.map((x) => x.id)).toEqual(["meta-title", "meta-description", "title", "headline", "sub-headline", "slug", "image-alt", "og-title", "headings", "faq", "anchors", "cta"]);
    const mt = f(k, "meta-title");
    expect(mt.options.length).toBeGreaterThanOrEqual(3);
    expect(mt.options[0]).toMatchObject({ status: "good", keyword: true });
    expect(mt.options.every((o) => o.length <= 60 || o.status === "long")).toBe(true);
    expect(mt.options[0].text).toContain("root canal treatment in Pune".replace(/^r/, "R"));
    for (const o of f(k, "meta-description").options) expect(o.length).toBeLessThanOrEqual(155);
    expect(f(k, "slug").options[0].text).toBe("root-canal-treatment-pune");
  });
  it("uses a price and a proof point only when they were given", () => {
    const k = buildRankKit(BASE);
    expect(f(k, "meta-title").options.some((o) => o.text.includes("from 4,500 rupees"))).toBe(true);
    expect(f(k, "headline").options.some((o) => o.text.includes("2,000 patients"))).toBe(true);
    const none = buildRankKit({ ...BASE, facts: [], phone: "" });
    const all = none.fields.flatMap((x) => x.options.map((o) => o.text)).join(" ");
    expect(all).not.toMatch(/\d{3,}/);
    expect(none.notes.join(" ")).toMatch(/Add a price/);
    expect(none.notes.join(" ")).toMatch(/proof point/);
  });
  it("never adds a superlative or a claim", () => {
    const text = buildRankKit(BASE).fields.flatMap((x) => x.options.map((o) => o.text)).join(" ").toLowerCase();
    expect(text).not.toMatch(/\b(best|no\.? ?1|number one|leading|trusted|top-rated|guaranteed|cheapest)\b/);
  });
  it("marks an option that is too long or too short, and a field it cannot fill", () => {
    const k = buildRankKit({ ...BASE, business: "A Very Long Business Name That Goes On And On Limited Partnership", keyword: "x ray" });
    expect(f(k, "meta-title").options.every((o) => o.status !== "good" || (o.length >= 30 && o.length <= 60))).toBe(true);
    const bare = buildRankKit({ ...BASE, facts: [], phone: "", email: "" });
    expect(f(bare, "cta").options.map((o) => o.text)).not.toContain("Call ");
    expect(f(bare, "cta").options.length).toBeGreaterThan(0);
  });
  it("picks the schema type for the kind of page", () => {
    expect(buildRankKit(BASE).schema.type).toBe("LocalBusiness");
    expect(buildRankKit({ ...BASE, kind: "guide" }).schema.type).toBe("Article");
    expect(buildRankKit({ ...BASE, kind: "service" }).schema.type).toBe("Service");
  });
  it("turns the customer's questions into FAQ questions and heading questions", () => {
    const k = buildRankKit(BASE);
    expect(f(k, "faq").options[0].text).toBe("Does a root canal hurt?");
    expect(f(k, "headings").options.every((o) => o.text.endsWith("?"))).toBe(true);
    expect(new Set(f(k, "faq").options.map((o) => o.text.toLowerCase())).size).toBe(f(k, "faq").options.length);
  });
  it("strips markup from what it is given, and exports the picked options", () => {
    const k = buildRankKit({ ...BASE, business: "<b>Smile</b> Clinic" });
    expect(JSON.stringify(k)).not.toContain("<b>");
    const md = kitMarkdown("smile.example", BASE, buildRankKit(BASE), { "meta-title": "Custom title" }, "2026-11-18");
    expect(md).toContain("## Meta title (title tag)\n\nCustom title");
    expect(md).toContain("## Structured data");
    expect(md).toContain("(smile.example)");
  });
});
