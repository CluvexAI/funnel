// The SEO, AEO and GEO Optimizer: shared types. One set of checks, each tagged seo / aeo / geo, so the three scores are views over the same checks.

export type Status = "pass" | "warn" | "fail" | "unknown";
export type Tag = "seo" | "aeo" | "geo";
export type Category = "citability" | "brand" | "eeat" | "technical" | "schema" | "platform";
export type BusinessType = "local" | "saas" | "ecommerce" | "publisher" | "agency" | "other";
export type Tier = "critical" | "high" | "medium" | "low";

export interface Check {
  id: string;
  label: string;
  category: Category;
  status: Status;
  /** What was found, in plain words. */
  detail: string;
  /** What to do about it (empty when it passes or could not be measured). */
  fix: string;
  /** Weight inside its category. */
  weight: number;
  tags: Tag[];
  impact: 1 | 2 | 3 | 4 | 5;
  effort: 1 | 2 | 3 | 4 | 5;
}

export interface Action { id: string; tier: Tier; title: string; why: string; fix: string; impact: number; effort: number; tags: Tag[]; checkId: string; quickWin: boolean; priority: number }

export type Recipe = "page-title" | "page-description" | "og-image" | "alt-text" | "faq-block" | "site-profile" | "answer-block" | "page-h1" | "intro-answer" | "key-takeaways" | "heading-question";

/** One proposed change to a Website Builder site's draft. A typed patch, never raw HTML. Nothing is applied until a person accepts it. */
export interface Change {
  id: string;
  recipe: Recipe;
  /** The plan item this clears. */
  actionId: string;
  label: string;
  pageId?: string;
  nodeId?: string;
  /** For a page title, description or image: which field. */
  field?: string;
  before: string;
  after: string;
  /** The data the change applies: FAQ pairs, or a business-profile patch. */
  value?: unknown;
  /** The text was written from limited facts: read it before accepting. */
  review?: boolean;
  engine: "built-in" | "claude";
  status: "proposed" | "applied" | "rejected";
}

/** A plan item the app cannot do for the owner (it needs the owner's own accounts, content or time): steps to follow instead. */
export interface GuidedStep { actionId: string; title: string; steps: string[]; href?: string }

export interface FixSet { at: number; siteRev: number; changes: Change[]; guided: GuidedStep[]; engine: "built-in" | "claude"; note: string; appliedAt?: number }

export interface PageRow { url: string; path: string; status: number; title: string; words: number; issues: string[] }
export interface Passage { path: string; heading: string; words: number; score: number; dims: { answer: number; selfContained: number; structure: number; statistics: number; unique: number }; text: string }
export interface CrawlerRow { bot: string; /** blocked = Disallow: / ; partial = some paths disallowed; unknown = robots.txt could not be read. */ status: "allowed" | "partial" | "blocked" | "unknown"; purpose: string; critical: boolean; recommend: string }

export interface Scores {
  geo: number | null;
  seo: number | null;
  aeo: number | null;
  categories: Record<Category, number | null>;
  platforms: Record<"googleAio" | "chatgpt" | "perplexity" | "gemini" | "copilot", number | null>;
}

export interface SeoScan {
  id: string;
  createdAt: number;
  status: "scanning" | "ready" | "failed";
  percent: number;
  stage: string;
  depth: "quick" | "full";
  url: string;
  host: string;
  /** The Website Builder site this was started from, when it was. */
  siteId?: string;
  /** "draft" = a preview of the site's working copy (no network); absent or "live" = the public address was fetched. */
  mode?: "live" | "draft";
  /** The site's revision when a draft scan was made, so fixes can tell whether the site has changed since. */
  siteRev?: number;
  businessType: BusinessType;
  scores: Scores;
  checks: Check[];
  actions: Action[];
  pages: PageRow[];
  passages: { best: Passage[]; weakest: Passage[] };
  crawlers: CrawlerRow[];
  llmsTxt: { present: boolean; score: number; issues: string[]; suggested: string };
  schema: { found: string[]; missing: string[] };
  brand: { sameAs: string[]; wikidata: "found" | "not-found" | "not-checked" };
  /** What could not be read, in words (the report says so instead of guessing). */
  notMeasured: string[];
  summary: string;
  topOpportunities: string[];
  /** Same address scanned before: the earlier scan, for the change since then. */
  /** The proposed fixes for this scan (Website Builder sites only). */
  fixes?: FixSet;
  /** Re-scan this address (quick scan) every month and keep the history. Opt-in; the newest scan carries the flag. */
  auto?: boolean;
  /** The public link is /seo-report/<slug>. Set when the reseller shares the report. */
  slug?: string;
  /** Company, contact person, WhatsApp and phone printed at the end of a shared report, copied from Settings → Branding when it was shared. */
  contact?: { company: string; person: string; whatsapp: string; phone: string };
  previous?: { id: string; createdAt: number; geo: number | null; seo: number | null; aeo: number | null; /** Each check's result then, to show what changed since. */ checks?: { id: string; status: Status }[] };
  error?: string;
}

export const CATEGORY_WEIGHT: Record<Category, number> = { citability: 0.25, brand: 0.2, eeat: 0.2, technical: 0.15, schema: 0.1, platform: 0.1 };
export const CATEGORY_LABEL: Record<Category, string> = { citability: "AI citability", brand: "Brand & entity", eeat: "Content & trust (E-E-A-T)", technical: "Technical foundations", schema: "Structured data", platform: "AI crawler access" };
export const PLATFORM_LABEL = { googleAio: "Google AI Overviews", chatgpt: "ChatGPT", perplexity: "Perplexity", gemini: "Gemini", copilot: "Bing Copilot" } as const;
export const ratingOf = (score: number | null): string => (score === null ? "Not measured" : score >= 90 ? "Excellent" : score >= 75 ? "Good" : score >= 60 ? "Fair" : score >= 40 ? "Poor" : "Critical");
