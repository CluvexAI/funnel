// AI Audit persistence + the run itself. Stored server-side (InsForge `app_documents`, key "ai-audits").

import { randomBytes } from "node:crypto";
import { ambientDoc } from "@/lib/workspace-context";
import { safeFetchText, normalizePublicUrl } from "@/lib/net/safe-fetch";
import { buildFindings, emptyFacts, extractFacts, scoreFindings, type BusinessInput, type Finding, type PageFacts, type Scores } from "./analyze";
import { generateNarrative, type Narrative } from "./narrative";
import { runAgent, type SectionNotes } from "./agent";
import { estimateLoss, fameOf, metricsFor, pickCompetitors, slugify, type Competitor, type LocalFinding, type Metrics, type Scripts } from "./local";
import { claimSlug, ownerOf, releaseSlug } from "@/lib/slugs/registry";
import { engineConfig, mapRows } from "@/lib/lead-finder/engine";
import { fetchSeo } from "./dataforseo";
import { checkTechnical, crawlSite, type CrawlResult, type TechnicalResult } from "./crawl";
import { buildDeep, gmbOnly, withGmbe, type DeepAudit } from "./deep";
import { gmbEverywhereChecks } from "./gmbe/audit";
import { agentOpenProfile } from "./gmbe/live-browser";
import { buildProfileReport, type ProfileReport } from "./profile-points";
import { findMoreForAudit } from "./gmbe/find-more";
import { readPresence } from "./presence-fetch";
import { gatherSignals, socialCounts, parseVisitorHistory, rankPositions, rankScore, type ManualFigures, type Signals } from "./signals";
import { runInWorkspace, currentWorkspace } from "@/lib/workspace-context";
import { readSync } from "@/lib/sync/store";
import { contactFromBrandText, type AuditContact } from "./contact";

export interface Audit {
  id: string;
  createdAt: number;
  business: BusinessInput;
  /** CRM lead this audit was run for, when started from Lead Finder / the pipeline. */
  leadId: string | null;
  facts: PageFacts;
  scores: Scores;
  findings: Finding[];
  narrative: Narrative;
  // ── added with the competitor report; older audits do not have these ──
  /** analysing while the background steps run; ready when the report is complete. */
  status?: "analysing" | "ready" | "failed";
  percent?: number;
  stage?: string;
  /** The public share link is /audit/<slug>. */
  slug?: string;
  preparedBy?: string;
  /** Company, contact person, WhatsApp and phone printed at the end of the report; copied from Settings → Branding when the audit was made. */
  contact?: AuditContact;
  metrics?: Metrics;
  fame?: number;
  competitors?: Competitor[];
  loss?: { monthly: number; basis: string };
  /** Google profile, keyword rankings, social profiles and the owner's own figures. */
  signals?: Signals;
  /** One short written analysis per section, by the AI agent. */
  sectionNotes?: SectionNotes;
  /** Website crawl, technical, SEO, AI-search and Google profile audit. */
  deep?: DeepAudit;
  /** The Google profile details, Maps links, other directories, social media and quick website checks, each pointed out and described. */
  profile?: ProfileReport;
  /** "quick" skips the website crawl and the DataForSEO lookups; it is the cheaper audit. Missing on audits made before the split (they ran everything). */
  depth?: "quick" | "deep";
  /** Time and money the deep parts took (agency view only). */
  measured?: { crawlMs: number; seoMs: number; totalMs: number; seoCostUsd: number | null };
  /** Why the AI writer was not used for this audit (shown to the reseller only). */
  aiProblem?: string;
  localFindings?: LocalFinding[];
  scripts?: Scripts;
  proposal?: string;
  /** Set when the link was sent to the owner's WhatsApp. */
  sentTo?: string;
  sentAt?: number;
}

interface AuditDb { version: 1; audits: Audit[] }

const io = ambientDoc("ai-audits", "AI_AUDITS_STORE_PATH", "ai-audits-store.json");
const MAX_AUDITS = 500;

function load(): AuditDb {
  const raw = io.read() as Partial<AuditDb> | null;
  return { version: 1, audits: Array.isArray(raw?.audits) ? raw!.audits : [] };
}

