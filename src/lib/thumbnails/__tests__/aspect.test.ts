import { describe, expect, it } from "vitest";
import { buildSpec } from "../build";
import { imageBox, newImageLayer, resizeEdge, withSize, badgeBox } from "../layers";
import { LAYOUTS } from "../presets";
import { frameOf, layoutText, specToSvg } from "../render-svg";
import { renderBytes } from "../render";
import { scoreSpec } from "../score";
import { ASPECT_KEYS, ASPECTS, LAYOUT_KEYS, dimsOf, type AspectKey } from "../types";
import { isYouTubeShape } from "../youtube";
import { brief, spec } from "./fixtures";

const at = (aspect: AspectKey, over = {}) => spec({ aspect: aspect === "16:9" ? undefined : aspect, ...over });

describe("aspect ratios", () => {
  it("knows the export size of each shape, and 16:9 is the default", () => {
    expect(ASPECT_KEYS).toEqual(["16:9", "1:1", "4:5", "9:16"]);
    expect(dimsOf({})).toMatchObject({ w: 1280, h: 720 });
    expect(dimsOf({ aspect: "1:1" })).toMatchObject({ w: 1080, h: 1080 });
    expect(dimsOf({ aspect: "4:5" })).toMatchObject({ w: 1080, h: 1350 });
    expect(dimsOf({ aspect: "9:16" })).toMatchObject({ w: 1080, h: 1920 });
    for (const k of ASPECT_KEYS) { const [a, b] = k.split(":").map(Number); expect(ASPECTS[k].w / ASPECTS[k].h, k).toBeCloseTo(a / b, 2); }
  });
  it("the SVG has the canvas of the chosen shape", () => {
    for (const k of ASPECT_KEYS) expect(specToSvg(at(k)), k).toContain(`viewBox="0 0 ${ASPECTS[k].w} ${ASPECTS[k].h}"`);
  });
  it("16:9 is drawn exactly as before (every scale factor is 1)", () => {
    expect(frameOf(spec())).toEqual({ W: 1280, H: 720, sx: 1, sy: 1, k: 1 });
  });
  it("the words stay inside the canvas, and inside their box, in every layout and shape", () => {
    for (const k of ASPECT_KEYS) {
      const f = frameOf({ aspect: k });
      for (const layout of LAYOUT_KEYS) {
        const s = at(k, { layout, hook: ["MAKE YOUR BEST", "THUMBNAIL", "TODAY"] });
        const t = layoutText(s);
        const box = LAYOUTS[layout].text;
        for (const l of t.lines) {
          expect(l.width, `${k} ${layout}`).toBeLessThanOrEqual(box.w * f.sx + 1);
          for (const w of l.words) { expect(w.x, `${k} ${layout}`).toBeGreaterThanOrEqual(0); expect(w.x + w.w, `${k} ${layout}`).toBeLessThanOrEqual(f.W); }
          expect(l.y, `${k} ${layout}`).toBeLessThanOrEqual(f.H);
        }
      }
    }
  });
  it("type scales with the width of the canvas, so a vertical design is not tiny or huge", () => {
    const wide = layoutText(spec({ layout: "big-center" })).size;
    const tall = layoutText(at("9:16", { layout: "big-center" })).size;
    expect(tall).toBeLessThanOrEqual(wide);
    expect(tall).toBeGreaterThan(wide * 0.4);
  });
});

