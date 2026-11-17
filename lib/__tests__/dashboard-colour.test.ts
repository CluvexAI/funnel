// Dashboard colour (Settings → Branding): the presets, "My brand colour", and how the console applies them.
import { describe, expect, it } from "vitest";
import { DASHBOARD_COLOURS, accentVars, applyDashboardColour, isDashboardColour, safeHex } from "../dashboard-colour";

/** A stand-in for document.documentElement that records what is set. */
const fakeRoot = () => {
  const attrs: Record<string, string> = {};
  const styles: Record<string, string> = {};
  const root = { setAttribute: (k: string, v: string) => { attrs[k] = v; }, style: { setProperty: (k: string, v: string) => { styles[k] = v; }, removeProperty: (k: string) => { delete styles[k]; } } };
  return { root: root as unknown as HTMLElement, attrs, styles };
};

describe("the choices", () => {
  it("offers eight colours, and only valid hex colours or known names are accepted", () => {
    expect(DASHBOARD_COLOURS).toHaveLength(8);
    expect(safeHex("#ec4899")).toBe("#EC4899");
    for (const bad of ["red", "#fff", "#12345", "javascript:1", undefined, 7]) expect(safeHex(bad), String(bad)).toBe("");
    expect(isDashboardColour("brand") && isDashboardColour("teal")).toBe(true);
    expect(isDashboardColour("neon") || isDashboardColour(7)).toBe(false);
  });
  it("derives the accent's lighter, darker and glow shades from one colour", () => {
    const v = accentVars("#336699");
    expect(v["--accent"]).toBe("#336699");
    expect(v["--accent-glow"]).toBe("rgba(51,102,153,0.35)");
    expect(v["--accent-light"]).not.toBe(v["--accent-dark"]);
  });
});

describe("applying a choice to the page", () => {
  it("a preset picks its palette and clears any custom colour", () => {
    const { root, attrs, styles } = fakeRoot();
    styles["--accent"] = "#000000";
    applyDashboardColour(root, "dark", "");
    expect(attrs["data-accent"]).toBe("slate");
    expect(styles["--accent"]).toBeUndefined();
  });
  it("My brand colour is the original pink by default, a matching preset when it is one, else its own variables", () => {
    let t = fakeRoot();
    applyDashboardColour(t.root, "brand", "#EC4899");
    expect([t.attrs["data-accent"], Object.keys(t.styles).length]).toEqual(["pink", 0]);
    t = fakeRoot();
    applyDashboardColour(t.root, "brand", "#8b5cf6");
    expect([t.attrs["data-accent"], Object.keys(t.styles).length]).toEqual(["purple", 0]);
    t = fakeRoot();
    applyDashboardColour(t.root, "brand", "#336699");
    expect(t.styles["--accent"]).toBe("#336699");
  });
  it("junk falls back to the default look", () => {
    const t = fakeRoot();
    applyDashboardColour(t.root, "brand", "junk");
    expect([t.attrs["data-accent"], Object.keys(t.styles).length]).toEqual(["pink", 0]);
  });
});
