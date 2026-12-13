/**
 * Client Portals — AI Content Agent: store story/tagline copy (Claude when
 * ANTHROPIC_API_KEY is set, polished builtin templates otherwise), product/cover
 * imagery (OpenAI gpt-image-1 when OPENAI_API_KEY is set, designed in-app SVG art
 * otherwise), and a Seedance brand video (fal.ai when FAL_KEY is set).
 *
 * Like the AI Product Agent, every provider is optional: the same call sites work
 * on a bare server with deterministic output, and the API keys are only ever read
 * server-side (route handler), never shipped to the client. Only the finished
 * URL/artwork leaves this module — never a key.
 */

import { randomUUID } from "node:crypto";
import { connectorAllowed } from "@/lib/agents/runtime";
import { agentKey } from "@/lib/agents/keys";
import { geminiImage } from "@/lib/ai-images/gemini";
import { elevenImage, elevenVideo } from "@/lib/ai-images/elevenlabs";
import { kieImage, kieVideo } from "@/lib/ai-images/kie";
import { openAgentCall } from "@/lib/agents/use";
import { modelFetch, runTags } from "@/lib/agents/provider";
import { agentApiKey, agentCanCall } from "@/lib/agents/keys";
import { saveUploadBytes } from "@/lib/uploads/storage";
import {
  classifyIndustry,
  describeProduct,
  inferProductType,
  INDUSTRY_LABEL,
} from "@/lib/client-portals/ai-products";
import type { IndustryId, ProductType } from "@/lib/client-portals/ai-products";
import { coverPrompt, type CoverPalette } from "@/lib/client-portals/cover-prompt";

export interface StoreContentDraft {
  tagline: string;
  story: string;
  highlights: string[];
  engine: "claude" | "builtin";
}

export interface ProductCopy {
  name: string;
  description: string;
  badges: string[];
}

export interface ContentCopyDraft extends StoreContentDraft {
  productCopy: ProductCopy[];
}

// ── Provider endpoints (server-side only) ────────────────────────────────────

const CLAUDE_API_URL = "https://api.anthropic.com/v1/messages";
const CLAUDE_MODEL = process.env.CLAUDE_MODEL || "claude-sonnet-5-5";
const OPENAI_IMAGES_URL = "https://api.openai.com/v1/images/generations";
/**
 * ByteDance Seedance 1.0 Pro Fast text-to-video on fal.ai — the v1 family's
 * fast tier keeps the 480p / 5s knobs at the lowest token price.
 * Confirmed at https://fal.ai/models/fal-ai/bytedance/seedance/v1/pro/fast/text-to-video
 */
const FAL_SEEDANCE_URL = "https://fal.run/fal-ai/bytedance/seedance/v1/pro/fast/text-to-video";

// Same badge vocabulary as the AI Product Agent's validation guardrail.
const ALLOWED_BADGES = new Set(["bestseller", "chefs_pick", "new"]);
const PRODUCT_TYPES = new Set<string>(["menu_item", "service", "digital", "physical"]);

// ── Copy rules (plan: tagline ≤ 60, chips ≤ 40, product blurb ≤ 120) ─────────

/** Collapse whitespace then cut at a word boundary so clamps never end mid-word. */
function clamp(text: string, max: number): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, Math.max(1, max - 1));
  const boundary = cut.lastIndexOf(" ");
  return `${boundary > 0 ? cut.slice(0, boundary) : cut}…`;
}

