// The one place a LogoSpec becomes an SVG: the editor, the thumbnails, the gallery and every export call renderSvg, so there is a single
// source of truth. It only ever emits shapes it builds itself from validated numbers and colours; user text is escaped; icon markup comes
// from the vetted library. No <script>, no <foreignObject>, no external references.

import { iconByKey } from "./icons";
import { fontByKey } from "./fonts";
import type { LogoLayer, LogoSpec, ShapeLayer, TextLayer } from "./types";

const esc = (s: string): string => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
const num = (v: number): string => (Number.isFinite(v) ? String(Math.round(v * 100) / 100) : "0");
const hex = (c: string): string => (/^#[0-9a-fA-F]{6}$/.test(c) ? c : "#000000");
const paint = (c: string): string => (c === "none" ? "none" : hex(c));

function shapeMarkup(l: ShapeLayer): string {
  const fill = paint(l.fill), stroke = l.stroke === "none" || l.strokeW <= 0 ? "" : ` stroke="${hex(l.stroke)}" stroke-width="${num(l.strokeW)}"`;
  switch (l.shape) {
    case "circle": return `<ellipse cx="${num(l.x)}" cy="${num(l.y)}" rx="${num(l.w / 2)}" ry="${num(l.h / 2)}" fill="${fill}"${stroke}/>`;
    case "ring": return `<ellipse cx="${num(l.x)}" cy="${num(l.y)}" rx="${num(l.w / 2)}" ry="${num(l.h / 2)}" fill="none" stroke="${hex(l.stroke === "none" ? l.fill : l.stroke)}" stroke-width="${num(l.strokeW || 14)}"/>`;
    case "rounded": return `<rect x="${num(l.x - l.w / 2)}" y="${num(l.y - l.h / 2)}" width="${num(l.w)}" height="${num(l.h)}" rx="${num(l.radius)}" fill="${fill}"${stroke}/>`;
    case "shield": {
      const p = (a: number, b: number) => `${num(l.x + a * l.w)} ${num(l.y + b * l.h)}`;
      return `<path d="M ${p(0, -0.5)} L ${p(0.45, -0.36)} L ${p(0.45, 0.05)} C ${p(0.45, 0.3)} ${p(0.25, 0.45)} ${p(0, 0.5)} C ${p(-0.25, 0.45)} ${p(-0.45, 0.3)} ${p(-0.45, 0.05)} L ${p(-0.45, -0.36)} Z" fill="${fill}"${stroke}/>`;
    }
    default: {
      const pts = [[-0.5, 0], [-0.25, -0.5], [0.25, -0.5], [0.5, 0], [0.25, 0.5], [-0.25, 0.5]].map(([a, b]) => `${num(l.x + a * l.w)},${num(l.y + b * l.h)}`).join(" ");
      return `<polygon points="${pts}" fill="${fill}"${stroke}/>`;
    }
  }
}

function textMarkup(l: TextLayer): string {
  const f = fontByKey(l.font);
  const family = esc(f ? f.stack : "sans-serif");
  const text = l.textCase === "upper" ? l.text.toUpperCase() : l.text;
  if (l.arc) {
    const r = l.arc.r, id = `arc-${esc(l.id).replace(/[^A-Za-z0-9_-]/g, "")}`;
    const d = l.arc.side === "top" ? `M ${num(l.x - r)} ${num(l.y)} A ${num(r)} ${num(r)} 0 0 1 ${num(l.x + r)} ${num(l.y)}` : `M ${num(l.x - r)} ${num(l.y)} A ${num(r)} ${num(r)} 0 0 0 ${num(l.x + r)} ${num(l.y)}`;
    return `<path id="${id}" d="${d}" fill="none"/><text font-family="${family}" font-weight="${Math.round(l.weight)}" font-size="${num(l.size)}" letter-spacing="${num(l.tracking)}" fill="${hex(l.fill)}" text-anchor="middle"><textPath href="#${id}" startOffset="50%">${esc(text)}</textPath></text>`;
  }
  return `<text x="${num(l.x)}" y="${num(l.y)}" text-anchor="${l.anchor}" font-family="${family}" font-weight="${Math.round(l.weight)}" font-size="${num(l.size)}" letter-spacing="${num(l.tracking)}" fill="${hex(l.fill)}">${esc(text)}</text>`;
}

function iconMarkup(l: Extract<LogoLayer, { kind: "icon" }>): string {
  const icon = iconByKey(l.iconKey);
  if (!icon) return "";
  if (icon.duo) {
    // Two filled shapes on a 256 grid: the soft body in the tone colour (a pale shade when it is the same colour as the outline), then the crisp outline.
    const k = l.size / 256;
    const tone = l.tone ?? l.fill;
    const soft = tone.toUpperCase() === l.fill.toUpperCase();
    const flipRot = `${l.flip ? `translate(256 0) scale(-1 1)` : ""} ${l.rotate ? `rotate(${num(l.rotate)} 128 128)` : ""}`.trim();
    return `<g transform="translate(${num(l.x - l.size / 2)} ${num(l.y - l.size / 2)}) scale(${num(k)})"><g${flipRot ? ` transform="${flipRot}"` : ""}><path d="${icon.duo.tone}" fill="${hex(tone)}"${soft ? ` opacity="0.22"` : ` opacity="0.92"`}/><path d="${icon.duo.main}" fill="${hex(l.fill)}"/></g></g>`;
  }
  const s = l.size / 24;
  const inner = `${l.flip ? `translate(24 0) scale(-1 1)` : ""} ${l.rotate ? `rotate(${num(l.rotate)} 12 12)` : ""}`.trim();
  return `<g transform="translate(${num(l.x - l.size / 2)} ${num(l.y - l.size / 2)}) scale(${num(s)})" fill="none" stroke="${hex(l.fill)}" stroke-width="${num(l.strokeW)}" stroke-linecap="round" stroke-linejoin="round"><g${inner ? ` transform="${inner}"` : ""}>${icon.markup}</g></g>`;
}

export interface RenderOpts {
  /** Draw the spec's own background (default). false = transparent, whatever the spec says. */
  background?: boolean;
  /** Draw this solid colour behind the logo instead (previews on light or dark). */
  previewBg?: string;
  title?: string;
  /** Fill the width of its container (thumbnails, the editor) instead of a fixed size. */
  responsive?: boolean;
  /** Draws a text layer as shapes (see outline.ts). Return null to keep it as live text. */
  outlineText?: (l: TextLayer) => string | null;
}

export function renderSvg(spec: LogoSpec, opts: RenderOpts = {}): string {
  const { w, h } = spec.canvas;
  const parts: string[] = [];
  let defs = "";
  if (opts.previewBg) parts.push(`<rect width="${w}" height="${h}" fill="${hex(opts.previewBg)}"/>`);
  else if (opts.background !== false && spec.bg.kind === "solid") parts.push(`<rect width="${w}" height="${h}" fill="${hex(spec.bg.a)}"/>`);
  else if (opts.background !== false && spec.bg.kind === "gradient") {
    defs = `<defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${hex(spec.bg.a)}"/><stop offset="1" stop-color="${hex(spec.bg.b)}"/></linearGradient></defs>`;
    parts.push(`<rect width="${w}" height="${h}" fill="url(#bg)"/>`);
  }
  for (const l of spec.layers) parts.push(l.kind === "icon" ? iconMarkup(l) : l.kind === "shape" ? shapeMarkup(l) : (opts.outlineText?.(l) ?? textMarkup(l)));
  const name = esc(opts.title ?? spec.layers.find((l): l is TextLayer => l.kind === "text" && l.role === "name")?.text ?? "Logo");
  const size = opts.responsive ? ` style="width:100%;height:auto;display:block"` : ` width="${w}" height="${h}"`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}"${size} role="img" aria-label="${name}"><title>${name}</title>${defs}${parts.join("")}</svg>`;
}
