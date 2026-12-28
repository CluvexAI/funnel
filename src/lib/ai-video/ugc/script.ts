// The UGC script: three variants (hook, body lines, call to action) and a quality review. Claude writes them through the AI Video Director when its key is set; without
// a key (or paused / over its spend cap) a deterministic template filler does, so the buttons always work. Only what the brief says is used: no invented claims.

import { openAgentCall } from "@/lib/agents/use";
import { modelFetch, runTags } from "@/lib/agents/provider";
import { agentApiKey, agentCanCall } from "@/lib/agents/keys";
import { extractJson } from "@/lib/content-studio/llm";
import { DIRECTOR } from "../quick/director";
import { wordCount } from "../characters/prompts";
import { getTemplate } from "./templates";
import { scriptShape, type UgcScript } from "./plan";
import type { UgcBrief, UgcOptions } from "./brief";

const clean = (v: unknown, n: number): string => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, n) : "");
const cut = (s: string, words: number): string => { const w = s.trim().split(/\s+/); return w.length <= words ? s.trim() : w.slice(0, words).join(" ").replace(/[,;:]$/, "") + "."; };
const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
const endDot = (s: string) => (/[.!?]$/.test(s) ? s : `${s}.`);

/** Template filler: a different hook style per variant, body lines from the offer and benefits only, the call to action as the brief wrote it. */
export function builtinScripts(brief: UgcBrief, o: Pick<UgcOptions, "template" | "seconds">): UgcScript[] {
  const t = getTemplate(o.template);
  const shape = scriptShape(t ?? getTemplate("testimonial")!, o.seconds);
  const hooks = [
    `Okay, I have to tell you about ${brief.product}.`,
    `If you want ${lower(brief.benefits[0])}, watch this.`,
    `Quick thing about ${brief.product} before you scroll.`,
  ];
  const pool = [`${brief.offer}`, ...brief.benefits.map((b, i) => (i % 2 ? `Another thing I like: ${lower(b)}` : `What I like most: ${lower(b)}`)), ...(brief.audience ? [`It is made for ${lower(brief.audience)}`] : [])];
  const cta = `${endDot(brief.cta)}${brief.price ? ` ${endDot(brief.price)}` : ""}`;
  return hooks.map((hook, v) => {
    const lines = Array.from({ length: shape.bodyLines }, (_, i) => endDot(cut(pool[(i + v) % pool.length], shape.budgets.body[i] ?? 14)));
    return { hook: cut(hook, shape.budgets.hook), lines, cta: cut(cta, shape.budgets.cta) };
  });
}

/** What a model answered, cleaned to the shape the template needs. Null when it cannot be used. */
export function cleanScripts(raw: unknown, t: { key: string }, seconds: number): UgcScript[] | null {
  const tpl = getTemplate(t.key);
  const list = (raw as { variants?: unknown } | null)?.variants;
  if (!tpl || !Array.isArray(list)) return null;
  const shape = scriptShape(tpl, seconds);
  const out: UgcScript[] = [];
  for (const v of list as { hook?: unknown; lines?: unknown; cta?: unknown }[]) {
    const hook = clean(v?.hook, 200), cta = clean(v?.cta, 200);
    const lines = Array.isArray(v?.lines) ? (v.lines as unknown[]).map((l) => clean(l, 300)).filter(Boolean) : [];
    if (!hook || !cta || lines.length < shape.bodyLines) continue;
    // a line over its clip's budget is shortened, never dropped, so the script keeps its shape
    out.push({ hook: cut(hook, shape.budgets.hook), lines: lines.slice(0, shape.bodyLines).map((l, i) => cut(l, shape.budgets.body[i])), cta: cut(cta, shape.budgets.cta) });
  }
  return out.length ? out.slice(0, 3) : null;
}

const SYSTEM =
  "You write short spoken scripts for UGC-style video ads: a creator talking to the camera, casual first-person, like a friend telling a friend. " +
  "Start with a hook in the first sentence. One idea per line. Every line must fit its word limit. " +
  "Use ONLY facts given in the brief. Never invent prices, discounts, numbers, awards, reviews, results, health, income or guarantee claims, and never name competitors or celebrities. " +
  "Do not write as a verified buyer or a real customer: the speaker is an AI-generated creator giving first impressions of the product. " +
  "Reply with JSON only.";