/** Case/punctuation-insensitive name key, matching the product agent's dedupe. */
function normalizeName(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

/** The type a product really is — trusting the row when it says, inferring when it doesn't. */
function resolveType(name: string, type: string): ProductType {
  return PRODUCT_TYPES.has(type) ? (type as ProductType) : inferProductType(name);
}

// ── Builtin engine (deterministic, offline — always available) ───────────────

interface CopyContext {
  biz: string;
  city: string;
  niche: string;
}

interface IndustryCopy {
  tagline: (ctx: CopyContext) => string;
  story: (ctx: CopyContext) => string;
  highlights: ((ctx: CopyContext) => string)[];
}

/**
 * Warm, industry-specific story wording. Each industry gets its own voice so a
 * restaurant never reads like a consultancy; businessName and city are woven in
 * so the copy is about THIS store, not a generic template.
 */
const INDUSTRY_CONTENT: Record<IndustryId, IndustryCopy> = {
  restaurant: {
    tagline: (ctx) => `Fresh from our kitchen to ${ctx.city}'s tables.`,
    story: (ctx) =>
      `${ctx.biz} is ${ctx.city}'s neighbourhood kitchen — the kind of ${ctx.niche} where the sauces simmer slow and the breads come out hot. ` +
      `Every plate is cooked to order with ingredients picked fresh the same day. ` +
      `Regulars come back for the flavours they grew up with, and first-timers leave planning their next visit.`,
    highlights: [
      (ctx) => `Sourced fresh from ${ctx.city}'s markets`,
      () => "Family recipes, cooked fresh daily",
      () => "Signature dishes made to order",
      () => "Generous portions, honest prices",
    ],
  },
  agency: {
    tagline: () => "Growth you can see in your numbers.",
    story: (ctx) =>
      `${ctx.biz} is the ${ctx.niche} in ${ctx.city} that treats every client's growth like its own. ` +
      `The team pairs sharp strategy with hands-on execution — no jargon, no vanity dashboards, just work that moves the numbers. ` +
      `Owners stay for the clarity: you always know what is being done, and why it matters.`,
    highlights: [
      () => "Strategy and execution, one team",
      () => "Clear reporting, zero jargon",
      (ctx) => `Trusted by ${ctx.city} businesses`,
      () => "Senior experts on every project",
    ],
  },
  salon: {
    tagline: (ctx) => `Where ${ctx.city} comes to look its best.`,
    story: (ctx) =>
      `${ctx.biz} is ${ctx.city}'s feel-good ${ctx.niche}, built around unhurried appointments and honest advice. ` +
      `Every service starts with a quick consultation, so you leave with a look that suits you — not just the trend of the month. ` +
      `Come in for a treatment and step out feeling like the best version of yourself.`,
    highlights: [
      () => "Unhurried, appointment-only care",
      () => "Expert stylists and therapists",
      () => "Premium products, honest pricing",
      (ctx) => `${ctx.city}'s self-care favourite`,
    ],
  },
  fitness: {
    tagline: () => "Stronger every day, together.",
    story: (ctx) =>
      `${ctx.biz} is ${ctx.city}'s ${ctx.niche} for people who want real results without the intimidation. ` +
      `Coaches learn your goals and your schedule before writing a single plan, then keep you accountable week after week. ` +
      `Whether it is your first session or your fiftieth, the energy here makes showing up the easy part.`,
    highlights: [
      () => "Certified coaches, personal plans",
      () => "Beginner-friendly training",
      () => "Flexible timings that fit your day",
      (ctx) => `${ctx.city}'s most supportive fitness community`,
    ],
  },
  retail: {
    tagline: (ctx) => `Handpicked in ${ctx.city}, loved everywhere.`,
    story: (ctx) =>
      `${ctx.biz} is ${ctx.city}'s local favourite for thoughtfully chosen ${ctx.niche} finds. ` +
      `Everything on the shelf is picked by hand — quality checked, fairly priced, and ready to delight. ` +
      `Shop once and you will see why the regulars keep coming back.`,
    highlights: [
      () => "Handpicked quality, every item",
      () => "Fair prices, no surprises",
      (ctx) => `Friendly local service in ${ctx.city}`,
      () => "New arrivals every week",
    ],
  },
};

/** Deterministic 0–2 badges from the same vocabulary Claude may use — no randomness. */
function builtinBadges(name: string): string[] {
  const n = name.toLowerCase();
  const badges: string[] = [];
  if (/signature|bestseller|best sell|most loved|popular|classic/.test(n)) badges.push("bestseller");
  if (/chef|special|house|pick/.test(n)) badges.push("chefs_pick");
  if (/\bnew\b|latest|launch/.test(n)) badges.push("new");
  return badges.slice(0, 2);
}

function builtinStoreContent(input: {
  businessName: string;
  niche: string;
  city: string;
  prompt: string;
  products: { name: string; type: string }[];
}): ContentCopyDraft {
  // Weak industry signal → retail: the most neutral warm voice for an unknown shop.
  const industry =
    classifyIndustry({ prompt: input.prompt, portalNiche: input.niche, categoryHint: input.niche }) ?? "retail";
  const copy = INDUSTRY_CONTENT[industry];
  const ctx: CopyContext = {
    biz: input.businessName.trim() || "Our team",
    city: input.city.trim() || "our city",
    niche: input.niche.trim() || "local business",
  };

  return {
    tagline: clamp(copy.tagline(ctx), 60),
    story: copy.story(ctx),
    // Exactly 4 chips: comfortably inside the 3–5 rule, each ≤ 40 chars.
    highlights: copy.highlights.map((chip) => clamp(chip(ctx), 40)),
    productCopy: input.products.map((p) => ({
      name: p.name,
      description: clamp(describeProduct(p.name, resolveType(p.name, p.type)), 120),
      badges: builtinBadges(p.name),
    })),
    engine: "builtin",
  };
}

// ── Claude engine (used when ANTHROPIC_API_KEY is configured) ────────────────

function buildContentPrompt(input: {
  businessName: string;
  niche: string;
  city: string;
  prompt: string;
  products: { name: string; type: string }[];
}): { system: string; user: string } {
  const system = [
    "You write storefront copy for small-business online stores (Store Studio AI Content Agent).",
    "Return ONLY a raw JSON object (no markdown, no commentary) with this exact shape:",
    '{"tagline": string, "story": string, "highlights": string[], "productCopy": [{',
    '"name": string, "description": string, "badges": string[]',
    "}]}",
    "Rules:",
    "- tagline: one warm slogan of at most 60 characters.",
    "- story: 2-4 warm, specific sentences about THIS business — use its name, city and what it sells.",
    '- highlights: 3-5 short selling-point chips of at most 40 characters each (e.g. "Family recipes since 1998").',
    "- productCopy: exactly one entry per product listed below, matching it by name.",
    '  description: menu/marketing copy of at most 120 characters; badges: 0-2 from ["bestseller", "chefs_pick", "new"].',
  ].join("\n");

  const user = [
    `Business name: ${input.businessName}`,
    `Industry: ${input.niche}`,
    `City: ${input.city || "their city"}`,
    `Owner's words: ${input.prompt || "(none)"}`,
    input.products.length
      ? `Products (one productCopy entry per name, same order):\n${input.products
          .map((p) => `- ${p.name} [${p.type || "product"}]`)
          .join("\n")}`
      : "No products yet — return an empty productCopy array.",
  ].join("\n");

  return { system, user };
}

/**
 * Tolerant JSON extraction for Claude's reply (same trick as the product agent):
 * strip code fences and take the outermost object so chatter can't break parsing.
 */
function parseContentJson(text: string): Record<string, unknown> {
  const stripped = text.replace(/^\s*```(?:json)?/i, "").replace(/```\s*$/i, "");
  const start = stripped.indexOf("{");
  const end = stripped.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) {
    throw new Error("No JSON object found in model output.");
  }
  return JSON.parse(stripped.slice(start, end + 1)) as Record<string, unknown>;
}

