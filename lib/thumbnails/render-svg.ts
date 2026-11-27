// The one place a ThumbnailSpec becomes a picture. The browser draws this SVG live (preview, feed mock, editor) and the server renders the very same
// SVG to JPG/PNG for export, so there is a single source of truth. Text is always drawn by us (never by an image model): measured with the bundled
// font metrics, auto-fitted to the layout's text box, and on the server turned into shapes so no installed font is needed. It only emits shapes it builds
// itself from validated numbers and #rrggbb colours; user text is escaped. No <script>, no <foreignObject>.

import { fontByKey, textWidth } from "@/lib/logos/fonts";
import { FONT_WEIGHT, LAYOUTS, contrastRatio, type Box } from "./presets";
import { rng } from "./variants";
import { THUMB_H, THUMB_W, dimsOf, type Badge, type FontKey, type ThumbnailSpec } from "./types";

/** Draws a line of text as shapes (server). Returns <path> markup, or null to keep live text. */
export type Outliner = (text: string, x: number, y: number, size: number, font: FontKey, weight: number) => string | null;

export interface RenderOpts {
  /** Maps an image path to a data: URI (server). When given, an image missing from it is left out. Without it, paths are used as they are (browser). */
  images?: Record<string, string>;
  outline?: Outliner;
  /** Makes the ids inside the SVG unique when many thumbnails sit on one page. */
  idPrefix?: string;
  title?: string;
  /** Fill the width of the container instead of a fixed pixel size. */
  responsive?: boolean;
}

