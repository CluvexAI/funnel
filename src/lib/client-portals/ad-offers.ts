// AI offer suggestions for the Instant Ad Builder (Paid Ads → Launch Ad → Create New Ad).
// Claude when a key is configured (or OmniRoute, the backup route, when Claude fails or has no key); otherwise short builtin offers so the builder
// always works. This is the "ad-offers-agent" of the Agent Configuration Center: its prompt additions, model, limits, pause switch and run log apply.
// Pure of auth/rate limits — the route (app/api/p/[slug]/ad-offers) owns those.

import { agentApiKey, agentCanCall } from "@/lib/agents/keys";
import { modelFetch, runTags } from "@/lib/agents/provider";
import { openAgentCall } from "@/lib/agents/use";
import { groundingText, productAllowed, type BusinessProfile } from "./business-profile";
import { builtinCopies, builtinOffers, cleanCopies, cleanOffers, COPY_COUNT, MAX_OFFER_LEN, OFFER_COUNT, type CopyInput, type OfferInput } from "./ad-text";

export * from "./ad-text";

const CLAUDE_API_URL = "https://api.anthropic.com/v1/messages";
const CLAUDE_MODEL = process.env.CLAUDE_MODEL || "claude-sonnet-4-5";
const AGENT = "ad-offers-agent";

export async function generateAdOffers(input: OfferInput): Promise<{ offers: string[]; source: "ai" | "builtin" }> {
  const builtin = builtinOffers(input);
  if (!agentCanCall(AGENT)) return { offers: builtin, source: "builtin" };
  const apiKey = agentApiKey(AGENT);

  const system =
    "You write short, high-converting Facebook ad headlines for local businesses. " +
    "Only promise things any business in the niche could honestly offer; never invent prices, percentages, awards or guarantees. " +
    `Reply with ONLY a JSON array of exactly ${OFFER_COUNT} strings, each under ${MAX_OFFER_LEN} characters, ending with one relevant emoji.`;
  const user =
    `Business: ${input.businessName || "a local business"}\nNiche: ${input.niche}\n` +
    `Discount allowed: ${input.discount ? "yes (keep it generic, no numbers)" : "no"}\n` +
    `Request: ${input.prompt.slice(0, 500)}`;

  // Prompt additions, model and limit come from the agent's published config (Admin > AI agents); until then, today's values.
  const call = openAgentCall(AGENT, { model: CLAUDE_MODEL, maxTokens: 600 }, { task: input.niche, action: "draft_offers" });
  if (call.stopped) return { offers: builtin, source: "builtin" };
  const started = Date.now();
  try {
    const response = await modelFetch(AGENT, { budgetMs: 20_000 })(CLAUDE_API_URL, {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": apiKey, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({ model: call.model, max_tokens: call.maxTokens, system: call.system(system), messages: [{ role: "user", content: user }] }),
      signal: AbortSignal.timeout(20_000),
    });
    if (!response.ok) { call.log({ input: input.niche, output: `HTTP ${response.status}`, ok: false, engine: "fallback", fallback: true }); return { offers: builtin, source: "builtin" }; }
    const payload = (await response.json()) as { content?: { type: string; text?: string }[]; usage?: { input_tokens?: number; output_tokens?: number } };
    const usage = { tokensIn: Number(payload.usage?.input_tokens) || 0, tokensOut: Number(payload.usage?.output_tokens) || 0, latencyMs: Date.now() - started };
    const text = (payload.content ?? []).filter((b) => b.type === "text").map((b) => b.text ?? "").join("");
    const json = text.slice(text.indexOf("["), text.lastIndexOf("]") + 1);
    const offers = cleanOffers(JSON.parse(json));
    if (offers.length < 3) { call.log({ input: input.niche, output: text.slice(0, 500), ok: false, engine: "fallback", fallback: true, ...usage }); return { offers: builtin, source: "builtin" }; }
    call.log({ input: input.niche, output: offers.join(" | "), ok: true, ...runTags(response), fallback: false, outcome: "offers drafted", ...usage });
    return { offers, source: "ai" };
  } catch {
    call.log({ input: input.niche, output: "Could not use the model's answer", ok: false, engine: "fallback", fallback: true });
    return { offers: builtin, source: "builtin" };
  }
}