export const listAudits = (): Audit[] => load().audits.slice().sort((a, b) => b.createdAt - a.createdAt);
export const countAudits = (): number => load().audits.length;
const STALE_MS = 12 * 60_000;

/** One audit. An analysis that stopped (server restarted mid-way) is marked failed instead of spinning forever. */
/**
 * The profile section of an audit: the stored one, or, for an audit made before it existed, built now from what that audit already holds (its Google profile and
 * social pages). Never stored by this call.
 */
export function profileOf(a: Audit): ProfileReport | undefined {
  if (a.profile) return a.profile;
  try { return buildProfileReport({ business: { ...a.business, rating: a.signals?.gbp?.rating ?? a.business.rating, reviews: a.signals?.gbp?.reviews ?? a.business.reviews }, gbp: a.signals?.gbp, social: a.signals?.social }); } catch { return undefined; }
}

export function getAudit(id: string): Audit | undefined {
  const a = load().audits.find((x) => x.id === id);
  if (a && a.status === "analysing" && Date.now() - a.createdAt > STALE_MS) return patchAudit(id, { status: "failed", stage: "The analysis was interrupted. Run it again." }) ?? a;
  return a;
}

/** Looked up by its public share name (the owning workspace is found by the caller, see app/api/audit/[slug]). */
export const getAuditBySlug = (slug: string): Audit | undefined => {
  const s = slug.trim().toLowerCase();
  return load().audits.find((a) => a.slug === s && a.status !== "analysing");
};

/** Change fields of one audit. Synchronous, so two analyses finishing together never overwrite each other. */
export function patchAudit(id: string, fields: Partial<Audit>): Audit | undefined {
  const db = load();
  const a = db.audits.find((x) => x.id === id);
  if (!a) return undefined;
  Object.assign(a, fields);
  io.write(db);
  return a;
}

export function deleteAudit(id: string): boolean {
  const db = load();
  const before = db.audits.length;
  const gone = db.audits.find((a) => a.id === id);
  if (gone?.slug) releaseSlug("audit", gone.slug, currentWorkspace() ?? "");
  db.audits = db.audits.filter((a) => a.id !== id);
  if (db.audits.length === before) return false;
  io.write(db);
  return true;
}

const clean = (v: unknown, n: number) => (typeof v === "string" ? v.trim().slice(0, n) : "");
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

export function sanitizeBusiness(raw: Record<string, unknown>): BusinessInput | { error: string } {
  const name = clean(raw.name, 120);
  if (!name) return { error: "Enter the business name." };
  const website = clean(raw.website, 300);
  if (website) {
    try { normalizePublicUrl(website); } catch (e) { return { error: e instanceof Error ? e.message : "That website address isn't valid." }; }
  }
  const rating = num(raw.rating);
  const reviews = num(raw.reviews);
  return {
    name,
    website,
    city: clean(raw.city, 80) || undefined,
    category: clean(raw.category, 80) || undefined,
    thumbnail: /^https:\/\//i.test(clean(raw.thumbnail, 600)) ? clean(raw.thumbnail, 600) : undefined,
    phone: clean(raw.phone, 40) || undefined,
    placeId: clean(raw.placeId, 200) || undefined,
    mapsUrl: /^https?:\/\//i.test(clean(raw.mapsUrl, 800)) ? clean(raw.mapsUrl, 800) : undefined,
    email: /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(clean(raw.email, 200)) ? clean(raw.email, 200) : undefined,
    rating: rating != null && rating >= 0 && rating <= 5 ? rating : null,
    reviews: reviews != null && reviews >= 0 ? Math.floor(reviews) : null,
  };
}

// ─── the analysis ────────────────────────────────────────────────────────────

const STEPS = [
  [8, "Checking online presence"],
  [20, "Crawling website structure"],
  [38, "Checking Google rankings and competitors"],
  [55, "Auditing SEO, AI-search readiness and Google profile"],
  [65, "Finding revenue gaps"],
  [78, "Writing pitch scripts"],
  [90, "Building portal proposal"],
] as const;

