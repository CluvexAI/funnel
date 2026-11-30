import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { brief, spec } from "./fixtures";

process.env.UPLOAD_OWNERS_PATH = join(mkdtempSync(join(tmpdir(), "thumb-owners-")), "owners.json");

let v: typeof import("../validate");
beforeAll(async () => {
  const owners = await import("@/lib/uploads/owners");
  owners.recordUploadOwner("mine.jpg", "rs-1");
  owners.recordUploadOwner("theirs.jpg", "rs-2");
  v = await import("../validate");
});

const asJson = <T,>(x: T): unknown => JSON.parse(JSON.stringify(x));

describe("validateSpec", () => {
  it("accepts a good spec and keeps only known parts", () => {
    const s = { ...(asJson(spec()) as object), evil: "<script>", text: { ...spec().text, extra: 1 } };
    const r = v.validateSpec(s, "rs-1");
    expect(r.ok).toBe(true);
    if (r.ok) { expect(JSON.stringify(r.value)).not.toContain("script"); expect(r.value.hook).toEqual(spec().hook); }
  });
  it("cleans text, drops markup and links, and caps the lines", () => {
    const r = v.validateSpec({ ...(asJson(spec()) as object), hook: ["<b>BIG</b> https://x.com", "TWO", "THREE", "FOUR"] }, "rs-1");
    expect(r.ok && r.value.hook).toEqual(["BIG", "TWO", "THREE"]);
  });
  it("clamps numbers and falls back on bad colours, fonts and layouts", () => {
    const base = asJson(spec()) as Record<string, unknown>;
    const r = v.validateSpec({ ...base, font: "comic-sans", layout: "nope", palette: { ...(base.palette as object), text: "red" }, text: { strokeWidth: 999, scale: 50, align: "up" } }, "rs-1");
    expect(r.ok).toBe(true);
    if (r.ok) { expect(r.value.font).toBe("poppins"); expect(r.value.layout).toBe("big-center"); expect(r.value.palette.text).toMatch(/^#[0-9A-F]{6}$/i); expect(r.value.text.strokeWidth).toBe(20); expect(r.value.text.scale).toBe(1.2); expect(r.value.text.align).toBe("left"); }
  });
  it("refuses no words, too many words, and non-objects", () => {
    expect(v.validateSpec({ ...(asJson(spec()) as object), hook: [] }, "rs-1").ok).toBe(false);
    expect(v.validateSpec({ ...(asJson(spec()) as object), hook: ["A B C D E", "F G H I J", "K"] }, "rs-1").ok).toBe(false);
    expect(v.validateSpec(null, "rs-1").ok).toBe(false);
    expect(v.validateSpec("x", "rs-1").ok).toBe(false);
  });
  it("only lets a workspace use its own uploads (and never a path trick)", () => {
    const withBg = (src: string) => ({ ...(asJson(spec()) as object), background: { kind: "image", src, x: 0, y: 0, zoom: 1, blur: 0, darken: 0 } });
    expect(v.validateSpec(withBg("/api/uploads/mine.jpg"), "rs-1").ok).toBe(true);
    expect(v.validateSpec(withBg("/api/uploads/theirs.jpg"), "rs-1").ok).toBe(false);
    expect(v.validateSpec(withBg("https://evil.example/a.jpg"), "rs-1").ok).toBe(false);
    expect(v.validateSpec(withBg("/api/uploads/../secret"), "rs-1").ok).toBe(false);
    expect(v.validateSpec(withBg("javascript:alert(1)"), "rs-1").ok).toBe(false);
  });
  it("keeps the user's own pictures (at most four), clamps them, and drops anyone else's", () => {
    const img = (src: string, over: object = {}) => ({ src, x: 0.5, y: 0.5, w: 0.3, ar: 1.5, rotate: 0, shape: "rounded", border: true, ...over });
    const r = v.validateSpec({ ...(asJson(spec()) as object), images: [img("/api/uploads/mine.jpg", { x: 9, y: -3, w: 99, ar: 0, rotate: 500, shape: "star" }), img("/api/uploads/theirs.jpg"), img("https://evil.example/a.png"), img("/api/uploads/mine.jpg"), img("/api/uploads/mine.jpg"), img("/api/uploads/mine.jpg"), img("/api/uploads/mine.jpg")] }, "rs-1");
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.value.images!.length).toBeLessThanOrEqual(4);
      expect(r.value.images!.every((l) => l.src === "/api/uploads/mine.jpg")).toBe(true);
      expect(r.value.images![0]).toMatchObject({ x: 1, y: 0, w: 1.2, ar: 0.08, rotate: 45, shape: "rounded", border: true });
      expect(r.value.images![0].stretch).toBeUndefined();
    }
  });
  it("keeps a known colour theme and drops an unknown one", () => {
    expect(v.validateSpec({ ...(asJson(spec()) as object), theme: "purple" }, "rs-1")).toMatchObject({ ok: true, value: { theme: "purple" } });
    const bad = v.validateSpec({ ...(asJson(spec()) as object), theme: "<script>" }, "rs-1");
    expect(bad.ok && bad.value.theme).toBeUndefined();
  });
  it("keeps a stretched picture's shape (a long thin box is fine) and the stretch choice", () => {
    const img = (over: object) => ({ src: "/api/uploads/mine.jpg", x: 0.5, y: 0.5, w: 0.9, ar: 12, rotate: 0, shape: "rect", border: false, ...over });
    const r = v.validateSpec({ ...(asJson(spec()) as object), images: [img({ stretch: true }), img({ ar: 9999, stretch: "yes" })] }, "rs-1");
    expect(r.ok && r.value.images![0]).toMatchObject({ ar: 12, stretch: true });
    expect(r.ok && r.value.images![1]).toMatchObject({ ar: 40 });
    expect(r.ok && r.value.images![1].stretch).toBeUndefined();
  });
  it("accepts a design with no pictures (older designs) and bad picture lists", () => {
    const base = asJson(spec()) as Record<string, unknown>;
    delete base.images;
    expect(v.validateSpec(base, "rs-1")).toMatchObject({ ok: true, value: { images: [] } });
    expect(v.validateSpec({ ...base, images: "nope" }, "rs-1")).toMatchObject({ ok: true, value: { images: [] } });
    expect(v.validateSpec({ ...base, images: [null, 5, "x"] }, "rs-1")).toMatchObject({ ok: true, value: { images: [] } });
  });
  it("limits badges to three and clamps their place", () => {
    const badges = Array.from({ length: 5 }, () => ({ kind: "label", text: "THIS TEXT IS WAY TOO LONG", x: 9, y: -4, scale: 99 }));
    const r = v.validateSpec({ ...(asJson(spec()) as object), badges }, "rs-1");
    expect(r.ok && r.value.badges).toHaveLength(3);
    if (r.ok) expect(r.value.badges[0]).toMatchObject({ x: 1, y: 0, scale: 2.5 });
  });
});

