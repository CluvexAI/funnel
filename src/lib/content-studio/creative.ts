// Content Studio — creative direction. Pure functions that turn a draft's TOPIC into
//   • a flyer (one SVG, rendered to PNG by render.ts), and
//   • a short vertical "viral" reel (a handful of SVG scenes, rendered to MP4 by render.ts).
// Nothing here touches the network, the disk or the store, so it is cheap to test.

export interface CreativeBrief {
  businessName: string;
  /** "Kolkata · +91 …" style line under the CTA. */
  contact: string;
  /** The topic, written as the flyer / hook headline. */
  headline: string;
  /** 2–4 short points that back the headline up. */
  points: string[];
  cta: string;
  /** 0–5: picks the colour theme, stable per topic. */
  theme: number;
}

export interface BriefInput {
  businessName: string;
  topic: string;
  caption?: string;
  angle?: string;
  shots?: string[];
  hook?: string;
  cta?: string;
  defaultCta?: string;
  city?: string;
  phone?: string;
  website?: string;
}

const clean = (s: string): string =>
  s
    .replace(/#[\p{L}\p{N}_]+/gu, " ")
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();

function clip(s: string, max: number): string {
  const t = clean(s);
  if (t.length <= max) return t;
  const cut = t.slice(0, max - 1);
  const sp = cut.lastIndexOf(" ");
  return `${(sp > max * 0.6 ? cut.slice(0, sp) : cut).replace(/[,.;:\s-]+$/, "")}…`;
}

function titleCase(s: string): string {
  const keep = new Set(["a", "an", "and", "or", "the", "of", "to", "in", "on", "for", "at", "before", "with"]);
  return s
    .split(" ")
    .map((w, i) => (i > 0 && keep.has(w.toLowerCase()) ? w.toLowerCase() : w.charAt(0).toUpperCase() + w.slice(1)))
    .join(" ");
}

function hashOf(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h;
}

/** Sentences worth showing as a flyer point: short, not the headline, not boilerplate. */
function sentences(text: string, headline: string): string[] {
  const head = headline.toLowerCase().replace(/[^a-z0-9 ]/g, "");
  return text
    .split(/\n+|(?<=[.!?])\s+/)
    .map(clean)
    .filter((t) => t.length >= 12 && t.length <= 140)
    .filter((t) => !/^(most people|stop scrolling|if you've been wondering|message .* on whatsapp)|ongoing demand|practical checklist|this niche/i.test(t))
    .filter((t) => {
      const n = t.toLowerCase().replace(/[^a-z0-9 ]/g, "");
      return n !== head && !n.includes(head) && !head.includes(n);
    });
}

export function buildBrief(i: BriefInput): CreativeBrief {
  const topic = clean(i.topic).replace(/[?.!\s]+$/, "");
  const headline = titleCase(clip(topic || i.businessName, 78)) + (/^(what|how|why|which|when|who|is|are|can|should|do|does)\b/i.test(topic) ? "?" : "");
  const pool = [...(i.shots ?? []), ...(i.angle ? [i.angle] : []), ...sentences(i.caption ?? "", headline)]
    .map((p) => clip(p, 70))
    .filter((p, n, a) => p.length >= 8 && a.indexOf(p) === n);
  const points = pool.slice(0, 3);
  while (points.length < 2) points.push(["Honest advice, no pressure", "Trusted local experts"][points.length] ?? "Book your visit today");
  const contact = [i.city, i.phone, i.website?.replace(/^https?:\/\//, "").replace(/\/$/, "")].filter(Boolean).join("  ·  ");
  return {
    businessName: clip(i.businessName, 40) || "Your Business",
    contact,
    headline,
    points,
    cta: clip(i.cta || i.defaultCta || "Message us on WhatsApp", 40),
    theme: hashOf(`${i.businessName}|${i.topic}`) % THEMES.length,
  };
}

interface Theme {
  from: string;
  to: string;
  accent: string;
  ink: string;
  soft: string;
}
const THEMES: Theme[] = [
  { from: "#3b0a45", to: "#c2185b", accent: "#ffd166", ink: "#ffffff", soft: "#ffffff22" },
  { from: "#0f2027", to: "#2c7a7b", accent: "#f6e05e", ink: "#ffffff", soft: "#ffffff1f" },
  { from: "#1a1a40", to: "#6c3bd1", accent: "#ff9ecb", ink: "#ffffff", soft: "#ffffff22" },
  { from: "#7a1f1f", to: "#e8590c", accent: "#ffe8a3", ink: "#ffffff", soft: "#ffffff22" },
  { from: "#0b3d2e", to: "#2f9e44", accent: "#ffd43b", ink: "#ffffff", soft: "#ffffff20" },
  { from: "#10243e", to: "#1971c2", accent: "#ffa94d", ink: "#ffffff", soft: "#ffffff20" },
];

const esc = (s: string): string => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Greedy word wrap by estimated glyph width (SVG has no auto-wrap). */
export function wrap(text: string, fontSize: number, maxWidth: number, maxLines: number): string[] {
  const perLine = Math.max(6, Math.floor(maxWidth / (fontSize * 0.56)));
  const lines: string[] = [];
  let cur = "";
  for (const w of text.split(" ")) {
    if (!cur) cur = w;
    else if ((cur + " " + w).length <= perLine) cur += " " + w;
    else {
      lines.push(cur);
      cur = w;
    }
  }
  if (cur) lines.push(cur);
  if (lines.length > maxLines) {
    const head = lines.slice(0, maxLines);
    head[maxLines - 1] = head[maxLines - 1].replace(/[,.;:\s-]+$/, "") + "…";
    return head;
  }
  return lines;
}

function textBlock(lines: string[], x: number, y: number, size: number, lh: number, attrs: string): { svg: string; bottom: number } {
  const tspans = lines.map((l, i) => `<tspan x="${x}" y="${y + i * lh}">${esc(l)}</tspan>`).join("");
  return { svg: `<text font-size="${size}" ${attrs}>${tspans}</text>`, bottom: y + (lines.length - 1) * lh };
}

function defs(t: Theme, w: number, h: number): string {
  return `<defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${t.from}"/><stop offset="1" stop-color="${t.to}"/></linearGradient>
<radialGradient id="glow" cx="0.85" cy="0.1" r="0.7"><stop offset="0" stop-color="${t.accent}" stop-opacity="0.35"/><stop offset="1" stop-color="${t.accent}" stop-opacity="0"/></radialGradient></defs>
<rect width="${w}" height="${h}" fill="url(#bg)"/><rect width="${w}" height="${h}" fill="url(#glow)"/>
<circle cx="${w * 0.92}" cy="${h * 0.95}" r="${w * 0.28}" fill="${t.soft}"/><circle cx="${w * 0.05}" cy="${h * 0.42}" r="${w * 0.12}" fill="${t.soft}"/>`;
}

const FONT = `font-family="'Segoe UI', 'Helvetica Neue', Arial, 'DejaVu Sans', sans-serif"`;

/** The flyer: brand pill, big topic headline, 2–3 ticked points, CTA button, contact line. */
export function flyerSvg(b: CreativeBrief, w: number, h: number): string {
  const t = THEMES[b.theme % THEMES.length];
  const pad = Math.round(w * 0.08);
  const inner = w - pad * 2;
  const hs = b.headline.length > 52 ? 70 : b.headline.length > 34 ? 82 : 96;
  const head = wrap(b.headline, hs, inner, 5);
  const headBlock = textBlock(head, pad, Math.round(h * 0.2) + hs, hs, Math.round(hs * 1.12), `fill="${t.ink}" font-weight="800" ${FONT}`);

  let y = headBlock.bottom + Math.round(hs * 0.7);
  const bar = `<rect x="${pad}" y="${y - Math.round(hs * 0.35)}" width="${Math.round(w * 0.16)}" height="10" rx="5" fill="${t.accent}"/>`;
  y += Math.round(hs * 0.85);
  const ps = Math.round(w * 0.04);
  let pointsSvg = "";
  for (const p of b.points) {
    const lines = wrap(p, ps, inner - ps * 2, 2);
    pointsSvg += `<circle cx="${pad + ps * 0.55}" cy="${y - ps * 0.3}" r="${ps * 0.55}" fill="${t.accent}"/><path d="M ${pad + ps * 0.3} ${y - ps * 0.3} l ${ps * 0.2} ${ps * 0.22} l ${ps * 0.4} -${ps * 0.45}" stroke="${t.from}" stroke-width="${ps * 0.14}" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`;
    const blk = textBlock(lines, pad + ps * 1.5, y, ps, Math.round(ps * 1.25), `fill="${t.ink}" font-weight="600" ${FONT}`);
    pointsSvg += blk.svg;
    y = blk.bottom + Math.round(ps * 2.3);
  }

  const btnH = Math.round(w * 0.105);
  const btnY = Math.min(Math.max(y, Math.round(h * 0.74)), h - pad - btnH - (b.contact ? 90 : 20));
  const cs = Math.round(btnH * 0.4);
  const btn = `<rect x="${pad}" y="${btnY}" width="${inner}" height="${btnH}" rx="${btnH / 2}" fill="${t.accent}"/>
<text x="${w / 2}" y="${btnY + btnH / 2 + cs * 0.35}" text-anchor="middle" font-size="${cs}" font-weight="800" fill="${t.from}" ${FONT}>${esc(b.cta)}</text>`;
  const contact = b.contact
    ? `<text x="${w / 2}" y="${btnY + btnH + 62}" text-anchor="middle" font-size="${Math.round(w * 0.03)}" font-weight="600" fill="${t.ink}" fill-opacity="0.9" ${FONT}>${esc(b.contact)}</text>`
    : "";

  const pillText = b.businessName.toUpperCase();
  const pillW = Math.min(inner, Math.round(pillText.length * 24 + 70));
  const pill = `<rect x="${pad}" y="${pad}" width="${pillW}" height="64" rx="32" fill="${t.soft}"/><circle cx="${pad + 32}" cy="${pad + 32}" r="12" fill="${t.accent}"/>
<text x="${pad + 58}" y="${pad + 42}" font-size="28" font-weight="800" letter-spacing="2" fill="${t.ink}" ${FONT}>${esc(pillText)}</text>`;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${defs(t, w, h)}${pill}${headBlock.svg}${bar}${pointsSvg}${btn}${contact}</svg>`;
}

export interface ReelScene {
  svg: string;
  seconds: number;
}

/** A 9:16 reel: hook → points one by one → CTA. Big type, one idea per scene (the viral format). */
export function reelScenes(b: CreativeBrief, w = 1080, h = 1920): ReelScene[] {
  const t = THEMES[b.theme % THEMES.length];
  const pad = Math.round(w * 0.09);
  const inner = w - pad * 2;
  const wrapSvg = (body: string) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${defs(t, w, h)}${body}</svg>`;
  const brand = `<text x="${pad}" y="${pad + 40}" font-size="36" font-weight="800" letter-spacing="3" fill="${t.accent}" ${FONT}>${esc(b.businessName.toUpperCase())}</text>`;
  const progress = (i: number, n: number) =>
    Array.from({ length: n }, (_, k) => `<rect x="${pad + k * Math.round(inner / n)}" y="${h - 120}" width="${Math.round(inner / n) - 12}" height="8" rx="4" fill="${k <= i ? t.accent : t.soft}"/>`).join("");
  const scenes: ReelScene[] = [];
  const total = 2 + b.points.length;

  const hs = b.headline.length > 52 ? 92 : 112;
  const hook = textBlock(wrap(b.headline, hs, inner, 7), pad, Math.round(h * 0.34), hs, Math.round(hs * 1.14), `fill="${t.ink}" font-weight="900" ${FONT}`);
  scenes.push({ seconds: 3.2, svg: wrapSvg(`${brand}<text x="${pad}" y="${Math.round(h * 0.26)}" font-size="44" font-weight="800" fill="${t.accent}" ${FONT}>WAIT — READ THIS</text>${hook.svg}${progress(0, total)}`) });

  b.points.forEach((p, i) => {
    const ps = p.length > 48 ? 78 : 92;
    const blk = textBlock(wrap(p, ps, inner, 6), pad, Math.round(h * 0.42), ps, Math.round(ps * 1.18), `fill="${t.ink}" font-weight="800" ${FONT}`);
    scenes.push({
      seconds: 3,
      svg: wrapSvg(`${brand}<circle cx="${pad + 60}" cy="${Math.round(h * 0.3)}" r="60" fill="${t.accent}"/><text x="${pad + 60}" y="${Math.round(h * 0.3) + 26}" text-anchor="middle" font-size="76" font-weight="900" fill="${t.from}" ${FONT}>${i + 1}</text>${blk.svg}${progress(i + 1, total)}`),
    });
  });

  const cs = 84;
  const cta = textBlock(wrap(b.cta, cs, inner - 80, 3), w / 2, Math.round(h * 0.36) + 100, cs, 100, `text-anchor="middle" fill="${t.from}" font-weight="900" ${FONT}`);
  scenes.push({
    seconds: 3.4,
    svg: wrapSvg(`${brand}<text x="${w / 2}" y="${Math.round(h * 0.3)}" text-anchor="middle" font-size="64" font-weight="900" fill="${t.ink}" ${FONT}>${esc(wrap(b.businessName, 64, inner, 2)[0])}</text>
<rect x="${pad}" y="${Math.round(h * 0.36)}" width="${inner}" height="${100 * Math.max(1, wrap(b.cta, cs, inner - 80, 3).length) + 90}" rx="40" fill="${t.accent}"/>${cta.svg}
<text x="${w / 2}" y="${Math.round(h * 0.62)}" text-anchor="middle" font-size="40" font-weight="700" fill="${t.ink}" ${FONT}>${esc(b.contact)}</text>${progress(total - 1, total)}`),
  });
  return scenes;
}

export const FLYER_SIZES = { feed: { w: 1080, h: 1350 }, gbp: { w: 1200, h: 900 } } as const;
