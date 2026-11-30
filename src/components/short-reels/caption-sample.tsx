// Short Video Reels: a small picture of a caption style, drawn with CSS from the same data the renderer uses (CAPTION_STYLES), so what you choose here is what the finished reel gets.
import type { CSSProperties } from "react";
import { type CaptionStyle } from "@/lib/short-reels/shared";

/** "Bring your story to life" with the first word in the highlight colour (or on a coloured block, for a stamp style). `scale` is the font size in px. */
export function CaptionSample({ style, text = "Bring your story to life", scale = 11 }: { style: CaptionStyle; text?: string; scale?: number }) {
  if (style.id === "none") return null;
  const [first, ...rest] = text.split(" ");
  const edge = Math.max(0.6, style.outlineW / 5);
  const base: CSSProperties = {
    color: style.text, fontWeight: 800, fontSize: scale, lineHeight: 1.15, textAlign: "center", textTransform: "uppercase", letterSpacing: "0.01em",
    WebkitTextStroke: `${edge}px ${style.outline}`, paintOrder: "stroke fill", textShadow: style.shadow ? `0 ${Math.max(1, scale / 8)}px ${Math.max(2, scale / 4)}px ${style.shadow}` : undefined,
  };
  const word: CSSProperties = style.stamp
    ? { color: style.highlight ?? style.text, background: style.stamp, WebkitTextStroke: `${edge}px ${style.stamp}`, padding: "0 2px", borderRadius: 2 }
    : { color: style.highlight ?? "#FFB4A6" };
  return <span style={base} aria-hidden><span style={word}>{first}</span> {rest.join(" ")}</span>;
}
