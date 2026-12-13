// Client Portals — the 360° analysis as a pollable JOB, shown step by step before a portal launches.
//
//   presence     Google Business Profile: category, phone, website, rating, reviews
//   website      the business's own site (menu / services pages)
//   web          what the business offers / doesn't (Perplexity + Claude)
//   competitors  same-category businesses nearby (count, average rating)
//   gaps         revenue gaps, rule based (computeGaps)
//   proposal     the BusinessProfile the portal will be built from
//
// Every stage is time-boxed and failure-tolerant: a failed stage is "skipped" with the reason; the job
// always finishes and the launch is never blocked. The finished profile is handed to the launch through
// analysis-cache (same idempotency key). Jobs live in memory for 10 minutes.

import { rememberAnalysis } from "./analysis-cache";
import { analystVerdict, assembleProfile, fetchGmbDetailed, fetchWebEvidence, fetchWebsiteText, synthesize, type AnalystVerdict, type BusinessProfile, type GmbEvidence, type GmbResult, type ResearchInput, type WebEvidence } from "./business-profile";
import { computeGaps, fetchCompetitors, type CompetitorResult, type CompetitorSummary } from "./competitors";
import { categoryById, classifyCategory } from "./categories";

export type StageStatus = "pending" | "running" | "done" | "skipped";

export interface AnalysisStage {
  id: "presence" | "website" | "web" | "competitors" | "gaps" | "proposal";
  label: string;
  status: StageStatus;
  detail: string;
}

export interface AnalysisBadges {
  gmbCategory: string;
  rating: number | null;
  reviews: number | null;
  hasPhone: boolean;
  hasWebsite: boolean;
}

export interface AnalysisJob {
  id: string;
  agencyId: string;
  idempotencyKey: string;
  businessName: string;
  city: string;
  status: "running" | "done";
  stages: AnalysisStage[];
  badges: AnalysisBadges | null;
  gaps: string[];
  competitors: CompetitorSummary | null;
  offerings: string[];
  notOffered: string[];
  summary: string;
  confidence: number;
  /** Business Analyst 360's call on whether the portal can launch on this evidence. */
  verdict: AnalystVerdict | null;
  createdAt: number;
  finishedAt: number | null;
}

export interface AnalysisInput {
  businessName: string;
  city: string;
  niche: string;
  category?: string;
  idempotencyKey: string;
  agencyId: string;
}

export interface AnalysisDeps {
  gmb?: (q: string) => Promise<GmbResult>;
  website?: (url: string) => Promise<string>;
  web?: (i: ResearchInput) => Promise<WebEvidence | null>;
  synth?: (i: ResearchInput, gmb: GmbEvidence | null, site: string) => Promise<WebEvidence | null>;
  competitors?: (i: { categoryLabel: string; city: string; excludeName: string }) => Promise<CompetitorResult>;
  stageTimeoutMs?: number;
}

const TTL_MS = 10 * 60_000;
const g = globalThis as unknown as { __analysisJobs?: Map<string, AnalysisJob> };
const jobs = (g.__analysisJobs ??= new Map());

const LABELS: Record<AnalysisStage["id"], string> = {
  presence: "Checking online presence",
  website: "Reading the business website",
  web: "Searching the web for what they offer",
  competitors: "Scoring competitors nearby",
  gaps: "Finding revenue gaps",
  proposal: "Building the portal proposal",
};

let seq = 0;

