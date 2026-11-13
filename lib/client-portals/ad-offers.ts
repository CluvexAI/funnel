// AI offer suggestions for the Instant Ad Builder (Paid Ads → Launch Ad → Create New Ad).
// Claude when ANTHROPIC_API_KEY is configured; otherwise short builtin offers so the builder always works.
// Pure of auth/rate limits — the route (app/api/p/[slug]/ad-offers) owns those.

import { groundingText, productAllowed, type BusinessProfile } from "./business-profile";
import { builtinCopies, builtinOffers, cleanCopies, cleanOffers, COPY_COUNT, MAX_OFFER_LEN, OFFER_COUNT, type CopyInput, type OfferInput } from "./ad-text";

export * from "./ad-text";

const CLAUDE_API_URL = "https://api.anthropic.com/v1/messages";
const CLAUDE_MODEL = process.env.CLAUDE_MODEL || "claude-sonnet-4-5";

export async function generateAdOffers(input: OfferInput): Promise<{ offers: string[]; source: "ai" | "builtin" }> {
  const builtin = builtinOffers(input);
  const apiKey = process.env.ANTHROPIC_API_KEY?.trim();
  if (!apiKey) return { offers: builtin, source: "builtin" };

  const system =
    "You write short, high-converting Facebook ad headlines for local businesses. " +
    "Only promise things any business in the niche could honestly offer; never invent prices, percentages, awards or guarantees. " +
    `Reply with ONLY a JSON array of exactly ${OFFER_COUNT} strings, each under ${MAX_OFFER_LEN} characters, ending with one relevant emoji.`;
  const user =
    `Business: ${input.businessName || "a local business"}\nNiche: ${input.niche}\n` +
    `Discount allowed: ${input.discount ? "yes (keep it generic, no numbers)" : "no"}\n` +
    `Request: ${input.prompt.slice(0, 500)}`;

  try {
    const response = await fetch(CLAUDE_API_URL, {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": apiKey, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({ model: CLAUDE_MODEL, max_tokens: 600, system, messages: [{ role: "user", content: user }] }),
      signal: AbortSignal.timeout(20_000),
    });
    if (!response.ok) return { offers: builtin, source: "builtin" };
    const payload = (await response.json()) as { content?: { type: string; text?: string }[] };
    const text = (payload.content ?? []).filter((b) => b.type === "text").map((b) => b.text ?? "").join("");
    const json = text.slice(text.indexOf("["), text.lastIndexOf("]") + 1);
    const offers = cleanOffers(JSON.parse(json));
    return offers.length >= 3 ? { offers, source: "ai" } : { offers: builtin, source: "builtin" };
  } catch {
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
  const apiKey = process.env.ANTHROPIC_API_KEY?.trim();
  if (!apiKey) return { copies: builtin, source: "builtin" };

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

  try {
    const response = await fetch(CLAUDE_API_URL, {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": apiKey, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({ model: CLAUDE_MODEL, max_tokens: 1500, system, messages: [{ role: "user", content: user }] }),
      signal: AbortSignal.timeout(25_000),
    });
    if (!response.ok) return { copies: builtin, source: "builtin" };
    const payload = (await response.json()) as { content?: { type: string; text?: string }[] };
    const text = (payload.content ?? []).filter((b) => b.type === "text").map((b) => b.text ?? "").join("");
    // Drop any draft that names something the research says the business does not offer.
    const raw: unknown = JSON.parse(text.slice(text.indexOf("["), text.lastIndexOf("]") + 1));
    const allowed = Array.isArray(raw) ? raw.filter((c) => typeof c !== "string" || productAllowed(profile, "", c)) : raw;
    const copies = cleanCopies(allowed); // filter first, so a rejected draft never takes up one of the three slots
    return copies.length === COPY_COUNT ? { copies, source: "ai" } : { copies: builtin, source: "builtin" };
  } catch {
    return { copies: builtin, source: "builtin" };
  }
}
