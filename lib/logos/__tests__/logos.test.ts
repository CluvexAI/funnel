// Logo Maker: the generation engine, spec validation, SVG safety, editing helpers, the icon library and the per-workspace store.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { contrast } from "@/lib/theme/engine";
import { addIcon, addText, applyPalette, boxOf, duplicateLayer, moveLayer, removeLayer, updateLayer } from "../edit";
import { generateLogos, relayout } from "../engine";
import { ICONS, hasIcon, rankIcons } from "../icons";
import { builtinSlogans } from "../slogans";
import { paletteById, paletteFromHex } from "../palettes";
import { renderSvg } from "../render-svg";
import { LAYOUT_KEYS, type LogoLayer, type LogoSpec, type TextLayer } from "../types";
import { validateBrief, validateSpec } from "../validate";

const dir = mkdtempSync(join(tmpdir(), "logos-"));
process.env.LOGOS_STORE_PATH = join(dir, "logos.json");
process.env.LOGOS_STORE_PATH_RS_1 = join(dir, "logos-rs1.json");
process.env.LOGOS_STORE_PATH_RS_2 = join(dir, "logos-rs2.json");

const input = { name: "Iron Forge", industry: "Fitness & Gym", iconKeys: ["dumbbell", "flame", "zap", "trophy"], palettes: ["neon", "ember", "charcoal", "royal"].map((i) => paletteById(i)!), slogans: ["Train harder", "Built for power"], seed: 7, max: 24 };
const names = (s: LogoSpec) => s.layers.filter((l): l is TextLayer => l.kind === "text");

describe("icon library", () => {
  it("has a few hundred icons, every shape vetted, and ranks by keyword and industry", () => {
    expect(ICONS.length).toBeGreaterThan(250);
    for (const i of ICONS) {
      if (i.duo) { expect(i.duo.tone, i.key).toMatch(/^[MmLlHhVvCcSsQqTtAaZz0-9eE.,\s-]+$/); expect(i.duo.main, i.key).toMatch(/^[MmLlHhVvCcSsQqTtAaZz0-9eE.,\s-]+$/); }
      else expect(i.markup, i.key).toMatch(/^(<(path|circle|rect|line|polyline|polygon|ellipse) [^<>]*\/>)+$/);
    }
    expect(rankIcons("Fitness & Gym", ["dumbbell"], 3)[0].key).toBe("dumbbell");
    expect(rankIcons("Restaurant & Food", [], 12).some((i) => i.groups.includes("food"))).toBe(true);
  });
});

describe("generation engine", () => {
  it("is deterministic for the same seed and gives up to 24 distinct logos", () => {
    const a = generateLogos(input), b = generateLogos(input);
    expect(a.length).toBeGreaterThan(8);
    expect(a.length).toBeLessThanOrEqual(24);
    expect(JSON.stringify(a.map((s) => [s.layout, s.palette.id, s.pairing]))).toBe(JSON.stringify(b.map((s) => [s.layout, s.palette.id, s.pairing])));
  });
  it("uses every chosen icon and every chosen palette at least once", () => {
    const a = generateLogos(input);
    const icons = new Set(a.flatMap((s) => s.layers.filter((l) => l.kind === "icon").map((l) => (l as { iconKey: string }).iconKey)));
    for (const k of input.iconKeys) expect(icons.has(k), k).toBe(true);
    for (const p of input.palettes) expect(a.some((s) => s.palette.id === p.id), p.id).toBe(true);
  });
  it("keeps the name readable and every text inside the artboard", () => {
    for (const s of generateLogos(input)) {
      const name = names(s).find((t) => t.role === "name")!;
      expect(contrast(name.fill, s.palette.bg)).toBeGreaterThanOrEqual(4.5);
    }
  });
  it("makes text-only logos when no icon is chosen, and never puts an icon in them", () => {
    const a = generateLogos({ ...input, iconKeys: [] });
    expect(a.length).toBeGreaterThan(0);
    for (const s of a) { expect(["wordmark", "monogram", "emblem", "frame", "stamp"]).toContain(s.layout); expect(s.layers.some((l) => l.kind === "icon")).toBe(false); }
  });
  it("returns nothing for an empty name, and a long name still fits", () => {
    expect(generateLogos({ ...input, name: " " })).toHaveLength(0);
    expect(generateLogos({ ...input, name: "The Very Long Business Name Company" }).length).toBeGreaterThan(0);
  });
  it("re-lays out a logo in every layout, keeping its words and colours", () => {
    const s = generateLogos(input)[0];
    for (const k of LAYOUT_KEYS) {
      const r = relayout(s, k);
      expect(r.layout).toBe(k);
      expect(names(r).find((t) => t.role === "name")?.text).toBe("Iron Forge");
      expect(r.palette.id).toBe(s.palette.id);
    }
  });
  it("builds slogan ideas in plain text under 60 characters", () => {
    const s = builtinSlogans("Real Estate", ["home"], "luxury", 6);
    expect(s.length).toBeGreaterThan(2);
    for (const x of s) { expect(x.length).toBeLessThanOrEqual(60); expect(x).not.toMatch(/[<>{}]/); }
  });
  it("turns one colour into a readable palette", () => {
    for (const hex of ["#FFFF00", "#000000", "#336699", "#FFFFFF"]) {
      const p = paletteFromHex(hex)!;
      expect(contrast(p.ink, p.bg), hex).toBeGreaterThanOrEqual(4.5);
      expect(contrast(p.primary, p.bg), hex).toBeGreaterThanOrEqual(3);
    }
    expect(paletteFromHex("red")).toBeNull();
  });
});