describe("pictures on other shapes", () => {
  it("keep the shape of the picture: a square picture is a square on every canvas", () => {
    for (const k of ASPECT_KEYS) {
      const d = ASPECTS[k];
      const b = imageBox({ x: 0.5, y: 0.5, w: 0.4, ar: 1 }, d);
      expect(b.w * d.w, k).toBeCloseTo(b.h * d.h, 5);
    }
  });
  it("a new picture is never taller than 70% of the canvas, on any shape", () => {
    for (const k of ASPECT_KEYS) for (const ar of [0.3, 1, 3]) expect(imageBox(newImageLayer("/api/uploads/a.jpg", ar, ASPECTS[k]), ASPECTS[k]).h, `${k} ${ar}`).toBeLessThanOrEqual(0.7 + 1e-9);
  });
  it("dragging an edge changes only that side on a vertical canvas too", () => {
    const d = ASPECTS["9:16"];
    const base = { x: 0.5, y: 0.5, w: 0.4, ar: 1 };
    const b0 = imageBox(base, d);
    const wider = imageBox(resizeEdge(base, "right", 0.1, 0, d), d);
    expect(wider.w).toBeCloseTo(0.5, 5);
    expect(wider.h).toBeCloseTo(b0.h, 5);
    const sized = imageBox({ x: 0.5, y: 0.5, ...withSize(0.6, 0.2, d) }, d);
    expect(sized.w).toBeCloseTo(0.6, 5);
    expect(sized.h).toBeCloseTo(0.2, 5);
  });
  it("badges keep a sensible box on every shape", () => {
    for (const k of ASPECT_KEYS) { const b = badgeBox({ x: 0.5, y: 0.5, scale: 1, kind: "number" }, ASPECTS[k]); expect(b.w * ASPECTS[k].w, k).toBeCloseTo(b.h * ASPECTS[k].h, 5); }
  });
});

describe("building and scoring in other shapes", () => {
  it("the project's shape is used for every new design, and 16:9 stores nothing", () => {
    const make = (aspect?: AspectKey) => buildSpec({ slot: { angle: "warning", layout: "big-center", palette: "contrast", emphasis: "none" }, hook: ["X"], highlight: "", brief: brief({ aspect }), bg: { kind: "designed" }, index: 0, seed: 1 });
    expect(make("1:1").aspect).toBe("1:1");
    expect(make("9:16").aspect).toBe("9:16");
    expect(make("16:9").aspect).toBeUndefined();
    expect(make().aspect).toBeUndefined();
  });
  it("places the user's pictures fully on the canvas on every shape", () => {
    for (const k of ASPECT_KEYS) {
      const b = brief({ aspect: k, overlayImages: [{ src: "/api/uploads/p.png", ar: 1.5 }] });
      for (const layout of LAYOUT_KEYS) {
        const s = buildSpec({ slot: { angle: "warning", layout, palette: "contrast", emphasis: "none" }, hook: ["X"], highlight: "", brief: { ...b, faceImage: layout.startsWith("face") ? "/api/uploads/f.jpg" : "" }, bg: { kind: "designed" }, index: 0, seed: 1 });
        for (const l of s.images ?? []) { expect(l.x - l.w / 2, `${k} ${layout}`).toBeGreaterThanOrEqual(-1e-9); expect(l.x + l.w / 2, `${k} ${layout}`).toBeLessThanOrEqual(1 + 1e-9); }
      }
    }
  });
  it("a tall design is not marked down for legibility just for being tall, and the YouTube corner only matters for 16:9", () => {
    const tall = scoreSpec(at("9:16", { hook: ["STOP DOING", "THIS"] }));
    expect(tall.checks.find((c) => c.id === "legible")).toBeUndefined();
    const badge = [{ kind: "number" as const, text: "5", x: 0.93, y: 0.93, scale: 1 }];
    expect(scoreSpec(spec({ badges: badge })).checks.some((c) => c.id === "safe-zone")).toBe(true);
    expect(scoreSpec(at("1:1", { badges: badge })).checks.some((c) => c.id === "safe-zone")).toBe(false);
  });
  it("only 16:9 designs may be sent to YouTube", () => {
    expect(isYouTubeShape(spec())).toBe(true);
    expect(isYouTubeShape(at("1:1"))).toBe(false);
    expect(isYouTubeShape(at("9:16"))).toBe(false);
  });
});

describe("exporting other shapes", () => {
  it("renders a file of exactly the chosen size, under 2 MB, in JPG and PNG", async () => {
    const sharp = (await import("sharp")).default;
    for (const k of ASPECT_KEYS) {
      for (const format of ["jpg", "png"] as const) {
        const r = await renderBytes(at(k), format);
        const m = await sharp(r.bytes).metadata();
        expect([m.width, m.height], `${k} ${format}`).toEqual([ASPECTS[k].w, ASPECTS[k].h]);
        expect(r.bytes.length, `${k} ${format}`).toBeLessThanOrEqual(2 * 1024 * 1024);
      }
    }
  }, 60_000);
});
