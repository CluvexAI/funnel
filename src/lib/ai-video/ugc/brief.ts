// The product brief of a UGC ad, cleaned. Pure (no server imports); the checks that need the workspace (the character, the product photo refs) are done by run.ts.

import { UGC_CAPTIONS, UGC_LENGTHS, getTemplate, type UgcCaptions } from "./templates";

export const MAX_BENEFITS = 4;
export const MAX_PRODUCT_PHOTOS = 3;
export interface UgcBrief {
  product: string;
  offer: string;
  benefits: string[];
  price?: string;
  audience?: string;
  cta: string;
  brandColor: string;
}
export interface UgcOptions {
  template: string;
  seconds: (typeof UGC_LENGTHS)[number];
  captions: UgcCaptions;
  /** A KIE_VOICES id: the line is spoken in that preset voice; empty means Kling speaks it itself. */
  voice?: string;
  /** "AI-generated creator" label on the video. */
  aiTag: boolean;
}

const text = (v: unknown, max: number): string => (typeof v === "string" ? v.replace(/[\u0000-\u001f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "");

export type Cleaned<T> = { ok: true; value: T } | { ok: false; error: string };

export function cleanBrief(i: Record<string, unknown>): Cleaned<UgcBrief> {
  const product = text(i.product, 80);
  if (product.length < 2) return { ok: false, error: "Say what the ad is for: the product or service name." };
  const offer = text(i.offer, 200);
  if (offer.length < 5) return { ok: false, error: "Add one line about what it is or what it does (at least a few words)." };
  const list = Array.isArray(i.benefits) ? i.benefits : [];
  const benefits = list.map((b) => text(b, 120)).filter((b) => b.length >= 3).slice(0, MAX_BENEFITS);
  if (benefits.length < 1) return { ok: false, error: "Add at least one benefit." };
  const cta = text(i.cta, 40);
  if (cta.length < 2) return { ok: false, error: "Add the call to action, for example “Shop now” or “Book a call”." };
  const color = typeof i.brandColor === "string" && /^#[0-9a-fA-F]{6}$/.test(i.brandColor.trim()) ? i.brandColor.trim().toLowerCase() : "#111827";
  const price = text(i.price, 60), audience = text(i.audience, 120);
  return { ok: true, value: { product, offer, benefits, ...(price ? { price } : {}), ...(audience ? { audience } : {}), cta, brandColor: color } };
}

export function cleanOptions(i: Record<string, unknown>, voices: string[]): Cleaned<UgcOptions> {
  const t = getTemplate(i.template);
  if (!t) return { ok: false, error: "Choose a style for the ad." };
  const seconds = (UGC_LENGTHS as readonly number[]).includes(Number(i.seconds)) ? (Number(i.seconds) as UgcOptions["seconds"]) : 30;
  const captions = (UGC_CAPTIONS as readonly string[]).includes(String(i.captions)) ? (i.captions as UgcCaptions) : "bold";
  const voice = typeof i.voice === "string" && i.voice ? i.voice : "";
  if (voice && !voices.includes(voice)) return { ok: false, error: "Choose one of the listed voices." };
  return { ok: true, value: { template: t.key, seconds, captions, ...(voice ? { voice } : {}), aiTag: i.aiTag !== false } };
}
