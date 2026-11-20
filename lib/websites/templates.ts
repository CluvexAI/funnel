// Website templates. Each category of the library has three looks, all built from the same section library and design tokens
// (lib/websites/design), plus the hand-built Neon gym design. Nothing here uses a network image. The count the UI shows is
// TEMPLATES.length, so it is always true.

import type { FunnelDoc } from "@/components/builder/model";
import { normalizeSeo, normalizeSite } from "@/components/builder/site-seo";
import { ARCHETYPES, archetypeByKey } from "./design/archetypes";
import { LOOKS, buildSite } from "./design/build";
import { NEON_LIME, neonGymDoc } from "./neon-gym-template";
import type { PageKey } from "./site-plan";

export interface WebsiteTemplate {
  key: string;
  name: string;
  /** One of TEMPLATE_CATEGORIES. */
  category: string;
  look: string;
  accent: string;
  style: "light" | "dark";
  /** What the card says it is: a one-line mood. */
  blurb: string;
  pages: PageKey[];
  build: (name: string, id: string) => FunnelDoc;
}

const SITE_PAGES: PageKey[] = ["home", "about", "services", "gallery", "contact"];

const NEON: WebsiteTemplate = {
  key: "gym-fitness-neon", name: "Gym & Fitness · Neon", category: "Health & Wellness", look: "Neon", accent: NEON_LIME, style: "dark",
  blurb: "Black and lime, built for gyms and studios.", pages: ["home", "about", "services", "gallery", "pricing", "faq", "contact"], build: neonGymDoc,
};

const DESIGNED: WebsiteTemplate[] = ARCHETYPES.flatMap((a) =>
  LOOKS.map((l, i) => ({
    key: `${a.key}-${l.key}`, name: `${a.name} · ${l.name}`, category: a.name, look: l.name, accent: a.accents[i], style: (i === 2 || (i === 0 && a.hero === "split") ? "light" : "dark") as "light" | "dark",
    blurb: a.blurb, pages: SITE_PAGES, build: (name: string, id: string) => buildSite(archetypeByKey(a.key)!, i as 0 | 1 | 2, name, id),
  })),
);

// The hand-built design leads the gallery, then the categories in library order.
export const TEMPLATES: readonly WebsiteTemplate[] = [NEON, ...DESIGNED];

/** The gallery's categories with how many templates each holds. */
export const TEMPLATE_CATEGORIES: readonly { name: string; count: number }[] = ARCHETYPES.map((a) => ({ name: a.name, count: TEMPLATES.filter((t) => t.category === a.name).length }));

export const templateByKey = (key: string): WebsiteTemplate | undefined => TEMPLATES.find((t) => t.key === key);

/** The template's document, with the business name filled in. Facts the owner has not given are plain "Add your ..." placeholders. */
export function templateDoc(t: WebsiteTemplate, name: string, id: string): FunnelDoc {
  const doc = t.build(name, id);
  // Search details written for the template, so a new site never starts without a proper title: "<Business> | <kind of business>" for the
  // home page, and the business profile with just the name. Descriptions come from the page's own text until the owner writes one.
  const home = doc.pages.find((p) => p.id === doc.startPageId) ?? doc.pages[0];
  const businessName = name.trim().slice(0, 80);
  const site = normalizeSite({ businessName, kind: "local", language: "en", ai: { policy: "allow-all" } });
  const seo = normalizeSeo({ title: businessName ? `${businessName} | ${t.category}` : "", description: "", image: "", noindex: false });
  return { ...doc, pages: doc.pages.map((p) => (p.id === home?.id && seo && !p.seo ? { ...p, seo } : p)), ...(site && !doc.site ? { site } : {}) };
}
