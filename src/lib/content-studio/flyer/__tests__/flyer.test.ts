// Flyer Studio: the brief is copied exactly, a wrong price / name / logo is always rejected, the editor cannot add layers, a retry never runs twice, and one portal never
// sees another's flyers.

import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it, beforeAll } from "vitest";

const dir = mkdtempSync(path.join(tmpdir(), "flyer-"));
process.env.CONTENT_STUDIO_STORE_PATH = path.join(dir, "cs.json");

import { evaluateFlyer } from "../quality";
import { estimateFlyerReview } from "../review";
import { ruleOffers } from "../offers";
import { googleCheck } from "../export";
import { claimProblems, cleanSpec, campaignProblem } from "../validate";
import { runFlyers } from "../generate";
import { claimJob, runJob } from "../jobs";
import { changeFlyer, createFlyer, prune, readFlyer, saveSpec } from "../store";
import { defaultCampaign, defaultDesign } from "../portal";
import { CATEGORY_MAX, type FlyerCampaign, type FlyerProfile, type FlyerVariant, type TextLayer } from "../types";
import type { GenDeps } from "../generate";

const profile: FlyerProfile = { businessName: "Zion Beauty", category: "Hair salon", description: "", website: "", phone: "+91 98300 00000", address: "Kolkata", logo: "", primary: "#C2185B", secondary: "", tagline: "" };
const campaign: FlyerCampaign = { ...defaultCampaign(), type: "offer", title: "Summer Glow", mainOffer: "Haircut and spa", price: "₹499", discount: "20%", endDate: "2026-12-31", cta: "Book today", terms: "Valid on weekdays." };
const design = { ...defaultDesign(), variations: 3, mode: "promotional" as const };

const deps: GenDeps = {
  copy: { llm: (async (_r: unknown, fb: () => unknown) => ({ ok: true, data: fb(), provider: "builtin", raw: "" })) as never },
  bg: { image: async () => null },
  eval: { render: async () => null, review: async (items, p, c) => items.map((i) => estimateFlyerReview(i.spec, p, c)) },
  aiOn: false,
};
const project = (p = profile, c = campaign) => ({ id: "fly_1", portalId: "p1", name: "t", profile: p, campaign: c, design, status: "draft" as const, variants: [], charged: [], rev: 1, createdAt: 1, updatedAt: 1 });

let made: FlyerVariant[] = [];
beforeAll(async () => { made = (await runFlyers(project(), null as never, "job1", 7, "landscape", deps, 1000)).variants; });

const text = (v: FlyerVariant, role: TextLayer["role"]) => v.spec.layers.find((l): l is TextLayer => l.kind === "text" && l.role === role);
const score = (v: FlyerVariant, spec = v.spec, p = profile, c = campaign) => evaluateFlyer({ spec, profile: p, campaign: c, px: null, review: estimateFlyerReview(spec, p, c), now: 1 });

describe("scoring", () => {
  it("weights add up to 100", () => { expect(Object.values(CATEGORY_MAX).reduce((a, b) => a + b, 0)).toBe(100); });
});

describe("a run", () => {
  it("makes the number asked for, with the business name and the price copied exactly", () => {
    expect(made).toHaveLength(3);
    for (const v of made) { expect(text(v, "business")?.text).toBe("Zion Beauty"); expect(text(v, "price")?.text).toBe("₹499"); expect(v.spec.layers.some((l) => l.kind === "background")).toBe(true); }
  });
  it("never writes a claim the owner did not type", () => {
    for (const v of made) { const all = v.spec.layers.filter((l): l is TextLayer => l.kind === "text").map((l) => l.text).join(" "); expect(claimProblems(all, "Summer Glow Haircut and spa ₹499 20% Book today Valid on weekdays. 2026-12-31 Zion Beauty Kolkata +91 98300 00000 Hair salon")).toEqual([]); }
  });
  it("explains a designed background when no AI picture was made", () => { expect(made.every((v) => v.note.length > 0 || v.spec.layers.some((l) => l.kind === "background" && l.origin === "designed"))).toBe(true); });
});

describe("mandatory rejections", () => {
  it("rejects a wrong price however well the rest scores", () => {
    const v = made[0]; const spec = structuredClone(v.spec); (spec.layers.find((l) => l.kind === "text" && l.role === "price") as TextLayer).text = "₹399";
    const q = score(v, spec); expect(q.decision).toBe("rejected"); expect(q.rejections.some((r) => r.id === "price")).toBe(true);
  });
  it("rejects a wrong business name", () => {
    const v = made[0]; const spec = structuredClone(v.spec); (spec.layers.find((l) => l.kind === "text" && l.role === "business") as TextLayer).text = "Zian Beauty";
    expect(score(v, spec).rejections.some((r) => r.id === "name")).toBe(true);
  });
  it("rejects a flyer that should carry the logo but does not", () => {
    const withLogo = { ...profile, logo: "/api/uploads/logo.png" };
    expect(score(made[0], made[0].spec, withLogo).rejections.some((r) => r.id === "logo")).toBe(true);
  });
  it("rejects changed discount and terms", () => {
    const v = made[0]; const spec = structuredClone(v.spec);
    (spec.layers.find((l) => l.kind === "text" && l.role === "badge") as TextLayer).text = "50% OFF"; (spec.layers.find((l) => l.kind === "text" && l.role === "terms") as TextLayer).text = "No terms";
    const ids = score(v, spec).rejections.map((r) => r.id); expect(ids).toContain("discount"); expect(ids).toContain("terms");
  });
});

