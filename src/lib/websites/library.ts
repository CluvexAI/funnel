// The third-party template library: free designs published by their authors. Only the listing is kept here (name, category, licence, and the
// addresses of the author's own thumbnail and live demo); no template files are copied. The editable, built-in designs are in ./templates.

import data from "./library-templates.json";

export interface LibraryTemplate {
  slug: string;
  name: string;
  provider: string;
  /** A key of LIBRARY_CATEGORIES. */
  category: string;
  description: string;
  demoUrl: string;
  /** Empty when the author publishes none. */
  thumbnailUrl: string;
  license: string;
  /** The licence asks for the author's credit to stay on the site. */
  attribution: boolean;
  pages: number;
}

export const LIBRARY_TEMPLATES: readonly LibraryTemplate[] = data;

const LABELS: Record<string, string> = {
  "agency-creative": "Agency & Creative", automotive: "Automotive", "beauty-salon": "Beauty & Salon", blog: "Blog", business: "Business",
  construction: "Construction", ecommerce: "E-commerce", education: "Education", events: "Events", "fitness-sports": "Fitness & Sports",
  "health-medical": "Health & Medical", "interior-design": "Interior Design", "landing-page": "Landing Page", "law-finance": "Law & Finance",
  "music-entertainment": "Music & Entertainment", "nonprofit-charity": "Nonprofit & Charity", other: "Other", "personal-cv": "Personal & CV",
  photography: "Photography", portfolio: "Portfolio", "real-estate": "Real Estate", "restaurant-food": "Restaurant & Food",
  "saas-technology": "SaaS & Technology", travel: "Travel",
};

export const LIBRARY_CATEGORIES: readonly { key: string; label: string }[] = Object.entries(LABELS).map(([key, label]) => ({ key, label }));

export const categoryLabel = (key: string): string => LABELS[key] ?? key;

/** These authors' servers refuse to be shown inside another site, so their demo opens in its own tab. */
const NO_EMBED = new Set(["html5up", "bootstrapmade", "untree", "freehtml5"]);
export const canEmbed = (t: LibraryTemplate): boolean => !NO_EMBED.has(t.provider);

export function searchLibrary(category: string, query: string): LibraryTemplate[] {
  const s = query.trim().toLowerCase();
  return LIBRARY_TEMPLATES.filter((t) => (category === "All" || t.category === category) && (!s || `${t.name} ${categoryLabel(t.category)} ${t.description}`.toLowerCase().includes(s)));
}
