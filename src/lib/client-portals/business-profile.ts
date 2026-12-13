// Client Portals — 360° business research (runs BEFORE the catalogue is built).
//
// The prompt alone ("Rajdhani chinese") is not enough to know what a business really
// renders. Before stocking a store we look at the business from every side we can reach:
//   1. GMB   — the Google Business Profile category + types (Places API, GOOGLE_MAPS_API_KEY)
//   2. Site  — the business's own website: title, headings, menu/services pages
//   3. Web   — a live web lookup (Perplexity, when PERPLEXITY_API_KEY is set)
// The evidence is merged into a `BusinessProfile`: what the business offers and what it
// does NOT. The catalogue generator is grounded on it, and anything outside it is dropped,
// so a Chinese restaurant is never stocked with dishes (or photos) it doesn't serve.
// Every source is optional and time-boxed; nothing here ever throws.

import { connectorAllowed } from "@/lib/agents/runtime";
import { openAgentCall } from "@/lib/agents/use";
import { modelFetch, runTags } from "@/lib/agents/provider";
import { agentApiKey, agentCanCall } from "@/lib/agents/keys";
import { classifyCategory, type CategoryDef, type CategoryId } from "./categories";
import { searchPlacesFree } from "./places";

export interface BusinessProfile {
  /** GMB primary category as Google shows it ("Chinese restaurant"). Empty when unknown. */
  gmbCategory: string;
  gmbTypes: string[];
  website: string;
  /** What the business actually renders: cuisines, dishes, services, product lines. */
  offerings: string[];
  /** Things the business does NOT offer (never stock these). */
  notOffered: string[];
  summary: string;
  sources: ("prompt" | "gmb" | "website" | "web")[];
  /** 0–1: how much real evidence backs `offerings`. Prompt-only = low. */
  confidence: number;
  /** Category implied by the GMB types, when it differs from the one chosen. */
  gmbCategoryId: CategoryId | null;
  /** Business details found on the Google listing — used to fill the portal's company info. */
  details: { phone: string; address: string; city: string; state: string; zip: string };
  rating?: number | null;
  reviews?: number | null;
}

export interface ResearchInput {
  businessName: string;
  city: string;
  prompt: string;
  cat: CategoryDef;
}

export interface ResearchDeps {
  /** Tests inject evidence instead of hitting the network. */
  gmb?: (q: string) => Promise<GmbEvidence | null>;
  website?: (url: string) => Promise<string>;
  web?: (i: ResearchInput) => Promise<WebEvidence | null>;
  timeoutMs?: number;
}

export interface GmbEvidence {
  name: string;
  primaryType: string;
  primaryTypeDisplay: string;
  types: string[];
  website: string;
  summary: string;
  phone: string;
  address: string;
  city: string;
  state: string;
  zip: string;
  rating?: number | null;
  reviewCount?: number | null;
}
export interface WebEvidence {
  offerings: string[];
  notOffered: string[];
  summary: string;
}

export const RESEARCH_TIMEOUT_MS = 12_000;

// ─── GMB type → portal category ─────────────────────────────────────────────

const TYPE_TO_CATEGORY: [RegExp, CategoryId][] = [
  [/restaurant|cafe|coffee|bakery|bar$|meal_|food|dhaba|sweet|ice_cream|pizza|diner|bistro|caterer/, "restaurant"],
  [/beauty|hair|spa|salon|barber|nail|makeup/, "salon"],
  [/gym|fitness|yoga|sports_club|pilates/, "fitness"],
  [/doctor|dentist|clinic|hospital|physio|health/, "clinic"],
  [/school|university|tutor|coaching_center|educational/, "education"],
  [/real_estate|property/, "property"],
  [/pest/, "pest"],
  [/plumber|electrician|contractor|cleaning|painter|locksmith|moving|home_/, "home"],
  [/store|shop|market|boutique|jewelry|clothing|shoe|electronics|supermarket|grocery/, "retail"],
  [/marketing|advertising|software|consult|agency/, "agency"],
];

