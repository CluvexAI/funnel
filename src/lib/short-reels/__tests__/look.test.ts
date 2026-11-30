// Short Video Reels: the look of the reels (shape, caption style, extra instructions) is read from the form safely, and old projects keep working.
import { describe, expect, it } from "vitest";
import { CAPTION_STYLES, captionStyleOf, cleanProjectInput, formatOf } from "../shared";

const form = (over: object = {}) => ({ goal: "Find the best moments", audience: "Founders", lengthSec: 45, count: 4, platforms: ["ig"], ...over });

describe("the look of the reels", () => {
  it("takes the shape, caption style and instructions, with safe defaults", () => {
    const r = cleanProjectInput(form({ format: "16:9", captionStyle: "retro-gold", instructions: "  Keep the   cat scene  " }));
    expect(r).toMatchObject({ ok: true, value: { format: "16:9", captionStyle: "retro-gold", instructions: "Keep the cat scene" } });
    expect(cleanProjectInput(form())).toMatchObject({ ok: true, value: { format: "9:16", captionStyle: "classic", instructions: "" } });
  });
  it("ignores a shape or style that does not exist, and cuts a very long instruction", () => {
    const r = cleanProjectInput(form({ format: "4:3", captionStyle: "x; rm -rf", instructions: "a".repeat(5000) }));
    expect(r).toMatchObject({ ok: true, value: { format: "9:16", captionStyle: "classic" } });
    if (r.ok) expect(r.value.instructions.length).toBe(600);
  });
  it("reads a project made before these existed as 9:16 with Classic Pop captions, and has a style for every tile", () => {
    expect(formatOf(undefined)).toBe("9:16");
    expect(captionStyleOf(undefined).id).toBe("classic");
    expect(CAPTION_STYLES.map((s) => s.id)).toEqual(expect.arrayContaining(["none", "subtle-gray", "shadow-mint", "subtle-cyan", "stamp-red", "retro-gold"]));
  });
});