export interface Written { variants: UgcScript[]; planner: "claude" | "builtin"; note?: string }

export async function writeScripts(brief: UgcBrief, o: Pick<UgcOptions, "template" | "seconds">, fetcher: typeof fetch | null = null): Promise<Written> {
  const builtin = (note?: string): Written => ({ variants: builtinScripts(brief, o), planner: "builtin", ...(note ? { note } : {}) });
  const t = getTemplate(o.template);
  if (!t) return builtin();
  if (!agentCanCall(DIRECTOR)) return builtin();
  const call = openAgentCall(DIRECTOR, { model: process.env.CS_ANTHROPIC_MODEL || "claude-sonnet-5-5", maxTokens: 2000 }, { task: "ugc script", action: "draft_video_script" });
  if (call.stopped) return builtin("The AI Video Director is paused or has reached its spend cap, so a template script was written instead.");
  const shape = scriptShape(t, o.seconds);
  const started = Date.now();
  try {
    const res = await (fetcher ?? modelFetch(DIRECTOR, { budgetMs: 90_000 }))("https://api.anthropic.com/v1/messages", {
      method: "POST",
      signal: AbortSignal.timeout(90_000),
      headers: { "Content-Type": "application/json", "x-api-key": agentApiKey(DIRECTOR), "anthropic-version": "2023-06-01" },
      body: JSON.stringify({
        model: call.model, max_tokens: call.maxTokens, temperature: 0.8, system: call.system(SYSTEM),
        messages: [{ role: "user", content:
          `Brief:\nProduct: ${brief.product}\nWhat it is: ${brief.offer}\nBenefits: ${brief.benefits.join("; ")}\n${brief.price ? `Price or offer: ${brief.price}\n` : ""}${brief.audience ? `Audience: ${brief.audience}\n` : ""}Call to action: ${brief.cta}\n\n` +
          `Style: ${t.label} (${t.feel}). Total length about ${o.seconds} seconds.\n` +
          `Write 3 different variants. Each has: "hook" (max ${shape.budgets.hook} words), "lines" (exactly ${shape.bodyLines} body lines, in this order of purpose: ${t.recipe.filter((r) => r.kind === "talk" && r.role === "body").map((r) => r.hint).join(" | ")}; max words per line: ${shape.budgets.body.join(", ")}), "cta" (max ${shape.budgets.cta} words, ends with the call to action "${brief.cta}").\n` +
          `Reply with JSON only: {"variants":[{"hook":string,"lines":[string],"cta":string}]}` }],
      }),
    });
    if (!res.ok) throw new Error(`Anthropic HTTP ${res.status}`);
    const body = (await res.json()) as { content?: { type: string; text?: string }[]; usage?: { input_tokens?: number; output_tokens?: number } };
    const variants = cleanScripts(extractJson((body.content ?? []).filter((c) => c.type === "text").map((c) => c.text ?? "").join("\n")), t, o.seconds);
    const usage = { tokensIn: Number(body.usage?.input_tokens) || 0, tokensOut: Number(body.usage?.output_tokens) || 0, latencyMs: Date.now() - started };
    if (variants) { call.log({ input: brief.product.slice(0, 80), output: `${variants.length} script variants`, ok: true, ...runTags(res), fallback: false, outcome: "ugc script drafted", ...usage }); return { variants, planner: "claude" }; }
    call.log({ input: brief.product.slice(0, 80), output: "No usable script", ok: false, engine: "fallback", fallback: true, ...usage });
    return builtin("Claude's script could not be used, so a template script was written instead.");
  } catch (e) {
    call.log({ input: brief.product.slice(0, 80), output: e instanceof Error ? e.message : "error", ok: false, engine: "fallback", fallback: true });
    return builtin("Claude could not be reached, so a template script was written instead.");
  }
}