export function categoryFromGmbTypes(types: string[]): CategoryId | null {
  for (const t of types) for (const [re, id] of TYPE_TO_CATEGORY) if (re.test(t.toLowerCase())) return id;
  return null;
}

// ─── Evidence collectors (all best-effort) ─────────────────────────────────

const signal = (ms: number) => AbortSignal.timeout(ms);

export interface GmbResult {
  data: GmbEvidence | null;
  /** Why there is no data: missing key, Google refused the key / API, network … (never a secret). */
  error?: string;
}

export async function fetchGmbDetailed(query: string, key = process.env.GOOGLE_MAPS_API_KEY ?? ""): Promise<GmbResult> {
  if (!connectorAllowed("business-profile-inference", "maps")) return { data: null, error: "Google Maps is switched off for the business profile agent (Admin > AI agents > Connectors)." };
  if (!key) return { data: null, error: "GOOGLE_MAPS_API_KEY is not set on the server (restart `npm run dev` after editing .env.local)." };
  if (!query.trim()) return { data: null };
  try {
    const res = await fetch("https://places.googleapis.com/v1/places:searchText", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Goog-Api-Key": key,
        "X-Goog-FieldMask": "places.displayName,places.primaryType,places.primaryTypeDisplayName,places.types,places.websiteUri,places.editorialSummary,places.nationalPhoneNumber,places.addressComponents,places.rating,places.userRatingCount",
      },
      body: JSON.stringify({ textQuery: query, pageSize: 1, languageCode: "en" }),
      cache: "no-store",
      signal: signal(6_000),
    });
    if (!res.ok) {
      let msg = `HTTP ${res.status}`;
      try {
        msg = ((await res.json()) as { error?: { message?: string } }).error?.message ?? msg;
      } catch {
        /* keep the status */
      }
      return { data: null, error: `Google refused the lookup (${msg.slice(0, 160)}). Enable "Places API (New)" for this key and make sure it is not limited to websites only.` };
    }
    const body = (await res.json()) as {
      places?: { displayName?: { text?: string }; primaryType?: string; primaryTypeDisplayName?: { text?: string }; types?: string[]; websiteUri?: string; editorialSummary?: { text?: string }; nationalPhoneNumber?: string; addressComponents?: { longText?: string; types?: string[] }[]; rating?: number; userRatingCount?: number }[];
    };
    const p = body.places?.[0];
    if (!p) return { data: null };
    const comp = (...types: string[]) => {
      for (const t of types) {
        const m = (p.addressComponents ?? []).find((c) => (c.types ?? []).includes(t));
        if (m?.longText) return m.longText;
      }
      return "";
    };
    return {
      data: {
        phone: p.nationalPhoneNumber ?? "",
        address: [comp("street_number"), comp("route"), comp("sublocality_level_1", "sublocality", "neighborhood")].filter(Boolean).join(" "),
        city: comp("locality", "postal_town", "administrative_area_level_2"),
        state: comp("administrative_area_level_1"),
        zip: comp("postal_code"),
        name: p.displayName?.text ?? "",
        primaryType: p.primaryType ?? "",
        primaryTypeDisplay: p.primaryTypeDisplayName?.text ?? "",
        types: p.types ?? [],
        website: p.websiteUri ?? "",
        summary: p.editorialSummary?.text ?? "",
        rating: p.rating ?? null,
        reviewCount: p.userRatingCount ?? null,
      },
    };
  } catch (e) {
    return { data: null, error: `Could not reach Google (${e instanceof Error ? e.message : "network error"}).` };
  }
}

export async function fetchGmb(query: string, key = process.env.GOOGLE_MAPS_API_KEY ?? ""): Promise<GmbEvidence | null> {
  return (await fetchGmbDetailed(query, key)).data;
}

const decode = (s: string) => s.replace(/&amp;/g, "&").replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&nbsp;/g, " ");

