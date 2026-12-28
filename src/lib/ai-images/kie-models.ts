// The Kie AI Market text-to-image and text-to-video models Client Portals can use, with the exact input each one accepts. Every id and every allowed
// value below was read from the model's own page on docs.kie.ai (the createTask OpenAPI block). Pure data and small functions, so the Control Center
// editor can list the models too. A model id that is not listed still works: it gets the generic input ({ prompt, aspect_ratio } for images; plus
// resolution and duration for video), which most Market models accept.

export type KieImageAspect = "1:1" | "16:9" | "9:16" | "3:2" | "2:3";
export type KieVideoAspect = "16:9" | "9:16" | "1:1";

export const KIE_IMAGE_MODEL = "grok-imagine/text-to-image";
export const KIE_VIDEO_MODEL = "bytedance/v1-pro-text-to-video";

export interface KieModelInfo { id: string; label: string; provider: string; note?: string }

/** How a model takes its picture shape: a list of ratios to choose the nearest from, or named presets for each of our shapes. */
type Shape = { field: string; ratios: string[] } | { field: string; presets: Record<string, string> };
type Dur = { field: string; kind: "string" | "number"; min: number; max: number; only?: number[] };
interface Spec { shape?: Shape; fixed?: Record<string, unknown>; dur?: Dur }
interface Entry extends KieModelInfo { spec: Spec }

const R8 = ["1:1", "4:3", "3:4", "16:9", "9:16", "2:3", "3:2", "21:9"];
const RNB = ["1:1", "9:16", "16:9", "3:4", "4:3", "3:2", "2:3", "5:4", "4:5", "21:9"];
const RGPT = ["1:1", "3:2", "2:3", "4:3", "3:4", "5:4", "4:5", "16:9", "9:16", "21:9"];
const R5 = ["1:1", "4:3", "3:4", "16:9", "9:16"];
const R7 = ["1:1", "4:3", "3:4", "16:9", "9:16", "3:2", "2:3"];
const RV = ["16:9", "9:16", "1:1", "4:3", "3:4"];
const SZ = { "1:1": "square_hd", "16:9": "landscape_16_9", "9:16": "portrait_16_9", "3:2": "landscape_4_3", "2:3": "portrait_4_3" };
const rt = (ratios: string[], field = "aspect_ratio"): Shape => ({ field, ratios });
const img = (id: string, label: string, provider: string, spec: Spec, note?: string): Entry => ({ id, label, provider, spec, note });