// ── review ───────────────────────────────────────────────────────────────────────────────────────────────────────────────
export interface ScriptIssue { severity: "fix" | "tip"; line: string; problem: string }
export interface ScriptReview { score: number; issues: ScriptIssue[] }

const HARD_CLAIMS = /\b(guarantee[ds]?|guaranteed|100%|cures?|cured|clinically (proven|tested)|doctor[- ](approved|recommended)|FDA|lose \d+|make \$?\d+|earn \$?\d+|get rich|#1|number one|best in (the )?(world|class|town)|award[- ]winning|risk[- ]free|miracle)\b/i;
const NUMBERS = /\$\s?\d[\d,.]*|\d+(?:\.\d+)?\s?%|\b\d+\s?(?:days?|weeks?|hours?|minutes?|months?|years?|x)\b/gi;
const BUYER = /\b(verified (buyer|customer|purchase)|as a (paying )?customer|my customers|i (bought|paid for|purchased)|real customer|customer review|five stars?|5 stars?)\b/i;
const BRANDS = /\b(disney|marvel|nike|adidas|apple|coca-?cola|pepsi|starbucks|mcdonald'?s|netflix|amazon|google|taylor swift|elon musk|trump|biden|messi|ronaldo)\b/i;
const WEAK_OPEN = /^(hi|hello|hey)\b[^.!?]{0,12}(guys|everyone|everybody|friends|there)\b/i;

/** Checks a script against the brief: claims the brief does not make, numbers it does not contain, buyer-style lines, brands, weak hooks and over-long lines. */
export function reviewScript(script: UgcScript, brief: UgcBrief, o: Pick<UgcOptions, "template" | "seconds">): ScriptReview {
  const issues: ScriptIssue[] = [];
  const briefText = [brief.product, brief.offer, brief.benefits.join(" "), brief.price ?? "", brief.audience ?? "", brief.cta].join(" ").toLowerCase();
  const t = getTemplate(o.template);
  const shape = t ? scriptShape(t, o.seconds) : null;
  const all: { line: string; cap?: number }[] = [{ line: script.hook, cap: shape?.budgets.hook }, ...script.lines.map((l, i) => ({ line: l, cap: shape?.budgets.body[i] })), { line: script.cta, cap: shape?.budgets.cta }];
  for (const { line, cap } of all) {
    const hard = HARD_CLAIMS.exec(line);
    if (hard && !briefText.includes(hard[0].toLowerCase())) issues.push({ severity: "fix", line, problem: `“${hard[0]}” is a claim the brief does not make. Remove it or add the proof to the brief.` });
    for (const n of line.match(NUMBERS) ?? []) if (!briefText.replace(/\s/g, "").includes(n.toLowerCase().replace(/\s/g, ""))) issues.push({ severity: "fix", line, problem: `“${n}” is not in the brief. Only use numbers and prices you gave.` });
    if (BUYER.test(line)) issues.push({ severity: "fix", line, problem: "This reads like a real customer's review, but the creator is AI-generated. Say it as first impressions or a demo." });
    const brand = BRANDS.exec(line);
    if (brand && !briefText.includes(brand[0].toLowerCase())) issues.push({ severity: "fix", line, problem: `Do not name “${brand[0]}”: brands and famous people are not allowed in the ad.` });
    if (cap && wordCount(line) > cap) issues.push({ severity: "fix", line, problem: `Too long for its clip (${wordCount(line)} words, about ${cap} at most).` });
  }
  if (WEAK_OPEN.test(script.hook)) issues.push({ severity: "tip", line: script.hook, problem: "A greeting is a weak hook. Open with the problem or the surprise." });
  if (wordCount(script.hook) > 14) issues.push({ severity: "tip", line: script.hook, problem: "Make the hook shorter so it lands in the first two seconds." });
  if (!script.cta.toLowerCase().includes(brief.cta.toLowerCase().replace(/[.!]/g, "").split(" ")[0])) issues.push({ severity: "tip", line: script.cta, problem: "End with the call to action from the brief." });
  const score = Math.max(0, 100 - issues.filter((i) => i.severity === "fix").length * 15 - issues.filter((i) => i.severity === "tip").length * 5);
  return { score, issues };
}