/** Title, meta description and headings of the site's home page + up to 2 menu/services pages. */
export async function fetchWebsiteText(url: string): Promise<string> {
  if (!/^https?:\/\//i.test(url)) return "";
  const grab = async (u: string): Promise<{ text: string; links: string[] }> => {
    try {
      const res = await fetch(u, { signal: signal(5_000), redirect: "follow", headers: { "user-agent": "Mozilla/5.0 (compatible; AdollBot/1.0)" } });
      if (!res.ok || !(res.headers.get("content-type") ?? "").includes("html")) return { text: "", links: [] };
      const html = (await res.text()).slice(0, 400_000);
      const pick = (re: RegExp) => [...html.matchAll(re)].map((m) => decode(m[1].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim())).filter(Boolean);
      const title = pick(/<title[^>]*>([\s\S]*?)<\/title>/gi);
      const meta = [...html.matchAll(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)["']/gi)].map((m) => decode(m[1]));
      const heads = pick(/<h[1-3][^>]*>([\s\S]*?)<\/h[1-3]>/gi).slice(0, 40);
      const items = pick(/<li[^>]*>([\s\S]*?)<\/li>/gi).filter((t) => t.length > 2 && t.length < 60).slice(0, 60);
      const links = [...html.matchAll(/<a[^>]+href=["']([^"'#]+)["']/gi)]
        .map((m) => m[1])
        .filter((h) => /menu|service|product|treatment|shop|offer|about/i.test(h))
        .map((h) => {
          try {
            return new URL(h, u).toString();
          } catch {
            return "";
          }
        })
        .filter((h) => h && new URL(h).host === new URL(u).host);
      return { text: [...title, ...meta, ...heads, ...items].join(" | "), links };
    } catch {
      return { text: "", links: [] };
    }
  };
  const home = await grab(url);
  const extra = await Promise.all([...new Set(home.links)].slice(0, 2).map((l) => grab(l)));
  return [home.text, ...extra.map((e) => e.text)].filter(Boolean).join(" || ").slice(0, 6_000);
}

export async function fetchWebEvidence(i: ResearchInput, key = process.env.PERPLEXITY_API_KEY ?? ""): Promise<WebEvidence | null> {
  if (!key.trim() || !connectorAllowed("business-profile-inference", "search")) return null;
  try {
    const res = await fetch("https://api.perplexity.ai/chat/completions", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${key.trim()}` },
      body: JSON.stringify({
        model: "sonar",
        messages: [
          { role: "system", content: 'Return ONLY JSON: {"offerings": string[] (max 15: the exact cuisines, dishes, services or product lines this business really provides), "notOffered": string[] (max 10: common things in this business category that this business does NOT provide), "summary": string (max 200 chars)}. Use only facts found on the web for THIS business; if unsure leave arrays empty.' },
          { role: "user", content: `Business: ${i.businessName}${i.city ? `, ${i.city}` : ""}. Owner's description: ${i.prompt}. Category: ${i.cat.label}.` },
        ],
      }),
      signal: signal(9_000),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
    const text = data.choices?.[0]?.message?.content ?? "";
    const s = text.indexOf("{");
    const e = text.lastIndexOf("}");
    if (s < 0 || e <= s) return null;
    const j = JSON.parse(text.slice(s, e + 1)) as Partial<WebEvidence>;
    const arr = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && !!x.trim()).map((x) => x.trim().slice(0, 60)) : []);
    return { offerings: arr(j.offerings).slice(0, 15), notOffered: arr(j.notOffered).slice(0, 10), summary: typeof j.summary === "string" ? j.summary.slice(0, 200) : "" };
  } catch {
    return null;
  }
}

const PROFILE_AGENT = "business-profile-inference";
export const PROFILE_SYSTEM =
  'Return ONLY JSON {"offerings": string[] (max 15, specific), "notOffered": string[] (max 10), "summary": string (max 200 chars)}. offerings = only what the evidence shows this business provides. notOffered = things a typical business of the same broad category provides that this one clearly does not (e.g. a Chinese-only restaurant does not serve North Indian curries). Never guess beyond the evidence.';

