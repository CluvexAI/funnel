// Printable shop QR poster (Store → Printable shop QR poster). Drawn on a
// canvas so "Download poster" produces a real A4 PNG file (1240×1754 = A4 @150dpi)
// with the store name, the QR for the shop link and the link itself.
// Browser-only (uses canvas + Image).

import { qrImageUrl } from "./pwa";

export const POSTER_W = 1240;
export const POSTER_H = 1754;

export interface PosterInput {
  businessName: string;
  /** Absolute shop URL — encoded in the QR and printed at the bottom. */
  shopUrl: string;
  /** Header colour (defaults to the portal blue). */
  primary?: string;
}

const FONT = '"Segoe UI", system-ui, -apple-system, Roboto, Helvetica, Arial, sans-serif';

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous"; // keeps the canvas exportable
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Could not load the QR image."));
    img.src = src;
  });
}

/** Shrinks the font until `text` fits `maxWidth`. */
function fit(ctx: CanvasRenderingContext2D, text: string, weight: string, size: number, maxWidth: number, min = 36): void {
  let s = size;
  ctx.font = `${weight} ${s}px ${FONT}`;
  while (ctx.measureText(text).width > maxWidth && s > min) {
    s -= 2;
    ctx.font = `${weight} ${s}px ${FONT}`;
  }
}

export async function renderPosterCanvas(input: PosterInput): Promise<HTMLCanvasElement> {
  const name = input.businessName.trim() || "Our Store";
  const primary = input.primary || "#2563EB";
  const qr = await loadImage(qrImageUrl(input.shopUrl, 700));

  const canvas = document.createElement("canvas");
  canvas.width = POSTER_W;
  canvas.height = POSTER_H;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas is not supported in this browser.");
  const cx = POSTER_W / 2;
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";

  // Page
  ctx.fillStyle = "#FFFFFF";
  ctx.fillRect(0, 0, POSTER_W, POSTER_H);

  // Header band
  ctx.fillStyle = primary;
  ctx.fillRect(0, 0, POSTER_W, 300);
  ctx.fillStyle = "#FFFFFF";
  fit(ctx, name, "800", 112, POSTER_W - 160, 52);
  ctx.fillText(name, cx, 160);
  ctx.font = `600 38px ${FONT}`;
  ctx.fillText("SCAN TO SHOP ONLINE", cx, 232);

  // Headline
  ctx.fillStyle = "#0F172A";
  ctx.font = `800 66px ${FONT}`;
  ctx.fillText("Order from your phone", cx, 440);
  ctx.fillStyle = "#64748B";
  ctx.font = `400 40px ${FONT}`;
  ctx.fillText("Point your camera at the code below", cx, 508);

  // QR frame
  const box = 774;
  const bx = (POSTER_W - box) / 2;
  const by = 540;
  ctx.fillStyle = "#FFFFFF";
  ctx.fillRect(bx, by, box, box);
  ctx.strokeStyle = "#E2E8F0";
  ctx.lineWidth = 6;
  ctx.strokeRect(bx + 3, by + 3, box - 6, box - 6);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(qr, bx + 40, by + 40, box - 80, box - 80);

  // Steps + tip
  ctx.fillStyle = "#0F172A";
  ctx.font = `500 42px ${FONT}`;
  ctx.fillText("1. Open your camera    2. Scan    3. Shop & pay", cx, 1432);
  ctx.fillStyle = primary;
  fit(ctx, 'Tip: tap "Install App" to keep the shop on your phone', "700", 44, POSTER_W - 140, 30);
  ctx.fillText('Tip: tap "Install App" to keep the shop on your phone', cx, 1522);

  // Footer: shop link (first label bold)
  const display = input.shopUrl.replace(/^https?:\/\//, "").replace(/\/$/, "");
  const dot = display.indexOf(".");
  const head = dot > 0 ? display.slice(0, dot) : display;
  const tail = dot > 0 ? display.slice(dot) : "";
  ctx.textAlign = "left";
  ctx.font = `800 46px ${FONT}`;
  const headW = ctx.measureText(head).width;
  ctx.font = `400 46px ${FONT}`;
  const tailW = ctx.measureText(tail).width;
  let total = headW + tailW;
  let scale = 1;
  const maxW = POSTER_W - 120;
  if (total > maxW) scale = maxW / total;
  ctx.save();
  ctx.translate(cx - (total * scale) / 2, 1676);
  ctx.scale(scale, scale);
  ctx.fillStyle = "#0F172A";
  ctx.font = `800 46px ${FONT}`;
  ctx.fillText(head, 0, 0);
  ctx.fillStyle = "#94A3B8";
  ctx.font = `400 46px ${FONT}`;
  ctx.fillText(tail, headW, 0);
  ctx.restore();
  total = 0;

  return canvas;
}

export async function renderPosterBlob(input: PosterInput): Promise<Blob> {
  const canvas = await renderPosterCanvas(input);
  return new Promise((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Could not create the poster image."))), "image/png");
  });
}

/** Renders the poster and saves it as `<filename>.png`. */
export async function downloadPoster(input: PosterInput, filename: string): Promise<void> {
  const blob = await renderPosterBlob(input);
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename.endsWith(".png") ? filename : `${filename}.png`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
