// Browser-side export of a logo: SVG, PNG at a chosen size, the favicon pack, a brand kit ZIP, and "save to Branding". Text is always turned into
// shapes first (outline.ts), so the files look the same on every device and PNGs never depend on a font being loaded.

import { remoteKey } from "@/lib/sync/remote-key";
import { renderOutlined } from "./outline";
import { faviconSpec, monoSpec, reversedSpec } from "./variants";
import { makeZip, type ZipFile } from "./zip";
import type { LogoSpec } from "./types";

const safeName = (s: string): string => s.replace(/[^A-Za-z0-9 _.-]+/g, "").trim().replace(/\s+/g, "-").slice(0, 40) || "logo";

export function download(filename: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function logoFileName(spec: LogoSpec, ext: string, suffix = ""): string {
  const name = spec.layers.find((l) => l.kind === "text" && l.role === "name");
  return `${safeName(name && name.kind === "text" ? name.text : "logo")}${suffix}.${ext}`;
}

/** The SVG with its text as shapes: self-contained, no fonts needed. */
export const outlinedSvg = (spec: LogoSpec, opts: { background?: boolean } = {}): Promise<string> => renderOutlined(spec, opts);

export async function downloadSvg(spec: LogoSpec, opts: { background?: boolean } = {}): Promise<void> {
  download(logoFileName(spec, "svg"), new Blob([await outlinedSvg(spec, opts)], { type: "image/svg+xml" }));
}

/** Draws the logo into a PNG `width` pixels wide. Transparent unless the logo has its own background. */
export async function pngBlob(spec: LogoSpec, width: number, opts: { background?: boolean } = {}): Promise<Blob> {
  const svg = await outlinedSvg(spec, opts);
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const height = Math.round((width * spec.canvas.h) / spec.canvas.w);
      const c = document.createElement("canvas");
      c.width = width; c.height = height;
      const ctx = c.getContext("2d");
      if (!ctx) { reject(new Error("This browser can't draw the image.")); return; }
      ctx.drawImage(img, 0, 0, width, height);
      c.toBlob((b) => (b ? resolve(b) : reject(new Error("Could not make the image."))), "image/png");
    };
    img.onerror = () => reject(new Error("Could not draw the logo."));
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  });
}

export async function downloadPng(spec: LogoSpec, width: number, opts: { background?: boolean } = {}): Promise<void> {
  download(logoFileName(spec, "png", `-${width}`), await pngBlob(spec, width, opts));
}

const bytes = async (b: Blob): Promise<Uint8Array> => new Uint8Array(await b.arrayBuffer());
const text = (s: string): Uint8Array => new TextEncoder().encode(s);

export const FAVICON_SIZES = [16, 32, 180, 512] as const;

async function faviconFiles(spec: LogoSpec): Promise<ZipFile[]> {
  const mark = faviconSpec(spec);
  const files: ZipFile[] = [];
  for (const s of FAVICON_SIZES) files.push({ name: `favicon/${s === 180 ? "apple-touch-icon" : s === 512 ? "icon-512" : `favicon-${s}x${s}`}.png`, data: await bytes(await pngBlob(mark, s)) });
  files.push({ name: "favicon/icon.svg", data: text(await outlinedSvg(mark)) });
  return files;
}

export async function downloadFaviconPack(spec: LogoSpec): Promise<void> {
  const files = await faviconFiles(spec);
  download(logoFileName(spec, "zip", "-favicons"), new Blob([makeZip(files) as BlobPart], { type: "application/zip" }));
}

/** The mini brand kit: the logo (SVG and PNGs), black, white and reversed versions, the favicon pack and the colours. */
export async function downloadBrandKit(spec: LogoSpec): Promise<void> {
  const mono = (c: "black" | "white") => monoSpec(spec, c);
  const files: ZipFile[] = [
    { name: "logo/logo.svg", data: text(await outlinedSvg(spec)) },
    ...(await Promise.all([512, 1024, 2048].map(async (w) => ({ name: `logo/logo-${w}.png`, data: await bytes(await pngBlob(spec, w)) })))),
    { name: "logo/logo-black.svg", data: text(await outlinedSvg(mono("black"))) },
    { name: "logo/logo-black.png", data: await bytes(await pngBlob(mono("black"), 1024)) },
    { name: "logo/logo-white.svg", data: text(await outlinedSvg(mono("white"))) },
    { name: "logo/logo-white.png", data: await bytes(await pngBlob(mono("white"), 1024)) },
    { name: "logo/logo-reversed.svg", data: text(await outlinedSvg(reversedSpec(spec))) },
    { name: "logo/logo-reversed.png", data: await bytes(await pngBlob(reversedSpec(spec), 1024)) },
    ...(await faviconFiles(spec)),
    { name: "colours.txt", data: text(`Primary ${spec.palette.primary}\nSecondary ${spec.palette.secondary}\nAccent ${spec.palette.accent}\nText ${spec.palette.ink}\nBackground ${spec.palette.bg}\n`) },
  ];
  download(logoFileName(spec, "zip", "-brand-kit"), new Blob([makeZip(files) as BlobPart], { type: "application/zip" }));
}

const blobToDataUrl = (b: Blob): Promise<string> => new Promise((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(String(r.result)); r.onerror = () => reject(new Error("Could not read the image.")); r.readAsDataURL(b); });

/** Settings → Branding keeps one logo (a data URL). This writes this logo there, so it shows in Settings and on AI Audit reports. */
export async function setAsBrandLogo(spec: LogoSpec): Promise<void> {
  const dataUrl = await blobToDataUrl(await pngBlob(spec, 512));
  const key = remoteKey("agency-logo", "cluvex:branding-logo");
  key.set(dataUrl);
  const r = await key.flush();
  if (!r.ok) throw new Error(key.lastError() ?? "Could not save the logo.");
}
