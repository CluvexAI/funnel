// Money keywords (guided optimization playbook, section 11). Pure: it generates ideas from what the owner told us, classifies them, scores them ONLY when measured
// data (volume, cost per click, difficulty) is supplied, groups them into one page per search, and maps them to the site's pages. Without measured data every row
// is labelled "idea: volume not measured" and carries no score: a volume is never invented.

import { tokens } from "../content/build";

export type KwIntent = "transactional" | "local" | "commercial" | "informational" | "navigational";
export type Bucket = "money" | "longtail" | "support" | "brand" | "comparison";
export type Action = "optimise" | "create" | "faq";

export interface Measured { volume: number | null; cpc: number | null; difficulty: number | null; intent?: KwIntent | null }
export interface KwRow {
  term: string;
  intent: KwIntent;
  /** True when volume, cost per click or difficulty came from a data source. Ideas have none and no score. */
  measured: boolean;
  volume: number | null;
  cpc: number | null;
  difficulty: number | null;
  fit: number;
  score: number | null;
  bucket: Bucket;
  cluster: string;
  page: string;
  action: Action;
  note: string;
}

export interface PlanInput {
  seeds: string[];
  services: string[];
  city: string;
  audience: string;
  brand: string;
  competitors: string[];
  /** Measured rows from a data source, merged by term. */
  data?: ({ term: string } & Measured)[];
  /** The site's pages, to map searches to. */
  pages?: { url: string; title: string }[];
  /** 0 to 100, how strong the site's domain is. Weak domains get a stronger difficulty penalty. */
  domainStrength?: number | null;
}