/** Claude reads the raw evidence (GMB + site text) and states what the business really offers. */
export async function synthesize(i: ResearchInput, gmb: GmbEvidence | null, siteText: string): Promise<WebEvidence | null> {
  if (!agentCanCall(PROFILE_AGENT) || (!gmb && !siteText)) return null;
  const key = agentApiKey(PROFILE_AGENT);
  // Prompt additions, model and limit come from the agent's published config (Admin > AI agents); until one is published, today's values.
  const call = openAgentCall(PROFILE_AGENT, { model: process.env.CLAUDE_MODEL || "claude-sonnet-5-5", maxTokens: 700 }, { task: i.businessName, action: "infer_profile" });
  if (call.stopped) return null;
  const started = Date.now();
  try {
    const res = await modelFetch(PROFILE_AGENT, { budgetMs: 9_000 })("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({
        model: call.model,
        max_tokens: call.maxTokens,
        system: call.system(PROFILE_SYSTEM),
        messages: [{ role: "user", content: `Business: ${i.businessName} (${i.city})\nOwner prompt: ${i.prompt}\nGoogle category: ${gmb?.primaryTypeDisplay || "unknown"}; types: ${(gmb?.types ?? []).join(", ")}\nGoogle summary: ${gmb?.summary ?? ""}\nWebsite text: ${siteText}` }],
      }),
      signal: signal(9_000),
    });
    const input = `${i.businessName} (${i.city})`;
    if (!res.ok) { call.log({ input, output: `HTTP ${res.status}`, ok: false, engine: "fallback", fallback: true }); return null; }
    const data = (await res.json()) as { content?: { type: string; text?: string }[]; usage?: { input_tokens?: number; output_tokens?: number } };
    const text = (data.content ?? []).filter((b) => b.type === "text").map((b) => b.text ?? "").join("");
    const usage = { tokensIn: Number(data.usage?.input_tokens) || 0, tokensOut: Number(data.usage?.output_tokens) || 0, latencyMs: Date.now() - started };
    const s = text.indexOf("{");
    const e = text.lastIndexOf("}");
    if (s < 0 || e <= s) { call.log({ input, output: text.slice(0, 500), ok: false, engine: "fallback", fallback: true, ...usage }); return null; }
    const j = JSON.parse(text.slice(s, e + 1)) as Partial<WebEvidence>;
    const arr = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && !!x.trim()).map((x) => x.trim().slice(0, 60)) : []);
    const out = { offerings: arr(j.offerings).slice(0, 15), notOffered: arr(j.notOffered).slice(0, 10), summary: typeof j.summary === "string" ? j.summary.slice(0, 200) : "" };
    call.log({ input, output: JSON.stringify(out).slice(0, 2000), ok: true, ...runTags(res), fallback: false, outcome: "profile inferred", ...usage });
    return out;
  } catch {
    call.log({ input: i.businessName, output: "Could not reach Claude", ok: false, engine: "fallback", fallback: true });
    return null;
  }
}

// ─── Orchestration ──────────────────────────────────────────────────────────

export const uniq = (xs: string[]) => [...new Set(xs.map((x) => x.trim()).filter(Boolean))];

/** Merges the evidence (Google listing, website text, web lookup, Claude synthesis) into one BusinessProfile. */
export function assembleProfile(gmb: GmbEvidence | null, site: string, web: WebEvidence | null, synth: WebEvidence | null, sources: BusinessProfile["sources"]): BusinessProfile {
  const offerings = uniq([...(web?.offerings ?? []), ...(synth?.offerings ?? []), ...(gmb?.primaryTypeDisplay ? [gmb.primaryTypeDisplay] : [])]);
  const evidence = (gmb ? 0.4 : 0) + (site ? 0.25 : 0) + (web || synth ? 0.35 : 0);
  return {
    gmbCategory: gmb?.primaryTypeDisplay ?? "",
    gmbTypes: gmb?.types ?? [],
    website: gmb?.website ?? "",
    offerings,
    notOffered: uniq([...(web?.notOffered ?? []), ...(synth?.notOffered ?? [])]),
    summary: web?.summary || synth?.summary || gmb?.summary || "",
    sources,
    confidence: Math.min(1, evidence),
    gmbCategoryId: gmb ? categoryFromGmbTypes([gmb.primaryType, ...gmb.types].filter(Boolean)) : null,
    details: { phone: gmb?.phone ?? "", address: gmb?.address ?? "", city: gmb?.city ?? "", state: gmb?.state ?? "", zip: gmb?.zip ?? "" },
    rating: gmb?.rating ?? null,
    reviews: gmb?.reviewCount ?? null,
  };
}

