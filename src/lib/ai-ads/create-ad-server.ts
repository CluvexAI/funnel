// Server side of the Create Ad employee: the Claude call, the agent config (Admin → AI agents) and the run log.
// Kept apart from create-ad.ts because that file is also imported by browser components and must not pull in node:fs.

import { liveAdRules } from "@/lib/agents/rules-live";
import { modelFetch, runTags } from "@/lib/agents/provider";
import { agentApiKey, agentCanCall } from "@/lib/agents/keys";
import { gateAction, recordAgentRun, resolveAgent, type Resolved } from "@/lib/agents/runtime";
import { CTAS, IMAGE_THEMES, builtinAd, clean, fit, trailingEmoji, type Cta, type CreateAdInput, type CreatedAd, type ImageTheme } from "./create-ad";
import { CREATE_AD_SYSTEM } from "./prompts";

export const AGENT_SLUG = "ai-ads-create-ad";

const CLAUDE_API_URL = "https://api.anthropic.com/v1/messages";
const claudeModel = (): string => process.env.CLAUDE_MODEL || "claude-sonnet-5-5";

interface Asked { json: Record<string, unknown> | null; tokensIn: number; tokensOut: number; latencyMs: number; raw: string; tags?: ReturnType<typeof runTags> }

/** The prompt, model and token limit come from the agent's published config (Admin → AI agents); without one, today's built-in values. */
async function askClaude(input: CreateAdInput, apiKey: string, fetchImpl: typeof fetch, resolved: Resolved): Promise<Asked | null> {
  const system = resolved.ok ? resolved.config.systemPrompt : CREATE_AD_SYSTEM;
  const model = resolved.ok ? resolved.config.model : claudeModel();
  const maxTokens = resolved.ok ? resolved.config.maxTokens || 1800 : 1800;
  const started = Date.now();
  const user =
    `Everything the advertiser chose:\n${JSON.stringify({
      niche: input.niche,
      discount: input.discount && input.discount !== "none" ? input.discount : null,
      whatToPromote: clean(input.offer, 300),
      platforms: [input.platforms.meta ? "Meta" : null, input.platforms.google ? "Google" : null].filter(Boolean),
      business: input.business,
      creativeMode: input.creativeMode,
    })}\n` +
    'Reply with JSON only: {"adCopies": string[3], "headlines": string[3], "descriptions": string[3], "cta": string, "image": {"headline": string, "subline": string, "badge": string, "theme": string, "icon": string}}.';
  try {
    const res = await fetchImpl(CLAUDE_API_URL, {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": apiKey, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({ model, max_tokens: maxTokens, system, messages: [{ role: "user", content: user }] }),
      signal: AbortSignal.timeout(40_000),
    });
    if (!res.ok) return null;
    const payload = (await res.json()) as { content?: { type: string; text?: string }[]; usage?: { input_tokens?: number; output_tokens?: number } };
    const text = (payload.content ?? []).filter((b) => b.type === "text").map((b) => b.text ?? "").join("");
    const usage = { tokensIn: Number(payload.usage?.input_tokens) || 0, tokensOut: Number(payload.usage?.output_tokens) || 0, latencyMs: Date.now() - started, raw: text, tags: runTags(res) };
    try {
      const json = JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)) as unknown;
      return { json: json && typeof json === "object" ? (json as Record<string, unknown>) : null, ...usage };
    } catch {
      return { json: null, ...usage };
    }
  } catch {
    return null;
  }
}

const list = (v: unknown, n: number, max: number): string[] =>
  (Array.isArray(v) ? v : []).map((x) => fit(String(x ?? ""), max)).filter(Boolean).slice(0, n);

/** Build the ad. Anything Claude leaves out or gets wrong is filled from the built-in draft. */
export async function createAd(input: CreateAdInput, deps: { apiKey?: string; fetchImpl?: typeof fetch } = {}): Promise<CreatedAd> {
  // Create Ad's built-in draft uses the niche agent's published rules (and the image agent's look), same as the browser does.
  try { liveAdRules(); } catch { /* defaults stay */ }
  const fallback = builtinAd(input);
  const summary = `${input.niche} · ${input.offer}`.slice(0, 300);
  const resolved = resolveAgent(AGENT_SLUG, { task: input.niche });
  const gate = gateAction(AGENT_SLUG, "draft_ad");
  const log = (ad: CreatedAd, ok: boolean, asked: Asked | null, fb: boolean) =>
    recordAgentRun(AGENT_SLUG, {
      resolved, input: summary, output: JSON.stringify(ad).slice(0, 2000), ok, engine: ad.engine === "claude" ? asked?.tags?.engine ?? "claude" : "fallback", backupModel: asked?.tags?.backupModel, failoverReason: asked?.tags?.failoverReason, tokensIn: asked?.tokensIn, tokensOut: asked?.tokensOut,
      latencyMs: asked?.latencyMs, tierOutcome: gate.outcome, fallback: fb, outcome: "ad drafted",
    });

  // Paused, over its monthly cap, or the draft action is not allowed to run on its own: the built-in draft answers.
  const stopped = (!resolved.ok && resolved.reason !== "no-config") || !gate.allowed;
  const apiKey = (deps.apiKey ?? agentApiKey(AGENT_SLUG)).trim();
  // A key given by a test is used as it is; otherwise the agent may also run on OmniRoute alone (no key) or fall back to it.
  const canCall = deps.apiKey !== undefined ? !!apiKey : agentCanCall(AGENT_SLUG);
  if (!canCall || stopped) {
    log(fallback, true, null, true);
    return fallback;
  }
  const asked = await askClaude(input, apiKey, deps.fetchImpl ?? modelFetch(AGENT_SLUG, { budgetMs: 40_000 }), resolved);
  const j = asked?.json ?? null;
  if (!j) {
    log(fallback, false, asked, true);
    return fallback;
  }

  const adCopies = (Array.isArray(j.adCopies) ? j.adCopies : []).map((x) => clean(x, 480)).filter(Boolean).slice(0, 3);
  const headlines = list(j.headlines, 3, 30);
  const descriptions = list(j.descriptions, 3, 90);
  if (!adCopies.length || !headlines.length) {
    log(fallback, false, asked, true);
    return fallback;
  }

  const ctaRaw = clean(j.cta, 30);
  const cta = (CTAS.find((c) => c.toLowerCase() === ctaRaw.toLowerCase()) ?? fallback.cta) as Cta;
  const im = (j.image && typeof j.image === "object" ? j.image : {}) as Record<string, unknown>;
  const theme = (IMAGE_THEMES as readonly string[]).includes(String(im.theme)) ? (String(im.theme) as ImageTheme) : fallback.image.theme;
  const icon = trailingEmoji(String(im.icon ?? "")) || fallback.image.icon;
  const ad: CreatedAd = {
    adCopies,
    headlines: headlines.length ? headlines : fallback.headlines,
    descriptions: descriptions.length ? descriptions : fallback.descriptions,
    cta,
    image: {
      headline: fit(clean(im.headline, 80), 44) || fallback.image.headline,
      subline: fit(clean(im.subline, 120), 70) || fallback.image.subline,
      badge: fit(clean(im.badge, 40), 26) || fallback.image.badge,
      theme,
      icon,
    },
    engine: "claude",
  };
  log(ad, true, asked, false);
  return ad;
}
