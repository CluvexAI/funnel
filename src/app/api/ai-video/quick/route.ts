// AI Video Creation > Quick Studio: what the screen needs to start (models, prices, credits, recent jobs). Never returns the Kie key or task ids.

import { connection } from "next/server";
import { done } from "@/lib/auth/http";
import { creditsFor } from "@/lib/credits/meter";
import { kieConfigured } from "@/lib/ai-images/kie";
import { KIE_I2V_MODEL, KIE_I2V_MODELS, KIE_IMAGE_MODEL, KIE_IMAGE_MODELS, KIE_VIDEO_MODEL, KIE_VIDEO_MODELS, kieModelOptions } from "@/lib/ai-images/kie-models";
import { listJobs, publicJob } from "@/lib/ai-video/quick/jobs";
import { MAX_PROMPT } from "@/lib/ai-video/quick/run";
import { LONG_CONCURRENCY, MAX_IMAGE_SCENES } from "@/lib/ai-video/quick/long-run";
import { MAX_IMAGE_BYTES } from "@/lib/ai-video/quick/images";
import { listCharacters } from "@/lib/ai-video/characters/store";
import { characterPrices } from "@/lib/ai-video/characters/run";
import { UGC_CAPTIONS, UGC_LENGTHS, UGC_TEMPLATES } from "@/lib/ai-video/ugc/templates";
import { KIE_VOICES } from "@/lib/ai-images/kie-models";
import { MAX_PRODUCT_PHOTOS } from "@/lib/ai-video/ugc/brief";
import { listLong, MAX_TOTAL_SECONDS, MIN_TOTAL_SECONDS, publicLong } from "@/lib/ai-video/quick/long-store";
import { guard } from "@/lib/auth/session";
import { ownerRoute } from "@/lib/workspace-guard";
import { currentWorkspace } from "@/lib/workspace-context";
import type { NextRequest } from "next/server";

const withOptions = (kind: "image" | "video", list: { id: string; label: string; provider: string; note?: string }[]) =>
  list.map((m) => ({ ...m, ...(kieModelOptions(kind, m.id) ?? { ratios: [], durations: [] }) }));

export const GET = ownerRoute(async (request: NextRequest) => {
  await connection();
  const ws = currentWorkspace();
  const img = creditsFor(ws, "ai-video-image");
  const vid = creditsFor(ws, "ai-video-clip");
  return done({
    configured: kieConfigured(),
    admin: guard(request, ["admin"]).ok,
    maxPrompt: MAX_PROMPT,
    credits: img.credits,
    prices: { image: img.price, video: vid.price },
    imageModels: withOptions("image", KIE_IMAGE_MODELS), videoModels: withOptions("video", KIE_VIDEO_MODELS),
    defaults: { image: KIE_IMAGE_MODEL, video: KIE_VIDEO_MODEL },
    jobs: listJobs().filter((j) => !j.hidden).map(publicJob),
    characters: listCharacters().map((c) => ({ id: c.id, name: c.name, ready: c.status === "ready" })),
    ugc: { templates: UGC_TEMPLATES.map((t) => ({ key: t.key, label: t.label, feel: t.feel, needsProduct: t.needsProduct })), lengths: UGC_LENGTHS, captions: UGC_CAPTIONS, voices: KIE_VOICES, maxPhotos: MAX_PRODUCT_PHOTOS, prices: characterPrices(), maxBytes: MAX_IMAGE_BYTES },
    images: { models: KIE_I2V_MODELS, defaultModel: KIE_I2V_MODEL, maxImages: MAX_IMAGE_SCENES, maxBytes: MAX_IMAGE_BYTES, clipPrice: vid.price },
    long: { maxSeconds: MAX_TOTAL_SECONDS, minSeconds: MIN_TOTAL_SECONDS, clipPrice: vid.price, concurrency: LONG_CONCURRENCY, projects: listLong().map(publicLong) },
  }, { headers: { "Cache-Control": "no-store" } });
}, ["admin", "reseller"]);
