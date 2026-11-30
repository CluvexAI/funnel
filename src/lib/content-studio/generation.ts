// Content Studio — Content Agent (plan §8). One approved idea fans out into
// platform-native variants — NOT copies: a conversational FB post, an IG package (hook,
// caption, hashtags, format recommendation, Reel script, alt text) and a concise GBP
// update with CTA. Multi-LLM provider factory with a deterministic builtin generator so
// drafting always works. Policy Guard runs at draft time; failing items land in
// pending_approval with the reason — never straight to publish.

import { mutateCsDb, findIdea, findBrandProfile, defaultBrandProfile, findSettings, defaultSettings, uid, claimIdempotency, listItemVariants } from "./store";
import { pushAudit } from "./audit";
import { generateStructured } from "./llm";
import { runPolicyGuard } from "./policy";
import { autoCreativeEnabled, startCreatives } from "./creative-gen";
import type {
  AutonomyLevel,
  BrandProfile,
  CalendarItem,
  ContentIdea,
  CsSettings,
  Platform,
  PostFormat,
  PostVariant,
  ReelScript,
} from "./types";

// ─── Deterministic builtin copy engine ──────────────────────────────────────

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function seedOf(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (Math.imul(h, 31) + s.charCodeAt(i)) | 0;
  return h >>> 0;
}

function pick<T>(rnd: () => number, arr: T[]): T {
  return arr[Math.floor(rnd() * arr.length) % arr.length];
}

const FB_HOOKS = [
  (q: string) => (q ? q.replace(/\?*$/, "?") : "Quick question for you:"),
  (t: string) => `Here's something we've been thinking about: ${t.toLowerCase()}.`,
  (t: string) => `Most people get this wrong about ${t.toLowerCase()}.`,
];

const IG_FIRST_LINES = [
  (t: string) => `Stop scrolling — this matters if you care about ${t.toLowerCase()}.`,
  (t: string) => `The truth about ${t.toLowerCase()} (in 30 seconds).`,
  (t: string) => `Nobody talks about this side of ${t.toLowerCase()}.`,
];

const GBP_OPENERS = [
  (t: string) => `${t}.`,
  (t: string) => `New from us: ${t.toLowerCase()}.`,
  (t: string) => `Local update: ${t.toLowerCase()}.`,
];

function builtinFacebook(idea: ContentIdea, brand: BrandProfile, rnd: () => number): Partial<PostVariant> {
  const hook = pick(rnd, FB_HOOKS)(idea.audienceQuestion);
  const body = `${idea.angle || "A practical takeaway"} — ${idea.whyNow || "timely for our customers right now"}.`;
  const value = `If you've been wondering about "${idea.topic.toLowerCase()}", here's the short version: ask good questions, compare options, and work with people who explain the "why" behind their work.`;
  const cta = brand.ctaDefaults[0] || "Send us a message and we'll point you in the right direction.";
  return {
    format: idea.formatSuggestion === "text" ? "text" : (idea.formatSuggestion as PostFormat),
    caption: `${hook}\n\n${body}\n\n${value}\n\n${cta}`,
    hashtags: brand.hashtags.slice(0, 3).map((h) => (h.startsWith("#") ? h : `#${h}`)),
    cta,
    extra: { hookType: "question", topicTag: idea.topic },
  };
}

function builtinLinkedin(idea: ContentIdea, brand: BrandProfile, rnd: () => number): Partial<PostVariant> {
  const openers = [(q: string) => q, (q: string) => `A question I keep hearing: ${q}`, (q: string) => `Straight answer: ${q}`, (q: string) => `Worth asking before you decide — ${q}`];
  const cta = brand.ctaDefaults[0] || "Message me if you'd like to talk it through.";
  return {
    format: idea.formatSuggestion === "text" ? "text" : idea.formatSuggestion === "image" ? "image" : "text",
    caption: `${pick(rnd, openers)(idea.audienceQuestion || idea.topic)}\n\n${idea.angle || "A practical takeaway"} — ${idea.whyNow || "worth a look right now"}.\n\nThree things I'd check first:\n1. What outcome do you actually need?\n2. What does it cost to get it wrong?\n3. Who can explain the "why", not just the "what"?\n\n${cta}`,
    hashtags: brand.hashtags.slice(0, 3).map((h) => (h.startsWith("#") ? h : `#${h}`)),
    cta,
    extra: { hookType: "question", topicTag: idea.topic },
  };
}

