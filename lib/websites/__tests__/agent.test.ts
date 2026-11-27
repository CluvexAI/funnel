// The Website Builder AI Employee: it analyses the business first and builds the site from that analysis. A stand-in answers for the model; nothing here reaches the network.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const dir = mkdtempSync(path.join(tmpdir(), "wb-agent-"));
process.env.AGENT_CONFIG_STORE_PATH = path.join(dir, "agent-config.json");
process.env.AGENT_RUNS_STORE_PATH = path.join(dir, "agent-runs.json");

const { runWebsiteAgent } = await import("../agent");
const { briefFrom } = await import("../ai-plan");
const { analysisFor, applyAnalysis, validateAnalysis } = await import("../analysis");
const { planToDoc } = await import("../plan-to-doc");
const { EMPTY_BRIEF } = await import("../site-plan");

const brief = (over: Partial<import("../site-plan").SiteBrief> = {}): import("../site-plan").SiteBrief => ({
  ...EMPTY_BRIEF, businessName: "Kaltivater Groups", description: "A family restaurant serving home-style Bengali food.", category: "Restaurant & Food", city: "Kolkata", goal: "bookings", tone: "friendly", ...over,
});
const AUTO = { pages: true, accent: true, style: true };
const NONE = { pages: false, accent: false, style: false };

/** A model stand-in: the first call is the analysis, the second the copy. */
function fakeModel(analysis: unknown, copy: unknown, provider: "anthropic" | "builtin" = "anthropic") {
  const calls: string[] = [];
  const llm: import("../agent").Deps["llm"] = async (req, fallback) => {
    calls.push(req.system.slice(0, 40));
    if (provider === "builtin") return { ok: true, data: fallback() as never, provider: "builtin", raw: "" };
    const isAnalysis = req.system.includes("website strategist");
    return { ok: true, data: (isAnalysis ? analysis : copy) as never, provider, raw: "" };
  };
  return { llm, calls };
}

const GOOD_ANALYSIS = {
  summary: "A family restaurant in Kolkata serving Bengali home-style food.", audience: "Locals and visitors looking for a homely Bengali meal", visitorNeeds: ["What is on the menu", "Where and when it is open", "How to book a table"],
  positioning: "Warm, home-style Bengali cooking.", primaryAction: "Book a table", pages: ["home", "services", "gallery", "contact"], homeSections: ["services", "gallery", "features"], servicesTitle: "Our menu", style: "light", accent: "#C2410C",
  missingFacts: ["Photos of the dishes", "Opening hours"], cautions: [],
};
const GOOD_COPY = { tagline: "Home-style Bengali food", heroTitle: "A table is waiting for you", heroSubtitle: "Kaltivater Groups, Kolkata.", about: "A family restaurant serving home-style Bengali food.", features: [{ title: "Home-style", text: "Cooked the way it is at home." }, { title: "Family run", text: "A welcome for everyone." }], services: [{ name: "Thali", text: "A full Bengali meal." }, { name: "Starters", text: "Small plates to share." }], faqs: [{ q: "Can I book a table?", a: "Yes, use the button above." }, { q: "Where are you?", a: "In Kolkata." }], ctaTitle: "Book your table", ctaText: "We would love to see you." };

describe("the analysis", () => {
  it("is read from the business category, the goal and the tone when no model answers", () => {
    const a = analysisFor(brief());
    expect(a).toMatchObject({ source: "rules", servicesTitle: "Our menu", primaryAction: expect.stringMatching(/book/i) });
    expect(a.pages).toEqual(expect.arrayContaining(["home", "gallery", "contact"]));
    expect(a.homeSections[0]).toBe("services");
    expect(analysisFor(brief({ category: "Gym & Fitness" })).pages).toContain("pricing");
    expect(analysisFor(brief({ tone: "luxury", category: "Salon & Beauty" })).style).toBe("dark");
    expect(analysisFor(brief({ category: "Nonsense" })).servicesTitle).toBe("What we do"); // unknown category: the generic rules
  });

  it("lists what the owner did not give as missing, never as invented", () => {
    const m = analysisFor(brief({ goal: "calls", phone: "", whatsapp: "", hours: "", city: "" })).missingFacts.join(" | ");
    expect(m).toMatch(/phone/i);
    expect(m).toMatch(/hours/i);
    expect(m).toMatch(/photos/i);
    expect(analysisFor(brief({ goal: "calls", phone: "98310 12129", hours: "9 to 9", city: "Pune" })).missingFacts.join(" ")).not.toMatch(/phone or WhatsApp|Opening hours|address/i);
  });

  it("from a model is cleaned and limited to the closed lists", () => {
    const b = brief({ phone: "98310 12129" });
    const a = validateAnalysis({
      summary: "<b>Great</b> food, call 9999911111 or see https://evil.example", pages: ["home", "nope", "gallery", "contact"], homeSections: ["gallery", "script", "services"], style: "neon", accent: "red", visitorNeeds: ["Menu", "Hours"], servicesTitle: "", missingFacts: [],
    }, b);
    expect(a.summary).not.toMatch(/<b>|9999911111|evil/);
    expect(a.pages).toEqual(["home", "gallery", "contact"]);
    expect(a.homeSections).toEqual(["gallery", "services"]);
    expect(a.style).toBe(analysisFor(b).style); // an unknown style falls back to the rules
    expect(a.accent).toBe(analysisFor(b).accent); // "red" is not a hex colour
    expect(a.servicesTitle).toBe("Our menu");
    expect(a.missingFacts.length).toBeGreaterThan(0);
    expect(a.source).toBe("model");
    expect(validateAnalysis("junk", b).pages).toEqual(analysisFor(b).pages);
  });

  it("keeps the contact page for a business that wants bookings, calls or enquiries", () => {
    const a = validateAnalysis({ ...GOOD_ANALYSIS, pages: ["home", "about"] }, brief({ goal: "bookings" }));
    expect(a.pages).toContain("contact");
  });

  it("is applied only where the owner left the choice open", () => {
    const a = validateAnalysis(GOOD_ANALYSIS, brief());
    const chosen = brief({ pages: ["home", "faq"], accent: "#112233", style: "dark" });
    expect(applyAnalysis(chosen, a, NONE)).toMatchObject({ pages: ["home", "faq"], accent: "#112233", style: "dark" }); // never overridden
    expect(applyAnalysis(chosen, a, AUTO)).toMatchObject({ pages: ["home", "services", "gallery", "contact"], accent: "#C2410C", style: "light" });
  });
});

