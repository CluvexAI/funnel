// Customer shop — derives the shared "accent" CSS variables from the store's own theme colour, so every primary
// button inside the shop (Checkout, Place order, Send enquiry …) matches the store theme instead of the app's pink.
// Pure + client-safe.

const HEX = /^#([0-9a-f]{6})$/i;

export function parseHex(color: string | undefined | null): [number, number, number] | null {
  const m = HEX.exec((color ?? "").trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

const toHex = (rgb: number[]) => "#" + rgb.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0")).join("");

/** Mixes a colour toward white (t > 0) or black (t < 0). t in [-1, 1]. */
export function shade(rgb: [number, number, number], t: number): [number, number, number] {
  const target = t >= 0 ? 255 : 0;
  const k = Math.abs(t);
  return [rgb[0] + (target - rgb[0]) * k, rgb[1] + (target - rgb[1]) * k, rgb[2] + (target - rgb[2]) * k];
}

/** WCAG relative luminance, 0 (black) … 1 (white). */
export function luminance([r, g, b]: [number, number, number]): number {
  const f = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}

/**
 * White or near-black text for a button on this background. White is preferred (it matches the shop's badges and
 * chips) unless the colour is light enough that white would be hard to read (contrast below ~2.6:1, e.g. yellow).
 */
export function readableOn(rgb: [number, number, number]): "#ffffff" | "#111827" {
  const whiteContrast = 1.05 / (luminance(rgb) + 0.05);
  return whiteContrast >= 2.6 ? "#ffffff" : "#111827";
}

/**
 * CSS variables that re-skin `.btn-primary` (and anything else using the accent) for one store.
 * Returns {} for an invalid colour, so the app default applies.
 */
export function shopAccentVars(primary: string | undefined | null): Record<string, string> {
  const rgb = parseHex(primary);
  if (!rgb) return {};
  const glow = `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, 0.4)`;
  return {
    "--accent": toHex(rgb),
    "--accent-light": toHex(shade(rgb, 0.22)),
    "--accent-dark": toHex(shade(rgb, -0.28)),
    "--accent-glow": glow,
    // :root resolves --shadow-button once, so it has to be restated here to pick up the new glow.
    "--shadow-button": `0 4px 20px ${glow}`,
    // Card outlines and the focus ring on inputs follow the theme too.
    "--border-accent": `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, 0.25)`,
    "--border-focus": `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, 0.6)`,
    "--accent-text": readableOn(rgb),
  };
}