function builtinInstagram(idea: ContentIdea, brand: BrandProfile, rnd: () => number): Partial<PostVariant> {
  const first = pick(rnd, IG_FIRST_LINES)(idea.topic);
  const body = `${idea.audienceQuestion || idea.topic}\n\n${idea.angle || "Here's what we'd tell a friend:"} ${idea.whyNow || ""}`.trim();
  const cta = brand.ctaDefaults[0] || "Save this for later and share it with someone who needs it.";
  const tags = Array.from(
    new Set([...brand.hashtags, "tips", "local", idea.topic.split(" ")[0]?.toLowerCase() || "daily"].filter(Boolean)),
  )
    .slice(0, 12)
    .map((h) => (h.startsWith("#") ? h : `#${h.replace(/[^\p{L}\p{N}_]/gu, "")}`))
    .filter((h) => h.length > 1);
  const reelScript: ReelScript = {
    hook: first,
    shots: ["Close-up of the problem/question", "Show the process or answer", "Before → after result", "CTA card"],
    onScreenText: idea.audienceQuestion || idea.topic,
    ctaLine: cta,
  };
  return {
    format: idea.formatSuggestion === "reel" ? "reel" : idea.formatSuggestion === "carousel" ? "carousel" : "image",
    caption: `${first}\n\n${body}\n\n${cta}`,
    hashtags: tags,
    cta,
    extra: {
      altText: `${idea.topic} — practical guidance from ${brand.industry || "our team"}`,
      reelScript,
      igFormat: idea.formatSuggestion === "reel" ? "reel" : idea.formatSuggestion === "carousel" ? "carousel" : "single",
      hookType: "curiosity",
      topicTag: idea.topic,
    },
  };
}

function builtinGbp(idea: ContentIdea, brand: BrandProfile, rnd: () => number): Partial<PostVariant> {
  const opener = pick(rnd, GBP_OPENERS)(idea.topic);
  const benefit = `${idea.angle || "Practical, local help"} for ${brand.audience || "our customers"}.`.replace(/\s+/g, " ");
  const ctaButton = brand.ctaDefaults[0] || "Learn more";
  const isOffer = idea.formatSuggestion === "offer";
  const isEvent = idea.formatSuggestion === "event";
  return {
    format: isOffer ? "offer" : isEvent ? "event" : "text",
    caption: `${opener} ${benefit} ${idea.whyNow || ""} Call or visit us today.`.replace(/\s+/g, " ").trim().slice(0, 1400),
    hashtags: brand.hashtags.slice(0, 2).map((h) => (h.startsWith("#") ? h : `#${h}`)),
    cta: ctaButton,
    extra: {
      gbpPostType: isOffer ? "offer" : isEvent ? "event" : "whats_new",
      ctaButton,
      offerDetails: isOffer ? idea.whyNow || "Limited-time local offer" : undefined,
      eventDetails: isEvent ? idea.whyNow || "See details in store" : undefined,
      hookType: "local_benefit",
      topicTag: idea.topic,
    },
  };
}

// ─── LLM prompts (per platform, plan §8) ────────────────────────────────────

function platformBrief(idea: ContentIdea, brand: BrandProfile, platform: Platform): string {
  return [
    `Topic: ${idea.topic}`,
    `Audience question: ${idea.audienceQuestion}`,
    `Angle: ${idea.angle}`,
    `Why now: ${idea.whyNow}`,
    `Brand: ${brand.industry || "local business"}; audience: ${brand.audience || "local customers"}; voice: ${brand.voice || "friendly, practical"}`,
    `Preferred hashtags: ${brand.hashtags.join(", ") || "none"}`,
    `CTA defaults: ${brand.ctaDefaults.join(" | ") || "none"}`,
    platform === "facebook"
      ? "Write a conversational Facebook post with a question or story hook, 2-4 short paragraphs, and a soft CTA."
      : platform === "instagram"
        ? "Write an Instagram caption: strong first line, value body, CTA, 8-15 hashtags, alt text, and a Reel script (hook, 4 shots, on-screen text, CTA line)."
        : platform === "linkedin"
          ? "Write a LinkedIn post for a professional audience: a sharp first line, short paragraphs or a numbered list of insights, no emoji spam, a soft CTA, and at most 3-5 hashtags (max ~1500 chars)."
          : "Write a concise Google Business Profile update (max ~1200 chars): local, benefit-led, with a CTA button choice (Book, Order, Learn more, Sign up, Call).",
  ].join("\n");
}

