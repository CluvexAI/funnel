// App icon generation (PROBLEM 2): the store's logo mark — monogram or
// uploaded logo on the brand gradient. No lock, padlock or placeholder glyph
// ever ships as the app icon.

import { describe, expect, it } from "vitest";
import {
  defaultIconConfig,
  deriveMonogram,
  deriveSecondary,
  renderAppIconPng,
  renderFeatureGraphicPng,
  type AppIconConfig,
} from "@/lib/client-portals/app-icon";
import { decodePng, encodePng } from "@/lib/client-portals/png";

function icon(overrides: Partial<AppIconConfig> = {}): AppIconConfig {
  return { ...defaultIconConfig("#EC4899", "Kaltivater Groups"), ...overrides };
}

describe("deriveMonogram", () => {
  it("takes the initials of the first two words", () => {
    expect(deriveMonogram("Kaltivater Groups")).toBe("KG");
    expect(deriveMonogram("Urban Restro")).toBe("UR");
    expect(deriveMonogram("7-Eleven Store")).toBe("7E");
  });

  it("falls back sanely and never produces garbage", () => {
    expect(deriveMonogram("Solo")).toBe("SO");
    expect(deriveMonogram("   ")).toBe("GO");
    expect(deriveMonogram("!!!")).toBe("GO");
    expect(deriveMonogram("Café Aroma")).toBe("CA");
  });
});

describe("defaultIconConfig", () => {
  it("derives a violet gradient partner from the brand colour", () => {
    expect(deriveSecondary("#EC4899")).toMatch(/^#[0-9A-F]{6}$/);
    expect(deriveSecondary("#EC4899")).not.toBe("#EC4899");
  });

  it("never contains a lock or placeholder", () => {
    const config = icon();
    expect(config.monogram).toBe("KG");
    expect(config.logoUrl).toBeNull();
    expect(["gradient", "solid", "outline"]).toContain(config.style);
  });
});

describe("renderAppIconPng", () => {
  it("produces valid PNGs at every requested size and layer", () => {
    for (const layer of ["composite", "background", "foreground", "monochrome"] as const) {
      const png = renderAppIconPng(icon(), { size: 96, layer });
      const decoded = decodePng(png);
      expect(decoded.width, layer).toBe(96);
      expect(decoded.height, layer).toBe(96);
    }
  });

  it("is deterministic — the same config renders the same bytes", () => {
    const a = renderAppIconPng(icon(), { size: 64, layer: "composite" });
    const b = renderAppIconPng(icon(), { size: 64, layer: "composite" });
    expect(a.equals(b)).toBe(true);
  });

  it("changes with the regeneration seed", () => {
    const a = renderAppIconPng(icon({ seed: 1 }), { size: 64 });
    const b = renderAppIconPng(icon({ seed: 2 }), { size: 64 });
    expect(a.equals(b)).toBe(false);
  });

  it("renders different monograms differently (two stores, two icons)", () => {
    const a = renderAppIconPng(icon({ monogram: "KG" }), { size: 64 });
    const b = renderAppIconPng(icon({ monogram: "UR" }), { size: 64 });
    expect(a.equals(b)).toBe(false);
  });

  it("keeps the mark inside the adaptive safe zone — foreground corners are transparent", () => {
    const decoded = decodePng(renderAppIconPng(icon(), { size: 128, layer: "foreground" }));
    const corner = decoded.rgba[3]; // top-left alpha
    expect(corner).toBe(0);
    // …but the central region carries the mark.
    let centerAlpha = 0;
    for (let y = 48; y < 80; y += 1) {
      for (let x = 48; x < 80; x += 1) {
        centerAlpha = Math.max(centerAlpha, decoded.rgba[(y * 128 + x) * 4 + 3]);
      }
    }
    expect(centerAlpha).toBeGreaterThan(0);
  });

  it("masks previews: circle punches out the corners, square keeps its edges", () => {
    const circle = decodePng(renderAppIconPng(icon(), { size: 64, mask: "circle" }));
    expect(circle.rgba[3]).toBe(0);
    const square = decodePng(renderAppIconPng(icon(), { size: 64, mask: "square" }));
    // Mid-edge survives the small corner radius…
    expect(square.rgba[(32 * 64 + 1) * 4 + 3]).toBeGreaterThan(0);
    // …while the exact corner is rounded off.
    expect(square.rgba[3]).toBe(0);
  });

  it("composites an uploaded logo into the mark area", () => {
    // A solid red square as the "uploaded logo".
    const red = new Uint8Array(16 * 16 * 4);
    for (let i = 0; i < 256; i += 1) {
      red[i * 4] = 255;
      red[i * 4 + 3] = 255;
    }
    const logo = { width: 16, height: 16, rgba: red };
    const decoded = decodePng(renderAppIconPng(icon(), { size: 64, layer: "foreground", logo }));

    let sawRed = false;
    for (let i = 0; i < decoded.rgba.length; i += 4) {
      if (decoded.rgba[i] > 200 && decoded.rgba[i + 1] < 60 && decoded.rgba[i + 3] > 200) sawRed = true;
    }
    expect(sawRed).toBe(true);
  });

  it("renders the Play feature graphic at 1024×500", () => {
    const decoded = decodePng(renderFeatureGraphicPng(icon()));
    expect(decoded.width).toBe(1024);
    expect(decoded.height).toBe(500);
  });
});

describe("decodePng", () => {
  it("round-trips greyscale-authored buffers through encode/decode", () => {
    const rgba = new Uint8Array(8 * 8 * 4);
    for (let i = 0; i < rgba.length; i += 4) {
      rgba[i] = i % 256;
      rgba[i + 3] = 255;
    }
    const decoded = decodePng(encodePng(8, 8, rgba));
    expect(Buffer.from(decoded.rgba).equals(Buffer.from(rgba))).toBe(true);
  });
});