/**
 * Turn a parsed model reply into a trustworthy draft: apply the copy rules
 * (lengths, badge vocabulary) and align productCopy 1:1 with the store's real
 * products by name — a missing entry falls back to the deterministic blurb so
 * the caller never has to guess what a hole means.
 */
function claudeDraft(
  raw: Record<string, unknown>,
  input: {
    businessName: string;
    niche: string;
    city: string;
    prompt: string;
    products: { name: string; type: string }[];
  },
): ContentCopyDraft {
  const tagline = typeof raw.tagline === "string" ? raw.tagline.trim() : "";
  const story = typeof raw.story === "string" ? raw.story.trim() : "";
  if (!tagline || !story) throw new Error("Model output is missing tagline/story.");

  const fallback = builtinStoreContent(input);
  const highlights = (Array.isArray(raw.highlights) ? raw.highlights : [])
    .filter((h): h is string => typeof h === "string" && !!h.trim())
    .map((h) => clamp(h, 40))
    .slice(0, 5);
  // 3 chips minimum — pad from the builtin set rather than shipping thin copy.
  for (const chip of fallback.highlights) {
    if (highlights.length >= 3) break;
    if (!highlights.includes(chip)) highlights.push(chip);
  }
  if (highlights.length < 3) throw new Error("Model output is missing highlights.");

  const byName = new Map<string, { description: string; badges: string[] }>();
  for (const entry of Array.isArray(raw.productCopy) ? raw.productCopy : []) {
    if (!entry || typeof entry !== "object") continue;
    const item = entry as Record<string, unknown>;
    const key = typeof item.name === "string" ? normalizeName(item.name) : "";
    if (!key || byName.has(key)) continue;
    byName.set(key, {
      description: typeof item.description === "string" ? clamp(item.description, 120) : "",
      badges: Array.isArray(item.badges)
        ? item.badges.filter((b): b is string => typeof b === "string" && ALLOWED_BADGES.has(b)).slice(0, 2)
        : [],
    });
  }

  return {
    tagline: clamp(tagline, 60),
    story,
    highlights,
    // 1:1 with the input products, in order, always under the product's own name.
    productCopy: input.products.map((p) => {
      const hit = byName.get(normalizeName(p.name));
      return {
        name: p.name,
        description:
          hit?.description || clamp(describeProduct(p.name, resolveType(p.name, p.type)), 120),
        // No model badge = no badge — badges stay meaningful, never invented here.
        badges: hit ? hit.badges : builtinBadges(p.name),
      };
    }),
    engine: "claude",
  };
}