const IMAGES: Entry[] = [
  img("grok-imagine/text-to-image", "Grok Imagine", "Grok", { shape: rt(["2:3", "3:2", "1:1", "16:9", "9:16"]) }, "Fast, good all-round photos. About 4 credits."),
  img("grok-imagine-image-2-0/text-to-image", "Grok Imagine Image 2.0", "Grok", { shape: rt(["1:1", "2:3", "3:2", "16:9", "9:16"]) }),
  img("flux-2/pro-text-to-image", "FLUX.2 Pro", "Black Forest Labs", { shape: rt(R7), fixed: { resolution: "1K" } }, "Best photorealism and detail. About 5 credits."),
  img("flux-2/flex-text-to-image", "FLUX.2 Flex", "Black Forest Labs", { shape: rt(R7), fixed: { resolution: "1K" } }),
  img("flux-3/klein-text-to-image", "FLUX.3 Klein", "Black Forest Labs", { shape: rt(["1:1", "4:3", "3:4", "3:2", "2:3", "16:9", "9:16", "21:9"]), fixed: { resolution: "1K" } }),
  img("google/imagen4", "Imagen 4", "Google", { shape: rt(["1:1", "16:9", "9:16", "3:4", "4:3"]) }, "Clean, natural product and food photos. About 8 credits."),
  img("google/nano-banana", "Nano Banana", "Google", { shape: rt(RNB), fixed: { output_format: "png" } }),
  img("nano-banana-2", "Nano Banana 2", "Google", { shape: rt(RNB), fixed: { resolution: "1K", output_format: "jpg" } }),
  img("nano-banana-2-lite", "Nano Banana 2 Lite", "Google", { shape: rt(RNB) }),
  img("nano-banana-2-1", "Nano Banana 2.1", "Google", { shape: rt(RNB), fixed: { resolution: "1K", output_format: "jpg" } }),
  img("nano-banana-3", "Nano Banana 3", "Google", { shape: rt(RNB), fixed: { resolution: "1K", output_format: "jpeg" } }),
  img("nano-banana-pro", "Nano Banana Pro", "Google", { shape: rt(RNB), fixed: { resolution: "1K", output_format: "png" } }, "High quality, about 18 credits."),
  img("bytedance/seedream-v4-text-to-image", "Seedream 4.0", "ByteDance", { shape: { field: "image_size", presets: { ...SZ, "3:2": "landscape_3_2", "2:3": "portrait_3_2" } }, fixed: { image_resolution: "1K" } }),
  img("seedream/4.5-text-to-image", "Seedream 4.5", "ByteDance", { shape: rt(R8), fixed: { quality: "basic" } }, "About 6.5 credits."),
  img("seedream/5-lite-text-to-image", "Seedream 5.0 Lite", "ByteDance", { shape: rt(R8), fixed: { quality: "basic", output_format: "png" } }),
  img("seedream/5-pro-text-to-image", "Seedream 5.0 Pro", "ByteDance", { shape: rt(R8), fixed: { quality: "basic" } }),
  img("seedream/5-flash-text-to-image", "Seedream 5.0 Flash", "ByteDance", { shape: rt(R8) }),
  img("seedream/5-5-text-to-image", "Seedream 5.5", "ByteDance", { shape: rt(R8) }),
  img("gpt-image/1.5-text-to-image", "GPT Image 1.5", "OpenAI", { shape: rt(["1:1", "2:3", "3:2"]), fixed: { quality: "medium" } }),
  img("gpt-image-2-text-to-image", "GPT Image 2", "OpenAI", { shape: rt(RGPT), fixed: { resolution: "1K" } }),
  img("gpt-image-2-5-flare-text-to-image", "GPT Image 2.5 Flare", "OpenAI", { shape: rt(RGPT), fixed: { resolution: "1K" } }),
  img("gpt-image-2-5-sunburst-text-to-image", "GPT Image 2.5 Sunburst", "OpenAI", { shape: rt(RGPT), fixed: { resolution: "1K" } }),
  img("gpt-image-2-6/flare-text-to-image", "GPT Image 2.6 Flare", "OpenAI", { shape: rt(RGPT), fixed: { resolution: "1K" } }),
  img("gpt-image-2-6/sunburst-text-to-image", "GPT Image 2.6 Sunburst", "OpenAI", { shape: rt(RGPT), fixed: { resolution: "1K" } }),
  img("gpt-image-2-6/economy-text-to-image", "GPT Image 2.6 Economy", "OpenAI", { shape: rt(["1:1", "16:9", "9:16", "3:2", "2:3", "4:3"]) }),
  img("4o-image-api", "4o Image", "OpenAI", { shape: rt(["1:1", "3:2", "2:3"], "size") }),
  img("qwen/text-to-image", "Qwen Image", "Qwen", { shape: { field: "image_size", presets: SZ } }),
  img("qwen2/text-to-image", "Qwen Image 2.0", "Qwen", { shape: rt(R5, "image_size") }),
  img("qwen2-1/text-to-image", "Qwen Image 2.1", "Qwen", { shape: rt(["1:1", "4:3", "3:4", "3:2", "2:3", "16:9", "9:16", "21:9"]), fixed: { resolution: "1K" } }),
  img("qwen3/text-to-image", "Qwen Image 3.0", "Qwen", { shape: rt(["1:1", "3:2", "2:3", "4:3", "3:4", "16:9", "9:16", "21:9"], "image_size"), fixed: { resolution: "1K" } }),
  img("qwen3/pro-text-to-image", "Qwen Image 3.0 Pro", "Qwen", { shape: rt(["1:1", "3:2", "2:3", "4:3", "3:4", "16:9", "9:16", "21:9"], "image_size"), fixed: { resolution: "1K" } }),
  img("ideogram/v3-text-to-image", "Ideogram V3", "Ideogram", { shape: { field: "image_size", presets: SZ }, fixed: { rendering_speed: "BALANCED" } }),
  img("kling-4-0/image", "Kling Image 4.0", "Kling", { shape: rt(["9:16", "2:3", "3:4", "1:1", "4:3", "3:2", "16:9", "21:9"]), fixed: { resolution: "2k" } }),
  img("minimax-h3/text-to-image", "MiniMax H3 Image", "MiniMax", { shape: rt(["1:1", "5:4", "4:3", "3:2", "16:9", "21:9", "4:5", "3:4", "2:3", "9:16"]), fixed: { resolution: "1K" } }),
  img("wan/2-7-image", "Wan 2.7 Image", "Wan", { shape: rt(["1:1", "16:9", "4:3", "21:9", "3:4", "9:16"]), fixed: { resolution: "1K" } }),
  img("z-image", "Z-Image", "Alibaba", { shape: rt(R5) }, "Cheapest, about 1 credit. Good for drafts."),
];