export function startAnalysis(input: AnalysisInput, now = Date.now()): AnalysisJob {
  for (const [k, v] of jobs) if (now - v.createdAt > TTL_MS) jobs.delete(k);
  const job: AnalysisJob = {
    id: `an_${now.toString(36)}${(seq++).toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    agencyId: input.agencyId,
    idempotencyKey: input.idempotencyKey,
    businessName: input.businessName,
    city: input.city,
    status: "running",
    stages: (Object.keys(LABELS) as AnalysisStage["id"][]).map((id) => ({ id, label: LABELS[id], status: "pending", detail: "" })),
    badges: null,
    gaps: [],
    competitors: null,
    offerings: [],
    notOffered: [],
    summary: "",
    confidence: 0,
    verdict: null,
    createdAt: now,
    finishedAt: null,
  };
  jobs.set(job.id, job);
  return job;
}

export function getAnalysis(id: string, agencyId: string): AnalysisJob | null {
  const j = jobs.get(id);
  return j && j.agencyId === agencyId ? j : null;
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error("timed out")), ms);
    p.then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
  });
}

/** Runs every stage in order, recording each result as it lands. Never throws. */
export async function runAnalysis(jobId: string, input: AnalysisInput & { niche: string }, deps: AnalysisDeps = {}): Promise<void> {
  const job = jobs.get(jobId);
  if (!job) return;
  const limit = deps.stageTimeoutMs ?? 10_000;
  const known = categoryById(input.category) ?? categoryById(classifyCategory(input.niche, input.businessName));
  const cat = known ?? { ...categoryById("agency")!, label: input.niche || "Business" };
  const ri: ResearchInput = { businessName: input.businessName, city: input.city, prompt: [input.niche, input.businessName].filter(Boolean).join(" "), cat };
  const stage = (id: AnalysisStage["id"]) => job.stages.find((s: AnalysisStage) => s.id === id)!;
  const run = async <T,>(id: AnalysisStage["id"], fn: () => Promise<T>, describe: (v: T) => { ok: boolean; detail: string }): Promise<T | null> => {
    const s = stage(id);
    s.status = "running";
    try {
      const v = await withTimeout(fn(), limit);
      const d = describe(v);
      s.status = d.ok ? "done" : "skipped";
      s.detail = d.detail;
      return v;
    } catch (e) {
      s.status = "skipped";
      s.detail = e instanceof Error && e.message === "timed out" ? "Took too long — skipped" : "Could not be checked";
      return null;
    }
  };
  const sources: BusinessProfile["sources"] = ["prompt"];

  const gmbRes = await run("presence", () => (deps.gmb ?? ((q: string) => fetchGmbDetailed(q)))(`${input.businessName} ${input.city}`.trim()), (r) =>
    r.data ? { ok: true, detail: [r.data.primaryTypeDisplay, r.data.rating != null ? `${r.data.rating}★ (${r.data.reviewCount ?? 0} reviews)` : ""].filter(Boolean).join(" · ") || "Listing found" } : { ok: false, detail: r.error ?? "No Google listing found" },
  );
  const gmb = gmbRes?.data ?? null;
  if (gmb) sources.push("gmb");
  if (!gmbRes) stage("presence").detail ||= "No Google listing found";

  const site = (await run("website", async () => (gmb?.website ? await (deps.website ?? fetchWebsiteText)(gmb.website) : ""), (t) => (t ? { ok: true, detail: gmb?.website ?? "Read" } : { ok: false, detail: gmb?.website ? "Could not read the site" : "No website found" }))) ?? "";
  if (site) sources.push("website");

  const webAndSynth = await run("web", async () => {
    const [web, synth] = await Promise.all([(deps.web ?? fetchWebEvidence)(ri), deps.web ? Promise.resolve(null) : (deps.synth ?? synthesize)(ri, gmb, site)]);
    return { web, synth };
  }, (v) => {
    const n = (v.web?.offerings.length ?? 0) + (v.synth?.offerings.length ?? 0);
    return n ? { ok: true, detail: `${n} offerings found` } : { ok: false, detail: "Nothing specific found online" };
  });
  const web = webAndSynth?.web ?? null;
  const synth = webAndSynth?.synth ?? null;
  if (web || synth) sources.push("web");

  const comp = await run("competitors", () => (deps.competitors ?? fetchCompetitors)({ categoryLabel: gmb?.primaryTypeDisplay || cat.label, city: input.city || gmb?.city || "", excludeName: input.businessName }), (r) =>
    r.data ? { ok: true, detail: `${r.data.count} nearby${r.data.avgRating != null ? ` · average ${r.data.avgRating}★` : ""}` } : { ok: false, detail: r.error ?? "Not available" },
  );
  job.competitors = comp?.data ?? null;

  const hasWebsite = Boolean(gmb?.website);
  const hasPhone = Boolean(gmb?.phone);
  await run("gaps", async () => computeGaps({ hasWebsite, hasPhone, rating: gmb?.rating ?? null, reviews: gmb?.reviewCount ?? null, competitors: job.competitors }), (gaps) => {
    job.gaps = gaps;
    return gaps.length ? { ok: true, detail: `${gaps.length} found` } : { ok: true, detail: "No obvious gaps" };
  });

  await run("proposal", async () => {
    const profile = assembleProfile(gmb, site, web, synth, sources);
    rememberAnalysis(job.idempotencyKey, profile);
    return profile;
  }, (p) => {
    job.offerings = p.offerings.slice(0, 8);
    job.notOffered = p.notOffered.slice(0, 6);
    job.summary = p.summary;
    job.confidence = p.confidence;
    job.verdict = analystVerdict(p, categoryById(input.category)?.id ?? null);
    return { ok: true, detail: p.notOffered.length ? `Excluding ${p.notOffered.length} things it doesn't offer` : p.offerings.length ? `${p.offerings.length} offerings` : "Built from your description" };
  });

  job.badges = { gmbCategory: gmb?.primaryTypeDisplay ?? "", rating: gmb?.rating ?? null, reviews: gmb?.reviewCount ?? null, hasPhone, hasWebsite };
  job.status = "done";
  job.finishedAt = Date.now();
}
