// Server side of the AI Product Agent: the Claude call, the agent config (Admin > AI agents) and the run log.
// Kept apart from ai-products.ts because that file is also imported by browser components and must not pull in node:fs.

import { openAgentCall } from "@/lib/agents/use";
import { modelFetch, runTags } from "@/lib/agents/provider";
import { agentApiKey, agentCanCall } from "@/lib/agents/keys";
import { MAX_ITEMS_PER_RUN, type AiGeneratedProduct, type GeneratedCatalog } from "./ai-products";

// ── Claude engine (used when ANTHROPIC_API_KEY is configured) ────────────────

const CLAUDE_API_URL = "https://api.anthropic.com/v1/messages";
const CLAUDE_MODEL = process.env.CLAUDE_MODEL || "claude-sonnet-5-5";
const AGENT = "ai-product-agent";

/**
 * Tolerant JSON extraction for Claude's reply: strips code fences and finds the
 * outermost JSON object so minor chatter around the payload doesn't break parsing.
 */
export function parseClaudeCatalog(text: string): unknown {
  const stripped = text.replace(/^\s*```(?:json)?/i, "").replace(/```\s*$/i, "");
  const start = stripped.indexOf("{");
  const end = stripped.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) {
    throw new Error("No JSON object found in model output.");
  }
  const parsed = JSON.parse(stripped.slice(start, end + 1)) as {
    businessCategory?: unknown;
    categories?: unknown;
    products?: unknown;
  };
  if (!Array.isArray(parsed.products) || !Array.isArray(parsed.categories)) {
    throw new Error("Model output is missing products/categories arrays.");
  }
  return parsed;
}

function buildClaudePrompt(input: {
  prompt: string;
  businessCategory: string;
  productCategory?: string;
  existingNames: string[];
}): { system: string; user: string } {
  const system = [
    "You are a product catalog generator for small-business online stores.",
    "Return ONLY a raw JSON object (no markdown, no commentary) with this exact shape:",
    '{"businessCategory": string, "categories": string[], "products": [{',
    '"name": string,',
    '"description": string (max 120 characters),',
    '"categoryName": string (must be one of categories),',
    '"type": "menu_item" | "service" | "digital" | "physical",',
    '"price": integer in INR,',
    '"compareAtPrice": integer or null (only when higher than price),',
    '"badges": array from ["bestseller", "chefs_pick", "new"],',
    '"imageUrl": string (a relevant https:// image URL or empty string),',
    '"confidence": number between 0 and 1',
    "}]}",
    "Business-appropriate output only: a restaurant gets dishes and food categories;",
    "an agency gets service packages; a retail store gets physical goods.",
    "Never invent duplicate names of products that already exist.",
    "Quality rules (every item is shown to real customers):",
    "- Use real, specific item names. Never placeholders such as Product 1, Service A or Item.",
    "- Each description is one clear sentence (at least 25 characters) that says what the customer gets. No filler, no all-caps, no emojis, no repeating the name.",
    "- Do not invent facts: no awards, certifications, ingredients, guarantees or claims that were not given. Offer only what the business description and research say it offers.",
    "- If a Location is given, use names and price levels that fit that city and market. Prices are whole rupees and realistic for that business type and place; never 0.",
    "- Give 8 to 12 items spread over 3 to 5 categories, each category named in plain words.",
    '- "confidence" is how sure you are that THIS business offers the item. 0.8 to 0.95 for items that are standard for the business type and city in the description (a Kolkata food store sells rolls, biryani and sweets). Use 0.5 to 0.69 only for an item you are really unsure this business has. Do not lower every item just because the description is short.',
    '- Leave "imageUrl" empty unless you are certain of a real https:// photo of that exact item.',
  ].join("\n");

  const user = [
    `Business category: ${input.businessCategory || "unknown"}`,
    input.productCategory ? `Product category focus: ${input.productCategory}` : "",
    `Store description / what they sell: ${input.prompt}`,
    input.existingNames.length
      ? `Existing products (do NOT repeat these): ${input.existingNames.join(", ")}`
      : "",
    `Return at most ${MAX_ITEMS_PER_RUN} products.`,
  ]
    .filter(Boolean)
    .join("\n");

  return { system, user };
}

/**
 * Generate a catalog with Claude. Returns null when no API key is configured
 * (callers fall back to the heuristic engine) and throws a friendly error when
 * the model replies twice with malformed JSON (plan §3: retry once, then error).
 */
export async function generateWithClaude(input: {
  prompt: string;
  businessCategory?: string;
  productCategory?: string;
  existingNames?: string[];
}): Promise<GeneratedCatalog | null> {
  if (!agentCanCall(AGENT)) return null;
  const apiKey = agentApiKey(AGENT);

  const built = buildClaudePrompt({
    prompt: input.prompt,
    businessCategory: input.businessCategory ?? "",
    productCategory: input.productCategory,
    existingNames: input.existingNames ?? [],
  });
  const { user } = built;
  // Prompt additions, model and limit come from the agent's published config (Admin > AI agents); until then, today's values.
  const call = openAgentCall(AGENT, { model: CLAUDE_MODEL, maxTokens: 4096 }, { task: input.prompt.slice(0, 80), action: "draft_catalog" });
  // Paused, over its cap or gated: behave as with no key, so the caller uses the industry generator.
  if (call.stopped) return null;
  const system = call.system(built.system);
  const started = Date.now();

  let lastError = "";
  for (let attempt = 0; attempt < 2; attempt++) {
    const response = await modelFetch(AGENT, { budgetMs: 30_000 })(CLAUDE_API_URL, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: call.model,
        max_tokens: call.maxTokens,
        system,
        messages: [{ role: "user", content: user }],
      }),
      signal: AbortSignal.timeout(30_000),
    });

    if (!response.ok) {
      call.log({ input: input.prompt.slice(0, 300), output: `HTTP ${response.status}`, ok: false, engine: "fallback", fallback: true });
      throw new Error(
        response.status === 401
          ? "The AI key was rejected. Ask your admin to update ANTHROPIC_API_KEY."
          : `Claude returned ${response.status}. Please try again in a moment.`,
      );
    }

    const payload = (await response.json()) as { content?: { type: string; text?: string }[]; usage?: { input_tokens?: number; output_tokens?: number } };
    const text = (payload.content ?? [])
      .filter((block) => block.type === "text")
      .map((block) => block.text ?? "")
      .join("");

    try {
      const parsed = parseClaudeCatalog(text) as {
        businessCategory?: string;
        categories: string[];
        products: unknown[];
      };
      call.log({ input: input.prompt.slice(0, 300), output: text.slice(0, 2000), ok: true, ...runTags(response), fallback: false, outcome: "catalogue drafted", tokensIn: Number(payload.usage?.input_tokens) || 0, tokensOut: Number(payload.usage?.output_tokens) || 0, latencyMs: Date.now() - started });
      return {
        category:
          typeof parsed.businessCategory === "string" && parsed.businessCategory
            ? parsed.businessCategory
            : (input.businessCategory || "retail"),
        categories: parsed.categories.filter((c): c is string => typeof c === "string" && !!c.trim()),
        products: parsed.products as AiGeneratedProduct[],
      };
    } catch (e) {
      lastError = e instanceof Error ? e.message : "malformed output";
    }
  }

  call.log({ input: input.prompt.slice(0, 300), output: lastError, ok: false, engine: "fallback", fallback: true });
  throw new Error(
    `The AI returned malformed data twice (${lastError}). Please try again, or simplify your description.`,
  );
}

