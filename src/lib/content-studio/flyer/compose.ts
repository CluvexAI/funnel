// brief + template + palette + words + background → the layers of one flyer. Deterministic: the same input always gives the same layers. Text comes only from the
// brief (the price and discount strings are copied exactly as typed, so quality.ts can compare them), never from an image model.

import { contrastRatio } from "@/lib/thumbnails/presets";
import { templateById, type Box } from "./templates";
import { ASPECTS, type FlyerAspect, type FlyerCampaign, type FlyerDesign, type FlyerPalette, type FlyerProfile, type FlyerScheme, type FlyerSpec, type Layer, type TextLayer, type TextRole } from "./types";
import type { CopySet } from "./copy";

export interface BackgroundChoice { src: string; origin: "illustration" | "photo" | "designed"; seed: number }

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** 2026-12-10 → "10 Dec 2026". */
export function fmtDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  return m ? `${Number(m[3])} ${MONTHS[Number(m[2]) - 1] ?? ""} ${m[1]}` : "";
}
export function validityText(c: Pick<FlyerCampaign, "startDate" | "endDate">): string {
  if (c.startDate && c.endDate) return `${fmtDate(c.startDate)} to ${fmtDate(c.endDate)}`;
  if (c.endDate) return `Until ${fmtDate(c.endDate)}`;
  if (c.startDate) return `From ${fmtDate(c.startDate)}`;
  return "";
}
/** "20%" → "20% OFF"; "20% off" stays; "Rs 100 off" stays. Always exactly what the owner typed, plus "OFF" when they left it out. */
export const discountText = (d: string): string => (!d ? "" : /\boff\b/i.test(d) ? d : `${d} OFF`);

