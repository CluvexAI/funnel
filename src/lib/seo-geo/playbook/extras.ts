// The guide's working data, kept by the reseller or owner themselves: keyword list, the AI questions they track and what the engines answered, link data pasted
// from a backlink tool, the brand brief and the named experts. No vendor data is fetched here: volumes and link lists are typed or pasted in, and everything below
// only counts, compares and formats what was entered. No Node-only imports: the browser uses these too, to show results as the person types. Cleaners rebuild each list from known fields, so nothing from the browser is stored as it came.

export type KeywordIntent = "buying" | "comparing" | "learning";
export interface Keyword { id: string; term: string; intent: KeywordIntent; volume: number | null; page: string; note: string }
export type PromptTag = "discovery" | "price" | "comparison" | "brand" | "local";
export interface Prompt { id: string; q: string; tag: PromptTag }
export type Engine = "chatgpt" | "perplexity" | "google" | "gemini" | "copilot" | "other";
export type Outcome = "linked" | "mentioned" | "absent";
export interface Run { id: string; date: string; engine: Engine; promptId: string; outcome: Outcome; sources: string[]; named: string[] }
export interface Mention { id: string; url: string; linked: boolean; date: string; note: string }
export interface LinkData { ours: string[]; theirs: { name: string; domains: string[] }[]; mentions: Mention[] }
export interface Brief { name: string; category: string; whom: string; where: string; differentiators: { text: string; proof: string }[]; not: string; short: string; long: string }
export interface Person { id: string; name: string; role: string; bio: string; credentials: string; photo: string; sameAs: string[]; reviewer: boolean }
export interface Extras { keywords: Keyword[]; prompts: Prompt[]; runs: Run[]; links: LinkData; brief: Brief; people: Person[] }

export const EMPTY_EXTRAS: Extras = { keywords: [], prompts: [], runs: [], links: { ours: [], theirs: [], mentions: [] }, brief: { name: "", category: "", whom: "", where: "", differentiators: [], not: "", short: "", long: "" }, people: [] };

const INTENTS: readonly KeywordIntent[] = ["buying", "comparing", "learning"];
const TAGS: readonly PromptTag[] = ["discovery", "price", "comparison", "brand", "local"];
export const ENGINES: readonly Engine[] = ["chatgpt", "perplexity", "google", "gemini", "copilot", "other"];
const OUTCOMES: readonly Outcome[] = ["linked", "mentioned", "absent"];
export const ENGINE_LABEL: Record<Engine, string> = { chatgpt: "ChatGPT", perplexity: "Perplexity", google: "Google AI", gemini: "Gemini", copilot: "Copilot", other: "Other" };

const rec = (v: unknown): Record<string, unknown> => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const txt = (v: unknown, max: number): string => (typeof v === "string" ? v.replace(/[<>]/g, "").replace(/\s+/g, " ").trim().slice(0, max) : "");
const id = (v: unknown, p: string): string => (typeof v === "string" && /^[a-z]{1,3}_[A-Za-z0-9_-]{6,20}$/.test(v) ? v : `${p}_${Math.random().toString(36).slice(2, 10).padEnd(8, "0")}`);
const date = (v: unknown): string => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : new Date().toISOString().slice(0, 10));
const pick = <T extends string>(v: unknown, set: readonly T[], d: T): T => (set.includes(v as T) ? (v as T) : d);