// ── Ad copy (Instant Ad Builder → final stage) ────────────────────────────────

export async function generateAdCopies(
  input: CopyInput,
  profile: BusinessProfile | null = null,
  /** The owner's Inserts (ownerFacts()) — details the AI may state as true. */
  facts = "",
): Promise<{ copies: string[]; source: "ai" | "builtin" }> {
  const builtin = builtinCopies(input);
  if (!agentCanCall(AGENT)) return { copies: builtin, source: "builtin" };
  const apiKey = agentApiKey(AGENT);

  const system =
    "You are a senior direct-response copywriter for local-business Facebook and Google ads. Write for the business's CUSTOMERS " +
    "(never address the business category itself, e.g. never 'Attention <niche> customers'). Each ad: a scroll-stopping first line, " +
    "the offer in plain words, two or three short ✅ benefit lines, then one clear call to action. Give the three ads three different " +
    "angles (benefit-led, question/problem-led, reasons-to-choose). Promote ONLY the offer you are given; never invent prices, percentages, " +
    "awards, guarantees, years in business, reviews or services. Keep the literal variables {{Target Area Name}} and {{Business Name}} " +
    "where a place or business name belongs. Warm, specific, human — no clichés like 'game-changer' or 'revolutionary'. " +
    `Reply with ONLY a JSON array of exactly ${COPY_COUNT} strings (each 250-450 characters, a few emojis, line breaks as \\n).`;
  const user =
    `Business: ${input.businessName || "{{Business Name}}"}\nNiche: ${input.niche}\nOffer to promote: ${input.offer.slice(0, 200)}\n` +
    `Discount allowed: ${input.discount ? "yes (generic wording, no numbers)" : "no"}` +
    (groundingText(profile) ? `\n\n${groundingText(profile)}` : "") +
    (facts ? `\n\n${facts}` : "");

  const call = openAgentCall(AGENT, { model: CLAUDE_MODEL, maxTokens: 1500 }, { task: input.niche, action: "draft_copies" });
  if (call.stopped) return { copies: builtin, source: "builtin" };
  const started = Date.now();
  try {
    const response = await modelFetch(AGENT, { budgetMs: 25_000 })(CLAUDE_API_URL, {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": apiKey, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({ model: call.model, max_tokens: call.maxTokens, system: call.system(system), messages: [{ role: "user", content: user }] }),
      signal: AbortSignal.timeout(25_000),
    });
    if (!response.ok) { call.log({ input: input.niche, output: `HTTP ${response.status}`, ok: false, engine: "fallback", fallback: true }); return { copies: builtin, source: "builtin" }; }
    const payload = (await response.json()) as { content?: { type: string; text?: string }[]; usage?: { input_tokens?: number; output_tokens?: number } };
    const usage = { tokensIn: Number(payload.usage?.input_tokens) || 0, tokensOut: Number(payload.usage?.output_tokens) || 0, latencyMs: Date.now() - started };
    const text = (payload.content ?? []).filter((b) => b.type === "text").map((b) => b.text ?? "").join("");
    // Drop any draft that names something the research says the business does not offer.
    const raw: unknown = JSON.parse(text.slice(text.indexOf("["), text.lastIndexOf("]") + 1));
    const allowed = Array.isArray(raw) ? raw.filter((c) => typeof c !== "string" || productAllowed(profile, "", c)) : raw;
    const copies = cleanCopies(allowed); // filter first, so a rejected draft never takes up one of the three slots
    if (copies.length !== COPY_COUNT) { call.log({ input: input.niche, output: text.slice(0, 500), ok: false, engine: "fallback", fallback: true, ...usage }); return { copies: builtin, source: "builtin" }; }
    call.log({ input: input.niche, output: copies[0].slice(0, 300), ok: true, ...runTags(response), fallback: false, outcome: "copies drafted", ...usage });
    return { copies, source: "ai" };
  } catch {
    call.log({ input: input.niche, output: "Could not use the model's answer", ok: false, engine: "fallback", fallback: true });
    return { copies: builtin, source: "builtin" };
  }
}