interface VariantDraft {
  caption: string;
  hashtags: string[];
  cta: string;
  format: string;
  alt_text?: string;
  reel_script?: ReelScript;
  gbp_post_type?: "whats_new" | "event" | "offer";
  cta_button?: string;
  link_url?: string;
}

const VARIANT_SCHEMA =
  '{"caption": string, "hashtags": [string], "cta": string, "format": "text"|"image"|"video"|"reel"|"carousel"|"offer"|"event", "alt_text": string, "reel_script": {"hook": string, "shots": [string], "onScreenText": string, "ctaLine": string}, "gbp_post_type": "whats_new"|"event"|"offer", "cta_button": string}';

async function draftPlatform(
  idea: ContentIdea,
  brand: BrandProfile,
  platform: Platform,
  variation = 0,
): Promise<Partial<PostVariant>> {
  const fallbackDraft = (): VariantDraft => {
    const rnd = mulberry32(seedOf(`${idea.id}|${platform}|${variation}`));
    const base = platform === "facebook" ? builtinFacebook(idea, brand, rnd) : platform === "instagram" ? builtinInstagram(idea, brand, rnd) : platform === "linkedin" ? builtinLinkedin(idea, brand, rnd) : builtinGbp(idea, brand, rnd);
    const extra = base.extra ?? {};
    return {
      caption: base.caption ?? "",
      hashtags: base.hashtags ?? [],
      cta: base.cta ?? "",
      format: base.format ?? "image",
      alt_text: extra.altText,
      reel_script: extra.reelScript,
      gbp_post_type: extra.gbpPostType,
      cta_button: extra.ctaButton,
      link_url: extra.linkUrl,
    };
  };

  const result = await generateStructured<VariantDraft>(
    {
      system:
        "You are a social content writer for a local business. Platform-native copy only — never generic filler. Never invent facts, prices or claims; keep any claim soft and verifiable.",
      prompt: platformBrief(idea, brand, platform),
      schemaHint: VARIANT_SCHEMA,
      temperature: 0.7,
    },
    fallbackDraft,
  );

  const d = result.data;
  const base = fallbackDraft();
  if (!d || typeof d.caption !== "string" || !d.caption.trim()) {
    return {
      format: base.format as PostFormat,
      caption: base.caption,
      hashtags: base.hashtags,
      cta: base.cta,
      extra: {
        altText: base.alt_text,
        reelScript: base.reel_script,
        gbpPostType: base.gbp_post_type,
        ctaButton: base.cta_button,
        linkUrl: base.link_url,
        hookType: result.provider === "builtin" ? "builtin" : "ai",
        topicTag: idea.topic,
      },
    };
  }

  const formats: PostFormat[] = ["text", "image", "video", "reel", "carousel", "offer", "event"];
  const format = (formats.includes(d.format as PostFormat) ? d.format : idea.formatSuggestion) as PostFormat;
  return {
    format,
    caption: d.caption.slice(0, platform === "gbp" ? 1500 : platform === "instagram" ? 2200 : platform === "linkedin" ? 3000 : 63206),
    hashtags: (Array.isArray(d.hashtags) ? d.hashtags : []).filter((h) => typeof h === "string").slice(0, 30).map((h) => (h.startsWith("#") ? h : `#${h}`)),
    cta: typeof d.cta === "string" ? d.cta : "",
    extra: {
      altText: (typeof d.alt_text === "string" ? d.alt_text : undefined) ?? base.alt_text,
      reelScript: (d.reel_script && typeof d.reel_script === "object" ? d.reel_script : undefined) ?? base.reel_script,
      gbpPostType: (["whats_new", "event", "offer"] as const).find((t) => t === d.gbp_post_type) ?? base.gbp_post_type ?? "whats_new",
      ctaButton: (typeof d.cta_button === "string" ? d.cta_button : undefined) ?? base.cta_button,
      linkUrl: (typeof d.link_url === "string" ? d.link_url : undefined) ?? base.link_url,
      hookType: result.provider === "builtin" ? "builtin" : "ai",
      topicTag: idea.topic,
    },
  };
}

