import { describe, expect, it } from "vitest";
import { LAYOUTS, SAFE_ZONE } from "../presets";
import { layoutText, specToSvg } from "../render-svg";
import { THUMB_H, THUMB_W, LAYOUT_KEYS } from "../types";
import { spec } from "./fixtures";

describe("layoutText", () => {
  it("keeps every line inside the layout's text box, for every layout", () => {
    for (const layout of LAYOUT_KEYS) {
      const s = spec({ layout, hook: ["MAKE YOUR BEST", "THUMBNAIL", "TODAY"] });
      const t = layoutText(s);
      const box = LAYOUTS[layout].text;
      expect(t.lines.length, layout).toBeLessThanOrEqual(LAYOUTS[layout].maxLines);
      for (const l of t.lines) {
        expect(l.width + s.text.strokeWidth * 2, layout).toBeLessThanOrEqual(box.w + 1);
        expect(l.words[0].x, layout).toBeGreaterThanOrEqual(box.x - 1);
        expect(l.y, layout).toBeLessThanOrEqual(box.y + box.h + t.size);
      }
      expect(t.lines.length * t.size * 1.06, layout).toBeLessThanOrEqual(box.h + 1);
    }
  });
  it("shrinks long words to fit and never draws more than three lines", () => {
    const short = layoutText(spec({ hook: ["HI"] })).size;
    const long = layoutText(spec({ hook: ["EXTRAORDINARILY", "LONGWORDSHERE", "ANDMORE", "DROPPED"] }));
    expect(long.lines).toHaveLength(3);
    expect(long.size).toBeLessThan(short);
  });
  it("marks the highlighted word once", () => {
    const t = layoutText(spec({ hook: ["STOP STOP", "NOW"], highlight: "stop", emphasis: "box" }));
    expect(t.lines.flatMap((l) => l.words).filter((w) => w.hl)).toHaveLength(1);
    expect(layoutText(spec({ highlight: "STOP", emphasis: "none" })).lines.flatMap((l) => l.words).some((w) => w.hl)).toBe(false);
  });
});

describe("specToSvg", () => {
  it("makes a 1280 x 720 SVG for every layout without script or foreignObject", () => {
    for (const layout of LAYOUT_KEYS) {
      const svg = specToSvg(spec({ layout }));
      expect(svg).toContain(`viewBox="0 0 ${THUMB_W} ${THUMB_H}"`);
      expect(svg).not.toMatch(/<script|foreignObject|onload=/i);
    }
  });
  it("escapes user text", () => {
    const svg = specToSvg(spec({ hook: ["A & B <C>", "\"Q\" 'S'"] }));
    expect(svg).toContain("&amp;");
    expect(svg).not.toContain("<C>");
    expect(svg).not.toContain('"Q"');
  });
  it("draws text as shapes when an outliner is given, and as live text without one", () => {
    expect(specToSvg(spec())).toContain("<text");
    const svg = specToSvg(spec(), { outline: (t) => `<path d="M0 0" data-t="${t}"/>` });
    expect(svg).not.toContain("<text");
    expect(svg).toContain("<path d=\"M0 0\"");
  });
  it("uses data URIs on the server and leaves out a picture it does not have", () => {
    const s = spec({ background: { kind: "image", src: "/api/uploads/a.jpg", x: 0, y: 0, zoom: 1, blur: 4, darken: 0.3 } });
    expect(specToSvg(s)).toContain('href="/api/uploads/a.jpg"');
    expect(specToSvg(s, { images: { "/api/uploads/a.jpg": "data:image/jpeg;base64,AAAA" } })).toContain("data:image/jpeg;base64,AAAA");
    expect(specToSvg(s, { images: {} })).not.toContain("<image");
  });
  it("draws added pictures above the face and below the text, rotated and clipped to their shape, and skips one it does not have", () => {
    const s = spec({ images: [
      { src: "/api/uploads/a.png", x: 0.7, y: 0.4, w: 0.3, ar: 1.5, rotate: 10, shape: "round", border: true },
      { src: "/api/uploads/missing.png", x: 0.2, y: 0.4, w: 0.2, ar: 1, rotate: 0, shape: "rect", border: false },
    ] });
    const svg = specToSvg(s, { images: { "/api/uploads/a.png": "data:image/png;base64,AAAA" } });
    expect(svg).toContain("clip-path=\"url(#t-im0)\"");
    expect(svg).toContain("rotate(10");
    expect(svg).not.toContain("missing.png");
    expect(svg.indexOf("t-im0")).toBeLessThan(svg.indexOf("<text"));
    expect(specToSvg(spec())).not.toContain("clipPath");
    expect(svg).toContain('preserveAspectRatio="xMidYMid slice" clip-path');
    const stretched = specToSvg(spec({ images: [{ ...s.images![0], stretch: true }] }), { images: { "/api/uploads/a.png": "data:image/png;base64,AAAA" } });
    expect(stretched).toContain('preserveAspectRatio="none" clip-path');
  });
  it("keeps ids unique per prefix so many thumbnails can share a page", () => {
    const a = specToSvg(spec(), { idPrefix: "a" }), b = specToSvg(spec(), { idPrefix: "b" });
    expect(a).toContain('id="a-bg"');
    expect(b).toContain('id="b-bg"');
    expect(a).not.toContain('id="b-');
  });
  it("keeps the text clear of YouTube's duration badge in every layout", () => {
    for (const layout of LAYOUT_KEYS) {
      const box = LAYOUTS[layout].text;
      expect(box.x + box.w > SAFE_ZONE.x && box.y + box.h > SAFE_ZONE.y, layout).toBe(false);
    }
  });
});
