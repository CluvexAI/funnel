import { buildSpec } from "../build";
import type { ThumbnailBrief, ThumbnailSpec } from "../types";

export const brief = (over: Partial<ThumbnailBrief> = {}): ThumbnailBrief => ({
  title: "7 mistakes new YouTubers make", description: "Common beginner mistakes and how to avoid them.", niche: "youtube growth", language: "English",
  preset: "creator", brandKit: false, brandPrimary: "", brandSecondary: "", logo: "", background: "designed", faceImage: "", sourceImages: [], ...over,
});

export const spec = (over: Partial<ThumbnailSpec> = {}, b: ThumbnailBrief = brief()): ThumbnailSpec =>
  ({ ...buildSpec({ slot: { angle: "warning", layout: "big-center", palette: "contrast", emphasis: "box" }, hook: ["STOP DOING", "THIS"], highlight: "STOP", brief: b, bg: { kind: "designed" }, index: 0, seed: 3 }), ...over });