// ─── Draft orchestration (idea → calendar item → variants) ──────────────────

export interface DraftResult {
  ok: boolean;
  item: CalendarItem | null;
  variants: PostVariant[];
  error?: string;
}

function effectiveAutonomy(settings: CsSettings, platform: Platform): AutonomyLevel {
  return settings.perPlatformAutonomy[platform] ?? settings.autonomyLevel;
}

/** Status after drafting, per autonomy level (plan §9). Policy failures always hold. */
export function statusAfterDraft(policyPassed: boolean, autonomy: AutonomyLevel): PostVariant["status"] {
  if (!policyPassed) return "pending_approval";
  if (autonomy === "autonomous") return "approved";
  if (autonomy === "draft_only") return "drafted";
  return "pending_approval";
}

export async function draftFromIdea(
  portalId: string,
  ideaId: string,
  opts: { platforms?: Platform[]; scheduledAt?: number; now?: number; actor?: string } = {},
): Promise<DraftResult> {
  const now = opts.now ?? Date.now();
  const idea = findIdeaInDb(portalId, ideaId);
  if (!idea) return { ok: false, item: null, variants: [], error: "Idea not found." };
  const brand = findBrandProfileInDb(portalId);
  const settings = findSettingsInDb(portalId);
  const platforms = (opts.platforms && opts.platforms.length > 0 ? opts.platforms : idea.bestPlatforms).slice(0, 4);

  let item!: CalendarItem;
  const variants: PostVariant[] = [];
  let claimWon = true;

  mutateCsDb((db) => {
    if (!claimIdempotency(db, `draft:${ideaId}:${platforms.join(",")}`)) {
      claimWon = false;
      // Idempotent replay: return the item created by the first call.
      item = db.calendarItems.find((i) => i.portalId === portalId && i.ideaId === ideaId) ?? (null as unknown as CalendarItem);
      return;
    }
    item = {
      id: uid("cal"),
      portalId,
      ideaId: idea.id,
      title: idea.topic,
      scheduledAt: opts.scheduledAt ?? now + 24 * 3600 * 1000,
      status: "drafted",
      autonomyLevel: settings.autonomyLevel,
      campaign: "",
      notes: idea.whyNow,
      createdBy: opts.actor ?? "owner",
      createdAt: now,
      updatedAt: now,
    };
    db.calendarItems.push(item);
    const ideaRow = db.ideas.find((i) => i.id === ideaId && i.portalId === portalId);
    if (ideaRow) ideaRow.status = "drafted";
    pushAudit(db, {
      portalId,
      actor: opts.actor ?? "owner",
      actorType: "user",
      action: "idea.drafted",
      entity: item.id,
      after: { idea: idea.id, platforms },
      now,
    });
  });

  if (!claimWon) {
    if (!item) return { ok: false, item: null, variants: [], error: "Draft already ran but the item is missing." };
    const existing: PostVariant[] = [];
    mutateCsDb((db) => {
      existing.push(...listItemVariants(db, item.id, portalId));
    });
    return { ok: true, item, variants: existing };
  }

  for (const platform of platforms) {
    const draft = await draftPlatform(idea, brand, platform);
    const variant: PostVariant = {
      id: uid("pv"),
      calendarItemId: item.id,
      portalId,
      platform,
      connectionId: null,
      // Facebook and Instagram posts are always video (reels).
      format: platform === "facebook" || platform === "instagram" ? "reel" : ((draft.format as PostFormat) ?? "image"),
      caption: draft.caption ?? "",
      hashtags: draft.hashtags ?? [],
      cta: draft.cta ?? "",
      mediaIds: [],
      policyStatus: "unchecked",
      policyReasons: [],
      status: "drafted",
      externalPostId: null,
      permalink: null,
      error: "",
      publishedAt: null,
      extra: draft.extra ?? {},
      updatedAt: now,
    };

    // Policy Guard at draft time (plan §8).
    const guard = runPolicyGuard({ variant, brand });
    variant.policyStatus = guard.status;
    variant.policyReasons = guard.reasons;
    variant.status = statusAfterDraft(guard.status !== "failed", effectiveAutonomy(settings, platform));

    mutateCsDb((db) => {
      db.variants.push(variant);
      if (guard.status !== "pass") {
        pushAudit(db, {
          portalId,
          actor: "rule:policy-guard",
          actorType: "rule",
          action: "policy.flagged",
          entity: variant.id,
          after: { status: guard.status, reasons: guard.reasons },
          now,
        });
      }
    });
    variants.push(variant);
  }

  // Roll the item up to the strictest variant status.
  mutateCsDb((db) => {
    const stored = db.calendarItems.find((i) => i.id === item.id);
    if (!stored) return;
    const statuses = variants.map((v) => v.status);
    stored.status = statuses.includes("pending_approval")
      ? "pending_approval"
      : statuses.every((s) => s === "approved")
        ? "approved"
        : "drafted";
    stored.updatedAt = now;
    item = stored;
  });

  // Flyer image + viral reel on the draft's topic — rendered in the background, shown as soon as ready.
  if (autoCreativeEnabled()) void startCreatives(portalId, item.id);

  return { ok: true, item, variants };
}