/**
 * Generate the store's story/tagline copy. Claude when ANTHROPIC_API_KEY is set;
 * on any failure (missing key, auth error, malformed output twice) the builtin
 * templates take over — this flow must always yield usable copy.
 */
export async function generateStoreContent(input: {
  businessName: string;
  niche: string;
  city: string;
  prompt: string;
  products: { name: string; type: string }[];
}): Promise<ContentCopyDraft> {
  const builtin = builtinStoreContent(input);
  if (!agentCanCall("ai-content-agent")) return builtin;
  const apiKey = agentApiKey("ai-content-agent");

  const { system: baseSystem, user } = buildContentPrompt(input);
  const call = openAgentCall("ai-content-agent", { model: CLAUDE_MODEL, maxTokens: 4096 }, { task: input.businessName, action: "draft_store_copy" });
  if (call.stopped) return builtin;
  const system = call.system(baseSystem);
  const started = Date.now();
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const response = await modelFetch("ai-content-agent", { budgetMs: 30_000 })(CLAUDE_API_URL, {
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
      // Rejected key or upstream outage won't improve on retry — degrade now.
      if (!response.ok) { call.log({ input: input.businessName, output: `HTTP ${response.status}`, ok: false, engine: "fallback", fallback: true }); return builtin; }

      const payload = (await response.json()) as { content?: { type: string; text?: string }[]; usage?: { input_tokens?: number; output_tokens?: number } };
      const text = (payload.content ?? [])
        .filter((block) => block.type === "text")
        .map((block) => block.text ?? "")
        .join("");
      const draft = claudeDraft(parseContentJson(text), input);
      call.log({ input: input.businessName, output: text.slice(0, 2000), ok: true, ...runTags(response), fallback: false, outcome: "store copy drafted", tokensIn: Number(payload.usage?.input_tokens) || 0, tokensOut: Number(payload.usage?.output_tokens) || 0, latencyMs: Date.now() - started });
      return draft;
    } catch {
      // Malformed JSON or network hiccup: retry once, then fall back to builtin.
    }
  }
  call.log({ input: input.businessName, output: "Claude's answer could not be used", ok: false, engine: "fallback", fallback: true });
  return builtin;
}

// ── Product & cover imagery ──────────────────────────────────────────────────

function buildImagePrompt(opts: {
  kind: "product" | "cover";
  name: string;
  type?: string;
  businessName: string;
  niche: string;
  scene?: string;
  /** Store hero banner: the cinematic picture in the store's own colours (lib/client-portals/cover-prompt.ts). */
  palette?: CoverPalette;
}): string {
  const industry = classifyIndustry({
    prompt: `${opts.name} ${opts.type ?? ""}`,
    portalNiche: opts.niche,
    categoryHint: opts.niche,
  });
  if (opts.kind === "cover" && opts.palette) {
    return coverPrompt({ businessName: opts.businessName, niche: opts.niche, industry, palette: opts.palette });
  }
  const subject =
    opts.kind === "cover"
      ? `Wide hero image of ${opts.businessName}, a ${INDUSTRY_LABEL[industry ?? "retail"].toLowerCase()} business`
      : `Close-up hero shot of ${opts.name} by ${opts.businessName}, a ${opts.niche} business`;
  return [
    `Photorealistic professional advertising photography. ${subject}.`,
    industry === "restaurant"
      ? "Appetizing, warm and inviting; natural window light, shallow depth of field, crisp texture."
      : "Premium, polished and inviting; soft studio light, shallow depth of field, crisp detail.",
    opts.scene ? opts.scene.slice(0, 600) : "",
    "No text, no watermarks, no logos anywhere in the frame.",
  ].filter(Boolean).join(" ");
}

/**
 * gpt-image-1 generation, persisted to uploads/ like /api/upload so the public
 * /api/uploads route serves it. Returns null on ANY failure (auth, non-2xx,
 * missing b64, disk) — the caller falls through to the designed SVG art.
 */
async function generateWithOpenAI(
  opts: {
    kind: "product" | "cover";
    name: string;
    type?: string;
    businessName: string;
    niche: string;
    scene?: string;
    palette?: CoverPalette;
  },
  apiKey: string,
): Promise<string | null> {
  try {
    const response = await fetch(OPENAI_IMAGES_URL, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: "gpt-image-1",
        n: 1,
        size: opts.kind === "cover" ? "1536x1024" : "1024x1024",
        prompt: buildImagePrompt(opts),
      }),
      signal: AbortSignal.timeout(60_000),
    });
    if (!response.ok) return null;

    const payload = (await response.json()) as { data?: { b64_json?: unknown }[] };
    const b64 = payload.data?.[0]?.b64_json;
    if (typeof b64 !== "string" || !b64) return null;
    const png = Buffer.from(b64, "base64");
    if (!png.length) return null;

    // Same naming convention as app/api/upload/route.ts.
    const name = `${Date.now()}-${randomUUID().replace(/-/g, "").slice(0, 12)}.png`;
    await saveUploadBytes(name, png, "image/png");
    return `/api/uploads/${name}`;
  } catch {
    return null;
  }
}

