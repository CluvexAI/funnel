// AI Visibility runs: asks ChatGPT, Gemini and Google's AI Overview the questions a business tracks, then records for each answer whether the business was linked
// (the answer cites a page of its site), only named, or absent, which sites it cited, and which competitors it named. The runs are saved in the guide's own data
// (playbook/store.ts), so the existing visibility numbers, charts and source map read them with no change. Two steps so the route can charge before the work:
// planAiRun chooses the questions and engines (and refuses early), runAiRun asks. An engine that gave no answer is not counted; a failed answer is reported by itself.

import { randomBytes } from "node:crypto";
import { countryByCode } from "./keywords/research-shared";
import { domainOf, type Outcome, type Prompt, type Run } from "./playbook/extras";
import { getPlaybook, normHost, setData, type Playbook } from "./playbook/store";
import { AI_ENGINES, fetchAiAnswer, type AiEngine, type ParsedAnswer } from "./providers/ai-answers";
import { DataForSeoError, providerConfigured, sameSite, type CallOptions } from "./providers/dataforseo";
import { recordUsage } from "./usage";

export const MAX_ANSWERS_PER_RUN = 12;
const CONCURRENCY = 3;
const SECOND_LEVEL = new Set(["co", "com", "org", "net", "gov", "edu", "ac"]);

