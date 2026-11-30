import { describe, expect, it } from "vitest";
import { buildSpec } from "../build";
import { realDeps } from "../agent";
import { regenerateOne, runGeneration, runUnits, type RunDeps } from "../generate";
import { brief } from "./fixtures";

const noModel: RunDeps = { ...realDeps, llm: (async () => ({ ok: true, data: null, provider: "builtin", raw: "" })) as unknown as RunDeps["llm"], image: async () => null };

describe("a run", () => {
  it("makes the number asked for, each different, scored, and says the rules wrote the words", async () => {
    const r = await runGeneration(brief(), 6, null, 5, noModel, 1000);
    expect(r.variants).toHaveLength(6);
    expect(r.engine).toBe("rules");
    expect(new Set(r.variants.map((v) => v.spec.layout)).size).toBeGreaterThanOrEqual(3);
    expect(new Set(r.variants.map((v) => v.angle)).size).toBeGreaterThanOrEqual(3);
    expect(new Set(r.variants.map((v) => v.id)).size).toBe(6);
    for (const v of r.variants) { expect(v.score.total).toBeGreaterThan(0); expect(v.spec.hook.join(" ").split(" ").length).toBeLessThanOrEqual(5); expect(v.origin).toBe("rules"); }
  });
  it("uses the uploaded photos when asked, and designed art otherwise", async () => {
    const up = await runGeneration(brief({ background: "upload", sourceImages: ["/api/uploads/a.jpg", "/api/uploads/b.jpg"] }), 4, null, 5, noModel);
    expect(up.variants.every((v) => v.spec.background.kind === "image")).toBe(true);
    const plain = await runGeneration(brief(), 4, null, 5, noModel);
    expect(plain.variants.every((v) => v.spec.background.kind === "designed")).toBe(true);
  });
  it("falls back to designed art and says so when an AI image can't be made", async () => {
    const prev = process.env.OPENAI_API_KEY;
    process.env.OPENAI_API_KEY = "test-key";
    try {
      let n = 0;
      const deps: RunDeps = { ...noModel, image: async () => (n++ % 2 === 0 ? "/api/uploads/ai.jpg" : null) };
      const r = await runGeneration(brief({ background: "ai" }), 4, null, 5, deps);
      expect(r.fallbacks).toBe(2);
      expect(r.variants.filter((v) => v.note).every((v) => v.spec.background.kind === "designed")).toBe(true);
      expect(r.variants.filter((v) => !v.note).every((v) => v.spec.background.kind === "image")).toBe(true);
    } finally { if (prev === undefined) delete process.env.OPENAI_API_KEY; else process.env.OPENAI_API_KEY = prev; }
  });
  it("without an AI key it uses designed art and does not ask the image service", async () => {
    const prev = process.env.OPENAI_API_KEY;
    delete process.env.OPENAI_API_KEY;
    try {
      let asked = 0;
      const r = await runGeneration(brief({ background: "ai" }), 4, null, 5, { ...noModel, image: async () => { asked++; return "/api/uploads/x.jpg"; } });
      expect(asked).toBe(0);
      expect(r.fallbacks).toBe(4);
    } finally { if (prev !== undefined) process.env.OPENAI_API_KEY = prev; }
  });
  it("charges only for what is really used", () => {
    expect(runUnits({ background: "designed" }, 6, { model: false, images: true })).toBe(0);
    expect(runUnits({ background: "designed" }, 6, { model: true, images: true })).toBe(1);
    expect(runUnits({ background: "ai" }, 6, { model: true, images: true })).toBe(7);
    expect(runUnits({ background: "ai" }, 6, { model: false, images: false })).toBe(0);
    expect(runUnits({ background: "upload" }, 8, { model: true, images: true })).toBe(1);
  });
  it("makes a new version of one variant that keeps the layout and colours when asked", async () => {
    const r = await runGeneration(brief(), 4, null, 5, noModel);
    const old = r.variants[0];
    const next = await regenerateOne(brief(), old, { layout: true, palette: true }, null, 77, noModel);
    expect(next.spec.layout).toBe(old.spec.layout);
    expect(next.spec.paletteKey).toBe(old.spec.paletteKey);
    expect(next.id).not.toBe(old.id);
  });
});