/** At most two analyses run at once: each may open a browser on the scraper engine. The rest wait their turn. */
let running = 0;
const waiting: (() => void)[] = [];
async function turn<T>(fn: () => Promise<T>): Promise<T> {
  if (running >= 2) await new Promise<void>((go) => waiting.push(go));
  running++;
  try { return await fn(); } finally { running--; waiting.shift()?.(); }
}

async function checkWebsite(biz: BusinessInput): Promise<PageFacts> {
  if (!biz.website) return emptyFacts("", "No website address was provided — the business may not have a website at all.");
  try {
    const page = await safeFetchText(biz.website);
    return /html|xml|text/i.test(page.contentType) || page.body.includes("<")
      ? extractFacts(page.body, { status: page.status, finalUrl: page.finalUrl, ms: page.ms, bytes: page.bytes })
      : emptyFacts(page.finalUrl, "The address did not return a web page.");
  } catch (e) {
    return emptyFacts(biz.website, e instanceof Error ? e.message : "The website could not be reached.");
  }
}

/** Google profile, keyword rankings, social profiles and nearby rivals, from the scraper engine. Any problem just leaves that part out. */
async function gatherAll(biz: BusinessInput, ws: string | null, socialUrls: string[] = []): Promise<{ signals: Signals; competitors: Competitor[]; keywords: string[] }> {
  const cfg = engineConfig();
  if (!cfg || !biz.city) {
    // No Google Maps data to work from, but the profiles linked from the business's own website can still be read.
    const social = socialUrls.length ? await socialCounts({}, socialUrls).catch(() => []) : [];
    return { signals: social.length ? { social } : {}, competitors: [], keywords: [] };
  }
  const g = await gatherSignals({ ...biz, socialUrls }, ws, cfg);
  const first = g.rows.filter((r) => r.input_id === g.keywords[0]);
  const competitors = pickCompetitors(mapRows(first), biz.name).map((c) => {
    const ranks = rankPositions(g.rows, g.keywords, c.name);
    const m = metricsFor({ website: c.website, rating: c.rating, reviews: c.reviews, rankScore: rankScore(ranks) });
    return { name: c.name, category: c.category, rating: c.rating, reviews: c.reviews, website: c.website, thumbnail: c.thumbnail ?? "", mapsUrl: c.mapsUrl, fame: fameOf(m), metrics: m, insight: "", ranks: ranks.map((r) => ({ keyword: r.keyword, position: r.position })) };
  });
  // Each rival's homepage: social links and ad tags, for the head-to-head in the report. A slow or closed site just has no figures.
  const withPresence = await Promise.all(competitors.map(async (c) => (c.website ? { ...c, presence: await readPresence(c.website) } : c)));
  return { signals: g.signals, competitors: withPresence, keywords: g.keywords };
}

/** A public share name nobody else uses: "business-city", then with a short suffix if taken. The agency (no workspace) claims under "". */
function claimShareSlug(biz: BusinessInput, ws: string | null, id: string): string {
  const base = slugify(`${biz.name} ${biz.city ?? ""}`) || "audit";
  const suffix = id.slice(-6).toLowerCase().replace(/[^a-z0-9]/g, "x");
  for (const candidate of [base, `${base}-${suffix}`]) {
    const owner = ownerOf("audit", candidate);
    if (owner === undefined || owner === (ws ?? "")) {
      if (claimSlug("audit", candidate, ws ?? "").ok) return candidate;
    }
  }
  return `${base}-${id.slice(-10).toLowerCase().replace(/[^a-z0-9]/g, "x")}`;
}

/**
 * Starts an audit and returns at once; the analysis continues in the background and the page watches its progress.
 * Every step has a fallback, so the audit always finishes (without a comparison if the engine is off).
 */
