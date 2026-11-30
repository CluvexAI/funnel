// Builds a complete multi-page website from a category (archetype), a look, and the business name. A template is nothing but this call.

import { SCHEMA_VERSION, createFunnelDoc, uid, type AnyNode, type FunnelDoc, type PageDoc } from "@/components/builder/model";
import { EMPTY_TRACKING } from "@/components/builder/tracking";
import { fontsOf, type Archetype, type SectionKey } from "./archetypes";
import { makeTheme } from "./kit";
import * as S from "./sections";

/** Looks: 0 uses the category's own hero, 1 is a dark hero, 2 is a light hero with a light footer. Each look uses one of the category's three brand colours. */
export const LOOKS = [
  { key: "classic", name: "Classic" },
  { key: "bold", name: "Bold" },
  { key: "clean", name: "Clean" },
] as const;

const MENU = [{ key: "home", label: "Home" }, { key: "about", label: "About" }, { key: "services", label: "Services" }, { key: "gallery", label: "Gallery" }, { key: "contact", label: "Contact" }];

export function buildSite(a: Archetype, look: 0 | 1 | 2, name: string, id: string): FunnelDoc {
  const businessName = name.trim() || "Your business";
  const theme = makeTheme(a.accents[look], { ...fontsOf(a), pattern: a.pattern });
  const keys = MENU.map((m) => m.key);
  const go = Object.fromEntries(keys.map((k) => [k, uid("page")])) as Record<string, string>;
  const ctx: S.Ctx = { t: theme, go, name: businessName, menu: MENU, c: a.content, footerTone: look === 2 ? "light" : "dark" };

  const hero: "overlay" | "solid" | "split" = look === 2 ? "split" : look === 1 ? (a.hero === "overlay" ? "overlay" : "solid") : a.hero;
  const darkHero = hero !== "split";
  const heroNode = hero === "overlay" ? S.heroOverlay(ctx) : hero === "solid" ? S.heroSolid(ctx) : S.heroSplit(ctx);

  const section = (k: SectionKey): AnyNode => {
    switch (k) {
      case "features": return S.featureGrid(ctx, "light");
      case "services": return S.servicesGrid(ctx, "surface");
      case "steps": return S.steps(ctx, "dark");
      case "about": return S.imageText(ctx, { tone: "light", kicker: "About us", ...a.content.about, button: { label: "Learn more", page: "about" } });
      case "aboutFlip": return S.imageText(ctx, { tone: "surface", flip: true, kicker: "Our approach", title: a.content.features[0][0], text: a.content.features[0][1], bullets: a.content.about.bullets });
      case "pricing": return S.pricingOnImage(ctx);
      case "testimonials": return S.testimonials(ctx, "surface");
      case "gallery": return S.galleryBand(ctx, "light");
      case "team": return S.team(ctx, "light");
      case "faq": return S.faqSection(ctx, "surface");
      default: return S.ctaBand(ctx);
    }
  };

  const layout: Record<string, () => AnyNode[]> = {
    home: () => [heroNode, ...a.home.map(section)],
    about: () => [S.pageTitle(ctx, "About us", "Who we are and how we work."), S.imageText(ctx, { tone: "light", kicker: "Our story", ...a.content.about }), S.featureGrid(ctx, "surface"), S.team(ctx, "light"), S.ctaBand(ctx)],
    services: () => [S.pageTitle(ctx, "Our services", "Everything we offer, in one place."), S.servicesGrid(ctx, "light"), S.steps(ctx, "dark"), S.faqSection(ctx, "surface"), S.ctaBand(ctx)],
    gallery: () => [S.pageTitle(ctx, "Gallery", "A look at our space and our work."), S.galleryBand(ctx, "light"), S.testimonials(ctx, "surface"), S.ctaBand(ctx)],
    contact: () => [S.pageTitle(ctx, "Contact us", "We would love to hear from you."), S.contactSection(ctx), S.faqSection(ctx, "surface")],
  };

  const pages: PageDoc[] = MENU.map((m) => ({
    id: go[m.key], name: m.label, slug: m.key, pageType: "content",
    tree: [S.header(ctx, darkHero && m.key === "home" ? "dark" : "light"), ...layout[m.key](), S.footer(ctx)], popups: [],
  }));

  const base = createFunnelDoc(id, businessName, "navy-violet");
  return {
    ...base, schemaVersion: SCHEMA_VERSION, title: businessName, starterDesign: "custom",
    global: { accent: theme.brand, pageBg: theme.bg, text: theme.text, muted: theme.muted, font: theme.bodyFont, radius: "10px", buttonBg: theme.brand, buttonText: theme.brandContrast },
    pipelineId: null, pages, startPageId: go.home, tracking: { ...EMPTY_TRACKING }, updatedAt: Date.now(),
  };
}
