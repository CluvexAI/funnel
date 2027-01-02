// SEO fields of a Website Builder document: one set per page (title, description, share image, hide from search) and one business profile for the
// whole site (name, address, phone, social profiles, what AI crawlers may do). Both are optional, so every older document still works. Everything
// is cleaned when a document is loaded: plain text only, https links only, so what reaches the page head and the JSON-LD is safe to print.

/** What a page says it is, for structured data. "" = an ordinary page. */
export type PageSchema = "" | "about" | "contact" | "article" | "service" | "localbusiness" | "organization" | "product" | "event";
export const PAGE_SCHEMAS: Array<{ key: PageSchema; label: string }> = [
  { key: "", label: "Standard page" }, { key: "localbusiness", label: "Local business" }, { key: "organization", label: "Organization" }, { key: "product", label: "Product" },
  { key: "article", label: "Article or blog post" }, { key: "event", label: "Event" }, { key: "about", label: "About page" }, { key: "contact", label: "Contact page" }, { key: "service", label: "Service" },
];

/** A block of structured data the owner builds by hand: a type (LocalBusiness, Product, …) and the properties they fill in. */
export const BLOCK_TYPES = ["LocalBusiness", "Organization", "Product", "Article", "Event", "Service", "Person"] as const;
export type BlockType = (typeof BLOCK_TYPES)[number];
export const BLOCK_TYPE_LABEL: Record<BlockType, string> = { LocalBusiness: "Local business", Organization: "Organization", Product: "Product", Article: "Article or blog post", Event: "Event", Service: "Service", Person: "Person" };
/** The properties a new block starts with, so nobody has to know the schema.org names. */
export const BLOCK_DEFAULTS: Record<BlockType, string[]> = {
  LocalBusiness: ["name", "description", "telephone", "priceRange", "image", "url", "address"],
  Organization: ["name", "description", "url", "logo", "email", "telephone"],
  Product: ["name", "description", "image", "sku", "brand"],
  Article: ["headline", "description", "image", "author", "datePublished"],
  Event: ["name", "description", "startDate", "endDate", "location", "image"],
  Service: ["name", "description", "serviceType", "areaServed", "url"],
  Person: ["name", "jobTitle", "url", "image"],
};
export interface BlockProp { name: string; value: string }
export interface SchemaBlock { type: BlockType; props: BlockProp[] }
export const BLOCK_MAX = 6, BLOCK_PROP_MAX = 20;
/** Properties whose value is a web address: kept only when it is a real https link (or one of this platform's uploads). */
export const URL_PROPS = new Set(["image", "url", "logo", "sameAs"]);
export interface Faq { q: string; a: string }
export const FAQ_MAX = 12;

export interface PageSeo {
  title: string; description: string; image: string; noindex: boolean;
  /** The rest are written only when set. */
  noSitemap?: boolean;
  lang?: string;
  /** Social sharing text of its own; missing = the search title and description. */
  ogTitle?: string;
  ogDescription?: string;
  schema?: PageSchema;
  showUpdated?: boolean;
  faqs?: Faq[];
  /** Structured data the owner built by hand (Structured data tab, "Build structured data"). */
  blocks?: SchemaBlock[];
}

export type SiteKind = "local" | "saas" | "store" | "publisher" | "agency" | "other";
export const SITE_KINDS: readonly SiteKind[] = ["local", "saas", "store", "publisher", "agency", "other"];
export const SITE_KIND_LABEL: Record<SiteKind, string> = { local: "Local business", saas: "Software / app", store: "Online store", publisher: "Blog or publisher", agency: "Agency or consultant", other: "Other" };

export type AiPolicy = "allow-all" | "search-only" | "block-training";
export const AI_POLICIES: readonly AiPolicy[] = ["allow-all", "search-only", "block-training"];
export const AI_POLICY_LABEL: Record<AiPolicy, { name: string; text: string }> = {
  "allow-all": { name: "Allow all AI crawlers (recommended)", text: "ChatGPT, Claude, Perplexity and Gemini can read the site, so it can be quoted in their answers." },
  "search-only": { name: "AI search only", text: "AI search tools can read the site; crawlers that only collect training data are blocked." },
  "block-training": { name: "Block AI training crawlers", text: "Same as AI search only: training-only crawlers are blocked. Search crawlers stay allowed so the site can still appear in answers." },
};

export interface SiteProfile {
  businessName: string;
  kind: SiteKind;
  language: string;
  logo: string;
  phone: string;
  email: string;
  address: { street: string; city: string; region: string; postalCode: string; country: string };
  hours: string;
  /** Official profiles: Google Business Profile, Facebook, Instagram, LinkedIn, YouTube, Wikipedia. */
  sameAs: string[];
  foundingYear: string;
  ai: { policy: AiPolicy };
  /** The same site in other languages: each one a language code and the address of that version. Becomes hreflang links. */
  languages: { code: string; url: string }[];
  /** Site-wide search defaults, written only when set. */
  titleSuffix?: string;
  description?: string;
  image?: string;
  twitter?: string;
  /** The whole site is kept out of search engines. */
  hidden?: boolean;
}

export const TITLE_MAX = 70, DESC_MAX = 170;

export const EMPTY_PROFILE: SiteProfile = {
  businessName: "", kind: "local", language: "en", logo: "", phone: "", email: "", address: { street: "", city: "", region: "", postalCode: "", country: "" }, hours: "", sameAs: [], foundingYear: "", ai: { policy: "allow-all" }, languages: [],
};

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
/** Plain text: markup characters removed, whitespace collapsed, cut to `max`. */
export const cleanText = (v: unknown, max: number): string => (typeof v === "string" ? v.replace(/[<>]/g, "").replace(/\s+/g, " ").trim().slice(0, max) : "");
/** An https address, or one of this platform's own upload paths. Anything else is dropped. */
export const cleanUrl = (v: unknown): string => {
  if (typeof v !== "string") return "";
  const s = v.trim().slice(0, 600);
  if (/^\/api\/uploads\/[A-Za-z0-9._\-/]+$/.test(s)) return s;
  try { const u = new URL(s); return u.protocol === "https:" && !u.username && !u.password ? u.toString() : ""; } catch { return ""; }
};