// ── Designed SVG art (offline image engine) ──────────────────────────────────

/**
 * Curated rich gradient pairs. The name hash picks one, so each product keeps
 * stable, distinctive brand art instead of one shared look.
 */
const ART_PALETTES: [string, string, string][] = [
  ["#2E1F5E", "#7B4BC9", "#F49E4C"], // violet → amber
  ["#0F3D3E", "#1F7A6C", "#F2C879"], // deep teal → honey
  ["#3B1E2E", "#B84D6C", "#F7B267"], // wine → coral
  ["#14213D", "#2B5F9E", "#7FD1D9"], // navy → sky
  ["#4A1942", "#C84B7C", "#F9C58D"], // plum → peach
  ["#1B3A2A", "#4E8C5A", "#E8D5A3"], // forest → cream
  ["#2B2040", "#6C5CE7", "#00D2C6"], // indigo → aqua
  ["#402218", "#A9572F", "#F0A868"], // cocoa → copper
];

/** djb2 — small, stable, and good enough to spread names across palettes. */
function hashText(text: string): number {
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) >>> 0;
  return h;
}

/** mulberry32 — a deterministic PRNG so the same name always renders the same art. */
function prng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Up to two initials for the monogram — alphanumerics only, so no XML escaping. */
function initialsOf(name: string): string {
  const words = name.replace(/[^a-zA-Z0-9 ]/g, " ").split(/\s+/).filter(Boolean);
  if (!words.length) return "★";
  return words
    .slice(0, 2)
    .map((w) => w.charAt(0).toUpperCase())
    .join("");
}