// ── Matching ────────────────────────────────────────────────────────────────────────────────────────────────────────

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+");
/** True when `name` appears in the prose as a whole word or phrase. Addresses and emails in the text are not mentions. Exported for tests. */
export function mentions(text: string, name: string): boolean {
  const n = name.trim();
  if (n.length < 3) return false;
  const prose = text.replace(/(?:https?:\/\/|www\.)[^\s<>]+|[\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+\.\p{L}{2,}/giu, " ");
  return new RegExp(`(?<![\\p{L}\\p{N}_])${escape(n)}(?![\\p{L}\\p{N}_])`, "iu").test(prose);
}

/** "zion-beauty.co.in" → "zion-beauty": the part of the address people would say. */
export function stemOf(host: string): string {
  const parts = host.toLowerCase().replace(/^www\./, "").split(".");
  if (parts.length < 2) return parts[0] ?? "";
  return parts[parts.length - (SECOND_LEVEL.has(parts[parts.length - 2]) && parts.length > 2 ? 3 : 2)] ?? "";
}

/** The ways an answer could name the business: its name, its address, and the spoken part of the address (written with spaces too). A short stem is too generic to count. */
export function brandNames(host: string, name: string): string[] {
  const stem = stemOf(host);
  const out = [name.trim(), host];
  if (stem.length >= 5) out.push(stem, stem.replace(/[-_]+/g, " "));
  return [...new Set(out.filter((n) => n.length >= 3))];
}

export interface Judged { outcome: Outcome; named: string[] }

/** linked = the answer cites a page of the site; mentioned = the prose names the business; absent = neither. `named` lists the competitors the answer names or cites. */
export function judgeAnswer(a: ParsedAnswer, host: string, names: string[], competitors: string[]): Judged {
  const linked = a.domains.some((d) => sameSite(d, host));
  const mentioned = names.some((n) => mentions(a.text, n));
  const named = competitors.filter((c) => {
    const dom = domainOf(c), stem = dom ? stemOf(dom) : "";
    return mentions(a.text, c) || (!!dom && (mentions(a.text, dom) || a.domains.some((d) => sameSite(d, dom)))) || (stem.length >= 5 && mentions(a.text, stem));
  }).map((c) => c.slice(0, 80));
  return { outcome: linked ? "linked" : mentioned ? "mentioned" : "absent", named };
}

// ── Plan and run ────────────────────────────────────────────────────────────────────────────────────────────────────

export interface AiRunJob { prompt: Prompt; engine: AiEngine }
export interface AiRunPlan { host: string; jobs: AiRunJob[]; names: string[]; competitors: string[]; country: string; location: number }
export interface AiRunLine { promptId: string; engine: AiEngine; ok: boolean; answered: boolean; outcome?: Outcome; error?: string }
export interface AiRunReport { lines: AiRunLine[]; recorded: number; unanswered: number; failed: number; costUsd: number; playbook: Playbook }

export type Plan = { ok: true; plan: AiRunPlan } | { ok: false; error: string; code: "invalid" | "not_configured" };

/** The questions with the fewest runs so far go first, so repeated runs cover them all in turn. At most MAX_ANSWERS_PER_RUN answers (whole questions, never half of one). */
export function planAiRun(rawHost: string, input: { promptIds?: unknown; engines?: unknown; country?: unknown }, env: NodeJS.ProcessEnv = process.env): Plan {
  const host = normHost(rawHost);
  if (!host) return { ok: false, error: "Choose a website.", code: "invalid" };
  if (!providerConfigured(env)) return { ok: false, error: "AI answer data is not connected, so the questions cannot be asked automatically. You can still record answers by hand.", code: "not_configured" };
  const pb = getPlaybook(host);
  const wantedEngines = Array.isArray(input.engines) ? AI_ENGINES.filter((e) => (input.engines as unknown[]).includes(e)) : [...AI_ENGINES];
  if (!wantedEngines.length) return { ok: false, error: "Choose at least one AI engine.", code: "invalid" };
  const only = Array.isArray(input.promptIds) ? new Set(input.promptIds.filter((x): x is string => typeof x === "string")) : null;
  const pool = pb.data.prompts.filter((p) => !only || only.has(p.id));
  if (!pool.length) return { ok: false, error: only ? "Those questions were not found." : "Add the questions you want to track first.", code: "invalid" };
  const runsOf = (id: string) => pb.data.runs.filter((r) => r.promptId === id).length;
  const perPrompt = wantedEngines.length;
  const take = Math.max(1, Math.floor(MAX_ANSWERS_PER_RUN / perPrompt));
  const chosen = pool.slice().sort((a, b) => runsOf(a.id) - runsOf(b.id)).slice(0, take);
  const country = countryByCode(typeof input.country === "string" ? input.country : "");
  return { ok: true, plan: { host, jobs: chosen.flatMap((prompt) => wantedEngines.map((engine) => ({ prompt, engine }))), names: brandNames(host, pb.data.brief.name), competitors: pb.competitors, country: country.code, location: country.location } };
}

export async function runAiRun(plan: AiRunPlan, opts: CallOptions & { now?: number } = {}): Promise<AiRunReport> {
  const now = opts.now ?? Date.now();
  const date = new Date(now).toISOString().slice(0, 10);
  const lines: AiRunLine[] = new Array(plan.jobs.length);
  const runs: Run[] = [];
  let costUsd = 0, next = 0;
  const worker = async () => {
    while (next < plan.jobs.length) {
      const i = next++, { prompt, engine } = plan.jobs[i];
      try {
        const got = await fetchAiAnswer({ engine, prompt: prompt.q, location: plan.location }, opts);
        costUsd += got.costUsd;
        if (!got.answered) { lines[i] = { promptId: prompt.id, engine, ok: true, answered: false }; continue; }
        const j = judgeAnswer(got, plan.host, plan.names, plan.competitors);
        runs.push({ id: `rn_${randomBytes(5).toString("hex")}`, date, engine, promptId: prompt.id, outcome: j.outcome, sources: got.domains.slice(0, 12), named: j.named });
        lines[i] = { promptId: prompt.id, engine, ok: true, answered: true, outcome: j.outcome };
      } catch (e) {
        lines[i] = { promptId: prompt.id, engine, ok: false, answered: false, error: e instanceof DataForSeoError ? e.message : "The question could not be asked." };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, plan.jobs.length) }, worker));

  if (costUsd > 0) recordUsage("seo-geo-ai-run", plan.jobs.length, costUsd, `${plan.host} · ${plan.country}`, now);
  const failed = lines.filter((l) => !l.ok).length;
  if (!runs.length) throw new DataForSeoError(lines.find((l) => l.error)?.error ?? "None of the AI engines gave an answer for these questions, so nothing was recorded.");
  const playbook = setData(plan.host, "runs", [...getPlaybook(plan.host).data.runs, ...runs]) ?? getPlaybook(plan.host);
  return { lines, recorded: runs.length, unanswered: lines.filter((l) => l.ok && !l.answered).length, failed, costUsd, playbook };
}
