// AI Ads — the ad image. The Claude AI Employee writes a brief (headline, subline, badge, theme, icon); this draws it as a
// bold offer graphic sized for feed ads (1200×628, the 1.91:1 link-ad ratio). It is a designed graphic, not a photograph.
// Owners can also upload their own picture. Browser-only helpers (canvas) are at the bottom.

import type { AdImageSpec, ImageTheme } from "@/lib/ai-ads/create-ad";

export const AD_IMAGE_W = 1200;
export const AD_IMAGE_H = 628;

const THEMES: Record<ImageTheme, { from: string; to: string; ink: string; chip: string }> = {
  sunrise: { from: "#F97316", to: "#DB2777", ink: "#FFFFFF", chip: "#FDE68A" },
  ocean: { from: "#0EA5E9", to: "#4338CA", ink: "#FFFFFF", chip: "#A5F3FC" },
  bold: { from: "#111827", to: "#7C3AED", ink: "#FFFFFF", chip: "#FACC15" },
  fresh: { from: "#10B981", to: "#0F766E", ink: "#FFFFFF", chip: "#FEF08A" },
  night: { from: "#0F172A", to: "#1E3A8A", ink: "#FFFFFF", chip: "#38BDF8" },
};

const esc = (s: string): string => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Greedy word wrap by character count (good enough for a poster headline). */
export function wrapLines(text: string, maxChars: number, maxLines: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let cur = "";
  for (const w of words) {
    if ((cur + " " + w).trim().length > maxChars && cur) {
      lines.push(cur);
      cur = w;
    } else cur = (cur + " " + w).trim();
  }
  if (cur) lines.push(cur);
  if (lines.length > maxLines) {
    const kept = lines.slice(0, maxLines);
    kept[maxLines - 1] = kept[maxLines - 1].replace(/[\s,;:—-]+$/, "") + "…";
    return kept;
  }
  return lines;
}

/** The ad image as SVG markup. Works anywhere (preview, tests); converted to PNG only when it has to be uploaded. */
export function renderAdSvg(spec: AdImageSpec, brand: { name: string; cta: string }): string {
  const t = THEMES[spec.theme] ?? THEMES.bold;
  const lines = wrapLines(spec.headline, 20, 3);
  const size = lines.length >= 3 ? 74 : lines.length === 2 ? 88 : 104;
  const startY = 330 - ((lines.length - 1) * size * 1.08) / 2;
  const head = lines
    .map((l, i) => `<text x="80" y="${Math.round(startY + i * size * 1.08)}" font-size="${size}" font-weight="800" fill="${t.ink}" font-family="Poppins, Inter, Segoe UI, Arial, sans-serif">${esc(l)}</text>`)
    .join("");
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${AD_IMAGE_W}" height="${AD_IMAGE_H}" viewBox="0 0 ${AD_IMAGE_W} ${AD_IMAGE_H}">`,
    `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${t.from}"/><stop offset="1" stop-color="${t.to}"/></linearGradient></defs>`,
    `<rect width="${AD_IMAGE_W}" height="${AD_IMAGE_H}" fill="url(#g)"/>`,
    `<circle cx="1040" cy="120" r="260" fill="#FFFFFF" fill-opacity="0.08"/><circle cx="1120" cy="560" r="190" fill="#FFFFFF" fill-opacity="0.07"/>`,
    spec.badge ? `<rect x="80" y="70" rx="26" ry="26" width="${Math.min(520, 60 + spec.badge.length * 17)}" height="52" fill="${t.chip}"/><text x="${80 + 28}" y="105" font-size="26" font-weight="700" fill="#111827" font-family="Poppins, Inter, Segoe UI, Arial, sans-serif">${esc(spec.badge.toUpperCase())}</text>` : "",
    head,
    spec.subline ? `<text x="80" y="${Math.round(startY + lines.length * size * 1.08 + 34)}" font-size="34" fill="${t.ink}" fill-opacity="0.9" font-family="Poppins, Inter, Segoe UI, Arial, sans-serif">${esc(spec.subline)}</text>` : "",
    `<text x="900" y="330" font-size="230" text-anchor="middle" font-family="Segoe UI Emoji, Apple Color Emoji, Noto Color Emoji, sans-serif">${esc(spec.icon || "✨")}</text>`,
    `<text x="80" y="570" font-size="30" font-weight="700" fill="${t.ink}" font-family="Poppins, Inter, Segoe UI, Arial, sans-serif">${esc(brand.name)}</text>`,
    `<rect x="${AD_IMAGE_W - 80 - 260}" y="520" rx="30" ry="30" width="260" height="60" fill="${t.chip}"/><text x="${AD_IMAGE_W - 80 - 130}" y="560" font-size="28" font-weight="800" text-anchor="middle" fill="#111827" font-family="Poppins, Inter, Segoe UI, Arial, sans-serif">${esc(brand.cta)} →</text>`,
    `</svg>`,
  ].join("");
}

export const svgToDataUrl = (svg: string): string => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

// ─── Browser-only helpers ────────────────────────────────────────────────────

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("image failed to load"));
    img.src = src;
  });
}

/** Rasterise the ad image to a PNG data URL (what Meta's image upload needs). */
export async function svgToPngDataUrl(svg: string): Promise<string> {
  const img = await loadImage(svgToDataUrl(svg));
  const canvas = document.createElement("canvas");
  canvas.width = AD_IMAGE_W;
  canvas.height = AD_IMAGE_H;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("canvas unavailable");
  ctx.drawImage(img, 0, 0, AD_IMAGE_W, AD_IMAGE_H);
  return canvas.toDataURL("image/png");
}

export const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;

/** The uploaded picture, scaled down to at most 1200px wide and re-encoded as JPEG (keeps the launch request small). */
export async function fileToAdImage(file: File): Promise<string> {
  if (!/^image\/(png|jpe?g|webp)$/i.test(file.type)) throw new Error("Use a PNG, JPG or WebP picture.");
  if (file.size > MAX_UPLOAD_BYTES) throw new Error("That picture is larger than 8 MB.");
  const url = URL.createObjectURL(file);
  try {
    const img = await loadImage(url);
    const scale = Math.min(1, AD_IMAGE_W / img.width);
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(img.width * scale);
    canvas.height = Math.round(img.height * scale);
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("canvas unavailable");
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", 0.88);
  } finally {
    URL.revokeObjectURL(url);
  }
}