/** Soft abstract shapes that suggest the industry — artwork, never a photo substitute. */
function artShapes(
  industry: IndustryId | null,
  w: number,
  h: number,
  rnd: () => number,
  glow: string,
): string {
  const parts: string[] = [];
  switch (industry) {
    case "restaurant": {
      // Bowl silhouette, steam curls and drifting leaves — food, without a photo.
      parts.push(
        `<path d="M${w * 0.22} ${h * 0.58} Q${w * 0.5} ${h * 1.02} ${w * 0.78} ${h * 0.58} Z" fill="${glow}" opacity=".2"/>`,
      );
      for (let i = 0; i < 3; i++) {
        const x = Math.round(w * (0.36 + i * 0.14));
        const top = Math.round(h * (0.16 + rnd() * 0.06));
        parts.push(
          `<path d="M${x} ${Math.round(h * 0.52)} C${x - w * 0.05} ${Math.round(h * 0.42)}, ${x + w * 0.05} ${Math.round(h * 0.32)}, ${x} ${top}" fill="none" stroke="#fff" stroke-opacity=".3" stroke-width="${w * 0.012}" stroke-linecap="round"/>`,
        );
      }
      for (let i = 0; i < 5; i++) {
        const cx = Math.round(w * (0.12 + rnd() * 0.76));
        const cy = Math.round(h * (0.66 + rnd() * 0.24));
        parts.push(
          `<ellipse cx="${cx}" cy="${cy}" rx="${w * 0.035}" ry="${w * 0.016}" fill="#fff" opacity=".14" transform="rotate(${Math.round(rnd() * 180 - 90)} ${cx} ${cy})"/>`,
        );
      }
      break;
    }
    case "agency": {
      // Light prism over flowing waves — a studio/tech feel.
      parts.push(
        `<path d="M${w * 0.5} ${h * 0.16} L${w * 0.72} ${h * 0.58} L${w * 0.28} ${h * 0.58} Z" fill="none" stroke="#fff" stroke-opacity=".32" stroke-width="${w * 0.009}"/>`,
      );
      for (let i = 0; i < 3; i++) {
        const y = Math.round(h * (0.62 + i * 0.1));
        parts.push(
          `<path d="M0 ${y} C${w * 0.3} ${y - h * 0.1}, ${w * 0.55} ${y + h * 0.12}, ${w} ${y - h * 0.04}" fill="none" stroke="#fff" stroke-opacity="${(0.22 - i * 0.05).toFixed(2)}" stroke-width="${w * 0.01}"/>`,
        );
      }
      break;
    }
    case "salon": {
      // Petal fan around the monogram plus small four-point sparkles.
      const cx = Math.round(w * 0.5);
      const cy = Math.round(h * 0.44);
      for (let i = 0; i < 6; i++) {
        parts.push(
          `<ellipse cx="${cx}" cy="${cy - h * 0.2}" rx="${w * 0.045}" ry="${h * 0.14}" fill="${glow}" opacity=".18" transform="rotate(${i * 60 + 15} ${cx} ${cy})"/>`,
        );
      }
      for (let i = 0; i < 6; i++) {
        const x = Math.round(w * (0.1 + rnd() * 0.8));
        const y = Math.round(h * (0.12 + rnd() * 0.76));
        const l = Math.round(w * (0.014 + rnd() * 0.012));
        parts.push(
          `<path d="M${x} ${y - l} L${x + l * 0.28} ${y - l * 0.28} L${x + l} ${y} L${x + l * 0.28} ${y + l * 0.28} L${x} ${y + l} L${x - l * 0.28} ${y + l * 0.28} L${x - l} ${y} L${x - l * 0.28} ${y - l * 0.28} Z" fill="#fff" opacity=".2"/>`,
        );
      }
      break;
    }
    case "fitness": {
      // Overlapping rings and a rising swoosh — motion and progress.
      for (let i = 0; i < 3; i++) {
        parts.push(
          `<circle cx="${Math.round(w * (0.3 + i * 0.2))}" cy="${Math.round(h * (0.38 + (i % 2) * 0.08))}" r="${Math.round(w * (0.16 - i * 0.03))}" fill="none" stroke="#fff" stroke-opacity=".22" stroke-width="${w * 0.012}"/>`,
        );
      }
      parts.push(
        `<path d="M${w * 0.08} ${h * 0.78} Q${w * 0.5} ${h * 0.3} ${w * 0.94} ${h * 0.62}" fill="none" stroke="${glow}" stroke-opacity=".35" stroke-width="${w * 0.02}" stroke-linecap="round"/>`,
      );
      break;
    }
    default: {
      // Retail (also the neutral fallback): price tags and a bag arc — shopping, abstractly.
      for (let i = 0; i < 3; i++) {
        const x = Math.round(w * (0.18 + i * 0.3));
        const y = Math.round(h * (0.2 + rnd() * 0.55));
        parts.push(
          `<g transform="rotate(${Math.round(rnd() * 60 - 30)} ${x} ${y})">` +
            `<rect x="${x - w * 0.07}" y="${y - h * 0.05}" width="${w * 0.14}" height="${h * 0.1}" rx="${w * 0.02}" fill="#fff" opacity=".14"/>` +
            `<circle cx="${x - w * 0.04}" cy="${y - h * 0.02}" r="${w * 0.012}" fill="#fff" opacity=".3"/>` +
            `</g>`,
        );
      }
      parts.push(
        `<path d="M${w * 0.34} ${h * 0.62} Q${w * 0.5} ${h * 0.38} ${w * 0.66} ${h * 0.62}" fill="none" stroke="#fff" stroke-opacity=".22" stroke-width="${w * 0.014}"/>`,
      );
      break;
    }
  }
  return parts.join("");
}

/**
 * Designed artwork as a self-contained SVG data URL: layered brand gradient,
 * industry shapes, low-opacity grain scatter and a monogram of the name's
 * initials. Deterministic per name — no external refs, no gray placeholders.
 */
