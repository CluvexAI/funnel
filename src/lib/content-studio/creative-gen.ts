// Content Studio — makes the flyer image and the viral reel for a draft, ON ITS TOPIC, and attaches
// them to the item's platform variants. Flyers are fast (sharp); the reel needs ffmpeg and takes
// 10–30 s, so callers run it in the background and the UI polls `variant.extra.creative.status`.
//
//   Facebook / Instagram  → 1080×1350 flyer (4:5) + 1080×1920 reel (9:16)
//   Google Business       → 1200×900 flyer (4:3)   (the GBP publisher posts images only)
// Which one is POSTED follows the variant's format (image → flyer, reel/video → reel); the other stays
// attached so the owner can switch format in the editor.

import path from "node:path";
import { getPortalsDb } from "@/lib/client-portals/store";
import { saveUploadBytes } from "@/lib/uploads/storage";
import { pushAudit } from "./audit";
import { buildBrief, flyerSvg, FLYER_SIZES, reelScenes, type CreativeBrief } from "./creative";
import { validateMediaSpec } from "./media";
import { renderMp4, renderPng, RenderUnavailable } from "./render";
import { defaultBrandProfile, findBrandProfile, findIdea, findItem, listItemVariants, mutateCsDb, uid } from "./store";
import type { MediaAsset, Platform, PostVariant } from "./types";

export type CreativeKind = "flyer" | "video";

export interface CreativeRenderers {
  png: typeof renderPng;
  mp4: typeof renderMp4;
}

const STALE_WORKING_MS = 3 * 60_000;
const PLATFORMS: Platform[] = ["facebook", "instagram", "gbp", "linkedin"];

/** Tests and one-off scripts pass `force`; the draft pipeline stays quiet under Vitest. */
export function autoCreativeEnabled(): boolean {
  if (process.env.CS_AUTO_CREATIVE === "0") return false;
  return !process.env.VITEST && process.env.NODE_ENV !== "test";
}

interface Ctx {
  brief: CreativeBrief;
  variants: PostVariant[];
}

function loadCtx(portalId: string, itemId: string): Ctx | null {
  let ctx: Ctx | null = null;
  mutateCsDb((db) => {
    const item = findItem(db, itemId, portalId);
    if (!item) return;
    const variants = listItemVariants(db, itemId, portalId);
    if (variants.length === 0) return;
    const idea = item.ideaId ? findIdea(db, item.ideaId, portalId) : null;
    const brand = findBrandProfile(db, portalId) ?? defaultBrandProfile(portalId);
    const portal = getPortalsDb().portals.find((p) => p.id === portalId);
    const lead = variants.find((v) => v.platform === "instagram") ?? variants[0];
    const reel = variants.find((v) => v.extra.reelScript)?.extra.reelScript;
    ctx = {
      variants,
      brief: buildBrief({
        businessName: portal?.businessName || "Your Business",
        topic: idea?.topic || item.title,
        caption: lead.caption,
        angle: idea?.angle,
        shots: reel?.shots,
        hook: reel?.hook,
        cta: lead.cta,
        defaultCta: brand.ctaDefaults[0],
        city: portal?.city,
        phone: portal?.phone,
        website: portal?.website,
      }),
    };
  });
  return ctx;
}

/** Marks the item's variants "working" and says whether a run is already in flight. */
export function markCreativeWorking(portalId: string, itemId: string, now = Date.now()): boolean {
  let started = false;
  mutateCsDb((db) => {
    const vs = listItemVariants(db, itemId, portalId);
    if (vs.some((v) => v.extra.creative?.status === "working" && now - v.extra.creative.at < STALE_WORKING_MS)) return;
    for (const v of vs) v.extra = { ...v.extra, creative: { status: "working", at: now } };
    started = vs.length > 0;
  });
  return started;
}

async function store(portalId: string, platformsOk: Platform[], bytes: Buffer, ext: string, contentType: string, meta: Pick<MediaAsset, "type" | "width" | "height" | "durationMs" | "altText">, label: string): Promise<MediaAsset> {
  const name = `${uid("gen")}${ext}`;
  await saveUploadBytes(name, bytes, contentType);
  const specValidation: MediaAsset["specValidation"] = {};
  for (const platform of platformsOk) specValidation[platform] = validateMediaSpec({ type: meta.type, bytes: bytes.length, width: meta.width, height: meta.height, durationMs: meta.durationMs }, platform);
  return {
    id: uid("med"),
    portalId,
    storageUrl: `/api/uploads/${name}`,
    fileName: `${label}${path.extname(name)}`,
    bytes: bytes.length,
    specValidation,
    source: "generated",
    createdAt: Date.now(),
    ...meta,
  };
}

/**
 * Renders and attaches the creatives for every variant of one item. Never throws: a failure is
 * recorded on the variants (`extra.creative.status = "failed"` + note) and the draft stays usable.
 */
