// AI Audit, step 2: the written part of the report. Claude when ANTHROPIC_API_KEY is set (same convention as
// lib/client-portals/ai-content.ts); otherwise a built-in template built from the same findings, so an audit
// always completes. The model only ever sees the structured findings, never the raw page, and its output is
// treated as plain text (clamped, no markup is rendered from it).

import type { BusinessInput, Finding, Scores } from "./analyze";
import { gradeFor } from "./analyze";

export interface Narrative {
  summary: string;
  topOpportunities: string[];
  /** A short, friendly opening message the agency can send (WhatsApp / email). */
  pitch: string;
  engine: "opencode" | "claude" | "builtin";
}

import { openAgentCall } from "@/lib/agents/use";
import { modelFetch, runTags } from "@/lib/agents/provider";
import { agentApiKey, agentCanCall } from "@/lib/agents/keys";

const CLAUDE_API_URL = "https://api.anthropic.com/v1/messages";
const CLAUDE_MODEL = process.env.CLAUDE_MODEL || "claude-sonnet-4-5";

const clamp = (s: unknown, n: number): string => (typeof s === "string" ? s.replace(/\s+/g, " ").trim().slice(0, n) : "");
const rank = { critical: 0, warning: 1, info: 2, good: 3 } as const;

export function builtinNarrative(biz: BusinessInput, findings: Finding[], scores: Scores): Narrative {
  const issues = findings.filter((f) => f.severity !== "good").sort((a, b) => rank[a.severity] - rank[b.severity]);
  const good = findings.filter((f) => f.severity === "good");
  const grade = gradeFor(scores.overall);
  const top = issues.slice(0, 4).map((f) => `${f.title}${f.fix ? ` — ${f.fix}` : ""}`);
  const where = biz.city ? ` in ${biz.city}` : "";
  return {
    summary:
      `${biz.name}${where} scores ${scores.overall}/100 (grade ${grade}) for its online presence. ` +
      (issues.length ? `We found ${issues.length} thing${issues.length === 1 ? "" : "s"} to improve` : "No major problems were found") +
      (good.length ? ` and ${good.length} thing${good.length === 1 ? "" : "s"} already working well.` : ".") +
      (issues[0] ? ` The biggest gap: ${issues[0].title.toLowerCase()}.` : ""),
    topOpportunities: top,
    pitch:
      `Hi! I looked at ${biz.name}'s online presence and found ${issues.length || "a few"} quick wins` +
      (issues[0] ? ` — for example "${issues[0].title.toLowerCase()}"` : "") +
      `. I put together a short report with the fixes. Can I send it over?`,
    engine: "builtin",
  };
}

function buildPrompt(biz: BusinessInput, findings: Finding[], scores: Scores) {
  const system =
    "You are a senior digital-marketing consultant writing an audit summary for a local business owner in India. " +
    "Be specific, plain-spoken and encouraging; no jargon. Use ONLY the facts provided; never invent numbers, competitors or results. " +
    'Reply with JSON only: {"summary": string (max 70 words), "topOpportunities": string[] (3-5 items, each one concrete action with the benefit), "pitch": string (max 45 words, a friendly first message offering to share the report)}.';
  const user = JSON.stringify({
    business: { name: biz.name, city: biz.city ?? null, googleRating: biz.rating ?? null, googleReviews: biz.reviews ?? null },
    scores,
    findings: findings.filter((f) => f.severity !== "good").map((f) => ({ category: f.category, severity: f.severity, title: f.title, detail: f.detail, fix: f.fix })),
    working: findings.filter((f) => f.severity === "good").map((f) => f.title),
  });
  return { system, user };
}

export async function generateNarrative(biz: BusinessInput, findings: Finding[], scores: Scores): Promise<Narrative> {
  const builtin = builtinNarrative(biz, findings, scores);
  if (!agentCanCall("ai-audit-narrative")) return builtin;
  const apiKey = agentApiKey("ai-audit-narrative");
  const { system, user } = buildPrompt(biz, findings, scores);
  const call = openAgentCall("ai-audit-narrative", { model: CLAUDE_MODEL, maxTokens: 1024 }, { task: biz.name, action: "write_narrative" });
  if (call.stopped) return builtin;
  const started = Date.now();
  try {
    const res = await modelFetch("ai-audit-narrative", { budgetMs: 30_000 })(CLAUDE_API_URL, {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": apiKey, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({ model: call.model, max_tokens: call.maxTokens, system: call.system(system), messages: [{ role: "user", content: user }] }),
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) { call.log({ input: biz.name, output: `HTTP ${res.status}`, ok: false, engine: "fallback", fallback: true }); return builtin; }
    const payload = (await res.json()) as { content?: { type: string; text?: string }[]; usage?: { input_tokens?: number; output_tokens?: number } };
    const usage = { tokensIn: Number(payload.usage?.input_tokens) || 0, tokensOut: Number(payload.usage?.output_tokens) || 0, latencyMs: Date.now() - started };
    const text = (payload.content ?? []).filter((b) => b.type === "text").map((b) => b.text ?? "").join("");
    const json = JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)) as Partial<Narrative>;
    const opportunities = Array.isArray(json.topOpportunities) ? json.topOpportunities.map((o) => clamp(o, 220)).filter(Boolean).slice(0, 5) : [];
    const summary = clamp(json.summary, 600);
    const pitch = clamp(json.pitch, 400);
    if (!summary || opportunities.length === 0 || !pitch) { call.log({ input: biz.name, output: text.slice(0, 500), ok: false, engine: "fallback", fallback: true, ...usage }); return builtin; }
    call.log({ input: biz.name, output: summary, ok: true, ...runTags(res), fallback: false, outcome: "narrative written", ...usage });
    return { summary, topOpportunities: opportunities, pitch, engine: "claude" };
  } catch {
    call.log({ input: biz.name, output: "Could not use Claude's answer", ok: false, engine: "fallback", fallback: true });
    return builtin;
  }
}
