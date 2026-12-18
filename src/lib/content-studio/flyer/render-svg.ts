// The one place a FlyerSpec becomes a picture. The browser draws this SVG live (preview and editor) and the server renders the same SVG to PNG, JPG or WebP,
// so what you edit is what you download. Text is measured with the bundled font metrics, wrapped and shrunk to fit its box (never clipped silently), and on
// the server turned into shapes so no installed font is needed. Only shapes built here from validated numbers and #rrggbb colours are emitted; user text is
// escaped. No <script>, no <foreignObject>.

import { fontByKey, textWidth } from "@/lib/logos/fonts";
import { FONT_WEIGHT } from "@/lib/thumbnails/presets";
import { ASPECTS, type BackgroundLayer, type FlyerFont, type FlyerSpec, type Layer, type TextLayer } from "./types";
import { rng } from "@/lib/thumbnails/variants";

/** Draws a line of text as shapes (server). Null keeps live text. */
export type Outliner = (text: string, x: number, y: number, size: number, font: FlyerFont, weight: number) => string | null;
export interface RenderOpts {
  /** Maps an image path to a data: URI (server). When given, an image missing from it is left out. Without it, paths are used as they are (browser). */
  images?: Record<string, string>;
  outline?: Outliner;
  idPrefix?: string;
  title?: string;
  responsive?: boolean;
}