const LANG_RE = /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})?$/;
/** Only the fields that have something in them, so older documents stay as they were. */
const filled = <T extends object>(o: T): Partial<T> => Object.fromEntries(Object.entries(o).filter(([, x]) => (Array.isArray(x) ? x.length : x))) as Partial<T>;
const PROP_NAME = /^[A-Za-z][A-Za-z0-9]{0,39}$/;
export const normalizeBlocks = (v: unknown): SchemaBlock[] => (Array.isArray(v) ? v : []).flatMap((x) => {
  const b = obj(x);
  if (!BLOCK_TYPES.includes(b.type as BlockType)) return [];
  const props = (Array.isArray(b.props) ? b.props : []).flatMap((p) => {
    const o = obj(p);
    const name = String(o.name ?? "").trim();
    if (!PROP_NAME.test(name)) return [];
    const value = URL_PROPS.has(name) ? cleanUrl(o.value) : cleanText(o.value, 500);
    return value ? [{ name, value }] : [];
  }).slice(0, BLOCK_PROP_MAX);
  return props.length ? [{ type: b.type as BlockType, props }] : [];
}).slice(0, BLOCK_MAX);
export const normalizeFaqs = (v: unknown): Faq[] => (Array.isArray(v) ? v : []).flatMap((x) => { const f = obj(x); const q = cleanText(f.q, 200), a = cleanText(f.a, 600); return q && a ? [{ q, a }] : []; }).slice(0, FAQ_MAX);

/** An owner's own <meta name="…" content="…"> tag, for example a search engine's verification code. */
export interface MetaTag { name: string; content: string }
export const META_MAX = 20;
const META_NAME = /^[A-Za-z0-9._:-]{1,60}$/;
/** Tags the platform writes itself, from the page's search and social settings. */
export const isReservedMeta = (name: string): boolean => /^(description|robots|viewport)$|^(og|twitter):/i.test(name.trim());
export const normalizeMeta = (v: unknown): MetaTag[] => (Array.isArray(v) ? v : []).flatMap((x) => {
  const t = obj(x);
  const name = String(t.name ?? "").trim(), content = cleanText(t.content, 500);
  return META_NAME.test(name) && !isReservedMeta(name) && content ? [{ name, content }] : [];
}).slice(0, META_MAX);

export function normalizeSeo(v: unknown): PageSeo | undefined {
  if (!v || typeof v !== "object") return undefined;
  const o = obj(v);
  return {
    title: cleanText(o.title, TITLE_MAX), description: cleanText(o.description, DESC_MAX), image: cleanUrl(o.image), noindex: o.noindex === true,
    ...filled({
      noSitemap: o.noSitemap === true, lang: LANG_RE.test(String(o.lang ?? "")) ? String(o.lang) : "",
      ogTitle: cleanText(o.ogTitle, TITLE_MAX), ogDescription: cleanText(o.ogDescription, DESC_MAX),
      schema: PAGE_SCHEMAS.some((s) => s.key === o.schema) ? (o.schema as PageSchema) : "", showUpdated: o.showUpdated === true, faqs: normalizeFaqs(o.faqs), blocks: normalizeBlocks(o.blocks),
    }),
  };
}

export function normalizeSite(v: unknown): SiteProfile | undefined {
  if (!v || typeof v !== "object") return undefined;
  const o = obj(v), a = obj(o.address), ai = obj(o.ai);
  const phone = cleanText(o.phone, 30).replace(/[^\d+()\-\s.]/g, "");
  const email = cleanText(o.email, 120);
  return {
    ...filled({
      titleSuffix: cleanText(o.titleSuffix, 40), description: cleanText(o.description, DESC_MAX), image: cleanUrl(o.image),
      twitter: /^@?[A-Za-z0-9_]{1,15}$/.test(String(o.twitter ?? "")) ? `@${String(o.twitter).replace(/^@/, "")}` : "", hidden: o.hidden === true,
    }),
    businessName: cleanText(o.businessName, 80),
    kind: SITE_KINDS.includes(o.kind as SiteKind) ? (o.kind as SiteKind) : "local",
    language: /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})?$/.test(String(o.language ?? "")) ? String(o.language) : "en",
    logo: cleanUrl(o.logo),
    phone,
    email: /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : "",
    address: { street: cleanText(a.street, 120), city: cleanText(a.city, 80), region: cleanText(a.region, 80), postalCode: cleanText(a.postalCode, 20), country: cleanText(a.country, 60) },
    hours: cleanText(o.hours, 160),
    sameAs: [...new Set((Array.isArray(o.sameAs) ? o.sameAs : []).map(cleanUrl).filter(Boolean))].slice(0, 12),
    foundingYear: /^(1[89]|20)\d{2}$/.test(String(o.foundingYear ?? "")) ? String(o.foundingYear) : "",
    ai: { policy: AI_POLICIES.includes(ai.policy as AiPolicy) ? (ai.policy as AiPolicy) : "allow-all" },
    languages: (Array.isArray(o.languages) ? o.languages : []).flatMap((x) => { const l = obj(x); const code = String(l.code ?? ""); const url = cleanUrl(l.url); return /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})?$/.test(code) && url && !url.startsWith("/") ? [{ code, url }] : []; }).slice(0, 12),
  };
}