describe("brief checks", () => {
  it("needs a business name and an offer", () => {
    expect(campaignProblem({ ...profile, businessName: "" }, campaign)).toBeTruthy();
    expect(campaignProblem(profile, { ...campaign, title: "", mainOffer: "" })).toBeTruthy();
    expect(campaignProblem(profile, campaign)).toBeNull();
  });
  it("flags guarantees and numbers nobody typed", () => {
    expect(claimProblems("Guaranteed results, 50% off", "Book now")).not.toEqual([]);
    expect(claimProblems("Book now", "Book now")).toEqual([]);
  });
});

describe("Offer Generator", () => {
  it("only names what the business sells", () => {
    const ideas = ruleOffers({ profile, campaign: { ...campaign, mainOffer: "" }, goal: "new-customers", catalogue: ["Haircut", "Hair spa"] });
    expect(ideas.length).toBeGreaterThanOrEqual(3);
    for (const i of ideas) expect(/pizza|massage|yoga/i.test(`${i.headline} ${i.offerLine}`)).toBe(false);
  });
});

describe("editor saves", () => {
  it("changes words and position but cannot add a layer or an outside picture", () => {
    const base = made[0].spec; const head = text(made[0], "headline")!;
    const out = cleanSpec({ layers: [{ id: head.id, text: "New words", x: 0.1 }, { id: "evil", kind: "image", src: "https://x.test/a.png" }] }, base);
    expect(out.layers).toHaveLength(base.layers.length);
    expect((out.layers.find((l) => l.id === head.id) as TextLayer).text).toBe("New words");
    expect(out.layers.every((l) => !("src" in l) || !String(l.src).startsWith("http"))).toBe(true);
  });
  it("keeps a locked layer as it was", () => {
    const base = structuredClone(made[0].spec); base.layers[0].locked = true;
    expect(cleanSpec({ layers: [{ id: base.layers[0].id, x: 0.9, y: 0.9 }] }, base).layers[0]).toEqual(base.layers[0]);
  });
});

describe("Google Business photo rules", () => {
  it("accepts a JPG or PNG in range and refuses WebP, tiny and huge files", () => {
    expect(googleCheck({ format: "jpg", bytes: 300_000, width: 1200, height: 900 }).attachable).toBe(true);
    expect(googleCheck({ format: "webp", bytes: 300_000, width: 1200, height: 900 }).attachable).toBe(false);
    expect(googleCheck({ format: "png", bytes: 2_000, width: 1200, height: 900 }).attachable).toBe(false);
    expect(googleCheck({ format: "png", bytes: 6_000_000, width: 1200, height: 900 }).attachable).toBe(false);
    expect(googleCheck({ format: "jpg", bytes: 300_000, width: 200, height: 200 }).attachable).toBe(false);
  });
});

describe("store", () => {
  it("never shows one portal's flyer to another", () => {
    const a = createFlyer("portal-a", { name: "A", profile, campaign, design }); expect(a.ok).toBe(true);
    if (!a.ok) return;
    expect(readFlyer("portal-b", a.project.id)).toBeNull();
    expect(changeFlyer("portal-b", a.project.id, null, () => undefined).ok).toBe(false);
  });
  it("refuses a save made from a stale copy", () => {
    const a = createFlyer("portal-c", { name: "C", profile, campaign, design });
    if (!a.ok) throw new Error("create");
    changeFlyer("portal-c", a.project.id, null, (p) => { p.variants = made.slice(0, 1); });
    const stale = saveSpec("portal-c", a.project.id, made[0].id, made[0].spec, a.project.rev - 1);
    expect(stale.ok).toBe(false); if (!stale.ok) expect(stale.reason).toBe("conflict");
  });
  it("keeps starred and attached variations when it prunes", () => {
    const many = Array.from({ length: 6 }, (_, i) => ({ ...made[0], id: `v${i}`, createdAt: i, favourite: i === 0 }));
    const kept = prune(many, 3).map((v) => v.id); expect(kept).toContain("v0"); expect(kept).toHaveLength(3);
  });
});

describe("a retry", () => {
  it("never runs the same key twice", async () => {
    const a = createFlyer("portal-d", { name: "D", profile, campaign, design });
    if (!a.ok) throw new Error("create");
    expect(claimJob("portal-d", a.project.id, "keyAAAAAA1")).toBe(true);
    expect(claimJob("portal-d", a.project.id, "keyAAAAAA1")).toBe(false);
    const r = await runJob("portal-d", a.project.id, "keyAAAAAA1", null as never, { deps, now: 5000 });
    expect(r.ok).toBe(true);
    const n = readFlyer("portal-d", a.project.id)!.variants.length; expect(n).toBe(3);
    expect(claimJob("portal-d", a.project.id, "keyAAAAAA1")).toBe(false);
    expect(readFlyer("portal-d", a.project.id)!.status).toBe("ready");
  });
});