export function startAudit(biz: BusinessInput, leadId: string | null, preparedBy: string, now = Date.now(), depth: "quick" | "deep" = "quick"): Audit {
  const ws = currentWorkspace();
  const audit: Audit = {
    id: `aud_${randomBytes(9).toString("base64url")}`, createdAt: now, business: biz, leadId, facts: emptyFacts(biz.website, ""),
    scores: { overall: 0, byCategory: { "Website basics": 0, SEO: 0, "Mobile & speed": 0, Conversion: 0, "Local presence": 0 } },
    findings: [], narrative: { summary: "", topOpportunities: [], pitch: "", engine: "builtin" },
    status: "analysing", percent: 2, stage: "Starting", depth, preparedBy, contact: brandContact(ws, preparedBy),
  };
  const db = load();
  db.audits = [audit, ...db.audits].slice(0, MAX_AUDITS);
  io.write(db);
  void turn(() => runInWorkspace(ws, () => analyse(audit.id, ws))).catch(() => runInWorkspace(ws, () => patchAudit(audit.id, { status: "failed", stage: "The analysis failed. Run it again." })));
  return audit;
}

async function analyse(id: string, ws: string | null): Promise<void> {
  const step = (n: number, fields: Partial<Audit> = {}) => patchAudit(id, { percent: STEPS[n][0], stage: STEPS[n][1], ...fields });
  const a0 = getAudit(id);
  if (!a0) return;
  const biz = a0.business;
  const deepRun = a0.depth === "deep";
  const t0 = Date.now();

  // The Google profile being audited is on screen in the OpenMausBot browser from the first moment (the browser is opened if it is not). Never holds the audit up for long.
  await Promise.race([agentOpenProfile(biz), new Promise<void>((r) => setTimeout(r, 10_000))]);

  step(0);
  const facts = await checkWebsite(biz);
  const findings = buildFindings(biz, facts);
  const scores = scoreFindings(findings, facts);

  step(1, { facts, findings, scores });
  let crawl: CrawlResult | null = null, tech: TechnicalResult | null = null;
  const tCrawl = Date.now();
  if (deepRun && biz.website && facts.reachable) {
    tech = await checkTechnical(biz.website).catch(() => null);
    crawl = await crawlSite(biz.website, { disallow: tech?.robots.found ? tech.robots.disallow : [] }).catch(() => null);
  }

  const crawlMs = Date.now() - tCrawl;

  step(2, { facts, findings, scores });
  const tSeo = Date.now();
  const [{ signals: gathered, competitors: found }, seo] = await Promise.all([gatherAll(biz, ws, facts.socialUrls), deepRun ? fetchSeo(biz.website).catch(() => null) : Promise.resolve(null)]);
  const seoMs = Date.now() - tSeo;
  // What we measured beats what Lead Finder passed along: the live Google profile has the current rating and review count.
  const live = gathered.gbp?.found ? gathered.gbp : null;
  const rating = live?.rating ?? biz.rating ?? null, reviews = live?.reviews ?? biz.reviews ?? null;
  const signals: Signals = { ...gathered, manual: getAudit(id)?.signals?.manual, ...(seo ? { seo } : {}) };

  step(3);
  const base = buildDeep({ biz, facts, crawl, tech, signals, competitors: found });
  // GMB Everywhere (when this workspace connected it) adds its own findings on the Google profile; it never stops an audit.
  const gmbe = await gmbEverywhereChecks(biz).catch(() => null);
  const built = gmbe ? withGmbe(base, gmbe) : base;
  // A quick audit keeps the Google profile audit (that data is already gathered) and leaves the website sections unmeasured.
  const deep = deepRun ? built : gmbOnly(built);
  const metrics = metricsFor({ website: biz.website, rating, reviews, quality: biz.website && facts.reachable ? scores.overall : undefined, rankScore: gathered.ranks && gathered.ranks.length ? rankScore(gathered.ranks) : undefined });
  const fame = fameOf(metrics);
  const loss = estimateLoss(biz.category ?? "", fame);

  // The profile details and links, from what was found (and from GMB Everywhere's answers when it is connected).
  let profile: ProfileReport | undefined;
  // What GMB Everywhere's "Find more" shows for the categories, read in the visible browser when it is open (and the browser goes back to the profile afterwards).
  const cats = signals.gbp?.categories?.length ? signals.gbp.categories : biz.category ? [biz.category] : [];
  const findMore = await Promise.race([findMoreForAudit(biz, cats), new Promise<undefined>((r) => setTimeout(() => r(undefined), 45_000))]).catch(() => undefined);
  try { profile = buildProfileReport({ business: { ...biz, rating, reviews }, gbp: signals.gbp, social: signals.social, gmbe: gmbe?.facts, ...(findMore ? { findMore } : {}) }); } catch { /* the report goes on without this part */ }
  step(4, { metrics, fame, loss, signals, deep, ...(profile ? { profile } : {}) });
  step(5);
  const out = await runAgent({ deep, business: { ...biz, rating, reviews }, scores, findings, metrics, fame, competitors: found, loss, signals, sender: a0.preparedBy || "your digital consultant" });
  const competitors = found.map((c, i) => ({ ...c, insight: out.insights[i] ?? "" }));

  step(6);
  const narrative: Narrative = out.summary
    ? { summary: out.summary, topOpportunities: out.topOpportunities, pitch: out.scripts.whatsapp.replace("{link}", "").trim(), engine: out.engine }
    : await generateNarrative(biz, findings, scores);
  const slug = claimShareSlug(biz, ws, id);
  patchAudit(id, { competitors, sectionNotes: out.sectionNotes, aiProblem: out.aiProblem ?? "", localFindings: out.localFindings, scripts: out.scripts, proposal: out.proposal, narrative, slug, status: "ready", percent: 100, stage: "Ready", ...(deepRun ? { measured: { crawlMs, seoMs, totalMs: Date.now() - t0, seoCostUsd: seo ? (seo.costUsd ?? null) : null } } : {}) });
  // Video Sales Letter: when the reseller turned it on, the script is written now (free). Loaded on demand so audits do not depend on it.
  void import("@/lib/vsl/auto").then((m) => m.onAuditReady(id)).catch(() => undefined);
}