describe("the form", () => {
  it("tells the agent what the owner left open", () => {
    const open = briefFrom({ businessName: "Iron Gym", description: "A family-run gym in Kolkata." });
    expect(open.ok && open.auto).toEqual({ pages: true, accent: true, style: true });
    const chosen = briefFrom({ businessName: "Iron Gym", description: "A family-run gym in Kolkata.", pages: ["home", "about"], accent: "#112233", style: "dark" });
    expect(chosen.ok && chosen.auto).toEqual({ pages: false, accent: false, style: false });
  });
});

describe("the agent", () => {
  it("analyses first, then writes the text for that analysis, and decides what the owner left open", async () => {
    const m = fakeModel(GOOD_ANALYSIS, GOOD_COPY);
    const r = await runWebsiteAgent(brief(), AUTO, { llm: m.llm });
    expect(m.calls).toHaveLength(2);
    expect(m.calls[0]).toMatch(/strategist/);
    expect(r).toMatchObject({ engine: "claude", provider: "anthropic" });
    expect(r.analysis).toMatchObject({ source: "model", primaryAction: "Book a table" });
    expect(r.plan.copy.heroTitle).toBe("A table is waiting for you");
    expect(r.plan.brief).toMatchObject({ accent: "#C2410C", style: "light", pages: ["home", "services", "gallery", "contact"] });
    expect(r.plan).toMatchObject({ servicesTitle: "Our menu", homeSections: ["services", "gallery", "features"] });
  });

  it("builds a site document that follows the analysis: the pages chosen, the section order, the section title", async () => {
    const r = await runWebsiteAgent(brief(), AUTO, { llm: fakeModel(GOOD_ANALYSIS, GOOD_COPY).llm });
    const doc = planToDoc(r.plan, "x");
    expect(doc.pages.map((p) => p.slug)).toEqual(["home", "services", "gallery", "contact"]);
    const home = JSON.stringify(doc.pages[0].tree);
    expect(home).toContain("Our menu");
    expect(home.indexOf("Our menu")).toBeLessThan(home.indexOf("Our work")); // the menu leads, then the gallery
    expect(doc.global.accent).toBe("#C2410C");
  });

  it("never overrides what the owner chose", async () => {
    const chosen = brief({ pages: ["home", "faq"], accent: "#112233", style: "dark" });
    const r = await runWebsiteAgent(chosen, NONE, { llm: fakeModel(GOOD_ANALYSIS, GOOD_COPY).llm });
    expect(r.plan.brief).toMatchObject({ pages: ["home", "faq"], accent: "#112233", style: "dark" });
  });

  it("uses the category rules, and says so, when no model is available: the flow never dead-ends and invents nothing", async () => {
    const m = fakeModel(null, null, "builtin");
    const r = await runWebsiteAgent(brief({ phone: "" }), AUTO, { llm: m.llm });
    expect(r).toMatchObject({ engine: "rules", provider: "builtin" });
    expect(r.analysis.source).toBe("rules");
    const doc = planToDoc(r.plan, "x");
    expect(doc.pages.length).toBeGreaterThanOrEqual(3);
    expect(JSON.stringify(doc)).not.toMatch(/\d{2,} years|award|₹\s?\d/i);
  });

  it("recovers from a model that fails or returns junk", async () => {
    const boom: import("../agent").Deps["llm"] = async () => { throw new Error("network"); };
    expect((await runWebsiteAgent(brief(), AUTO, { llm: boom })).engine).toBe("rules");
    const junk = fakeModel("not an object", ["also", "junk"]);
    const r = await runWebsiteAgent(brief(), AUTO, { llm: junk.llm });
    expect(r.plan.copy.heroTitle.length).toBeGreaterThan(0); // the category wording
    expect(r.analysis.pages).toContain("home");
  });
});
