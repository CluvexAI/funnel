// Social Media app: the AI button of the post editor. Writes a caption from a short idea, in the brand's voice and for the audience profiles (ICPs) saved for it. Same provider chain
// and plain fallback as "Generate ICPs": with no AI key the button still answers (the idea, tidied, with a call to action) instead of failing.

import { generateStructured } from "@/lib/content-studio/llm";
import type { AudienceProfile } from "./content";
import { platformInfo, type Brand, type PlatformKey } from "./shared";

type Raw = { caption?: unknown; hashtags?: unknown };

export interface CaptionResult { caption: string; provider: string }

/** The caption: at most `max` characters, hashtags kept to the ones that fit. */
export function fitCaption(caption: string, hashtags: string[], max: number): string {
  const base = caption.trim();
  const tags = hashtags.map((h) => h.trim().replace(/^#?/, "#").replace(/[^#\p{L}\p{N}_]/gu, "")).filter((h) => h.length > 1).slice(0, 5);
  let out = base;
  for (const t of tags) { if ((out + (out.includes("\n#") || out.endsWith(t) ? " " : "\n\n") + t).length <= max) out += (out.includes("\n\n#") ? " " : "\n\n") + t; }
  return out.slice(0, max);
}

export async function generateCaption(idea: string, brand: Pick<Brand, "name" | "industry" | "location" | "website">, icps: readonly AudienceProfile[], platforms: readonly PlatformKey[]): Promise<CaptionResult> {
  const topic = idea.trim().slice(0, 500);
  const max = Math.min(2200, ...platforms.map((p) => platformInfo(p)?.maxCaption ?? 2200));
  const audience = icps.slice(0, 3).map((i) => `${i.name}${i.jobTitle ? ` (${i.jobTitle})` : ""}${i.painPoints ? `: ${i.painPoints}` : ""}`).join("; ");
  const r = await generateStructured<Raw>({
    system: "You write short, honest social media captions for small businesses. No invented facts, prices or claims. No emoji spam. Answer with JSON only.",
    prompt: `Business: ${brand.name}${brand.industry ? `, ${brand.industry}` : ""}${brand.location ? ` in ${brand.location}` : ""}.\nIdea for the post: ${topic}\nAudience: ${audience || "not given"}\nPlatforms: ${platforms.join(", ") || "any"}. Keep it under ${Math.min(max, 600)} characters.`,
    schemaHint: '{"caption":"the post text","hashtags":["up to 4 hashtags without spaces"]}',
    maxTokens: 500,
    temperature: 0.7,
  }, () => ({ caption: `${topic}\n\nWant to know more? Send us a message.`, hashtags: [] }));
  const caption = typeof r.data?.caption === "string" ? r.data.caption : "";
  const tags = Array.isArray(r.data?.hashtags) ? (r.data!.hashtags as unknown[]).filter((x): x is string => typeof x === "string") : [];
  return { caption: fitCaption(caption || topic, tags, max), provider: r.provider };
}
