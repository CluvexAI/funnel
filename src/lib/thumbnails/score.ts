// A quick quality check of one variant, from its spec and the measured layout (no model needed). Thumbnails are judged at small size, so the checks are about
// what survives at 168 x 94: few words, big letters, contrast, and nothing important under YouTube's duration badge.

import { LAYOUTS, SAFE_ZONE, contrastRatio, type Box } from "./presets";
import { frameOf, layoutText } from "./render-svg";
import type { ThumbnailSpec, VariantScore } from "./types";
import { THUMB_H, THUMB_W } from "./types";

type Level = "ok" | "warn" | "fail";
const PENALTY: Record<Level, number> = { ok: 0, warn: 8, fail: 20 };

const overlaps = (a: Box, b: Box) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
const words = (s: string[]) => s.join(" ").split(/\s+/).filter(Boolean);
const firstWords = (s: string, n: number) => s.toLowerCase().replace(/[^\p{L}\p{N} ]/gu, "").split(/\s+/).filter(Boolean).slice(0, n).join(" ");

export function scoreSpec(spec: ThumbnailSpec, ctx: { title?: string } = {}): VariantScore {
  const checks: VariantScore["checks"] = [];
  const add = (id: string, level: Level, tip: string) => checks.push({ id, level, tip });
  const t = layoutText(spec);

  const n = words(spec.hook).length;
  add("words", n <= 5 ? "ok" : n <= 7 ? "warn" : "fail", n <= 5 ? "" : `${n} words is a lot. Five or fewer read at a glance.`);

  // Legibility is judged against a 16:9 picture of the same width, so a tall format is not marked down just for being tall.
  const cap = t.capHeight / ((frameOf(spec).W * 9) / 16);
  add("legible", cap >= 0.09 ? "ok" : cap >= 0.06 ? "warn" : "fail", cap >= 0.09 ? "" : "The text is small on a phone. Try fewer words or two lines.");

  // Text against the colour behind it. A thick outline in a contrasting colour counts: it is what makes text readable on a photo.
  const behind = spec.background.kind === "designed" ? spec.palette.bg1 : spec.palette.bg1;
  const direct = contrastRatio(spec.palette.text, behind);
  const outlined = spec.text.strokeWidth >= 6 ? contrastRatio(spec.palette.text, spec.palette.stroke) : 0;
  const c = Math.max(direct, outlined);
  add("contrast", c >= 4.5 ? "ok" : c >= 3 ? "warn" : "fail", c >= 4.5 ? "" : "The text colour is close to the background. Pick a stronger contrast or add an outline.");

  const blocks: Box[] = [{ x: t.box.x, y: Math.min(...t.lines.map((l) => l.y - t.size * 0.8)), w: t.box.w, h: t.lines.length * t.size }];
  if (spec.face && LAYOUTS[spec.layout].face) blocks.push(LAYOUTS[spec.layout].face as Box);
  // YouTube's duration badge only exists on 16:9 video thumbnails.
  const hit = (spec.aspect ?? "16:9") === "16:9" && (spec.badges.some((b) => overlaps({ x: b.x * THUMB_W - 80 * b.scale, y: b.y * THUMB_H - 80 * b.scale, w: 160 * b.scale, h: 160 * b.scale }, SAFE_ZONE)) || blocks.slice(0, 1).some((b) => overlaps(b, SAFE_ZONE) && (b.x + b.w) > SAFE_ZONE.x && (b.y + b.h) > SAFE_ZONE.y + 20));
  add("safe-zone", hit ? "warn" : "ok", hit ? "Something important is in the bottom-right corner, where YouTube shows the video length." : "");

  const title = firstWords(ctx.title ?? "", 3);
  const hook = firstWords(spec.hook.join(" "), 3);
  add("repeat", title && title === hook ? "warn" : "ok", title && title === hook ? "The words repeat the start of the video title. Add something the title doesn't say." : "");

  const elements = 1 + (spec.face ? 1 : 0) + (spec.images?.length ?? 0) + spec.badges.length;
  add("clutter", elements <= 3 ? "ok" : "warn", elements <= 3 ? "" : "Too many things at once. Keep the text, one picture and one badge.");

  const total = Math.max(0, 100 - checks.reduce((s, x) => s + PENALTY[x.level], 0));
  return { total, checks: checks.filter((x) => x.level !== "ok") };
}