describe("validateBrief", () => {
  it("needs a title and keeps a clean brief", () => {
    expect(v.validateBrief({ ...brief(), title: "hi" }, "rs-1").ok).toBe(false);
    const r = v.validateBrief({ ...brief(), title: "<i>How to</i> grow https://x.com fast" }, "rs-1");
    expect(r.ok && r.value.title).toBe("How to grow fast");
  });
  it("needs a photo when the background is 'My photos', and refuses another workspace's files", () => {
    expect(v.validateBrief({ ...brief(), background: "upload", sourceImages: [] }, "rs-1").ok).toBe(false);
    expect(v.validateBrief({ ...brief(), background: "upload", sourceImages: ["/api/uploads/mine.jpg"] }, "rs-1").ok).toBe(true);
    expect(v.validateBrief({ ...brief(), background: "upload", sourceImages: ["/api/uploads/theirs.jpg"] }, "rs-1").ok).toBe(false);
    expect(v.validateBrief({ ...brief(), faceImage: "/api/uploads/theirs.jpg" }, "rs-1").ok).toBe(false);
  });
  it("keeps up to two of the user's own pictures for every variant and refuses another workspace's", () => {
    const ok = v.validateBrief({ ...brief(), overlayImages: [{ src: "/api/uploads/mine.jpg", ar: 99 }, { src: "/api/uploads/mine.jpg", ar: 1 }, { src: "/api/uploads/mine.jpg", ar: 1 }] }, "rs-1");
    expect(ok.ok && ok.value.overlayImages).toEqual([{ src: "/api/uploads/mine.jpg", ar: 5 }, { src: "/api/uploads/mine.jpg", ar: 1 }]);
    expect(v.validateBrief({ ...brief(), overlayImages: [{ src: "/api/uploads/theirs.jpg", ar: 1 }] }, "rs-1").ok).toBe(false);
    expect(v.validateBrief({ ...brief(), overlayImages: [{ src: "https://evil.example/a.png", ar: 1 }] }, "rs-1").ok).toBe(false);
    expect(v.validateBrief({ ...brief(), overlayImages: "nope" }, "rs-1")).toMatchObject({ ok: true, value: { overlayImages: [] } });
  });
  it("falls back to safe defaults for unknown presets and backgrounds", () => {
    const r = v.validateBrief({ ...brief(), preset: "weird", background: "weird" }, "rs-1");
    expect(r.ok && r.value.preset).toBe("creator");
    expect(r.ok && r.value.background).toBe("designed");
  });
});
