// VSL, Agent 2: the pictures the video draws itself (so the words on them are always spelled right and always the reseller's own):
// the service card shown while a fix is explained, and the presenter's round picture with its "AI presenter" label. Server only.

import sharp from "sharp";
import { wrap } from "@/lib/content-studio/creative";

export const W = 1280;
export const H = 720;
const FONT = "'Segoe UI','Helvetica Neue',Arial,'DejaVu Sans',sans-serif";
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const png = (svg: string, w: number, h: number) => sharp(Buffer.from(svg)).resize(w, h).png().toBuffer();

export interface ServiceCard { name: string; promise: string; howItWorks: string; benefits: string[]; price: string }

/** A full-frame card: the service's name, how it fixes the problem, and what the person gets. Only the reseller's own words are drawn. */
export function serviceCardPng(c: ServiceCard, w = W, h = H): Promise<Buffer> {
  const pad = 70;
  const out: string[] = [];
  let y = 120;
  out.push(`<text x="${pad}" y="${y}" font-size="46" font-weight="900" fill="#121212" font-family="${FONT}">${esc(wrap(c.name, 46, w - pad * 2, 1)[0] ?? c.name)}</text>`);
  y += 18;
  if (c.promise) for (const l of wrap(c.promise, 26, w - pad * 2, 2)) { y += 36; out.push(`<text x="${pad}" y="${y}" font-size="26" fill="#444" font-family="${FONT}">${esc(l)}</text>`); }
  y += 50;
  out.push(`<text x="${pad}" y="${y}" font-size="20" font-weight="800" fill="#c8102e" letter-spacing="2" font-family="${FONT}">HOW WE FIX IT</text>`);
  for (const l of wrap(c.howItWorks, 28, w - pad * 2, 3)) { y += 38; out.push(`<text x="${pad}" y="${y}" font-size="28" fill="#121212" font-family="${FONT}">${esc(l)}</text>`); }
  y += 52;
  out.push(`<text x="${pad}" y="${y}" font-size="20" font-weight="800" fill="#1f9d55" letter-spacing="2" font-family="${FONT}">WHAT YOU GET</text>`);
  for (const b of c.benefits.slice(0, 4)) {
    const ls = wrap(b, 28, w - pad * 2 - 40, 2);
    y += 40;
    out.push(`<circle cx="${pad + 10}" cy="${y - 10}" r="7" fill="#1f9d55"/>`);
    ls.forEach((l, i) => out.push(`<text x="${pad + 34}" y="${y + i * 34}" font-size="28" fill="#121212" font-family="${FONT}">${esc(l)}</text>`));
    y += (ls.length - 1) * 34;
  }
  if (c.price) out.push(`<text x="${pad}" y="${h - 60}" font-size="30" font-weight="800" fill="#121212" font-family="${FONT}">${esc(c.price)}</text>`);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="${w}" height="${h}" fill="#fdf3df"/><rect x="0" y="0" width="14" height="${h}" fill="#c8102e"/>${out.join("")}</svg>`;
  return png(svg, w, h);
}

/**
 * A full-frame transparent picture with the presenter in a circle at the top right and a label under it ("Mira (AI) · AI presenter"). With no photo
 * the circle shows the first letter of the name. It sits in a corner the captions never use.
 */
export async function presenterPng(name: string, photo: Buffer | null, w = W, h = H): Promise<Buffer> {
  const d = 150, x = w - d - 36, y = 28;
  const mask = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${d}" height="${d}"><circle cx="${d / 2}" cy="${d / 2}" r="${d / 2}" fill="#fff"/></svg>`);
  let face: Buffer;
  if (photo) {
    face = await sharp(photo).resize(d, d, { fit: "cover", position: "top" }).composite([{ input: mask, blend: "dest-in" }]).png().toBuffer();
  } else {
    const letter = esc((name.trim()[0] ?? "A").toUpperCase());
    face = await png(`<svg xmlns="http://www.w3.org/2000/svg" width="${d}" height="${d}"><circle cx="${d / 2}" cy="${d / 2}" r="${d / 2}" fill="#6366F1"/><text x="${d / 2}" y="${d / 2 + 22}" text-anchor="middle" font-size="64" font-weight="800" fill="#fff" font-family="${FONT}">${letter}</text></svg>`, d, d);
  }
  const ring = await png(`<svg xmlns="http://www.w3.org/2000/svg" width="${d + 12}" height="${d + 12}"><circle cx="${(d + 12) / 2}" cy="${(d + 12) / 2}" r="${d / 2 + 3}" fill="none" stroke="#fff" stroke-width="6"/></svg>`, d + 12, d + 12);
  const label = `${name} · AI presenter`;
  const lw = Math.min(w - 40, Math.round(label.length * 11.5 + 28)), lx = Math.min(w - lw - 12, Math.round(x + d / 2 - lw / 2));
  const tag = await png(`<svg xmlns="http://www.w3.org/2000/svg" width="${lw}" height="34"><rect width="${lw}" height="34" rx="17" fill="#000" fill-opacity="0.62"/><text x="${lw / 2}" y="23" text-anchor="middle" font-size="18" font-weight="700" fill="#fff" font-family="${FONT}">${esc(label)}</text></svg>`, lw, 34);
  return sharp({ create: { width: w, height: h, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([{ input: face, left: x, top: y }, { input: ring, left: x - 6, top: y - 6 }, { input: tag, left: Math.max(8, lx), top: y + d + 12 }])
    .png().toBuffer();
}

/** A caption: up to two lines of white text in a dark bar along the bottom, small enough to leave the picture readable. Full frame, transparent. */
export function captionBarPng(text: string, w = W, h = H): Promise<Buffer> {
  const fs = 34, lh = 42;
  const lines = wrap(text, fs, Math.round(w * 0.82), 2);
  const boxH = lines.length * lh + 22, y0 = h - boxH - 26, boxW = Math.round(w * 0.88);
  const body = lines.map((l, i) => `<text x="${w / 2}" y="${y0 + 16 + (i + 1) * lh - 10}" text-anchor="middle" font-size="${fs}" font-weight="700" fill="#fff" font-family="${FONT}">${esc(l)}</text>`).join("");
  return png(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect x="${(w - boxW) / 2}" y="${y0}" width="${boxW}" height="${boxH}" rx="14" fill="#000" fill-opacity="0.66"/>${body}</svg>`, w, h);
}