const vid = (id: string, label: string, provider: string, spec: Spec, note?: string): Entry => ({ id, label, provider, spec, note });
const V3 = ["16:9", "9:16", "1:1"];
const V6 = ["21:9", "16:9", "4:3", "1:1", "3:4", "9:16"];
const V7 = ["1:1", "4:3", "3:4", "16:9", "9:16", "21:9"];
const num = (min: number, max: number, field = "duration"): Dur => ({ field, kind: "number", min, max });
const str = (min: number, max: number, only?: number[]): Dur => ({ field: "duration", kind: "string", min, max, only });
const P720 = { resolution: "720p" };
const P720U = { resolution: "720P" };

const VIDEOS: Entry[] = [
  vid("bytedance/v1-pro-text-to-video", "Seedance 1 Pro", "ByteDance", { shape: rt(V6), fixed: P720, dur: str(5, 10, [5, 10]) }, "5 or 10 second silent clips."),
  vid("bytedance/v1-lite-text-to-video", "Seedance 1 Lite", "ByteDance", { shape: rt(["16:9", "4:3", "1:1", "3:4", "9:16"]), fixed: P720, dur: str(5, 10, [5, 10]) }),
  vid("bytedance/seedance-2", "Seedance 2", "ByteDance", { shape: rt([...V7, "adaptive"]), fixed: { ...P720, generate_audio: false }, dur: num(4, 15) }),
  vid("bytedance/seedance-2-fast", "Seedance 2 Fast", "ByteDance", { shape: rt([...V7, "adaptive"]), fixed: { ...P720, generate_audio: false }, dur: num(4, 15) }),
  vid("bytedance/seedance-2-mini", "Seedance 2 Mini", "ByteDance", { shape: rt([...V7, "adaptive"]), fixed: { ...P720, generate_audio: false }, dur: num(4, 15) }),
  vid("bytedance/seedance-2-5", "Seedance 2.5", "ByteDance", { shape: rt([...V7, "adaptive"]), fixed: { ...P720, generate_audio: false }, dur: num(4, 30) }),
  vid("bytedance/seedance-2-5-flash", "Seedance 2.5 Flash", "ByteDance", { shape: rt([...V7, "adaptive"]), fixed: { ...P720, generate_audio: false }, dur: num(4, 30) }),
  vid("grok-imagine/text-to-video", "Grok Imagine Video", "Grok", { shape: rt(["2:3", "3:2", "1:1", "16:9", "9:16"]), fixed: { ...P720, mode: "normal" }, dur: num(6, 30) }, "6 to 30 seconds, always with sound."),
  vid("kling/v2-5-turbo-text-to-video-pro", "Kling 2.5 Turbo", "Kling", { shape: rt(V3), dur: str(5, 10, [5, 10]) }),
  vid("kling-2.6/text-to-video", "Kling 2.6", "Kling", { shape: rt(V3), fixed: { sound: false }, dur: str(5, 10, [5, 10]) }),
  vid("kling-3.0/video", "Kling 3.0", "Kling", { shape: rt(V3), fixed: { sound: false, mode: "std", multi_shots: false }, dur: str(3, 15) }),
  vid("kling/v3-turbo-text-to-video", "Kling 3.0 Turbo", "Kling", { shape: rt(V3), fixed: P720, dur: str(3, 15) }),
  vid("kling-3.0-omni/text-to-video", "Kling O3", "Kling", { shape: rt(V3), fixed: P720, dur: num(3, 15) }),
  vid("kling-4.0/flash-keyframe-to-video", "Kling 4.0 Flash", "Kling", { shape: rt(["16:9", "9:16", "1:1", "21:9", "4:3", "3:4"]), fixed: P720, dur: num(3, 20) }),
  vid("hailuo/02-text-to-video-pro", "Hailuo 02 Pro", "Hailuo", {}, "About 6 seconds, 1080p, silent."),
  vid("hailuo/02-text-to-video-standard", "Hailuo 02 Standard", "Hailuo", { dur: str(6, 10, [6, 10]) }),
  vid("minimax-h3/text-to-video", "MiniMax H3 (Hailuo 03)", "Hailuo", { shape: rt(V6), fixed: { resolution: "768P" }, dur: num(4, 15) }),
  vid("wan/2-2-a14b-text-to-video-turbo", "Wan 2.2 A14B Turbo", "Wan", { shape: rt(["16:9", "9:16"]), fixed: P720 }),
  vid("wan/2-5-text-to-video", "Wan 2.5", "Wan", { shape: rt(V3), fixed: P720, dur: str(5, 10, [5, 10]) }),
  vid("wan/2-6-text-to-video", "Wan 2.6", "Wan", { fixed: P720, dur: str(5, 15, [5, 10, 15]) }),
  vid("wan/2-7-text-to-video", "Wan 2.7", "Wan", { shape: rt(RV, "ratio"), fixed: P720, dur: num(2, 15) }),
  vid("wan/3-0-video", "Wan 3.0", "Wan", { shape: rt([...RV, "adaptive"]), fixed: { ...P720U, audio: false }, dur: num(2, 30) }),
  vid("wan/3-0-video-prime", "Wan 3.0 Prime", "Wan", { shape: rt([...RV, "adaptive"]), fixed: { ...P720U, audio: false }, dur: num(2, 30) }),
  vid("happywan/video", "HappyWan", "Wan", { shape: rt([...RV, "21:9", "adaptive"]), fixed: { ...P720U, audio: false }, dur: num(2, 45) }),
  vid("happywan/video-prime", "HappyWan Prime", "Wan", { shape: rt([...RV, "21:9", "adaptive"]), fixed: { ...P720U, audio: false }, dur: num(2, 45) }),
  vid("happyhorse/text-to-video", "HappyHorse 1.0", "Alibaba", { shape: rt(RV), fixed: P720, dur: num(3, 15) }),
  vid("happyhorse-1-1/text-to-video", "HappyHorse 1.1", "Alibaba", { shape: rt([...RV, "4:5", "5:4", "9:21", "21:9"]), fixed: P720, dur: num(3, 15) }),
  vid("veo-3-1", "Veo 3.1", "Google", { shape: rt(["16:9", "9:16"]), fixed: { model: "veo3_lite", resolution: "720p" }, dur: { field: "duration", kind: "number", min: 4, max: 8, only: [4, 6, 8] } }, "Lite tier; 4, 6 or 8 seconds, with sound."),
  vid("google/gemini-omni-flash-1-1", "Gemini Omni 1.1 Flash", "Google", { shape: rt(["16:9", "9:16"]), fixed: P720, dur: str(4, 10, [4, 6, 8, 10]) }),
  vid("google/gemini-omni-flash-1-2", "Gemini Omni 1.2 Flash", "Google", { shape: rt(["16:9", "9:16"]), fixed: P720, dur: num(3, 15) }),
  vid("pixverse-v6/text-to-video", "PixVerse V6", "PixVerse", { shape: rt(["16:9", "4:3", "1:1", "3:4", "9:16", "2:3", "3:2", "21:9"]), fixed: { quality: "720p" }, dur: num(1, 15) }),
  vid("pixverse-v6-max/text-to-video", "PixVerse V6 Max", "PixVerse", { shape: rt(["16:9", "4:3", "1:1", "3:4", "9:16", "2:3", "3:2", "21:9"]), fixed: { quality: "720p" }, dur: num(1, 15) }),
  vid("ltx/2-5-fast-text-to-video", "LTX 2.5 Fast", "Lightricks", { shape: rt(["16:9", "9:16", "1:1", "3:2", "2:3"]), fixed: P720, dur: { field: "duration", kind: "number", min: 6, max: 20, only: [6, 8, 10, 12, 14, 16, 18, 20] } }, "With sound."),
  vid("ltx/2-5-pro-text-to-video", "LTX 2.5 Pro", "Lightricks", { shape: rt(["16:9", "9:16", "1:1", "3:2", "2:3"]), fixed: P720, dur: { field: "duration", kind: "number", min: 6, max: 10, only: [6, 8, 10] } }, "With sound."),
];

