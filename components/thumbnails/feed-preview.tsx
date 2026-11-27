"use client";

import type { ThumbnailVariant } from "@/lib/thumbnails/types";
import { ThumbView } from "./thumb-view";

export type FeedMode = "desktop" | "mobile";

/** Thumbnails are judged at small size. This shows every variant the way YouTube does: a desktop home grid (360 wide) or a phone search list (168 wide),
 *  each with the video title, a channel name and the duration badge that covers the bottom-right corner. */
export function FeedPreview({ variants: all, title, mode }: { variants: ThumbnailVariant[]; title: string; mode: FeedMode }) {
  const w = mode === "desktop" ? 360 : 168;
  // YouTube thumbnails are always 16:9, so only those are shown in a YouTube feed.
  const variants = all.filter((v) => (v.spec.aspect ?? "16:9") === "16:9");
  const hidden = all.length - variants.length;
  return (
    <>
    {hidden > 0 ? <p style={{ margin: "0 0 0.6rem", fontSize: "0.8rem", color: "var(--text-secondary)" }}>{hidden} thumbnail{hidden === 1 ? " is" : "s are"} not 16:9, so {hidden === 1 ? "it is" : "they are"} left out of the YouTube preview. Use the Grid view to see them.</p> : null}
    <div style={{ display: mode === "desktop" ? "flex" : "grid", flexWrap: "wrap", gap: mode === "desktop" ? "1.2rem" : "0.9rem", background: "var(--bg-elevated)", border: "1px solid var(--border)", borderRadius: 14, padding: "1rem", maxWidth: mode === "mobile" ? 420 : undefined }}>
      {variants.map((v) => (
        <div key={v.id} style={mode === "desktop" ? { width: w } : { display: "flex", gap: 10, alignItems: "flex-start" }}>
          <div style={{ position: "relative", width: w, flex: "none", borderRadius: mode === "desktop" ? 12 : 8, overflow: "hidden" }}>
            <ThumbView spec={v.spec} idPrefix={`f-${mode}-${v.id}`} />
            <span aria-hidden style={{ position: "absolute", right: 4, bottom: 4, background: "rgba(0,0,0,.8)", color: "#fff", fontSize: mode === "desktop" ? 12 : 10, fontWeight: 700, padding: "1px 4px", borderRadius: 4 }}>12:34</span>
          </div>
          <div style={{ marginTop: mode === "desktop" ? 8 : 0, minWidth: 0 }}>
            <div style={{ fontWeight: 600, fontSize: mode === "desktop" ? "0.92rem" : "0.8rem", lineHeight: 1.3, display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>{title}</div>
            <div style={{ fontSize: "0.74rem", color: "var(--text-muted)", marginTop: 2 }}>Your channel · 12K views · 2 days ago</div>
          </div>
        </div>
      ))}
    </div>
    </>
  );
}