// ─── Small indirections so tests can stub the store path via env ────────────

function findIdeaInDb(portalId: string, ideaId: string): ContentIdea | null {
  let out: ContentIdea | null = null;
  mutateCsDb((db) => {
    out = findIdea(db, ideaId, portalId);
  });
  return out;
}

function findBrandProfileInDb(portalId: string): BrandProfile {
  let out!: BrandProfile;
  mutateCsDb((db) => {
    out = findBrandProfile(db, portalId) ?? defaultBrandProfile(portalId);
  });
  return out;
}

function findSettingsInDb(portalId: string): CsSettings {
  let out!: CsSettings;
  mutateCsDb((db) => {
    out = findSettings(db, portalId) ?? defaultSettings(portalId);
  });
  return out;
}

/** Regenerate one platform variant's copy (inline edit → "regenerate with AI"). */
export async function regenerateVariant(portalId: string, variantId: string, now = Date.now()): Promise<PostVariant | null> {
  let target: PostVariant | null = null;
  let idea: ContentIdea | null = null;
  let itemTitle = "";
  mutateCsDb((db) => {
    target = db.variants.find((v) => v.id === variantId && v.portalId === portalId) ?? null;
    const item = target ? db.calendarItems.find((i) => i.id === target!.calendarItemId && i.portalId === portalId) : undefined;
    idea = item?.ideaId ? findIdea(db, item.ideaId, portalId) : null;
    itemTitle = item?.title ?? "";
  });
  const variant = target as PostVariant | null;
  if (!variant) return null;
  // A draft made without an idea (or whose idea was removed) can still be regenerated from its own text.
  const source: ContentIdea = (idea as ContentIdea | null) ?? {
    id: variant.calendarItemId, researchRunId: null, portalId, lens: "audience_questions", topic: itemTitle || variant.caption.split("\n")[0].slice(0, 80),
    audienceQuestion: itemTitle || variant.caption.split("\n")[0].slice(0, 120), whyNow: "", angle: "", sourceUrls: [], bestPlatforms: [variant.platform],
    formatSuggestion: "text", score: 50, status: "new", createdAt: now,
  };
  const brand = findBrandProfileInDb(portalId);
  // Every press changes the seed, so the built-in writer gives a different post each time.
  const n = (Number(variant.extra.regenCount) || 0) + 1;
  const draft = await draftPlatform(source, brand, variant.platform, n);
  const social = variant.platform === "facebook" || variant.platform === "instagram";
  const merged = { ...variant, ...draft, format: social ? ("reel" as PostFormat) : variant.format };
  const guard = runPolicyGuard({ variant: merged, brand });
  let updated: PostVariant | null = null;
  mutateCsDb((db) => {
    const row = db.variants.find((v) => v.id === variantId && v.portalId === portalId);
    if (!row) return;
    row.caption = draft.caption ?? row.caption;
    row.hashtags = draft.hashtags ?? row.hashtags;
    row.cta = draft.cta ?? row.cta;
    if (social) row.format = "reel";
    row.extra = { ...row.extra, ...(draft.extra ?? {}), regenCount: n };
    row.policyStatus = guard.status;
    row.policyReasons = guard.reasons;
    row.updatedAt = now;
    updated = row;
    pushAudit(db, {
      portalId,
      actor: "ai_agent:content",
      actorType: "ai_agent",
      action: "variant.updated",
      entity: row.id,
      after: { regenerated: true, policy: guard.status },
      now,
    });
  });
  return updated;
}

export { listItemVariants };