const WEIGHT: Record<KwIntent, number> = { transactional: 1, local: 0.9, commercial: 0.8, informational: 0.3, navigational: 0 };
const QUESTION = /^(how|what|why|when|where|which|who|can|does|do|is|are|should|will)\b/i;
const clean = (s: string): string => s.toLowerCase().replace(/[^\p{L}\p{N}\s'-]/gu, " ").replace(/\s+/g, " ").trim();

/** What a search is after, from its words. A guess to sort by. */
export function intentOf(term: string, o: { city?: string; brand?: string } = {}): KwIntent {
  const t = clean(term);
  const brand = clean(o.brand ?? "");
  if (brand && brand.length >= 3 && t.includes(brand) && !/\b(vs|versus|alternative|compare)\b/.test(t)) return "navigational";
  if (/\b(near me|nearby|near by)\b/.test(t) || (o.city && t.includes(clean(o.city)))) return /\b(how|what|why|guide|tips|meaning)\b/.test(t) ? "informational" : "local";
  if (/\b(buy|price|prices|pricing|cost|costs|quote|quotes|hire|book|order|cheap|affordable|rates?|fees?|appointment|install(ation)?|repair|booking)\b/.test(t)) return "transactional";
  if (/\b(best|top|review|reviews|vs|versus|compare|comparison|alternatives?|better|recommended)\b/.test(t)) return "commercial";
  return "informational";
}

/** Plain-word overlap of a search with a text (0 to 1, of the search's words). */
export function overlap(term: string, text: string): number {
  const want = tokens(term);
  if (!want.length) return 0;
  const have = tokens(text);
  const hit = want.filter((t) => have.some((h) => h === t || h.startsWith(t.slice(0, Math.max(4, t.length - 2))) || t.startsWith(h.slice(0, Math.max(4, h.length - 2))))).length;
  return hit / want.length;
}

/** Searches built from the owner's own services, place and audience. Labelled as ideas: nothing here claims anyone searches for them. */
export function generateIdeas(i: Pick<PlanInput, "seeds" | "services" | "city" | "audience" | "brand" | "competitors">): string[] {
  const base = [...new Set([...i.seeds, ...i.services].map(clean).filter((s) => s.length >= 3))].slice(0, 10);
  const out: string[] = [];
  const add = (s: string) => { const t = clean(s); if (t && t.split(" ").length <= 9 && !out.includes(t)) out.push(t); };
  for (const s of base) {
    add(s);
    if (i.city) { add(`${s} in ${i.city}`); add(`best ${s} in ${i.city}`); add(`${s} cost in ${i.city}`); add(`${s} price in ${i.city}`); }
    add(`${s} near me`); add(`${s} cost`); add(`${s} price`); add(`best ${s}`); add(`${s} reviews`);
    add(`how much does ${s} cost`); add(`how to choose ${s}`); add(`what is ${s}`); add(`how does ${s} work`); add(`is ${s} worth it`);
    if (i.audience) add(`${s} for ${i.audience}`);
    for (const c of i.competitors.slice(0, 3)) { const name = clean(c.replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\..*$/, "")); if (name) { add(`${s} ${name} alternative`); if (i.brand) add(`${i.brand} vs ${name}`); } }
  }
  if (i.brand) { add(i.brand); add(`${i.brand} reviews`); if (i.city) add(`${i.brand} ${i.city}`); }
  return out.slice(0, 120);
}

const lg = (n: number): number => Math.log10(1 + Math.max(0, n));

/** The money score from section 11.3. Needs measured volume; returns null for an idea with none. Other measured terms that are missing count as neutral (0.5), not zero. */
export function moneyScore(r: Pick<KwRow, "intent" | "volume" | "cpc" | "difficulty" | "fit">, set: { maxVolume: number; maxCpc: number }, domainStrength: number | null = null): number | null {
  if (r.volume === null) return null;
  const volumeNorm = set.maxVolume > 0 ? lg(r.volume) / lg(set.maxVolume) : 0;
  const valueNorm = r.cpc === null ? 0.5 : set.maxCpc > 0 ? Math.min(1, r.cpc / set.maxCpc) : 0;
  let ease = r.difficulty === null ? 0.5 : 1 - Math.min(100, Math.max(0, r.difficulty)) / 100;
  if (domainStrength !== null && domainStrength < 20 && r.difficulty !== null && r.difficulty > 40) ease *= 0.6;
  const score = WEIGHT[r.intent] * volumeNorm * valueNorm * ease * r.fit;
  return Math.round(score * 1000) / 10;
}

const SAME: Record<string, string> = { price: "cost", pric: "cost", rate: "cost", fee: "cost", quot: "cost", cheap: "cost", afford: "cost", affordable: "cost" };
const sig = (term: string): string[] => tokens(term).map((t) => { const s = t.replace(/(ing|es|s|ed)$/, ""); return SAME[s] ?? SAME[t] ?? s; });
const jaccard = (a: string[], b: string[]): number => { const A = new Set(a), B = new Set(b); const n = [...A].filter((x) => B.has(x)).length; return A.size + B.size - n ? n / (A.size + B.size - n) : 0; };

/** Groups searches that are really one topic: the page that answers one answers the others. */
export function clusterTerms(terms: string[]): Map<string, string> {
  const out = new Map<string, string>();
  const heads: { head: string; sig: string[] }[] = [];
  for (const t of [...terms].sort((a, b) => a.length - b.length)) {
    const s = sig(t);
    const hit = heads.find((h) => jaccard(h.sig, s) >= 0.6 || (h.sig.length >= 2 && h.sig.every((x) => s.includes(x))));
    if (hit) out.set(t, hit.head); else { heads.push({ head: t, sig: s }); out.set(t, t); }
  }
  return out;
}

export interface Plan {
  rows: KwRow[];
  money: KwRow[];
  clusters: { cluster: string; terms: string[]; page: string; action: Action; competing: string[] }[];
  measured: boolean;
  notes: string[];
}

export function buildPlan(i: PlanInput): Plan {
  const services = [...i.services, ...i.seeds].filter(Boolean);
  const data = new Map((i.data ?? []).map((d) => [clean(d.term), d]));
  const terms = [...new Set([...generateIdeas(i), ...data.keys()])].filter((t) => t.length >= 3).slice(0, 300);
  const measuredAny = data.size > 0;
  const base = terms.map((term) => {
    const d = data.get(term);
    const intent = d?.intent ?? intentOf(term, { city: i.city, brand: i.brand });
    const fit = intent === "navigational" ? 1 : services.length ? Math.max(...services.map((s) => overlap(s, term)), 0) : 1;
    return { term, intent, measured: !!d && (d.volume !== null || d.cpc !== null || d.difficulty !== null), volume: d?.volume ?? null, cpc: d?.cpc ?? null, difficulty: d?.difficulty ?? null, fit };
  }).filter((r) => r.fit > 0 || r.intent === "navigational");
  const maxVolume = Math.max(0, ...base.map((r) => r.volume ?? 0));
  const maxCpc = Math.max(0, ...base.map((r) => r.cpc ?? 0));
  const clusterOf = clusterTerms(base.map((r) => r.term));
  const pages = i.pages ?? [];
  const pageFor = (term: string): { url: string; score: number } => pages.map((p) => ({ url: p.url, score: overlap(term, `${p.title} ${p.url.replace(/[-_/.]+/g, " ")}`) })).sort((a, b) => b.score - a.score)[0] ?? { url: "", score: 0 };

  const rows: KwRow[] = base.map((r) => {
    const score = moneyScore(r, { maxVolume, maxCpc }, i.domainStrength ?? null);
    const cluster = clusterOf.get(r.term) ?? r.term;
    const pg = pageFor(cluster);
    const question = QUESTION.test(r.term);
    const hasPage = pg.score >= 0.5;
    const bucket: Bucket = r.intent === "navigational" ? "brand" : /\b(vs|versus|alternatives?|compare)\b/.test(r.term) ? "comparison" : question || r.term.split(" ").length >= 5 ? "longtail" : r.intent === "informational" ? "support" : "money";
    const action: Action = !hasPage ? "create" : question ? "faq" : "optimise";
    return { ...r, score, bucket, cluster, page: hasPage ? pg.url : "", action, note: r.measured ? "" : "Idea: volume not measured" };
  });
  rows.sort((a, b) => (b.score ?? -1) - (a.score ?? -1) || WEIGHT[b.intent] - WEIGHT[a.intent] || a.term.length - b.term.length);

  // The money list: the top 15 by score when measured, else the best-fitting buying and local ideas (no ranking is implied).
  const moneyPool = rows.filter((r) => r.bucket === "money");
  const money = (measuredAny ? moneyPool.filter((r) => r.score !== null) : moneyPool).slice(0, 15);

  const byCluster = new Map<string, KwRow[]>();
  for (const r of rows) byCluster.set(r.cluster, [...(byCluster.get(r.cluster) ?? []), r]);
  const clusters = [...byCluster.entries()].map(([cluster, rs]) => {
    const page = rs.find((r) => r.page)?.page ?? "";
    const competing = pages.filter((p) => overlap(cluster, `${p.title} ${p.url.replace(/[-_/.]+/g, " ")}`) >= 0.5).map((p) => p.url);
    return { cluster, terms: rs.map((r) => r.term), page, action: rs[0].action, competing: competing.length > 1 ? competing : [] };
  }).sort((a, b) => b.terms.length - a.terms.length).slice(0, 60);

  const notes: string[] = [];
  if (!measuredAny) notes.push("These are ideas built from your services, place and audience. Their volume was not measured, so there are no scores and no ranking: check them in a keyword tool before you build pages around them.");
  if (clusters.some((c) => c.competing.length)) notes.push("Some searches match more than one of your pages. Two pages for the same search compete: merge them or give each its own search.");
  if (!pages.length) notes.push("Scan the website first to map each search to a page that already exists.");
  return { rows, money, clusters, measured: measuredAny, notes };
}

const q = (s: string): string => `"${s.replace(/"/g, '""')}"`;
/** CSV for a spreadsheet: search, group, intent, volume, cost per click, difficulty, score, page, action. */
export function planCsv(p: Plan): string {
  return ["keyword,group,bucket,intent,volume,cpc,difficulty,score,page,action,note", ...p.rows.map((r) => [q(r.term), q(r.cluster), r.bucket, r.intent, r.volume ?? "", r.cpc ?? "", r.difficulty ?? "", r.score ?? "", q(r.page), r.action, q(r.note)].join(","))].join("\n") + "\n";
}
const ACTION_LABEL: Record<Action, string> = { optimise: "Optimise the page", create: "Create a page", faq: "Add to the FAQ" };
export function planMarkdown(host: string, p: Plan, date = new Date().toISOString().slice(0, 10)): string {
  const out = [`# Keyword plan: ${host}`, "", `Built ${date}. ${p.measured ? "Includes measured volumes." : "Ideas only: volume not measured."}`, ""];
  if (p.notes.length) out.push(...p.notes.map((n) => `> ${n}`), "");
  out.push("## Money searches", "", ...(p.money.length ? p.money.map((r) => `- ${r.term} (${r.intent}${r.volume !== null ? `, ${r.volume}/month` : ""}${r.score !== null ? `, score ${r.score}` : ""}) - ${ACTION_LABEL[r.action]}${r.page ? `: ${r.page}` : ""}`) : ["- None yet."]), "");
  out.push("## One page per topic", "", ...p.clusters.slice(0, 30).map((c) => `- **${c.cluster}** (${c.terms.length} searches) - ${ACTION_LABEL[c.action]}${c.page ? `: ${c.page}` : ""}${c.competing.length ? ` - pages competing: ${c.competing.join(", ")}` : ""}`), "");
  const q2 = p.rows.filter((r) => r.bucket === "longtail").slice(0, 20);
  if (q2.length) out.push("## Questions to answer (long-tail)", "", ...q2.map((r) => `- ${r.term}`), "");
  return out.join("\n");
}
