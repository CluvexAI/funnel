import { describe, expect, it } from "vitest";
import sharp from "sharp";
import { cameraFrame } from "../camera";
import { cameraOk, jpegSize } from "../recall";

const photo = (w: number, h: number, fmt: "png" | "jpeg" | "webp") => sharp({ create: { width: w, height: h, channels: 3, background: { r: 200, g: 90, b: 60 } } })[fmt]().toBuffer();

describe("cameraFrame", () => {
  it.each([["a square png", 600, 600, "png"], ["a phone portrait jpeg", 900, 1600, "jpeg"], ["a wide webp", 1920, 800, "webp"]] as const)("turns %s into a 16:9 jpeg Recall accepts", async (_n, w, h, fmt) => {
    const out = await cameraFrame(await photo(w, h, fmt));
    expect(out).toBeDefined();
    expect(jpegSize(out!)).toEqual({ w: 1280, h: 720 });
    expect(cameraOk(out!)).toBe(true);
  });
  it("gives nothing for a file that is not an image, and does not throw", async () => {
    expect(await cameraFrame(Buffer.from("not an image"))).toBeUndefined();
    expect(await cameraFrame(null)).toBeUndefined();
  });
});