export async function researchBusiness(i: ResearchInput, deps: ResearchDeps = {}): Promise<BusinessProfile> {
  const sources: BusinessProfile["sources"] = ["prompt"];
  const run = async (): Promise<BusinessProfile> => {
    const gmb = await (deps.gmb ?? fetchGmb)(`${i.businessName} ${i.city}`.trim());
    if (gmb) sources.push("gmb");
    const site = gmb?.website ? await (deps.website ?? fetchWebsiteText)(gmb.website) : "";
    if (site) sources.push("website");
    const [web, synth] = await Promise.all([(deps.web ?? fetchWebEvidence)(i), deps.web ? Promise.resolve(null) : synthesize(i, gmb, site)]);
    if (web) sources.push("web");

    return assembleProfile(gmb, site, web, synth, sources);
  };
  try {
    return await Promise.race([
      run(),
      new Promise<BusinessProfile>((_, rej) => setTimeout(() => rej(new Error("research timeout")), deps.timeoutMs ?? RESEARCH_TIMEOUT_MS)),
    ]);
  } catch {
    return { gmbCategory: "", gmbTypes: [], website: "", offerings: [], notOffered: [], summary: "", sources, confidence: 0, gmbCategoryId: null, details: { phone: "", address: "", city: "", state: "", zip: "" } };
  }
}

// ─── Using the profile ──────────────────────────────────────────────────────

export type AnalystVerdictLevel = "go" | "warn" | "needs_owner";
export interface AnalystVerdict { level: AnalystVerdictLevel; label: string; reasons: string[] }

/** The Business Analyst 360 verdict, from the evidence only: GO, GO with warnings, or NEEDS OWNER INPUT. */
export function analystVerdict(p: BusinessProfile, chosenCategoryId?: string | null): AnalystVerdict {
  const real = p.sources.filter((x) => x !== "prompt").length;
  if (real === 0 || p.confidence < 0.4 || p.offerings.length === 0) {
    return { level: "needs_owner", label: "Needs owner input", reasons: [real === 0 ? "No Google listing, website or web evidence was found." : "Too little evidence of what the business offers.", "Ask the owner to list the products and services before launch."] };
  }
  const reasons: string[] = [];
  if (p.gmbCategoryId && chosenCategoryId && p.gmbCategoryId !== chosenCategoryId) reasons.push(`Google lists this business as "${p.gmbCategory}", which differs from the chosen category.`);
  if (real === 1) reasons.push("Only one source backs the findings.");
  if (p.confidence < 0.7) reasons.push("Evidence is moderate: check the catalogue after launch.");
  return reasons.length ? { level: "warn", label: "Go, with warnings", reasons } : { level: "go", label: "Go", reasons: ["Google, website and web agree on what the business offers."] };
}

/** Text appended to the catalogue prompt so the model only stocks what the business really offers. */
export function groundingText(p: BusinessProfile | null | undefined): string {
  if (!p || (p.confidence === 0 && !p.offerings.length)) return "";
  return [
    "VERIFIED BUSINESS RESEARCH (from the web and the Google Business Profile) — obey strictly:",
    p.gmbCategory ? `Google category: ${p.gmbCategory}` : "",
    p.offerings.length ? `The business really offers: ${p.offerings.join(", ")}.` : "",
    p.notOffered.length ? `The business does NOT offer (never include): ${p.notOffered.join(", ")}.` : "",
    p.summary ? `About: ${p.summary}` : "",
    "Only list products/services that fit what the business really offers. Leave imageUrl empty.",
  ].filter(Boolean).join("\n");
}

const words = (s: string) => s.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 3);

/** False when a product's name/description names something the research says the business does not offer. */
export function productAllowed(p: BusinessProfile | null | undefined, name: string, description = ""): boolean {
  if (!p || p.notOffered.length === 0) return true;
  const hay = `${name} ${description}`.toLowerCase();
  return !p.notOffered.some((n) => {
    const phrase = n.toLowerCase().trim();
    if (phrase.length > 3 && hay.includes(phrase)) return true;
    const ws = words(phrase);
    return ws.length > 0 && ws.every((w) => hay.includes(w));
  });
}

