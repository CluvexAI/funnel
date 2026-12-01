// The dashboard colours a reseller can give a client: the 12 launch schemes plus the variations taken from the Lead Magnet templates.
import { describe, expect, it } from "vitest";
import { buildTheme, contrast, safeHex } from "../engine";
import { CLIENT_SCHEMES, clientSchemeById } from "../client-picker";
import { TEMPLATE_SCHEMES } from "../client-schemes";
import { SCHEMES } from "../schemes";

describe("template colour variations for a client's dashboard", () => {
  it("adds a real range of colours, dark and light, beside the 12 launch schemes", () => {
    expect(SCHEMES).toHaveLength(12);
    expect(TEMPLATE_SCHEMES.filter((s) => s.mode === "dark").length).toBeGreaterThanOrEqual(25);
    expect(TEMPLATE_SCHEMES.filter((s) => s.mode === "light").length).toBeGreaterThanOrEqual(10);
    expect(CLIENT_SCHEMES).toHaveLength(SCHEMES.length + TEMPLATE_SCHEMES.length);
  });

  it("has unique ids and names, and well-formed colours", () => {
    expect(new Set(CLIENT_SCHEMES.map((s) => s.id)).size).toBe(CLIENT_SCHEMES.length);
    expect(new Set(TEMPLATE_SCHEMES.map((s) => s.name)).size).toBe(TEMPLATE_SCHEMES.length);
    for (const s of TEMPLATE_SCHEMES) for (const c of [s.base, s.panel, s.elevated, s.border, s.text, s.text2]) expect(safeHex(c), `${s.id} ${c}`).toBe(c);
  });

  it("keeps the text readable on every page and panel (WCAG 4.5:1), as the launch schemes do", () => {
    for (const s of TEMPLATE_SCHEMES) {
      expect(contrast(s.text, s.base), `${s.id} text on page`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(s.text, s.panel), `${s.id} text on panel`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(s.text2, s.panel), `${s.id} secondary on panel`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("builds a passing theme with every accent colour a client can have", () => {
    for (const s of TEMPLATE_SCHEMES) {
      for (const accent of ["#EC4899", "#3B82F6", "#10B981", "#EAB308", "#8B5CF6", "#06B6D4", "#F97316"]) {
        const b = buildTheme(s, accent);
        expect(b.report.filter((r) => !r.pass).map((r) => `${s.id}/${accent}: ${r.name} ${r.ratio.toFixed(2)}`), `${s.id} ${accent}`).toEqual([]);
      }
    }
  });

  it("looks each scheme up by id, and refuses a made-up one", () => {
    expect(clientSchemeById("tpl-maroon")?.name).toBe("Maroon");
    expect(clientSchemeById("navy-grid")?.name).toBe("Navy Grid"); // the launch schemes still work
    expect(clientSchemeById("nope")).toBeUndefined();
    expect(clientSchemeById("#FF0000")).toBeUndefined();
  });

  it("does not change the admin's Branding list", () => {
    for (const s of TEMPLATE_SCHEMES) expect(SCHEMES.some((x) => x.id === s.id)).toBe(false);
  });
});