export const KIE_IMAGE_MODELS: KieModelInfo[] = IMAGES.map(({ spec: _s, ...m }) => m);
export const KIE_VIDEO_MODELS: KieModelInfo[] = VIDEOS.map(({ spec: _s, ...m }) => m);

export const isKieModelId = (s: string): boolean => /^[a-z0-9][a-z0-9._\-/]{1,79}$/i.test(s.trim());

const value = (r: string): number => { const [a, b] = r.split(":").map(Number); return a > 0 && b > 0 ? a / b : NaN; };
/** The allowed ratio nearest in shape to the wanted one (the wanted one itself when it is allowed). */
function nearest(ratios: string[], want: string): string {
  if (ratios.includes(want)) return want;
  const w = value(want);
  let best = ratios.find((r) => Number.isNaN(value(r))) ?? ratios[0], d = Infinity;
  for (const r of ratios) { const v = value(r); if (Number.isNaN(v)) continue; const x = Math.abs(Math.log(v / w)); if (x < d) { d = x; best = r; } }
  return best;
}
function shaped(shape: Shape | undefined, aspect: string): Record<string, unknown> {
  if (!shape) return {};
  return { [shape.field]: "presets" in shape ? shape.presets[aspect] ?? shape.presets["1:1"] : nearest(shape.ratios, aspect) };
}