/** Figures the owner shared (visitors, followers, a viral post). Only these fields, trimmed and range-checked. */
export function saveManualFigures(id: string, raw: Record<string, unknown>): Audit | undefined {
  const a = load().audits.find((x) => x.id === id);
  if (!a) return undefined;
  const n = (v: unknown) => (v === "" || v === null || v === undefined ? null : Number.isFinite(Number(v)) && Number(v) >= 0 && Number(v) <= 1e10 ? Math.round(Number(v)) : null);
  const url = typeof raw.viralPostUrl === "string" && /^https?:\/\//i.test(raw.viralPostUrl.trim()) ? raw.viralPostUrl.trim().slice(0, 400) : "";
  const manual: ManualFigures = {
    monthlyVisitors: n(raw.monthlyVisitors), instagramFollowers: n(raw.instagramFollowers), facebookFollowers: n(raw.facebookFollowers),
    viralPostUrl: url, viralPostReach: n(raw.viralPostReach), visitorHistory: parseVisitorHistory(typeof raw.visitorHistory === "string" ? raw.visitorHistory : ""), notes: typeof raw.notes === "string" ? raw.notes.trim().slice(0, 400) : "",
  };
  return patchAudit(id, { signals: { ...(a.signals ?? {}), manual } });
}

/** The contact block for this workspace, from its saved branding (empty fields when nothing is saved yet). Never throws. */
export function brandContact(ws: string | null, preparedBy = ""): AuditContact {
  try { return contactFromBrandText(readSync("agency-brand", null, ws).value, preparedBy); } catch { return contactFromBrandText(null, preparedBy); }
}

/** What a report shows: the contact copied when it was made, or the current branding for audits made before contacts existed. */
export const contactFor = (a: Audit): AuditContact => a.contact ?? brandContact(currentWorkspace(), a.preparedBy ?? "");

/** Copy the current branding onto an existing audit (after the reseller filled in their contact details). */
export function refreshContact(id: string): Audit | undefined {
  const a = load().audits.find((x) => x.id === id);
  return a ? patchAudit(id, { contact: brandContact(currentWorkspace(), a.preparedBy ?? "") }) : undefined;
}

/** Mark that the link went to the owner's WhatsApp. */
export const markSent = (id: string, phone: string, now = Date.now()) => patchAudit(id, { sentTo: phone.slice(0, 20), sentAt: now });