export async function generateCreativesForItem(
  portalId: string,
  itemId: string,
  opts: { kinds?: CreativeKind[]; renderers?: Partial<CreativeRenderers>; now?: number } = {},
): Promise<{ flyers: number; video: boolean; error?: string }> {
  const kinds = opts.kinds ?? ["flyer", "video"];
  const png = opts.renderers?.png ?? renderPng;
  const mp4 = opts.renderers?.mp4 ?? renderMp4;
  const ctx = loadCtx(portalId, itemId);
  if (!ctx) return { flyers: 0, video: false, error: "Draft not found." };
  const { brief, variants } = ctx;
  const has = (p: Platform) => variants.some((v) => v.platform === p);
  const notes: string[] = [];
  const made: { feedFlyer?: MediaAsset; gbpFlyer?: MediaAsset; video?: MediaAsset } = {};
  const slug = brief.businessName.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 24) || "post";

  try {
    if (kinds.includes("flyer")) {
      // Facebook and Instagram always get the reel; flyers go to LinkedIn (feed size) and Google Business (landscape).
      const feedPlatforms = PLATFORMS.filter((p) => p === "linkedin" && has(p));
      if (feedPlatforms.length > 0) {
        const { w, h } = FLYER_SIZES.feed;
        made.feedFlyer = await store(portalId, feedPlatforms, await png(flyerSvg(brief, w, h), w, h), ".png", "image/png", { type: "image", width: w, height: h, durationMs: null, altText: `${brief.businessName}: ${brief.headline}` }, `${slug}-flyer`);
      }
      if (has("gbp")) {
        const { w, h } = FLYER_SIZES.gbp;
        made.gbpFlyer = await store(portalId, ["gbp"], await png(flyerSvg(brief, w, h), w, h), ".png", "image/png", { type: "image", width: w, height: h, durationMs: null, altText: `${brief.businessName}: ${brief.headline}` }, `${slug}-flyer-gbp`);
      }
    }
  } catch (e) {
    notes.push(`Flyer: ${e instanceof Error ? e.message : "failed"}`);
  }

  // Attach the flyers before the slow reel render, so they show up straight away.
  attach(portalId, itemId, made, kinds, opts.now);

  try {
    if (kinds.includes("video") && (has("facebook") || has("instagram"))) {
      const r = await mp4(reelScenes(brief));
      made.video = await store(portalId, ["facebook", "instagram"], r.bytes, ".mp4", "video/mp4", { type: "video", width: r.width, height: r.height, durationMs: r.durationMs, altText: `Reel: ${brief.headline}` }, `${slug}-reel`);
    }
  } catch (e) {
    notes.push(e instanceof RenderUnavailable ? `Video: ${e.message}` : `Video: ${e instanceof Error ? e.message.slice(0, 200) : "failed"}`);
  }

  const failed = notes.length > 0 && !made.feedFlyer && !made.gbpFlyer && !made.video;
  attach(portalId, itemId, made, kinds, opts.now, failed ? "failed" : "ready", notes.join(" · "));
  return { flyers: Number(Boolean(made.feedFlyer)) + Number(Boolean(made.gbpFlyer)), video: Boolean(made.video), error: notes.join(" · ") || undefined };
}

function attach(portalId: string, itemId: string, made: { feedFlyer?: MediaAsset; gbpFlyer?: MediaAsset; video?: MediaAsset }, kinds: CreativeKind[], nowIn?: number, status: "working" | "ready" | "failed" = "working", note = ""): void {
  const now = nowIn ?? Date.now();
  mutateCsDb((db) => {
    const vs = listItemVariants(db, itemId, portalId);
    for (const asset of [made.feedFlyer, made.gbpFlyer, made.video]) {
      if (asset && !db.media.some((m) => m.id === asset.id)) {
        db.media.push(asset);
        pushAudit(db, { portalId, actor: "ai_agent:content", actorType: "ai_agent", action: "media.generated", entity: asset.id, after: { type: asset.type, itemId }, now });
      }
    }
    for (const v of vs) {
      const flyer = v.platform === "gbp" ? made.gbpFlyer : v.platform === "linkedin" ? made.feedFlyer : undefined;
      const video = v.platform === "facebook" || v.platform === "instagram" ? made.video : undefined;
      // Replace earlier GENERATED media of the kind we just remade; uploads are never touched.
      const generated = new Set(db.media.filter((m) => m.source === "generated").map((m) => m.id));
      const keep = v.mediaIds.filter((id) => {
        if (!generated.has(id)) return true;
        const m = db.media.find((x) => x.id === id);
        if (!m) return false;
        return !((m.type === "image" && flyer && kinds.includes("flyer")) || (m.type === "video" && video && kinds.includes("video")));
      });
      v.mediaIds = [...keep, ...(flyer && !keep.includes(flyer.id) ? [flyer.id] : []), ...(video && !keep.includes(video.id) ? [video.id] : [])];
      // Reels are the viral format on Instagram: when a reel exists and the draft is still a plain image, post the reel.
      if (v.platform === "facebook" || v.platform === "instagram") v.format = "reel";
      v.extra = { ...v.extra, creative: { status, ...(note ? { note } : {}), at: now } };
      v.updatedAt = now;
    }
  });
}

/** Fire-and-forget entry used by the draft pipeline and the API: marks "working", renders, never rejects. */
export function startCreatives(portalId: string, itemId: string, kinds?: CreativeKind[]): Promise<void> | null {
  if (!markCreativeWorking(portalId, itemId)) return null;
  return generateCreativesForItem(portalId, itemId, { kinds }).then(
    () => undefined,
    (e) => {
      attach(portalId, itemId, {}, kinds ?? ["flyer", "video"], undefined, "failed", e instanceof Error ? e.message.slice(0, 200) : "failed");
    },
  );
}