/** The `input` object for a text-to-image task on this model. */
export function kieImageInput(model: string, prompt: string, aspect: KieImageAspect): Record<string, unknown> {
  const e = IMAGES.find((x) => x.id === model);
  const p = prompt.slice(0, model === "z-image" ? 1000 : 4900);
  if (!e) return { prompt: p, aspect_ratio: aspect };
  return { prompt: p, ...shaped(e.spec.shape, aspect), ...e.spec.fixed };
}

/** The `input` object for a text-to-video task on this model. */
export function kieVideoInput(model: string, prompt: string, aspect: KieVideoAspect, seconds: number): Record<string, unknown> {
  const e = VIDEOS.find((x) => x.id === model);
  if (!e) return { prompt: prompt.slice(0, 9900), aspect_ratio: aspect, resolution: "720p", duration: String(seconds) };
  const { dur } = e.spec;
  let secs: number = seconds;
  if (dur) {
    secs = Math.min(dur.max, Math.max(dur.min, seconds));
    if (dur.only?.length) secs = dur.only.reduce((b, x) => (Math.abs(x - seconds) < Math.abs(b - seconds) ? x : b), dur.only[0]);
  }
  const { model: tier, ...fixed } = e.spec.fixed ?? {};
  return {
    prompt: prompt.slice(0, 4900),
    ...shaped(e.spec.shape, aspect),
    ...fixed,
    ...(tier ? { model: tier } : {}),
    ...(dur ? { [dur.field]: dur.kind === "string" ? String(secs) : secs } : {}),
  };
}

