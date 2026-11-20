// SEO fields of a Website Builder document: one set per page (title, description, share image, hide from search) and one business profile for the
// whole site (name, address, phone, social profiles, what AI crawlers may do). Both are optional, so every older document still works. Everything
// is cleaned when a document is loaded: plain text only, https links only, so what reaches the page head and the JSON-LD is safe to print.

export interface PageSeo { title: string; description: string; image: string; noindex: boolean }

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

export function normalizeSeo(v: unknown): PageSeo | undefined {
  if (!v || typeof v !== "object") return undefined;
  const o = obj(v);
  return { title: cleanText(o.title, TITLE_MAX), description: cleanText(o.description, DESC_MAX), image: cleanUrl(o.image), noindex: o.noindex === true };
}

export function normalizeSite(v: unknown): SiteProfile | undefined {
  if (!v || typeof v !== "object") return undefined;
  const o = obj(v), a = obj(o.address), ai = obj(o.ai);
  const phone = cleanText(o.phone, 30).replace(/[^\d+()\-\s.]/g, "");
  const email = cleanText(o.email, 120);
  return {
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
