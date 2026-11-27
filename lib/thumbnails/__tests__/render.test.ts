import { describe, expect, it } from "vitest";
import { MAX_FILE_BYTES, THUMB_H, THUMB_W } from "../types";
import { renderBytes } from "../render";
import { spec } from "./fixtures";

async function size(bytes: Buffer) {
  const m = await (await import("sharp")).default(bytes).metadata();
  return { w: m.width, h: m.height, format: m.format };
}

describe("server export", () => {
  it("renders a 1280 x 720 JPG under 2 MB with a designed background (no files needed)", async () => {
    const r = await renderBytes(spec(), "jpg");
    expect(r.ext).toBe("jpg");
    expect(r.contentType).toBe("image/jpeg");
    expect(r.bytes.length).toBeLessThanOrEqual(MAX_FILE_BYTES);
    expect(await size(r.bytes)).toEqual({ w: THUMB_W, h: THUMB_H, format: "jpeg" });
  }, 30_000);
  it("renders a 1280 x 720 PNG under 2 MB", async () => {
    const r = await renderBytes(spec({ layout: "number-badge", badges: [{ kind: "number", text: "7", x: 0.19, y: 0.5, scale: 1.9 }] }), "png");
    expect(r.bytes.length).toBeLessThanOrEqual(MAX_FILE_BYTES);
    expect(await size(r.bytes)).toMatchObject({ w: THUMB_W, h: THUMB_H });
  }, 30_000);
  it("draws the text (the picture is not just a flat background)", async () => {
    const sharp = (await import("sharp")).default;
    const withText = await renderBytes(spec(), "png");
    const without = await renderBytes(spec({ hook: ["I"], text: { upper: true, strokeWidth: 0, shadow: false, align: "left", scale: 0.5 } }), "png");
    const a = await sharp(withText.bytes).stats(), b = await sharp(without.bytes).stats();
    expect(a.channels[0].mean).not.toBe(b.channels[0].mean);
  }, 30_000);
  it("draws a picture the user added where it was placed, and the background photo behind it", async () => {
    const { mkdtempSync, mkdirSync, writeFileSync } = await import("node:fs");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const sharp = (await import("sharp")).default;
    const root = mkdtempSync(join(tmpdir(), "thumb-up-"));
    mkdirSync(join(root, "uploads"));
    const solid = (r: number, g: number, b: number, w: number, h: number) => sharp({ create: { width: w, height: h, channels: 3, background: { r, g, b } } }).png().toBuffer();
    writeFileSync(join(root, "uploads", "pic.png"), await solid(255, 0, 0, 200, 100));
    writeFileSync(join(root, "uploads", "back.png"), await solid(0, 0, 255, 320, 180));
    const { vi } = await import("vitest");
    const cwd = vi.spyOn(process, "cwd").mockReturnValue(root);
    try {
      const s = spec({
        hook: ["I"], text: { upper: true, strokeWidth: 0, shadow: false, align: "left", scale: 0.3 },
        background: { kind: "image", src: "/api/uploads/back.png", x: 0, y: 0, zoom: 1, blur: 0, darken: 0 },
        images: [{ src: "/api/uploads/pic.png", x: 0.8, y: 0.3, w: 0.2, ar: 2, rotate: 0, shape: "rect", border: false }],
      });
      const { bytes } = await renderBytes(s, "png");
      const px = async (x: number, y: number) => { const { data } = await sharp(bytes).extract({ left: x, top: y, width: 1, height: 1 }).raw().toBuffer({ resolveWithObject: true }); return [...data]; };
      const onPicture = await px(Math.round(0.8 * THUMB_W), Math.round(0.3 * THUMB_H));
      expect(onPicture[0]).toBeGreaterThan(200); expect(onPicture[2]).toBeLessThan(60);
      const onBackground = await px(Math.round(0.1 * THUMB_W), Math.round(0.9 * THUMB_H));
      expect(onBackground[2]).toBeGreaterThan(100); expect(onBackground[0]).toBeLessThan(120);
    } finally { cwd.mockRestore(); }
  }, 30_000);
  it("leaves out a background photo it cannot read instead of failing", async () => {
    const s = spec({ background: { kind: "image", src: "/api/uploads/does-not-exist.jpg", x: 0, y: 0, zoom: 1, blur: 0, darken: 0 } });
    const r = await renderBytes(s, "jpg");
    expect(await size(r.bytes)).toMatchObject({ w: THUMB_W, h: THUMB_H });
  }, 30_000);
});