/** What a studio needs to show for a listed model: the picture shapes (or video shapes) and the durations it allows. Null for an id that is not listed. */
export function kieModelOptions(kind: "image" | "video", id: string): { ratios: string[]; durations: number[] } | null {
  const e = (kind === "image" ? IMAGES : VIDEOS).find((x) => x.id === id);
  if (!e) return null;
  const sh = e.spec.shape;
  const ratios = !sh ? [] : ("presets" in sh ? Object.keys(sh.presets) : sh.ratios).filter((r) => !Number.isNaN(value(r)));
  const d = e.spec.dur;
  const durations = !d ? [] : d.only?.length ? d.only : Array.from({ length: Math.min(30, d.max - d.min + 1) }, (_, i) => d.min + i);
  return { ratios, durations };
}

/**
 * Picture-to-video models (ByteDance Seedance 1 through Kie AI Market). Their ids and request fields are the ones in the Pro studio's Kie catalogue, which is
 * read from Kie's published pages: `image_url` (one public address), `duration` "5" or "10", `resolution`, and for the Lite model an optional `end_image_url`.
 * The clip follows its picture, so there is no aspect ratio field.
 */
export interface KieI2vModel { id: string; label: string; provider: string; durations: number[]; resolutions: string[]; note?: string }
export const KIE_I2V_MODELS: KieI2vModel[] = [
  { id: "bytedance/v1-pro-fast-image-to-video", label: "Seedance 1 Pro Fast", provider: "ByteDance", durations: [5, 10], resolutions: ["720p", "1080p"], note: "Faster and cheaper. 720p or 1080p." },
  { id: "bytedance/v1-lite-image-to-video", label: "Seedance 1 Lite", provider: "ByteDance", durations: [5, 10], resolutions: ["480p", "720p", "1080p"], note: "The cheapest. Good for tests." },
  { id: "bytedance/v1-pro-image-to-video", label: "Seedance 1 Pro", provider: "ByteDance", durations: [5, 10], resolutions: ["480p", "720p", "1080p"], note: "The best quality of the three." },
];
export const KIE_I2V_MODEL = KIE_I2V_MODELS[0].id;

export function kieI2vInput(model: string, prompt: string, imageUrl: string, seconds: number): Record<string, unknown> {
  const m = KIE_I2V_MODELS.find((x) => x.id === model) ?? KIE_I2V_MODELS[0];
  const secs = m.durations.includes(seconds) ? seconds : m.durations[0];
  return { prompt: prompt.slice(0, 9900), image_url: imageUrl, duration: String(secs), resolution: m.resolutions.includes("720p") ? "720p" : m.resolutions[0] };
}

/**
 * Character ID models. Ids and fields below were read from Kie's own pages on docs.kie.ai (Dec 2026):
 *  - google/nano-banana-edit: `prompt` (max 20,000), `image_urls` (1 to 10 public JPEG/PNG/WebP addresses, 10 MB each), `output_format` png|jpeg,
 *    `aspect_ratio` (1:1 9:16 16:9 3:4 4:3 3:2 2:3 5:4 4:5 21:9 auto; it replaces the deprecated `image_size`).
 *  - kling-3.0/video: `prompt` (max 2,500, single shot), `image_urls` (1 = first frame, 2 = first and last frame; single shot only), `duration` "3" to "15",
 *    `mode` std|pro|4K, `sound` boolean (audio, costs more), `multi_shots` boolean, `aspect_ratio` 16:9|9:16|1:1 (follows the first frame when a picture is given).
 * Not checked: Nano Banana 2 / Pro in edit mode (their pages could not be read), so the plain edit model is the only one used.
 */
export const KIE_EDIT_MODEL = "google/nano-banana-edit";
export const KIE_EDIT_ASPECTS = ["1:1", "9:16", "16:9", "3:4", "4:3", "3:2", "2:3", "5:4", "4:5", "21:9", "auto"] as const;
export type KieEditAspect = (typeof KIE_EDIT_ASPECTS)[number];