describe("buildSpec", () => {
  it("adds a number badge from the title and falls back to a neutral label when there is no number", () => {
    const slot = { angle: "number" as const, layout: "number-badge" as const, palette: "contrast" as const, emphasis: "box" as const };
    const withN = buildSpec({ slot, hook: ["7", "TIPS"], highlight: "TIPS", brief: brief(), bg: { kind: "designed" }, index: 0, seed: 1 });
    expect(withN.badges[0]).toMatchObject({ kind: "number", text: "7" });
    const without = buildSpec({ slot, hook: ["TIPS"], highlight: "TIPS", brief: brief({ title: "Grow your channel" }), bg: { kind: "designed" }, index: 0, seed: 1 });
    expect(without.badges[0]).toMatchObject({ kind: "label", text: "WATCH THIS" });
  });
  it("puts the face only in layouts that have room for it, and the logo only with the brand kit", () => {
    const face = brief({ faceImage: "/api/uploads/f.jpg", logo: "/api/uploads/l.png" });
    const make = (layout: "face-left" | "big-center", b = face) => buildSpec({ slot: { angle: "warning", layout, palette: "contrast", emphasis: "none" }, hook: ["X"], highlight: "", brief: b, bg: { kind: "designed" }, index: 0, seed: 1 });
    expect(make("face-left").face?.src).toBe("/api/uploads/f.jpg");
    expect(make("big-center").face).toBeUndefined();
    expect(make("face-left").logo).toBe("");
    expect(make("face-left", { ...face, brandKit: true }).logo).toBe("/api/uploads/l.png");
  });
  it("places the user's pictures away from the words, fully on the canvas, in every layout", () => {
    const b = brief({ faceImage: "/api/uploads/f.jpg", overlayImages: [{ src: "/api/uploads/p.png", ar: 1.5 }, { src: "/api/uploads/q.png", ar: 1 }] });
    const make = (layout: Parameters<typeof buildSpec>[0]["slot"]["layout"], br = b) => buildSpec({ slot: { angle: "warning", layout, palette: "contrast", emphasis: "none" }, hook: ["X"], highlight: "", brief: br, bg: { kind: "designed" }, index: 0, seed: 1 });
    for (const layout of ["face-left", "face-right", "big-center", "number-badge", "object-hero", "minimal-word"] as const) {
      const imgs = make(layout).images!;
      expect(imgs, layout).toHaveLength(2);
      for (const l of imgs) { expect(l.x - l.w / 2, layout).toBeGreaterThanOrEqual(0); expect(l.x + l.w / 2, layout).toBeLessThanOrEqual(1); expect(l.y, layout).toBeGreaterThan(0); expect(l.y, layout).toBeLessThan(1); }
    }
    expect(make("face-right").images![0].x).toBeLessThan(0.5); // the words are on the left, the face on the right: the picture goes under the words
    const noFace = { ...b, faceImage: "" };
    expect(make("number-badge", noFace).images![0].x).toBeGreaterThan(0.5); // the badge is on the left, so the picture is a small one on the right
    expect(make("object-hero", noFace).images![0].x).toBeGreaterThan(0.5); // the words are on the left, the arrow points at the picture on the right
    expect(make("big-center", { ...noFace, overlayImages: [] }).images).toBeUndefined();
  });
  it("builds the brand palette from the brand colour and falls back to high contrast without one", () => {
    const slot = { angle: "warning" as const, layout: "big-center" as const, palette: "brand" as const, emphasis: "none" as const };
    const branded = buildSpec({ slot, hook: ["X"], highlight: "", brief: brief({ brandKit: true, brandPrimary: "#FF6600" }), bg: { kind: "designed" }, index: 0, seed: 1 });
    expect(branded.palette.accent).toBe("#FF6600");
    const none = buildSpec({ slot, hook: ["X"], highlight: "", brief: brief({ brandKit: true }), bg: { kind: "designed" }, index: 0, seed: 1 });
    expect(none.palette.accent).toBe("#FFD400");
  });
});