/** A bare domain from an address or a domain: lower case, no scheme, www or path. "" when it is not a domain. */
export function domainOf(v: unknown): string {
  const s = txt(v, 300).toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/[/?#].*$/, "").replace(/:\d+$/, "");
  return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(s) ? s : "";
}
const domains = (v: unknown, max: number): string[] => [...new Set(arr(v).map(domainOf).filter(Boolean))].slice(0, max);
const urlOf = (v: unknown): string => { const s = txt(v, 500); return /^https?:\/\/[^\s]+$/i.test(s) ? s : ""; };

export const CLEAN: Record<keyof Extras, (v: unknown) => Extras[keyof Extras]> = {
  keywords: (v) => arr(v).slice(0, 80).map((x) => { const o = rec(x); const vol = typeof o.volume === "number" && o.volume >= 0 && o.volume < 1e9 ? Math.round(o.volume) : null; return { id: id(o.id, "kw"), term: txt(o.term, 100), intent: pick(o.intent, INTENTS, "buying"), volume: vol, page: txt(o.page, 200), note: txt(o.note, 200) }; }).filter((k) => k.term.length >= 2),
  prompts: (v) => arr(v).slice(0, 30).map((x) => { const o = rec(x); return { id: id(o.id, "pr"), q: txt(o.q, 200), tag: pick(o.tag, TAGS, "discovery") }; }).filter((p) => p.q.length >= 5),
  runs: (v) => arr(v).slice(-600).map((x) => { const o = rec(x); return { id: id(o.id, "rn"), date: date(o.date), engine: pick(o.engine, ENGINES, "other"), promptId: txt(o.promptId, 40), outcome: pick(o.outcome, OUTCOMES, "absent"), sources: domains(o.sources, 12), named: arr(o.named).map((n) => txt(n, 80)).filter(Boolean).slice(0, 8) }; }).filter((r) => r.promptId),
  links: (v) => { const o = rec(v); return { ours: domains(o.ours, 3000), theirs: arr(o.theirs).slice(0, 3).map((t) => ({ name: txt(rec(t).name, 80), domains: domains(rec(t).domains, 3000) })).filter((t) => t.name), mentions: arr(o.mentions).slice(0, 100).map((m) => { const r = rec(m); return { id: id(r.id, "mn"), url: urlOf(r.url), linked: r.linked === true, date: date(r.date), note: txt(r.note, 200) }; }).filter((m) => m.url) }; },
  brief: (v) => { const o = rec(v); return { name: txt(o.name, 100), category: txt(o.category, 100), whom: txt(o.whom, 150), where: txt(o.where, 100), differentiators: arr(o.differentiators).slice(0, 5).map((d) => ({ text: txt(rec(d).text, 160), proof: txt(rec(d).proof, 200) })).filter((d) => d.text), not: txt(o.not, 300), short: txt(o.short, 400), long: txt(o.long, 800) }; },
  people: (v) => arr(v).slice(0, 12).map((x) => { const o = rec(x); return { id: id(o.id, "pe"), name: txt(o.name, 80), role: txt(o.role, 100), bio: txt(o.bio, 600), credentials: txt(o.credentials, 300), photo: urlOf(o.photo), sameAs: arr(o.sameAs).map(urlOf).filter(Boolean).slice(0, 6), reviewer: o.reviewer === true }; }).filter((p) => p.name.length >= 2),
};

export const withExtras = (raw: unknown): Extras => {
  const o = rec(raw);
  return { keywords: CLEAN.keywords(o.keywords) as Keyword[], prompts: CLEAN.prompts(o.prompts) as Prompt[], runs: CLEAN.runs(o.runs) as Run[], links: CLEAN.links(o.links) as LinkData, brief: CLEAN.brief(o.brief) as Brief, people: CLEAN.people(o.people) as Person[] };
};

// ---- Keywords -------------------------------------------------------------------------------------------------------------------------------------------

/** Searches with no page, and pages that more than one search points at (they compete with each other). */
export function keywordGaps(ks: Keyword[]): { noPage: Keyword[]; shared: { page: string; terms: string[] }[] } {
  const byPage = new Map<string, string[]>();
  for (const k of ks) if (k.page) byPage.set(k.page.toLowerCase().replace(/\/+$/, ""), [...(byPage.get(k.page.toLowerCase().replace(/\/+$/, "")) ?? []), k.term]);
  return { noPage: ks.filter((k) => !k.page), shared: [...byPage.entries()].filter(([, t]) => t.length > 1).map(([page, terms]) => ({ page, terms })) };
}

/** Reads pasted lines "term, volume" or "term<TAB>volume" (as exported from a keyword tool) into keywords. A line without a number is just a term. */
export function parseKeywordPaste(text: string): Keyword[] {
  const rows = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).slice(0, 80).map((l) => {
    const m = /^(.*?)[\t,;]\s*([\d.,]+)\s*$/.exec(l);
    const volume = m ? Math.round(Number(m[2].replace(/,/g, ""))) : null;
    return { term: (m ? m[1] : l).replace(/^["']|["']$/g, ""), intent: /\b(buy|price|cost|near me|book|hire|quote|cheap|best)\b/i.test(l) ? "buying" : /\b(vs|versus|compare|alternative|review)\b/i.test(l) ? "comparing" : "learning", volume: volume !== null && Number.isFinite(volume) ? volume : null, page: "", note: "" };
  });
  return CLEAN.keywords(rows) as Keyword[];
}

// ---- AI visibility --------------------------------------------------------------------------------------------------------------------------------------

export interface Visibility { runs: number; linked: number; mentioned: number; absent: number; rate: number; linkRate: number }
const tally = (rs: Run[]): Visibility => {
  const linked = rs.filter((r) => r.outcome === "linked").length, mentioned = rs.filter((r) => r.outcome === "mentioned").length, absent = rs.filter((r) => r.outcome === "absent").length;
  const n = rs.length;
  return { runs: n, linked, mentioned, absent, rate: n ? Math.round(((linked + mentioned) / n) * 100) : 0, linkRate: n ? Math.round((linked / n) * 100) : 0 };
};
/** Share of answers that mention or link the business, overall and by engine, tag and month. A small sample says so instead of showing a trend. */
export function visibility(runs: Run[], prompts: Prompt[]): { all: Visibility; byEngine: { engine: Engine; v: Visibility }[]; byTag: { tag: PromptTag; v: Visibility }[]; byMonth: { month: string; v: Visibility }[]; small: boolean } {
  const tagOf = new Map(prompts.map((p) => [p.id, p.tag]));
  const months = [...new Set(runs.map((r) => r.date.slice(0, 7)))].sort();
  return {
    all: tally(runs),
    byEngine: ENGINES.filter((e) => runs.some((r) => r.engine === e)).map((engine) => ({ engine, v: tally(runs.filter((r) => r.engine === engine)) })),
    byTag: TAGS.filter((t) => runs.some((r) => tagOf.get(r.promptId) === t)).map((tag) => ({ tag, v: tally(runs.filter((r) => tagOf.get(r.promptId) === tag)) })),
    byMonth: months.map((month) => ({ month, v: tally(runs.filter((r) => r.date.startsWith(month))) })),
    small: runs.length < 20,
  };
}

export type SourceKind = "social" | "video" | "forum" | "reference" | "reviews" | "news" | "directory" | "competitor" | "other";
export const SOURCE_LABEL: Record<SourceKind, string> = { social: "Social", video: "Video", forum: "Forums and Q&A", reference: "Reference", reviews: "Review sites", news: "News and media", directory: "Directories and lists", competitor: "Competitors", other: "Other sites" };
/** Which kind of site a domain is, by name. A guess to group by, not a fact about the site. */
export function sourceKind(domain: string, competitors: string[] = []): SourceKind {
  const d = domain.toLowerCase();
  if (competitors.some((c) => c && (d === c || d.endsWith(`.${c}`)))) return "competitor";
  if (/(facebook|instagram|linkedin|twitter|x|tiktok|pinterest)\.com$/.test(d)) return "social";
  if (/(youtube\.com|youtu\.be|vimeo\.com)$/.test(d)) return "video";
  if (/(reddit|quora|stackexchange|stackoverflow|medium)\.com$|forum|community/.test(d)) return "forum";
  if (/(wikipedia|wikidata|britannica)\.org$|\.gov(\.|$)|\.edu(\.|$)|\.ac\./.test(d)) return "reference";
  if (/(trustpilot|g2|capterra|yelp|tripadvisor|glassdoor|mouthshut|sitejabber|google)\.com$|reviews?/.test(d)) return "reviews";
  if (/news|times|post|herald|tribune|journal|magazine|today|express|hindu|ndtv|bbc|cnn|forbes/.test(d)) return "news";
  if (/justdial|sulekha|indiamart|yellowpages|clutch|thumbtack|angi|bark|directory|listing|list/.test(d)) return "directory";
  return "other";
}
/** The sites the engines named for the tracked questions, grouped by kind, most often named first. */
export function sourceMap(runs: Run[], competitors: string[] = []): { kind: SourceKind; domains: { domain: string; n: number }[] }[] {
  const count = new Map<string, number>();
  for (const r of runs) for (const s of r.sources) count.set(s, (count.get(s) ?? 0) + 1);
  const comp = competitors.map(domainOf).filter(Boolean);
  const groups = new Map<SourceKind, { domain: string; n: number }[]>();
  for (const [domain, n] of count) { const k = sourceKind(domain, comp); groups.set(k, [...(groups.get(k) ?? []), { domain, n }]); }
  return [...groups.entries()].map(([kind, ds]) => ({ kind, domains: ds.sort((a, b) => b.n - a.n).slice(0, 8) })).sort((a, b) => b.domains.reduce((s, d) => s + d.n, 0) - a.domains.reduce((s, d) => s + d.n, 0));
}

// ---- Links ----------------------------------------------------------------------------------------------------------------------------------------------

/** Domains that link to a competitor but not to you, ranked by how many of the competitors they link to. This is the "link gap" from lists the owner pasted. */
export function linkGap(ours: string[], theirs: { name: string; domains: string[] }[]): { domain: string; links: string[] }[] {
  const have = new Set(ours);
  const by = new Map<string, string[]>();
  for (const t of theirs) for (const d of t.domains) if (!have.has(d)) by.set(d, [...(by.get(d) ?? []), t.name]);
  return [...by.entries()].map(([domain, links]) => ({ domain, links })).sort((a, b) => b.links.length - a.links.length || a.domain.localeCompare(b.domain)).slice(0, 200);
}
/** Reads a pasted list (one address or domain per line, or a CSV with the domain first) into domains. */
export const parseDomains = (text: string): string[] => domains(text.split(/\r?\n/).map((l) => l.split(/[,\t;]/)[0]), 3000);

// ---- Brand and people -----------------------------------------------------------------------------------------------------------------------------------

/** The one-line definition: "<Name> is a <category> that ... for <whom> in <where>." Only what was filled in; empty when the name or category is missing. */
export function definitionLine(b: Brief): string {
  if (!b.name || !b.category) return "";
  return `${b.name} is ${/^[aeiou]/i.test(b.category) ? "an" : "a"} ${b.category}${b.whom ? ` for ${b.whom}` : ""}${b.where ? ` in ${b.where}` : ""}.`;
}
/** What is missing from the brief, in plain words. */
export function briefGaps(b: Brief): string[] {
  const g: string[] = [];
  if (!b.name) g.push("the business name");
  if (!b.category) g.push("what kind of business it is");
  if (!b.whom) g.push("who it serves");
  if (!b.where) g.push("where it works");
  if (b.differentiators.length < 3) g.push(`${3 - b.differentiators.length} more differentiator${3 - b.differentiators.length === 1 ? "" : "s"}`);
  const noProof = b.differentiators.filter((d) => !d.proof).length;
  if (noProof) g.push(`proof for ${noProof} differentiator${noProof === 1 ? "" : "s"}`);
  return g;
}
export const briefComplete = (b: Brief): boolean => briefGaps(b).length === 0;

/** Person markup for one named expert. Only fields that were filled in. */
export function personJsonLd(p: Person, orgName = ""): Record<string, unknown> {
  return {
    "@context": "https://schema.org", "@type": "Person", name: p.name,
    ...(p.role ? { jobTitle: p.role } : {}), ...(p.bio ? { description: p.bio } : {}), ...(p.photo ? { image: p.photo } : {}),
    ...(p.sameAs.length ? { sameAs: p.sameAs } : {}), ...(orgName ? { worksFor: { "@type": "Organization", name: orgName } } : {}),
    ...(p.credentials ? { hasCredential: p.credentials.split(/[;\n]/).map((c) => c.trim()).filter(Boolean).map((c) => ({ "@type": "EducationalOccupationalCredential", name: c })) } : {}),
  };
}
/** An author box a person can paste under a page. Plain HTML, escaped. */
export function authorBoxHtml(p: Person): string {
  const e = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  return `<div class="author-box">${p.photo ? `<img src="${e(p.photo)}" alt="${e(p.name)}" width="64" height="64">` : ""}<p><strong>${p.reviewer ? "Reviewed by" : "Written by"} ${e(p.name)}</strong>${p.role ? `, ${e(p.role)}` : ""}</p>${p.bio ? `<p>${e(p.bio)}</p>` : ""}${p.credentials ? `<p>${e(p.credentials)}</p>` : ""}</div>`;
}

// ---- Steps these data complete -------------------------------------------------------------------------------------------------------------------------------

/** Playbook steps that the entered data completes by itself. The same rules in one place, so the guide and its tests agree. */
export function signals(x: Extras): Record<string, boolean> {
  const v = visibility(x.runs, x.prompts);
  const gaps = keywordGaps(x.keywords);
  const byPrompt = new Set(x.runs.map((r) => r.promptId));
  return {
    "money-keywords": x.keywords.length >= 10,
    "map-keywords": x.keywords.length >= 3 && gaps.noPage.length === 0 && gaps.shared.length === 0,
    prompts: x.prompts.length >= 10,
    "baseline-ai": x.prompts.length >= 5 && x.prompts.slice(0, 5).every((p) => byPrompt.has(p.id)) && v.byEngine.length >= 2,
    "monthly-ai": v.byMonth.length >= 2,
    "brand-brief": briefComplete(x.brief) && !!x.brief.short,
    "people-schema": x.people.length > 0 && x.people.every((p) => p.sameAs.length > 0),
    mentions: x.links.mentions.length >= 3,
    "source-map": x.runs.some((r) => r.sources.length > 0),
  };
}
