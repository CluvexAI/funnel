// The variants a brand kit needs besides the main logo: all black, all white, reversed on the brand colour, and a square mark for favicons and
// app icons. Each is a new LogoSpec made from the main one, so they go through the same renderer and exporters.

import { initialsOf } from "./layouts";
import { pairingByKey, PAIRINGS } from "./fonts";
import { textOn } from "./palettes";
import type { IconLayer, LogoLayer, LogoSpec, ShapeLayer, TextLayer } from "./types";

const recolour = (spec: LogoSpec, f: (l: LogoLayer) => string): LogoSpec => ({
  ...spec,
  layers: spec.layers.map((l): LogoLayer => (l.kind === "shape" ? { ...l, fill: l.fill === "none" ? "none" : f(l), stroke: l.stroke === "none" ? "none" : f(l) } : l.kind === "icon" && l.tone ? { ...l, fill: f(l), tone: f(l) } : { ...l, fill: f(l) })),
});

/** All one colour on a transparent background (black for light surfaces, white for dark ones). */
export function monoSpec(spec: LogoSpec, colour: "black" | "white"): LogoSpec {
  const c = colour === "black" ? "#000000" : "#FFFFFF";
  const out = recolour(spec, () => c);
  // Text or an icon sitting on a filled shape would vanish in one colour, so the shape becomes an outline instead.
  const solid = spec.layers.filter((l): l is ShapeLayer => l.kind === "shape" && l.fill !== "none" && Math.min(l.w, l.h) > 40);
  const onShape = (l: LogoLayer) => solid.some((s) => Math.abs(s.x - l.x) < 30 && Math.abs(s.y - l.y) < 40);
  return {
    ...out,
    bg: { kind: "none", a: "#FFFFFF", b: "#FFFFFF" },
    layers: out.layers.map((l): LogoLayer => (l.kind === "shape" && solid.includes(spec.layers.find((x) => x.id === l.id) as ShapeLayer) && spec.layers.some((x) => x.kind !== "shape" && onShape(x) && x.id !== l.id) ? { ...l, fill: "none", stroke: c, strokeW: 14 } : l)),
  };
}

/** The logo reversed: light artwork on the brand colour. */
export function reversedSpec(spec: LogoSpec): LogoSpec {
  const bg = spec.palette.primary;
  const on = textOn(bg);
  const solid = spec.layers.filter((l): l is ShapeLayer => l.kind === "shape" && l.fill !== "none" && Math.min(l.w, l.h) > 40);
  const sits = (l: LogoLayer) => solid.some((s) => Math.abs(s.x - l.x) < 30 && Math.abs(s.y - l.y) < 40);
  return {
    ...spec,
    bg: { kind: "solid", a: bg, b: bg },
    palette: { ...spec.palette, bg, ink: on },
    layers: spec.layers.map((l): LogoLayer => {
      if (l.kind === "shape") return l.fill === "none" ? { ...l, stroke: on } : { ...l, fill: on, stroke: "none" };
      const c = l.kind === "icon" || l.role === "initials" ? (sits(l) ? bg : on) : on;
      return (l.kind === "icon" && l.tone ? { ...l, fill: c, tone: c } : { ...l, fill: c }) as LogoLayer;
    }),
  };
}

/** A square mark for favicons and app icons: the icon (or the initials) on a rounded square in the brand colour. */
export function faviconSpec(spec: LogoSpec): LogoSpec {
  const p = spec.palette;
  const icon = spec.layers.find((l): l is IconLayer => l.kind === "icon");
  const name = spec.layers.find((l): l is TextLayer => l.kind === "text" && l.role === "name");
  const pr = pairingByKey(spec.pairing) ?? PAIRINGS[0];
  const layers: LogoLayer[] = [{ id: "fv-bg", kind: "shape", shape: "rounded", fill: p.primary, stroke: "none", strokeW: 0, x: 500, y: 500, w: 920, h: 920, radius: 210 }];
  if (icon) layers.push({ id: "fv-ic", kind: "icon", iconKey: icon.iconKey, fill: textOn(p.primary), ...(icon.tone ? { tone: textOn(p.primary) } : {}), x: 500, y: 500, size: 560, strokeW: Math.max(2, icon.strokeW), rotate: icon.rotate, flip: icon.flip });
  else layers.push({ id: "fv-tx", kind: "text", role: "initials", text: initialsOf(name?.text ?? "?"), font: pr.name, weight: 800, size: 420, tracking: 0, fill: textOn(p.primary), x: 500, y: 500 + 420 * 0.34, anchor: "middle", textCase: "upper" });
  return { v: 1, canvas: { w: 1000, h: 1000 }, bg: { kind: "none", a: "#FFFFFF", b: "#FFFFFF" }, layers, palette: p, seed: spec.seed, layout: "monogram", pairing: spec.pairing };
}