function designSvgArt(opts: {
  kind: "product" | "cover";
  name: string;
  type?: string;
  businessName: string;
  niche: string;
}): string {
  const w = opts.kind === "cover" ? 1536 : 1024;
  const h = opts.kind === "cover" ? 1024 : 1024;
  const seed = hashText(`${opts.name}|${opts.businessName}|${opts.niche}`);
  const [deep, mid, glow] = ART_PALETTES[seed % ART_PALETTES.length];
  const rnd = prng(seed);

  const industry = classifyIndustry({
    prompt: `${opts.name} ${opts.type ?? ""}`,
    portalNiche: opts.niche,
    categoryHint: opts.niche,
  });

  // Low-opacity dot scatter = subtle grain/texture feel without filter hacks.
  let grain = "";
  for (let i = 0; i < 70; i++) {
    grain +=
      `<circle cx="${Math.round(rnd() * w)}" cy="${Math.round(rnd() * h)}" ` +
      `r="${(w * (0.002 + rnd() * 0.005)).toFixed(1)}" fill="#fff" opacity="${(0.05 + rnd() * 0.1).toFixed(2)}"/>`;
  }

  const mono = initialsOf(opts.name || opts.businessName);
  const monoY = Math.round(h * 0.44);
  const ring = Math.round(w * 0.145);

  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">` +
    `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">` +
    `<stop offset="0" stop-color="${deep}"/><stop offset=".55" stop-color="${mid}"/><stop offset="1" stop-color="${glow}"/>` +
    `</linearGradient><radialGradient id="halo" cx=".5" cy=".44" r=".7">` +
    `<stop offset="0" stop-color="#fff" stop-opacity=".32"/><stop offset="1" stop-color="#fff" stop-opacity="0"/>` +
    `</radialGradient></defs>` +
    `<rect width="${w}" height="${h}" fill="url(#g)"/>` +
    `<rect width="${w}" height="${h}" fill="url(#halo)"/>` +
    artShapes(industry, w, h, rnd, glow) +
    grain +
    `<circle cx="${w * 0.5}" cy="${monoY}" r="${ring}" fill="#fff" opacity=".1"/>` +
    `<circle cx="${w * 0.5}" cy="${monoY}" r="${ring}" fill="none" stroke="#fff" stroke-opacity=".38" stroke-width="${w * 0.006}"/>` +
    `<text x="${w * 0.5}" y="${monoY}" text-anchor="middle" dominant-baseline="central" ` +
    `font-family="Georgia, 'Times New Roman', serif" font-size="${Math.round(w * 0.17)}" ` +
    `letter-spacing="${Math.round(w * 0.012)}" fill="#fff" opacity=".92">${mono}</text>` +
    `</svg>`;

  return `data:image/svg+xml;base64,${Buffer.from(svg, "utf8").toString("base64")}`;
}

/**
 * Generate product/cover imagery: gpt-image-1 when OPENAI_API_KEY is set,
 * designed in-app SVG art otherwise (and on any provider failure).
 */
export async function generateStoreImage(opts: {
  kind: "product" | "cover";
  name: string;
  type?: string;
  businessName: string;
  niche: string;
  /** Extra art direction (what to depict / never show) — used by the Instant Ad Builder. */
  scene?: string;
  /** Store hero banner colours — switches the cover to the cinematic, palette-matched prompt. */
  palette?: CoverPalette;
}): Promise<{ url: string; engine: "kie" | "elevenlabs" | "gemini" | "openai" | "art" }> {
  // Kie AI first (a key on its connector, else KIE_API_KEY), then ElevenLabs (the key on its connector, else ELEVENLABS_API_KEY), then Gemini, then OpenAI, then the in-app art. Each step is skipped, never fatal.
  const kc = agentKey("kie", "KIE_API_KEY");
  const kie = kc.key;
  if (kie && connectorAllowed("ai-content-agent", "kie")) {
    const img = await kieImage({ prompt: buildImagePrompt(opts), key: kie, model: kc.model, aspect: opts.kind === "cover" ? "16:9" : "1:1" });
    if (img) {
      const ext = /jpe?g/.test(img.mime) ? "jpg" : /webp/.test(img.mime) ? "webp" : "png";
      const name = `${Date.now()}-${randomUUID().replace(/-/g, "").slice(0, 12)}.${ext}`;
      try { await saveUploadBytes(name, img.bytes, img.mime); return { url: `/api/uploads/${name}`, engine: "kie" }; } catch { /* the disk failed: try the next engine */ }
    }
  }
  const eleven = agentKey("elevenlabs", "ELEVENLABS_API_KEY").key;
  if (eleven && connectorAllowed("ai-content-agent", "elevenlabs")) {
    const img = await elevenImage({ prompt: buildImagePrompt(opts), key: eleven, aspect: opts.kind === "cover" ? "16:9" : "1:1" });
    if (img) {
      const ext = /jpe?g/.test(img.mime) ? "jpg" : /webp/.test(img.mime) ? "webp" : "png";
      const name = `${Date.now()}-${randomUUID().replace(/-/g, "").slice(0, 12)}.${ext}`;
      try { await saveUploadBytes(name, img.bytes, img.mime); return { url: `/api/uploads/${name}`, engine: "elevenlabs" }; } catch { /* the disk failed: try the next engine */ }
    }
  }
  const gem = agentKey("gemini", "GEMINI_API_KEY").key;
  if (gem && connectorAllowed("ai-content-agent", "gemini")) {
    const img = await geminiImage({ prompt: buildImagePrompt(opts), key: gem, aspect: opts.kind === "cover" ? "16:9" : "1:1" });
    if (img) {
      const ext = img.mime === "image/jpeg" ? "jpg" : img.mime === "image/webp" ? "webp" : "png";
      const name = `${Date.now()}-${randomUUID().replace(/-/g, "").slice(0, 12)}.${ext}`;
      try { await saveUploadBytes(name, img.bytes, img.mime); return { url: `/api/uploads/${name}`, engine: "gemini" }; } catch { /* the disk failed: try the next engine */ }
    }
  }
  const apiKey = process.env.OPENAI_API_KEY?.trim();
  // An administrator can switch a service off for this agent (Admin > AI agents > Connectors); the in-app art is used instead.
  if (apiKey && connectorAllowed("ai-content-agent", "openai")) {
    const url = await generateWithOpenAI(opts, apiKey);
    if (url) return { url, engine: "openai" };
  }
  return { url: designSvgArt(opts), engine: "art" };
}

