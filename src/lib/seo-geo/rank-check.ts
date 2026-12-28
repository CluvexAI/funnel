// Rank check: looks up where a project's website ranks on Google for its keywords and adds the answers to the project's ranking log (projects.ts), the same log
// the owner can still fill in by hand. Two steps so the route can charge before the work: planRankCheck decides which keywords (and refuses early), runRankCheck
// does the lookups. A keyword that fails is reported on its own and is not logged; if every keyword fails, runRankCheck throws so the charge is refunded.

import { addRank, getProject, type Project } from "./projects";
import { checkPosition, providerConfigured, type CallOptions, DataForSeoError } from "./providers/dataforseo";
import { recordUsage } from "./usage";
import { countryByCode } from "./keywords/research-shared";

export const MAX_KEYWORDS_PER_CHECK = 10;
const CONCURRENCY = 3;

export interface RankCheckPlan { project: Project; keywords: string[]; country: string; location: number }
export interface RankCheckLine { keyword: string; position: number | null; page: string; ok: boolean; error?: string }
export interface RankCheckReport { lines: RankCheckLine[]; checked: number; failed: number; costUsd: number }

const clean = (v: unknown): string => (typeof v === "string" ? v.replace(/[\u0000-\u001f<>]/g, " ").replace(/\s+/g, " ").trim().toLowerCase().slice(0, 120) : "");

export type Plan = { ok: true; plan: RankCheckPlan } | { ok: false; error: string; code: "not_found" | "invalid" | "not_configured" };

/** Which keywords to look up: the ones typed, or else every keyword already in the project's ranking log. At most MAX_KEYWORDS_PER_CHECK. */
export function planRankCheck(projectId: string, input: { keywords?: unknown; country?: unknown }, env: NodeJS.ProcessEnv = process.env): Plan {
  const project = getProject(projectId);
  if (!project) return { ok: false, error: "That project was not found.", code: "not_found" };
  if (!providerConfigured(env)) return { ok: false, error: "Ranking data is not connected, so positions cannot be looked up. You can still log them by hand.", code: "not_configured" };
  const typed = Array.isArray(input.keywords) ? input.keywords.map(clean).filter(Boolean) : [];
  const pool = typed.length ? typed : [...new Set(project.ranks.map((r) => r.keyword))];
  const keywords = [...new Set(pool)].slice(0, MAX_KEYWORDS_PER_CHECK);
  if (!keywords.length) return { ok: false, error: "Add the keywords to check first. Log one position, or type the keywords.", code: "invalid" };
  const country = countryByCode(typeof input.country === "string" ? input.country : "");
  return { ok: true, plan: { project, keywords, country: country.code, location: country.location } };
}

export async function runRankCheck(plan: RankCheckPlan, opts: CallOptions & { now?: number } = {}): Promise<RankCheckReport> {
  const now = opts.now ?? Date.now();
  const date = new Date(now).toISOString().slice(0, 10);
  const lines: RankCheckLine[] = new Array(plan.keywords.length);
  let costUsd = 0, next = 0;
  const worker = async () => {
    while (next < plan.keywords.length) {
      const i = next++, keyword = plan.keywords[i];
      try {
        const got = await checkPosition({ keyword, host: plan.project.host, location: plan.location }, opts);
        costUsd += got.costUsd;
        lines[i] = { keyword, position: got.position, page: got.page, ok: true };
      } catch (e) {
        lines[i] = { keyword, position: null, page: "", ok: false, error: e instanceof DataForSeoError ? e.message : "The lookup failed." };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, plan.keywords.length) }, worker));

  const good = lines.filter((l) => l.ok);
  if (costUsd > 0) recordUsage("seo-geo-rank", plan.keywords.length, costUsd, `${plan.project.host} · ${plan.country}`, now);
  if (!good.length) throw new DataForSeoError(lines.find((l) => l.error)?.error ?? "No position could be looked up.");
  // Written one at a time after the lookups, so two lookups never write the log together.
  for (const l of good) addRank(plan.project.id, { keyword: l.keyword, position: l.position, date, page: l.page });
  return { lines, checked: good.length, failed: lines.length - good.length, costUsd };
}