/** A picture made from reference pictures (the character). Up to 10 references; the first is the one to keep most. */
export function kieEditInput(prompt: string, imageUrls: string[], aspect: string = "auto"): Record<string, unknown> {
  const a = (KIE_EDIT_ASPECTS as readonly string[]).includes(aspect) ? aspect : "auto";
  return { prompt: prompt.slice(0, 19_000), image_urls: imageUrls.slice(0, 10), output_format: "png", aspect_ratio: a };
}

export const KIE_CHARACTER_VIDEO = "kling-3.0/video";
export const KLING_MIN_SECONDS = 3;
export const KLING_MAX_SECONDS = 15;
export const KLING_MODES = ["std", "pro", "4K"] as const;

/** A clip from a character picture (and, optionally, a last frame), with spoken audio when `sound` is on. */
export function klingVideoInput(o: { prompt: string; startUrl: string; endUrl?: string; seconds: number; sound?: boolean; mode?: string; aspect?: string }): Record<string, unknown> {
  const secs = Math.round(Math.min(KLING_MAX_SECONDS, Math.max(KLING_MIN_SECONDS, Number.isFinite(o.seconds) ? o.seconds : 6)));
  const mode = (KLING_MODES as readonly string[]).includes(o.mode ?? "") ? o.mode : "std";
  return {
    prompt: o.prompt.slice(0, 2400),
    image_urls: o.endUrl ? [o.startUrl, o.endUrl] : [o.startUrl],
    duration: String(secs),
    mode,
    sound: o.sound !== false,
    multi_shots: false,
    ...(o.aspect && ["16:9", "9:16", "1:1"].includes(o.aspect) ? { aspect_ratio: o.aspect } : {}),
  };
}

/**
 * Voiced talking clips (Character ID, Phase 4). Read from docs.kie.ai (Dec 2026). Kie has NO voice changer and no speech-to-speech model, and its ElevenLabs
 * text-to-speech takes only preset voices (no cloned voice), so a voice is chosen from presets: the line is spoken first, then a picture is lip-synced to that audio.
 *  - elevenlabs/text-to-speech-turbo-2-5: `text` (max 5000), `voice` (one of 20 preset ids), `stability`, `similarity_boost`, `style`, `speed` 0.7-1.2, `language_code`.
 *  - kling/ai-avatar-standard: `image_url` (JPEG/PNG, 10 MB), `audio_url` (up to 10 MB / 5 minutes), `prompt` (required, max 5000); 720p; length follows the audio.
 * Only the three voice ids named on the docs page examples are listed; add the others from https://docs.kie.ai/market/elevenlabs/text-to-speech-turbo-2-5.
 */
export const KIE_TTS_MODEL = "elevenlabs/text-to-speech-turbo-2-5";
export const KIE_AVATAR_MODEL = "kling/ai-avatar-standard";
export interface KieVoice { id: string; label: string }
export const KIE_VOICES: KieVoice[] = [
  { id: "EXAVITQu4vr4xnSDxMaL", label: "Sarah" },
  { id: "pNInz6obpgDQGcFmaJgB", label: "Adam" },
  { id: "JBFqnCBsd6RMkjVDRZzb", label: "George" },
];
export const MAX_VOICE_LINE = 400;

export function kieSpeechInput(text: string, voiceId: string): Record<string, unknown> {
  const v = KIE_VOICES.find((x) => x.id === voiceId) ?? KIE_VOICES[0];
  return { text: text.slice(0, 5000), voice: v.id, stability: 0.5, similarity_boost: 0.75, style: 0, speed: 1 };
}
export function kieAvatarInput(imageUrl: string, audioUrl: string, prompt: string): Record<string, unknown> {
  return { image_url: imageUrl, audio_url: audioUrl, prompt: (prompt.trim() || "The person speaks naturally to the camera.").slice(0, 4900) };
}
