// A descriptive name for a logo, in the form "[Colour] [Style] [Industry] Logo" (for example "Navy Elegant Restaurant Logo"). Used as the
// alt text and the search words for a candidate.

import { pairingByKey, STYLE_LABEL } from "./fonts";
import { industryByName } from "./industries";
import { LAYOUT_LABEL, type LogoSpec } from "./types";

/** A plain colour word for a #RRGGBB value. */
export function colourName(hex: string): string {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (!m) return "Brand";
  const [r, g, b] = [m[1], m[2], m[3]].map((x) => parseInt(x, 16) / 255);
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
  if (d < 0.08) return l > 0.9 ? "White" : l < 0.18 ? "Black" : "Grey";
  let h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h = (h * 60 + 360) % 360;
  const s = d / (1 - Math.abs(2 * l - 1));
  if (l < 0.28 && h >= 190 && h < 270) return "Navy";
  if (h < 15 || h >= 345) return l > 0.7 ? "Pink" : "Red";
  if (h < 40) return l < 0.38 || s < 0.4 ? "Brown" : "Orange";
  if (h < 70) return "Yellow";
  if (h < 160) return "Green";
  if (h < 200) return "Teal";
  if (h < 255) return "Blue";
  if (h < 300) return "Purple";
  return "Pink";
}

export function describeLogo(spec: LogoSpec, industry: string): string {
  const style = STYLE_LABEL[pairingByKey(spec.pairing)?.style ?? "minimal"];
  const ind = industryByName(industry).name.split(/ & |, /)[0];
  return `${colourName(spec.palette.primary)} ${style} ${LAYOUT_LABEL[spec.layout]} ${ind === "Other" ? "" : ind + " "}Logo`.replace(/\s+/g, " ");
}