// ── Seedance brand video (fal.ai — optional polish) ──────────────────────────

function buildVideoPrompt(opts: { businessName: string; niche: string; prompt: string }): string {
  return [
    `Cinematic 5-second advertising clip for ${opts.businessName}, a ${opts.niche}.`,
    opts.prompt.trim() || `Show the feeling of visiting ${opts.businessName}.`,
    "Slow confident camera movement, warm natural light, shallow depth of field, rich colour, professional film look.",
    "No text overlays, no watermarks, no logos.",
  ]
    .join(" ")
    .slice(0, 1200);
}

/**
 * Generate a short Seedance brand clip via fal.ai and persist it to uploads/
 * (the /api/uploads route serves mp4 with range support). Returns null when
 * FAL_KEY is missing or anything fails — video is optional polish and the
 * content flow must degrade gracefully, never throw.
 */
export async function generateBrandVideo(opts: {
  businessName: string;
  niche: string;
  prompt: string;
}): Promise<{ url: string } | null> {
  // Kie AI first: a 5-second 720p clip. Then ElevenLabs (Veo): a silent 6-second 720p clip. Then fal.ai (Seedance) as before.
  const kc = agentKey("kie", "KIE_API_KEY");
  const kie = kc.key;
  if (kie && connectorAllowed("ai-content-agent", "kie")) {
    const clip = await kieVideo({ prompt: buildVideoPrompt(opts), key: kie, model: kc.videoModel, aspect: "16:9", seconds: 5 });
    if (clip) {
      const name = `${Date.now()}-${randomUUID().replace(/-/g, "").slice(0, 12)}.mp4`;
      try { await saveUploadBytes(name, clip.bytes, "video/mp4"); return { url: `/api/uploads/${name}` }; } catch { /* fall through to ElevenLabs */ }
    }
  }
  const eleven = agentKey("elevenlabs", "ELEVENLABS_API_KEY").key;
  if (eleven && connectorAllowed("ai-content-agent", "elevenlabs")) {
    const clip = await elevenVideo({ prompt: buildVideoPrompt(opts), key: eleven, aspect: "16:9", seconds: 6 });
    if (clip) {
      const name = `${Date.now()}-${randomUUID().replace(/-/g, "").slice(0, 12)}.mp4`;
      try { await saveUploadBytes(name, clip.bytes, "video/mp4"); return { url: `/api/uploads/${name}` }; } catch { /* fall through to fal.ai */ }
    }
  }
  const apiKey = process.env.FAL_KEY?.trim();
  if (!apiKey || !connectorAllowed("ai-content-agent", "fal")) return null;

  try {
    const response = await fetch(FAL_SEEDANCE_URL, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        // fal.ai auth. The key never leaves this request — only the finished URL does.
        authorization: `Key ${apiKey}`,
      },
      body: JSON.stringify({
        prompt: buildVideoPrompt(opts),
        aspect_ratio: "16:9",
        // 480p × 5s is the cheapest tier that still fills the shop hero (model fps: 24).
        resolution: "480p",
        duration: "5",
      }),
      signal: AbortSignal.timeout(110_000),
    });
    if (!response.ok) return null;

    const payload = (await response.json()) as { video?: { url?: unknown } };
    const source = payload.video?.url;
    // Only ever download from fal's https CDN — a payload is not a licence to fetch anywhere.
    if (typeof source !== "string" || !source.startsWith("https://")) return null;

    const download = await fetch(source, { signal: AbortSignal.timeout(60_000) });
    if (!download.ok) return null;
    const video = Buffer.from(await download.arrayBuffer());
    if (!video.length) return null;

    // Same naming convention as app/api/upload/route.ts (mp4 keeps range support).
    const name = `${Date.now()}-${randomUUID().replace(/-/g, "").slice(0, 12)}.mp4`;
    await saveUploadBytes(name, video, "video/mp4");
    return { url: `/api/uploads/${name}` };
  } catch {
    // Timeout, provider error or disk failure — the flow continues without video.
    return null;
  }
}