const textOn = (bg: string): string => (contrastRatio("#FFFFFF", bg) >= contrastRatio("#000000", bg) ? "#FFFFFF" : "#111111");
const phoneLine = (p: FlyerProfile) => [p.phone, p.website.replace(/^https?:\/\//, "").replace(/\/$/, ""), p.address].filter(Boolean).join("  ·  ");

export interface ComposeInput {
  profile: FlyerProfile; campaign: FlyerCampaign; design: FlyerDesign; copy: CopySet;
  templateId: string; palette: FlyerPalette; schemeKey: FlyerScheme; aspect: FlyerAspect; background: BackgroundChoice;
}

export function compose(i: ComposeInput): FlyerSpec {
  const t = templateById(i.templateId);
  const a = t.arrange(i.aspect);
  const { w: W } = ASPECTS[i.aspect];
  const p = i.palette;
  const hasImage = !!i.background.src;
  const darkBase = textOn(p.bg1) === "#FFFFFF";
  // On a picture the words sit on a card, so they stay readable on any image.
  const useCard = hasImage || t.id === "service" || t.id === "trust";
  const ink = useCard ? textOn(darkBase ? "#101018" : "#FFFFFF") : p.text;
  const cardFill = darkBase ? "#101018" : "#FFFFFF";
  let z = 0;
  const layers: Layer[] = [];
  const idn = (s: string) => `${s}${layers.length}`;
  const base = { rotate: 0, locked: false };
  const rect = (b: Box) => ({ x: b.x, y: b.y, w: b.w, h: b.h });

  layers.push({ id: idn("bg"), kind: "background", ...base, x: 0, y: 0, w: 1, h: 1, z: z++, art: t.art, seed: i.background.seed, darken: hasImage ? 0.3 : 0, src: i.background.src, origin: i.background.origin });

  if (a.band) layers.push({ id: idn("band"), kind: "shape", ...base, ...rect(a.band), z: z++, shape: "rect", fill: darkBase ? "#000000" : p.accent, opacity: darkBase ? 0.5 : 0.95, radius: 0 });
  if (a.panel && useCard) layers.push({ id: idn("card"), kind: "shape", ...base, ...rect(a.panel), z: z++, shape: "round", fill: cardFill, opacity: hasImage ? 0.84 : 0.9, radius: 0.04 });

  // The owner's own picture (photo mode) goes in the hero slot. AI or designed art is the background, never the photo.
  if (i.design.mode === "photo" && i.design.photoUrl) {
    layers.push({ id: idn("photo"), kind: "image", ...base, ...rect(a.hero), z: z++, src: i.design.photoUrl, fit: "cover", origin: "photo" });
  }

  const text = (role: TextRole, content: string, b: Box, o: Partial<TextLayer> & { size: number }): void => {
    if (!content.trim()) return;
    layers.push({
      id: idn(role), kind: "text", ...base, ...rect(b), z: z++, role, text: content, colour: ink, align: a.align, weight: 800, upper: false, maxLines: 2, stroke: 0, strokeColour: "#000000",
      ...o,
    });
  };
  const head = Math.round(W * 0.085 * t.headlineScale);
  const sub = Math.round(W * 0.034), body = Math.round(W * 0.03), small = Math.round(W * 0.022);
  const upperHead = t.upper;
  const noStroke = useCard || !hasImage;
  text("headline", i.copy.headline, a.headline, { size: head, maxLines: 3, upper: upperHead, colour: ink, stroke: noStroke ? 0 : 6, strokeColour: darkBase ? "#000000" : "#FFFFFF" });
  text("subheadline", i.copy.subheadline, a.sub, { size: sub, weight: 600, maxLines: 2, colour: ink });
  const offerLine = i.campaign.mainOffer && i.campaign.mainOffer !== i.copy.headline ? i.campaign.mainOffer : "";
  text("offer", offerLine, a.offer, { size: body, weight: 700, maxLines: 2, colour: useCard ? (darkBase ? p.accent : textOn(p.accent) === "#FFFFFF" ? p.accent : ink) : p.accent });
  text("price", i.campaign.price, a.price, { size: Math.round(W * 0.06), weight: 800, maxLines: 1, colour: useCard ? (darkBase ? p.accent : ink) : p.accent });
  const validity = validityText(i.campaign);
  text("dates", validity, a.dates, { size: small + 2, weight: 600, maxLines: 1, colour: ink });

  // Call to action: a pill and its words.
  if (i.copy.cta) {
    layers.push({ id: idn("ctabg"), kind: "shape", ...base, ...rect(a.cta), z: z++, shape: "pill", fill: p.accent, opacity: 1, radius: 0.5 });
    text("cta", i.copy.cta, a.cta, { size: Math.round(W * 0.036), weight: 800, maxLines: 1, align: "center", upper: true, colour: p.accentText });
  }
  // The discount burst, exactly as typed.
  const disc = discountText(i.campaign.discount);
  if (disc) {
    layers.push({ id: idn("burst"), kind: "shape", ...base, ...rect(a.badge), z: z++, shape: "circle", fill: p.accent, opacity: 1, radius: 0 });
    text("badge", disc, { x: a.badge.x + a.badge.w * 0.12, y: a.badge.y + a.badge.h * 0.2, w: a.badge.w * 0.76, h: a.badge.h * 0.6 }, { size: Math.round(W * 0.05), weight: 800, maxLines: 2, align: "center", upper: true, colour: p.accentText });
  }
  text("business", i.profile.businessName, a.business, { size: sub, weight: 800, maxLines: 1, colour: band(a, ink, p, darkBase) });
  text("contact", phoneLine(i.profile), a.contact, { size: small, weight: 600, maxLines: 1, colour: band(a, ink, p, darkBase) });
  text("terms", i.campaign.terms, a.terms, { size: Math.round(W * 0.017), weight: 500, maxLines: 2, colour: band(a, ink, p, darkBase) });

  if (i.profile.logo) layers.push({ id: idn("logo"), kind: "logo", ...base, ...rect(a.logo), z: z++, src: i.profile.logo });

  return { aspect: i.aspect, templateId: t.id, palette: p, schemeKey: i.schemeKey, font: i.design.font, layers, safe: 0.02 };
}

/** Text that sits on a bottom band takes the band's colour; otherwise the usual ink. */
function band(a: { band: Box | null; business: Box }, ink: string, p: FlyerPalette, darkBase: boolean): string {
  if (!a.band || a.business.y < a.band.y) return ink;
  return darkBase ? "#FFFFFF" : p.accentText;
}