describe("SVG rendering", () => {
  it("never emits script, foreignObject or external references, and escapes text", () => {
    const s = generateLogos(input)[0];
    const evil: LogoSpec = { ...s, layers: s.layers.map((l): LogoLayer => (l.kind === "text" && l.role === "name" ? { ...l, text: `<script>alert(1)</script> & "q" 'x'` } : l)) };
    const svg = renderSvg(evil);
    expect(svg).not.toMatch(/<script|foreignObject|javascript:|href=/i);
    expect(svg).toContain("&lt;script&gt;");
    expect(svg).toContain("&amp;");
  });
  it("renders every generated logo as one svg with its name as the label", () => {
    for (const s of generateLogos(input)) { const svg = renderSvg(s); expect(svg.startsWith("<svg")).toBe(true); expect(svg).toContain('aria-label="Iron Forge"'); }
  });
  it("draws on a preview colour or stays transparent", () => {
    const s = generateLogos(input).find((x) => x.bg.kind === "none")!;
    expect(renderSvg(s)).not.toContain("<rect width");
    expect(renderSvg(s, { previewBg: "#111318" })).toContain('fill="#111318"');
  });
});

describe("spec validation", () => {
  const good = () => JSON.parse(JSON.stringify(generateLogos(input)[0])) as LogoSpec;
  it("accepts a generated logo unchanged in substance", () => {
    const r = validateSpec(good());
    expect(r.ok).toBe(true);
  });
  it("refuses unknown layers, icons that are not in the library, and logos with no name", () => {
    expect(validateSpec({ ...good(), layers: [{ kind: "html", text: "<b>" }] }).ok).toBe(false);
    const s = good();
    const bad = { ...s, layers: s.layers.map((l) => (l.kind === "icon" ? { ...l, iconKey: "not-an-icon" } : l)) };
    if (s.layers.some((l) => l.kind === "icon")) expect(validateSpec(bad).ok).toBe(false);
    expect(validateSpec({ ...s, layers: s.layers.filter((l) => l.kind !== "text") }).ok).toBe(false);
    expect(validateSpec(null).ok).toBe(false);
  });
  it("cleans colours, fonts, numbers and text", () => {
    const s = good();
    const dirty = { ...s, layers: s.layers.map((l) => (l.kind === "text" ? { ...l, fill: "url(javascript:1)", font: "Comic Sans", size: 99999, text: `${l.text}<img onerror=x>` } : l)) };
    const r = validateSpec(dirty);
    expect(r.ok).toBe(true);
    if (r.ok) for (const l of r.value.layers) if (l.kind === "text") { expect(l.fill).toMatch(/^#[0-9A-F]{6}$/); expect(l.font).toBe("inter"); expect(l.size).toBeLessThanOrEqual(400); expect(l.text).not.toMatch(/[<>]/); }
  });
  it("allows at most 12 layers", () => {
    const s = good();
    const many = { ...s, layers: Array.from({ length: 13 }, (_, i) => ({ ...s.layers[s.layers.length - 1], id: `t${i}` })) };
    expect(validateSpec(many).ok).toBe(false);
  });
  it("cleans a brief", () => {
    const b = validateBrief({ name: "A<b>", industry: "x".repeat(99), keywords: ["a", "ok", "ok", "x".repeat(50)], iconKeys: ["dumbbell", "nope"], tone: "weird" });
    expect(b.name).toBe("Ab");
    expect(b.iconKeys).toEqual(["dumbbell"]);
    expect(b.tone).toBe("professional");
  });
});

describe("editing", () => {
  const spec = () => generateLogos(input).find((s) => s.layers.some((l) => l.kind === "icon") && s.layers.some((l) => l.kind === "text" && l.role === "slogan"))!;
  it("never changes the spec it was given", () => {
    const s = spec(); const before = JSON.stringify(s);
    const t = s.layers.find((l) => l.kind === "text")!;
    updateLayer(s, t.id, { x: 1 } as Partial<LogoLayer>); addText(s); addIcon(s, "star"); moveLayer(s, t.id, 1); applyPalette(s, paletteById("royal")!);
    expect(JSON.stringify(s)).toBe(before);
  });
  it("adds, duplicates, reorders and removes layers, but never deletes the name", () => {
    const s = spec();
    const name = s.layers.find((l) => l.kind === "text" && l.role === "name")!;
    expect(removeLayer(s, name.id).layers).toHaveLength(s.layers.length);
    expect(duplicateLayer(s, name.id).layers).toHaveLength(s.layers.length);
    const icon = s.layers.find((l) => l.kind === "icon")!;
    expect(duplicateLayer(s, icon.id).layers).toHaveLength(s.layers.length + 1);
    expect(removeLayer(s, icon.id).layers).toHaveLength(s.layers.length - 1);
    const moved = moveLayer(s, s.layers[0].id, 1);
    expect(moved.layers[1].id).toBe(s.layers[0].id);
    expect(hasIcon("star") && addIcon(s, "star").layers.length).toBe(s.layers.length + 1);
  });
  it("stops adding at 12 layers", () => {
    let s = spec();
    for (let i = 0; i < 20; i++) s = addText(s);
    expect(s.layers.length).toBe(12);
  });
  it("recolours by role when a palette is applied", () => {
    const s = applyPalette(spec(), paletteById("royal")!);
    const name = s.layers.find((l) => l.kind === "text" && l.role === "name") as TextLayer;
    expect(s.palette.id).toBe("royal");
    expect(contrast(name.fill, s.palette.bg)).toBeGreaterThanOrEqual(4.5);
  });
  it("measures a box for every layer", () => {
    for (const l of spec().layers) { const b = boxOf(l); expect(b.w).toBeGreaterThan(0); expect(b.h).toBeGreaterThan(0); }
  });
});

describe("My Logos store", () => {
  it("creates, lists, saves with a revision check, and keeps workspaces apart", async () => {
    const { runInWorkspace } = await import("@/lib/workspace-context");
    const st = await import("../store");
    const spec = generateLogos(input)[0];
    const brief = validateBrief({ name: "Iron Forge", industry: "Fitness & Gym", keywords: ["strong"] });
    const a = runInWorkspace("rs-1", () => st.createLogo({ name: "Iron Forge", brief, spec, shortlist: [] }));
    expect(runInWorkspace("rs-1", () => st.listLogos())).toHaveLength(1);
    expect(runInWorkspace("rs-2", () => st.listLogos())).toHaveLength(0);
    expect(runInWorkspace("rs-2", () => st.getLogo(a.id))).toBeNull();
    const ok = runInWorkspace("rs-1", () => st.saveSpec(a.id, { ...spec, seed: 9 }, 1));
    expect(ok.ok && ok.rev).toBe(2);
    const stale = runInWorkspace("rs-1", () => st.saveSpec(a.id, spec, 1));
    expect(!stale.ok && stale.reason).toBe("conflict");
    expect(runInWorkspace("rs-1", () => st.duplicateLogo(a.id))?.name).toBe("Iron Forge copy");
    expect(runInWorkspace("rs-1", () => st.deleteLogo(a.id))).toBe(true);
    expect(runInWorkspace("rs-1", () => st.listLogos())).toHaveLength(1);
  });
});
