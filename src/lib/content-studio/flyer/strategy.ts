// Picks the templates and colours for a run, so three to five variations are real choices and not copies. Pure and seeded.

import { PALETTES, resolvePalette } from "@/lib/thumbnails/presets";
import { TEMPLATES, type Template } from "./templates";
import type { FlyerCampaign, FlyerDesign, FlyerPalette, FlyerProfile, FlyerScheme } from "./types";

const clean = (c: string, fb: string) => (/^#[0-9a-fA-F]{6}$/.test(c) ? c : fb);

export function paletteFor(scheme: FlyerScheme, profile: Pick<FlyerProfile, "primary" | "secondary">): FlyerPalette {
  const p = scheme === "brand" ? resolvePalette("brand", { primary: clean(profile.primary, ""), secondary: clean(profile.secondary, "") }) : resolvePalette(scheme, { primary: "", secondary: "" });
  return { bg1: p.bg1, bg2: p.bg2, text: p.text, accent: p.accent, accentText: p.accentText, muted: p.text };
}
export { PALETTES };

export interface Pick3 { template: Template; scheme: FlyerScheme }

/** `count` (template, colour scheme) pairs: the best templates for the campaign first, never the same pair twice, never all one colour. */
export function planVariants(campaign: Pick<FlyerCampaign, "type">, design: Pick<FlyerDesign, "scheme" | "mode">, hasBrand: boolean, count: number, seed = 1): Pick3[] {
  const fits = TEMPLATES.filter((t) => t.kinds.includes(campaign.type));
  const rest = TEMPLATES.filter((t) => !fits.includes(t));
  // Rotate by the seed so "make more" does not give the same set; the fitting templates always come first.
  const rot = <T,>(xs: readonly T[]) => (xs.length ? [...xs.slice(seed % xs.length), ...xs.slice(0, seed % xs.length)] : []);
  const order = [...rot(fits), ...rot(rest)];
  const schemes: FlyerScheme[] = [design.scheme, ...(hasBrand && design.scheme !== "brand" ? ["brand" as const] : []), "contrast", "warm", "cool", "dark", "light"];
  const out: Pick3[] = [];
  for (let i = 0; i < count; i++) {
    const template = order[i % order.length];
    const preferred = template.schemes.filter((s) => (s === "brand" ? hasBrand : true)) as FlyerScheme[];
    // The first variation always honours the owner's chosen scheme; the others use the template's own look.
    const scheme = i === 0 ? design.scheme : (preferred.find((s) => !out.some((o) => o.scheme === s)) ?? schemes[(i + seed) % schemes.length]);
    out.push({ template, scheme });
  }
  return out;
}