const esc = (s: string): string => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
const num = (v: number): string => (Number.isFinite(v) ? String(Math.round(v * 100) / 100) : "0");
const hex = (c: string): string => (/^#[0-9a-fA-F]{6}$/.test(c) ? c : "#000000");

export interface FittedText { size: number; lines: string[]; lineHeight: number; widths: number[]; /** True when even the smallest size does not fit the box. */ clipped: boolean; box: { x: number; y: number; w: number; h: number } }
const LINE = 1.12;
const MIN_SIZE = 14;

/** Wraps `text` into at most `maxLines` lines no wider than `w`. Returns null when a single word is wider than the box. */
function wrap(text: string, w: number, maxLines: number, width: (s: string) => number): string[] | null {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let cur = "";
  for (const word of words) {
    if (width(word) > w) return null;
    const next = cur ? `${cur} ${word}` : word;
    if (width(next) <= w) cur = next;
    else { lines.push(cur); cur = word; }
  }
  if (cur) lines.push(cur);
  return lines.length <= maxLines ? lines : null;
}

/** Where a text layer's words really go: the largest size at which they fit, wrapped, in the layer's box (pixels of the flyer). */
export function fitText(l: TextLayer, font: FlyerFont, W: number, H: number): FittedText {
  const box = { x: l.x * W, y: l.y * H, w: l.w * W, h: l.h * H };
  const text = l.upper ? l.text.toUpperCase() : l.text;
  const weight = l.weight;
  const strokePad = l.stroke * 2;
  const measure = (size: number) => (s: string) => textWidth(s, font, size, weight, 0, false) + strokePad;
  let size = Math.max(MIN_SIZE, Math.floor(l.size));
  for (; size >= MIN_SIZE; size -= 2) {
    const lines = wrap(text, box.w, l.maxLines, measure(size));
    if (lines && lines.length * size * LINE <= box.h + 0.5) return { size, lines, lineHeight: size * LINE, widths: lines.map(measure(size)), clipped: false, box };
  }
  const lines = wrap(text, box.w, 99, measure(MIN_SIZE)) ?? [text];
  return { size: MIN_SIZE, lines, lineHeight: MIN_SIZE * LINE, widths: lines.map(measure(MIN_SIZE)), clipped: true, box };
}

function art(b: BackgroundLayer, spec: FlyerSpec, W: number, H: number, id: (s: string) => string): { defs: string; body: string } {
  const p = spec.palette;
  const defs = `<linearGradient id="${id("bg")}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${hex(p.bg1)}"/><stop offset="1" stop-color="${hex(p.bg2)}"/></linearGradient>`;
  const parts = [`<rect width="${W}" height="${H}" fill="url(#${id("bg")})"/>`];
  const r = rng(b.seed + 11);
  const k = W / 1200;
  if (b.art === "rays") {
    const cx = W * (0.6 + r() * 0.25), cy = H * (0.35 + r() * 0.3), n = 18, rot = r() * 6, R = Math.hypot(W, H) * 1.5;
    for (let i = 0; i < n; i += 2) {
      const a1 = ((i + rot) / n) * Math.PI * 2, a2 = ((i + 1 + rot) / n) * Math.PI * 2;
      parts.push(`<polygon points="${num(cx)},${num(cy)} ${num(cx + Math.cos(a1) * R)},${num(cy + Math.sin(a1) * R)} ${num(cx + Math.cos(a2) * R)},${num(cy + Math.sin(a2) * R)}" fill="${hex(p.accent)}" opacity="0.14"/>`);
    }
  } else if (b.art === "stripes") {
    const step = 140 * k, lean = 320 * k * (H / W);
    for (let i = -4; i < Math.ceil(W / step) + 6; i++) parts.push(`<polygon points="${num(i * step)},${H} ${num(i * step + 64 * k)},${H} ${num(i * step + 64 * k + lean)},0 ${num(i * step + lean)},0" fill="${hex(p.accent)}" opacity="${i % 2 ? 0.07 : 0.11}"/>`);
  } else if (b.art === "grid") {
    const cell = 70 * k;
    for (let x = 0; x <= W; x += cell) parts.push(`<line x1="${num(x)}" y1="0" x2="${num(x)}" y2="${H}" stroke="${hex(p.text)}" stroke-width="${num(2 * k)}" opacity="0.06"/>`);
    for (let y = 0; y <= H; y += cell) parts.push(`<line x1="0" y1="${num(y)}" x2="${W}" y2="${num(y)}" stroke="${hex(p.text)}" stroke-width="${num(2 * k)}" opacity="0.06"/>`);
    parts.push(`<circle cx="${num(W * (0.65 + r() * 0.25))}" cy="${num(H * (0.15 + r() * 0.4))}" r="${num((200 + r() * 140) * k)}" fill="${hex(p.accent)}" opacity="0.18"/>`);
  } else if (b.art === "orbs") {
    for (let i = 0; i < 6; i++) parts.push(`<circle cx="${num(r() * W)}" cy="${num(r() * H)}" r="${num((100 + r() * 220) * k)}" fill="${hex(p.accent)}" opacity="${num(0.08 + r() * 0.12)}"/>`);
  }
  return { defs, body: parts.join("") };
}

function textMarkup(l: TextLayer, f: FittedText, spec: FlyerSpec, colour: string, opts: RenderOpts): string {
  const weight = l.weight;
  const font = fontByKey(spec.font);
  const out: string[] = [];
  const totalH = f.lines.length * f.lineHeight;
  const top = f.box.y + (f.box.h - totalH) / 2;
  f.lines.forEach((line, i) => {
    const text = l.upper ? line.toUpperCase() : line;
    const wBare = f.widths[i] - l.stroke * 2;
    const x = l.align === "left" ? f.box.x + l.stroke : l.align === "right" ? f.box.x + f.box.w - wBare - l.stroke : f.box.x + (f.box.w - wBare) / 2;
    const y = top + i * f.lineHeight + f.size * 0.86;
    const shape = opts.outline?.(text, x, y, f.size, spec.font, weight) ?? null;
    const stroke = l.stroke > 0 ? ` stroke="${hex(l.strokeColour)}" stroke-width="${num(l.stroke * 2)}" stroke-linejoin="round" paint-order="stroke"` : "";
    if (shape) out.push(`<g fill="${hex(colour)}"${stroke}>${shape}</g>`);
    else out.push(`<text x="${num(x)}" y="${num(y)}" font-family="${esc(font?.stack ?? "sans-serif")}" font-weight="${weight}" font-size="${num(f.size)}" fill="${hex(colour)}"${stroke}>${esc(text)}</text>`);
  });
  return out.join("");
}

function layerMarkup(l: Layer, spec: FlyerSpec, W: number, H: number, id: (s: string) => string, defs: string[], opts: RenderOpts): string {
  const src = (u: string): string | null => (opts.images ? (opts.images[u] ?? null) : u);
  const x = l.x * W, y = l.y * H, w = l.w * W, h = l.h * H;
  const rot = l.rotate ? ` transform="rotate(${num(l.rotate)} ${num(x + w / 2)} ${num(y + h / 2)})"` : "";
  if (l.kind === "background") {
    const a = art(l, spec, W, H, id);
    defs.push(a.defs);
    const href = l.src ? src(l.src) : null;
    const parts = [a.body];
    if (href) parts.push(`<image href="${esc(href)}" x="0" y="0" width="${W}" height="${H}" preserveAspectRatio="xMidYMid slice"/>`);
    if (l.darken > 0) parts.push(`<rect width="${W}" height="${H}" fill="#000000" opacity="${num(l.darken)}"/>`);
    return parts.join("");
  }
  if (l.kind === "shape") {
    const rx = l.shape === "pill" ? Math.min(w, h) / 2 : l.shape === "round" ? l.radius * Math.min(w, h) : 0;
    if (l.shape === "circle") return `<ellipse cx="${num(x + w / 2)}" cy="${num(y + h / 2)}" rx="${num(w / 2)}" ry="${num(h / 2)}" fill="${hex(l.fill)}" opacity="${num(l.opacity)}"${rot}/>`;
    return `<rect x="${num(x)}" y="${num(y)}" width="${num(w)}" height="${num(h)}" rx="${num(rx)}" fill="${hex(l.fill)}" opacity="${num(l.opacity)}"${rot}/>`;
  }
  if (l.kind === "image") {
    const href = src(l.src);
    if (!href) return "";
    const cid = id(`c${l.id}`);
    const rx = Math.min(w, h) * (l.origin === "illustration" ? 0.06 : 0.04);
    defs.push(`<clipPath id="${cid}"><rect x="${num(x)}" y="${num(y)}" width="${num(w)}" height="${num(h)}" rx="${num(rx)}"/></clipPath>`);
    return `<g${rot}><rect x="${num(x + w * 0.012)}" y="${num(y + h * 0.02)}" width="${num(w)}" height="${num(h)}" rx="${num(rx)}" fill="#000000" opacity="0.28"/><image href="${esc(href)}" x="${num(x)}" y="${num(y)}" width="${num(w)}" height="${num(h)}" preserveAspectRatio="${l.fit === "contain" ? "xMidYMid meet" : "xMidYMid slice"}" clip-path="url(#${cid})"/></g>`;
  }
  if (l.kind === "logo") {
    const href = src(l.src);
    return href ? `<image href="${esc(href)}" x="${num(x)}" y="${num(y)}" width="${num(w)}" height="${num(h)}" preserveAspectRatio="xMinYMid meet"${rot}/>` : "";
  }
  const f = fitText(l, spec.font, W, H);
  return `<g${rot}>${textMarkup(l, f, spec, l.colour, opts)}</g>`;
}

export function flyerToSvg(spec: FlyerSpec, opts: RenderOpts = {}): string {
  const { w: W, h: H } = ASPECTS[spec.aspect];
  const pre = (opts.idPrefix ?? "f").replace(/[^A-Za-z0-9_-]/g, "");
  const id = (s: string) => `${pre}-${s}`;
  const defs: string[] = [];
  const body = spec.layers.slice().sort((a, b) => a.z - b.z).map((l) => layerMarkup(l, spec, W, H, id, defs, opts)).join("");
  const name = esc(opts.title ?? "Flyer");
  const size = opts.responsive ? ` style="width:100%;height:auto;display:block"` : ` width="${W}" height="${H}"`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}"${size} role="img" aria-label="${name}"><title>${name}</title><defs>${defs.join("")}</defs>${body}</svg>`;
}

export const defaultWeight = (font: FlyerFont): number => FONT_WEIGHT[font as keyof typeof FONT_WEIGHT] ?? 800;