const esc = (s: string): string => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
const num = (v: number): string => (Number.isFinite(v) ? String(Math.round(v * 100) / 100) : "0");
const hex = (c: string): string => (/^#[0-9a-fA-F]{6}$/.test(c) ? c : "#000000");
const textOn = (bg: string): string => (contrastRatio("#FFFFFF", hex(bg)) >= contrastRatio("#000000", hex(bg)) ? "#FFFFFF" : "#111111");

// ── Text layout (also used by the scorer) ──
export interface WordPos { text: string; x: number; w: number; hl: boolean }
export interface LineLayout { y: number; words: WordPos[]; width: number }
export interface TextLayout { size: number; weight: number; lines: LineLayout[]; box: Box; capHeight: number }

const stripWord = (w: string) => w.replace(/[^\p{L}\p{N}]/gu, "").toUpperCase();

/** The canvas of a design: its pixel size, and how the 1280 x 720 layout is stretched onto it (`k` scales things that must keep their shape, like type and badges). */
export interface Frame { W: number; H: number; sx: number; sy: number; k: number }
export function frameOf(spec: Pick<ThumbnailSpec, "aspect">): Frame {
  const d = dimsOf(spec);
  const sx = d.w / THUMB_W, sy = d.h / THUMB_H;
  return { W: d.w, H: d.h, sx, sy, k: Math.min(sx, sy) };
}
const scaleBox = (b: Box, f: Frame): Box => ({ x: b.x * f.sx, y: b.y * f.sy, w: b.w * f.sx, h: b.h * f.sy });

export function layoutText(spec: ThumbnailSpec): TextLayout {
  const def = LAYOUTS[spec.layout];
  const f = frameOf(spec);
  const box = scaleBox(def.text, f);
  const weight = FONT_WEIGHT[spec.font];
  const raw = spec.hook.slice(0, def.maxLines).map((l) => (spec.text.upper ? l.toUpperCase() : l));
  const width = (t: string, size: number) => textWidth(t, spec.font, size, weight, 0, false);
  const strokePad = spec.text.strokeWidth * 2 * f.k;
  let size = Math.floor(def.maxSize * spec.text.scale * f.k);
  const LINE = 1.06;
  while (size > 24 * f.k && (raw.some((l) => width(l, size) + strokePad > box.w) || raw.length * size * LINE > box.h)) size -= 3;
  const top = box.y + (box.h - raw.length * size * LINE) / 2;
  const hl = stripWord(spec.highlight);
  let used = false;
  const lines = raw.map((line, i): LineLayout => {
    const words = line.split(" ").filter(Boolean);
    const space = width(" ", size) || size * 0.28;
    const total = width(line, size);
    const x0 = spec.text.align === "left" ? box.x : spec.text.align === "right" ? box.x + box.w - total : box.x + (box.w - total) / 2;
    let x = x0;
    const placed = words.map((w): WordPos => {
      const ww = width(w, size);
      const isHl = !!hl && !used && spec.emphasis !== "none" && stripWord(w) === hl;
      if (isHl) used = true;
      const p = { text: w, x, w: ww, hl: isHl };
      x += ww + space;
      return p;
    });
    return { y: top + i * size * LINE + size * 0.84, words: placed, width: total };
  });
  return { size, weight, lines, box, capHeight: size * 0.72 };
}

// ── Pieces ──
function textRun(l: { text: string; x: number; y: number; size: number }, spec: ThumbnailSpec, weight: number, fill: string, opts: RenderOpts, o: { stroke?: boolean; shadow?: boolean; strokeColor?: string; strokeW?: number } = {}): string {
  const f = fontByKey(spec.font);
  const family = esc(f ? f.stack : "sans-serif");
  const sw = (o.strokeW ?? spec.text.strokeWidth) * frameOf(spec).k;
  const shapes = opts.outline?.(l.text, l.x, l.y, l.size, spec.font, weight) ?? null;
  const draw = (dx: number, dy: number, fillC: string, strokeC: string | null, strokeW: number, opacity?: number): string => {
    const stroke = strokeC ? ` stroke="${hex(strokeC)}" stroke-width="${num(strokeW)}" stroke-linejoin="round" stroke-linecap="round"` : "";
    const op = opacity !== undefined ? ` opacity="${opacity}"` : "";
    if (shapes) return `<g transform="translate(${num(dx)} ${num(dy)})" fill="${hex(fillC)}"${stroke}${op}>${shapes}</g>`;
    return `<text x="${num(l.x + dx)}" y="${num(l.y + dy)}" font-family="${family}" font-weight="${weight}" font-size="${num(l.size)}" fill="${hex(fillC)}"${stroke}${op}>${esc(l.text)}</text>`;
  };
  const parts: string[] = [];
  if (o.shadow) parts.push(draw(l.size * 0.035, l.size * 0.05, "#000000", "#000000", Math.max(sw, 2) * 2, 0.4));
  if (o.stroke && sw > 0) parts.push(draw(0, 0, o.strokeColor ?? spec.palette.stroke, o.strokeColor ?? spec.palette.stroke, sw * 2));
  parts.push(draw(0, 0, fill, null, 0));
  return parts.join("");
}

function art(spec: ThumbnailSpec, id: (s: string) => string): { defs: string; body: string } {
  const bg = spec.background;
  const p = spec.palette;
  const { W, H, k } = frameOf(spec);
  const defs = `<linearGradient id="${id("bg")}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${hex(p.bg1)}"/><stop offset="1" stop-color="${hex(p.bg2)}"/></linearGradient>`;
  const parts = [`<rect width="${W}" height="${H}" fill="url(#${id("bg")})"/>`];
  if (bg.kind !== "designed") return { defs, body: parts.join("") };
  const r = rng(bg.seed + 7);
  if (bg.art === "rays") {
    const cx = W * (0.55 + r() * 0.3), cy = H * (0.4 + r() * 0.3), n = 16, rot = r() * 6;
    for (let i = 0; i < n; i += 2) {
      const a1 = ((i + rot) / n) * Math.PI * 2, a2 = ((i + 1 + rot) / n) * Math.PI * 2, R = Math.hypot(W, H) * 1.5;
      parts.push(`<polygon points="${num(cx)},${num(cy)} ${num(cx + Math.cos(a1) * R)},${num(cy + Math.sin(a1) * R)} ${num(cx + Math.cos(a2) * R)},${num(cy + Math.sin(a2) * R)}" fill="${hex(p.accent)}" opacity="0.13"/>`);
    }
  } else if (bg.art === "stripes") {
    const step = 150 * k, lean = (360 * H) / THUMB_H;
    for (let i = -4; i < Math.ceil(W / step) + 6; i++) parts.push(`<polygon points="${num(i * step)},${H} ${num(i * step + 70 * k)},${H} ${num(i * step + 70 * k + lean)},0 ${num(i * step + lean)},0" fill="${hex(p.accent)}" opacity="${i % 2 ? 0.07 : 0.11}"/>`);
  } else if (bg.art === "grid") {
    const cell = 80 * k;
    for (let x = 0; x <= W; x += cell) parts.push(`<line x1="${num(x)}" y1="0" x2="${num(x)}" y2="${H}" stroke="${hex(p.text)}" stroke-width="${num(2 * k)}" opacity="0.06"/>`);
    for (let y = 0; y <= H; y += cell) parts.push(`<line x1="0" y1="${num(y)}" x2="${W}" y2="${num(y)}" stroke="${hex(p.text)}" stroke-width="${num(2 * k)}" opacity="0.06"/>`);
    parts.push(`<circle cx="${num(W * (0.6 + r() * 0.3))}" cy="${num(H * (0.2 + r() * 0.5))}" r="${num((220 + r() * 160) * k)}" fill="${hex(p.accent)}" opacity="0.2"/>`);
  } else {
    for (let i = 0; i < 6; i++) parts.push(`<circle cx="${num(r() * W)}" cy="${num(r() * H)}" r="${num((110 + r() * 230) * k)}" fill="${hex(i % 2 ? p.badge : p.accent)}" opacity="${num(0.1 + r() * 0.14)}"/>`);
  }
  return { defs, body: parts.join("") };
}

function badgeMarkup(b: Badge, spec: ThumbnailSpec, opts: RenderOpts): string {
  const p = spec.palette;
  const f = frameOf(spec);
  const cx = b.x * f.W, cy = b.y * f.H, k = b.scale * f.k;
  const ink = textOn(p.badge);
  const weight = FONT_WEIGHT[spec.font];
  const label = (t: string, size: number, x: number, y: number, fill: string) => {
    const w = textWidth(t, spec.font, size, weight, 0, false);
    return textRun({ text: t, x: x - w / 2, y, size }, spec, weight, fill, opts, { strokeW: 0 });
  };
  if (b.kind === "number") {
    const r = 92 * k, size = (b.text.length > 2 ? 78 : 110) * k;
    return `<circle cx="${num(cx)}" cy="${num(cy)}" r="${num(r)}" fill="${hex(p.badge)}" stroke="${hex(p.stroke)}" stroke-width="${num(8 * k)}"/>${label((b.text || "1").toUpperCase(), size, cx, cy + size * 0.36, ink)}`;
  }
  if (b.kind === "label") {
    const size = 46 * k, text = (b.text || "NEW").toUpperCase(), w = textWidth(text, spec.font, size, weight, 0, false) + 44 * k, h = size * 1.5;
    return `<rect x="${num(cx - w / 2)}" y="${num(cy - h / 2)}" width="${num(w)}" height="${num(h)}" rx="${num(h * 0.22)}" fill="${hex(p.badge)}"/>${label(text, size, cx, cy + size * 0.34, ink)}`;
  }
  if (b.kind === "circle") return `<ellipse cx="${num(cx)}" cy="${num(cy)}" rx="${num(130 * k)}" ry="${num(105 * k)}" fill="none" stroke="${hex(p.badge)}" stroke-width="${num(14 * k)}"/>`;
  // arrow: a thick arrow tilted down to the right
  const s = k * 1.0;
  const pts = [[-140, -26], [20, -26], [20, -70], [140, 0], [20, 70], [20, 26], [-140, 26]].map(([x, y]) => `${num(x * s)},${num(y * s)}`).join(" ");
  return `<g transform="translate(${num(cx)} ${num(cy)}) rotate(25)"><polygon points="${pts}" fill="${hex(p.badge)}" stroke="${hex(p.stroke)}" stroke-width="${num(7 * s)}" stroke-linejoin="round"/></g>`;
}

export function specToSvg(spec: ThumbnailSpec, opts: RenderOpts = {}): string {
  const fr = frameOf(spec);
  const { W, H } = fr;
  const pre = (opts.idPrefix ?? "t").replace(/[^A-Za-z0-9_-]/g, "");
  const id = (s: string) => `${pre}-${s}`;
  const def = LAYOUTS[spec.layout];
  const src = (u: string): string | null => (opts.images ? (opts.images[u] ?? null) : u);
  const p = spec.palette;
  const base = art(spec, id);
  const defs: string[] = [base.defs];
  const body: string[] = [base.body];

  // Background photo: cover the canvas, then zoom and move it, blur and darken.
  if (spec.background.kind === "image") {
    const b = spec.background;
    const href = src(b.src);
    if (href) {
      const w = W * b.zoom, h = H * b.zoom;
      const x = (W - w) / 2 + (b.x * (w - W)) / 2, y = (H - h) / 2 + (b.y * (h - H)) / 2;
      if (b.blur > 0) defs.push(`<filter id="${id("bl")}" x="-5%" y="-5%" width="110%" height="110%"><feGaussianBlur stdDeviation="${num(b.blur)}"/></filter>`);
      body.push(`<image href="${esc(href)}" x="${num(x)}" y="${num(y)}" width="${num(w)}" height="${num(h)}" preserveAspectRatio="xMidYMid slice"${b.blur > 0 ? ` filter="url(#${id("bl")})"` : ""}/>`);
    }
  }
  const darken = spec.background.darken;
  if (darken > 0) body.push(`<rect width="${W}" height="${H}" fill="#000000" opacity="${num(darken)}"/>`);

  // A soft scrim on the side the text sits on, so the words stay readable on any photo.
  if (def.scrim === "center") {
    defs.push(`<radialGradient id="${id("sc")}" cx="0.5" cy="0.5" r="0.7"><stop offset="0" stop-color="${hex(p.bg1)}" stop-opacity="0.55"/><stop offset="1" stop-color="${hex(p.bg1)}" stop-opacity="0.05"/></radialGradient>`);
  } else {
    const left = def.scrim === "left";
    defs.push(`<linearGradient id="${id("sc")}" x1="${left ? 0 : 1}" y1="0" x2="${left ? 1 : 0}" y2="0"><stop offset="0" stop-color="${hex(p.bg1)}" stop-opacity="0.78"/><stop offset="0.65" stop-color="${hex(p.bg1)}" stop-opacity="0.25"/><stop offset="1" stop-color="${hex(p.bg1)}" stop-opacity="0"/></linearGradient>`);
  }
  body.push(`<rect width="${W}" height="${H}" fill="url(#${id("sc")})"/>`);

  // Face photo: feathered into the background (no cut-out in this version).
  if (spec.face && def.face) {
    const href = src(spec.face.src);
    if (href) {
      const f = scaleBox(def.face, fr), k = spec.face.scale;
      const w = f.w * k, h = f.h * k, x = f.x + (f.w - w) / 2, y = f.y + (f.h - h) + spec.face.offsetY * H;
      defs.push(`<radialGradient id="${id("fg")}" cx="0.5" cy="0.45" r="0.62"><stop offset="0.5" stop-color="#FFFFFF"/><stop offset="1" stop-color="#000000"/></radialGradient><mask id="${id("fm")}" maskUnits="userSpaceOnUse" x="${num(x)}" y="${num(y)}" width="${num(w)}" height="${num(h)}"><rect x="${num(x)}" y="${num(y)}" width="${num(w)}" height="${num(h)}" fill="url(#${id("fg")})"/></mask>`);
      body.push(`<image href="${esc(href)}" x="${num(x)}" y="${num(y)}" width="${num(w)}" height="${num(h)}" preserveAspectRatio="xMidYMax slice" mask="url(#${id("fm")})"/>`);
    }
  }

  // Pictures the user added: above the face, below the text. Later ones are drawn on top.
  (spec.images ?? []).forEach((l, i) => {
    const href = src(l.src);
    if (!href) return;
    const w = l.w * W, h = w / l.ar, cx = l.x * W, cy = l.y * H, x = cx - w / 2, y = cy - h / 2;
    const rx = l.shape === "round" ? Math.min(w, h) / 2 : l.shape === "rounded" ? Math.min(w, h) * 0.1 : 0;
    const cid = id(`im${i}`);
    const box = (dx: number, dy: number, extra: string) => `<rect x="${num(x + dx)}" y="${num(y + dy)}" width="${num(w)}" height="${num(h)}" rx="${num(rx)}" ${extra}/>`;
    defs.push(`<clipPath id="${cid}"><rect x="${num(x)}" y="${num(y)}" width="${num(w)}" height="${num(h)}" rx="${num(rx)}"/></clipPath>`);
    body.push(`<g transform="rotate(${num(l.rotate)} ${num(cx)} ${num(cy)})">${box(w * 0.012, h * 0.02, 'fill="#000000" opacity="0.3"')}<image href="${esc(href)}" x="${num(x)}" y="${num(y)}" width="${num(w)}" height="${num(h)}" preserveAspectRatio="${l.stretch ? "none" : "xMidYMid slice"}" clip-path="url(#${cid})"/>${l.border ? box(0, 0, `fill="none" stroke="#FFFFFF" stroke-width="${num(Math.max(4, w * 0.012))}"`) : ""}</g>`);
  });

  // Badges that sit under the text (circles and arrows), then the text, then the badges that must stay on top.
  const under = spec.badges.filter((b) => b.kind === "circle" || b.kind === "arrow");
  const over = spec.badges.filter((b) => b.kind === "number" || b.kind === "label");
  for (const b of under) body.push(badgeMarkup(b, spec, opts));

  const t = layoutText(spec);
  for (const line of t.lines) {
    for (const w of line.words) {
      if (w.hl && spec.emphasis === "box") body.push(`<rect x="${num(w.x - t.size * 0.07)}" y="${num(line.y - t.size * 0.86)}" width="${num(w.w + t.size * 0.14)}" height="${num(t.size * 1.0)}" rx="${num(t.size * 0.12)}" fill="${hex(p.accent)}"/>`);
      if (w.hl && spec.emphasis === "underline") body.push(`<rect x="${num(w.x)}" y="${num(line.y + t.size * 0.06)}" width="${num(w.w)}" height="${num(t.size * 0.1)}" rx="${num(t.size * 0.05)}" fill="${hex(p.accent)}"/>`);
    }
    for (const w of line.words) {
      const boxed = w.hl && spec.emphasis === "box";
      body.push(textRun({ text: w.text, x: w.x, y: line.y, size: t.size }, spec, t.weight, boxed ? p.accentText : p.text, opts, { stroke: !boxed, shadow: !boxed && spec.text.shadow }));
    }
  }
  for (const b of over) body.push(badgeMarkup(b, spec, opts));

  if (spec.logo) {
    const href = src(spec.logo);
    if (href) body.push(`<image href="${esc(href)}" x="${num(36 * fr.k)}" y="${num(28 * fr.k)}" width="${num(150 * fr.k)}" height="${num(70 * fr.k)}" preserveAspectRatio="xMinYMin meet"/>`);
  }

  const name = esc(opts.title ?? spec.hook.join(" "));
  const size = opts.responsive ? ` style="width:100%;height:auto;display:block"` : ` width="${W}" height="${H}"`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}"${size} role="img" aria-label="${name}"><title>${name}</title><defs>${defs.join("")}</defs>${body.join("")}</svg>`;
}
