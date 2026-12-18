// The picture behind a flyer. The image model only ever draws a text-free scene (the words are ours), and it is always labelled an illustration: it can never fill the
// "real photo" slot. When no image service is set up, or one fails, designed art is used and the variant says why.

import { aiImagesAvailable } from "@/lib/thumbnails/generate";
import { aiBackground } from "@/lib/thumbnails/render";
import type { WorkspaceId } from "@/lib/workspace";
import type { BackgroundChoice } from "./compose";
import type { FlyerAspect, FlyerCampaign, FlyerDesign, FlyerProfile } from "./types";

export { aiImagesAvailable };
export interface BgDeps { image: (scene: string, ws: WorkspaceId, aspect: "16:9" | "1:1" | "4:5") => Promise<string | null> }
export const realBgDeps: BgDeps = { image: (scene, ws, aspect) => aiBackground(scene, ws, aspect) };

const shapeFor = (a: FlyerAspect): "16:9" | "1:1" | "4:5" => (a === "landscape" ? "16:9" : a === "square" ? "1:1" : "4:5");

/** A description of the scene. It names only what the business offers, never text, logos, prices or real people. */
export function scenePrompt(p: FlyerProfile, c: FlyerCampaign, d: FlyerDesign): string {
  const subject = c.mainOffer || c.title || p.category;
  const mood = d.mood ? `, ${d.mood} mood` : "";
  return `${subject}, for a ${p.category || "local"} business, ${d.style} promotional illustration${mood}, one clear subject, soft empty space for words`;
}

export async function makeBackground(p: FlyerProfile, c: FlyerCampaign, d: FlyerDesign, aspect: FlyerAspect, ws: WorkspaceId, seed: number, deps: BgDeps = realBgDeps, aiOn = aiImagesAvailable()): Promise<{ bg: BackgroundChoice; note: string }> {
  const designed: BackgroundChoice = { src: "", origin: "designed", seed };
  // In photo mode the owner's own picture is the hero, so the background stays designed art.
  if (d.mode === "photo") return { bg: designed, note: "" };
  if (!aiOn) return { bg: designed, note: "AI images are not set up, so designed art was used." };
  const url = await deps.image(scenePrompt(p, c, d), ws, shapeFor(aspect)).catch(() => null);
  return url ? { bg: { src: url, origin: "illustration", seed }, note: "" } : { bg: designed, note: "The AI picture was not available, so designed art was used." };
}