export function profileDetail(p: BusinessProfile): string {
  if (p.confidence === 0) return "limited online data — built from your description";
  const cat = p.gmbCategory ? `${p.gmbCategory} · ` : "";
  return `${cat}${p.sources.filter((s) => s !== "prompt").join(" + ")}`;
}
void words;

/** Fills the portal's EMPTY company fields from the research. Owner-entered values are never overwritten. */
export function enrichCompanyDetails<T extends { phone: string; website: string; address: string; city: string; state: string; zip: string }>(input: T, p: BusinessProfile): T {
  const pick = (cur: string, found: string) => (cur.trim() ? cur : found);
  return {
    ...input,
    phone: pick(input.phone, p.details.phone),
    website: pick(input.website, p.website),
    address: pick(input.address, p.details.address),
    city: pick(input.city, p.details.city),
    state: pick(input.state, p.details.state),
    zip: pick(input.zip, p.details.zip),
  };
}

// ─── Wizard autofill ────────────────────────────────────────────────────────

export interface BusinessLookup {
  found: boolean;
  name: string;
  /** Portal category: from the Google category, else guessed from the business name. */
  categoryId: CategoryId | null;
  /** Where the category came from. */
  categorySource: "google" | "name" | null;
  /** Google's own label, e.g. "Beauty salon". */
  gmbCategory: string;
  phone: string;
  website: string;
  address: string;
  city: string;
  state: string;
  zip: string;
  /** Why Google gave nothing (shown to the reseller). */
  error?: string;
  /** Address came from the free OpenStreetMap directory instead of Google. */
  addressFrom?: "google" | "osm";
}

/** Lookup for the Create Client Portal wizard: Google listing first; if Google gives nothing, the business name still picks the category and OpenStreetMap still finds the address. */
export async function lookupBusiness(
  query: string,
  deps: { gmb?: (q: string) => Promise<GmbResult>; osm?: (q: string) => Promise<{ address: string; city: string; state: string; zip: string } | null> } = {},
): Promise<BusinessLookup> {
  const q = query.trim().slice(0, 200);
  const out: BusinessLookup = { found: false, name: "", categoryId: null, categorySource: null, gmbCategory: "", phone: "", website: "", address: "", city: "", state: "", zip: "" };
  const g = await (deps.gmb ?? ((x: string) => fetchGmbDetailed(x)))(q);
  if (g.data) {
    const d = g.data;
    const id = categoryFromGmbTypes([d.primaryType, ...d.types].filter(Boolean));
    Object.assign(out, { found: true, name: d.name, gmbCategory: d.primaryTypeDisplay, phone: d.phone, website: d.website, address: d.address, city: d.city, state: d.state, zip: d.zip, addressFrom: "google" as const });
    if (id) Object.assign(out, { categoryId: id, categorySource: "google" as const });
  } else if (g.error) {
    out.error = g.error;
  }
  if (!out.categoryId) {
    const byName = classifyCategory(q);
    if (byName) Object.assign(out, { categoryId: byName, categorySource: "name" as const });
  }
  if (!out.address && !out.city) {
    const osm = await (deps.osm ?? osmAddress)(q);
    if (osm) Object.assign(out, { ...osm, addressFrom: "osm" as const, found: true });
  }
  return out;
}

async function osmAddress(q: string): Promise<{ address: string; city: string; state: string; zip: string } | null> {
  // Long "name, area, town" strings often miss in OSM — retry with just the area parts.
  const parts = q.split(",").map((x) => x.trim()).filter(Boolean);
  const tries = [q, ...(parts.length > 1 ? [parts.slice(1).join(", ")] : [])];
  for (const t of tries) {
    try {
      const r = await searchPlacesFree(t);
      const p = r.suggestions[0];
      if (p) return { address: p.address, city: p.city, state: p.state, zip: p.zip };
    } catch {
      /* next */
    }
  }
  return null;
}
