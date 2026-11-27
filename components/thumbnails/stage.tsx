"use client";

import { useRef } from "react";
import { badgeBox, imageBox, movePoint, panBackground, resizeEdge, resizeWidth, type Box, type Edge } from "@/lib/thumbnails/layers";
import { dimsOf, type ThumbnailSpec } from "@/lib/thumbnails/types";
import { ThumbView } from "./thumb-view";

export type Selection = { kind: "image" | "badge"; index: number } | null;

/** `sx` is -1 for a left-hand corner: dragging a left corner to the left makes the picture wider, so its drag is flipped. `edge` is the side being dragged in "edge" mode. */
interface Drag { mode: "move" | "resize" | "edge" | "pan"; kind?: "image" | "badge"; index: number; px: number; py: number; spec: ThumbnailSpec; sx?: 1 | -1; edge?: Edge }
const EDGES: { edge: Edge; pos: React.CSSProperties; cursor: string }[] = [
  { edge: "left", pos: { left: -8, top: "50%", marginTop: -16, width: 12, height: 32 }, cursor: "ew-resize" },
  { edge: "right", pos: { right: -8, top: "50%", marginTop: -16, width: 12, height: 32 }, cursor: "ew-resize" },
  { edge: "top", pos: { top: -8, left: "50%", marginLeft: -16, width: 32, height: 12 }, cursor: "ns-resize" },
  { edge: "bottom", pos: { bottom: -8, left: "50%", marginLeft: -16, width: 32, height: 12 }, cursor: "ns-resize" },
];
const CORNERS: { sx: 1 | -1; pos: React.CSSProperties; cursor: string }[] = [
  { sx: -1, pos: { left: -9, top: -9 }, cursor: "nwse-resize" }, { sx: 1, pos: { right: -9, top: -9 }, cursor: "nesw-resize" },
  { sx: -1, pos: { left: -9, bottom: -9 }, cursor: "nesw-resize" }, { sx: 1, pos: { right: -9, bottom: -9 }, cursor: "nwse-resize" },
];

const pct = (v: number) => `${Math.round(v * 10000) / 100}%`;

/** The editing canvas: the live thumbnail with a handle over every picture and badge. Drag a handle to move it, drag the corner to resize a picture,
 *  or drag an empty spot to move a zoomed-in background photo. Arrow keys nudge the selected item; Delete removes it. All maths is in lib/thumbnails/layers.ts. */
export function Stage({ spec, selected, onSelect, onChange, onRemove }: { spec: ThumbnailSpec; selected: Selection; onSelect: (s: Selection) => void; onChange: (s: ThumbnailSpec) => void; onRemove: (s: NonNullable<Selection>) => void }) {
  const ref = useRef<HTMLDivElement | null>(null);
  const drag = useRef<Drag | null>(null);
  const images = spec.images ?? [];
  const dims = dimsOf(spec);

  const start = (e: React.PointerEvent, d: Omit<Drag, "px" | "py" | "spec">) => {
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    drag.current = { ...d, px: e.clientX, py: e.clientY, spec };
    if (d.mode !== "pan" && d.kind) onSelect({ kind: d.kind, index: d.index });
  };

  const move = (e: React.PointerEvent) => {
    const d = drag.current, rect = ref.current?.getBoundingClientRect();
    if (!d || !rect || !rect.width) return;
    const dx = (e.clientX - d.px) / rect.width, dy = (e.clientY - d.py) / rect.height;
    const base = d.spec;
    if (d.mode === "pan") return onChange({ ...base, background: panBackground(base.background, dx, dy) });
    if (d.kind === "image") {
      const l = (base.images ?? [])[d.index];
      if (!l) return;
      const next = d.mode === "edge" && d.edge ? resizeEdge(l, d.edge, dx, dy, dims) : d.mode === "resize" ? { w: resizeWidth(l.w, dx * (d.sx ?? 1)) } : movePoint(l, dx, dy);
      return onChange({ ...base, images: (base.images ?? []).map((x, k) => (k === d.index ? { ...x, ...next } : x)) });
    }
    const b = base.badges[d.index];
    if (b) onChange({ ...base, badges: base.badges.map((x, k) => (k === d.index ? { ...x, ...movePoint(b, dx, dy) } : x)) });
  };
  const end = () => { drag.current = null; };

  const key = (e: React.KeyboardEvent, kind: "image" | "badge", index: number) => {
    if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); return onRemove({ kind, index }); }
    const step = e.shiftKey ? 0.05 : 0.01;
    const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
    if (!d) return;
    e.preventDefault();
    if (kind === "image") onChange({ ...spec, images: images.map((x, k) => (k === index ? { ...x, ...movePoint(x, d[0], d[1]) } : x)) });
    else onChange({ ...spec, badges: spec.badges.map((x, k) => (k === index ? { ...x, ...movePoint(x, d[0], d[1]) } : x)) });
  };

  const handle = (b: Box, kind: "image" | "badge", index: number, rotate: number, label: string) => {
    const on = selected?.kind === kind && selected.index === index;
    return (
      <div key={`${kind}${index}`} role="button" tabIndex={0} aria-label={`${label}. Drag to move, arrow keys to nudge, Delete to remove.`} aria-pressed={on}
        onPointerDown={(e) => start(e, { mode: "move", kind, index })} onKeyDown={(e) => key(e, kind, index)} onFocus={() => onSelect({ kind, index })}
        style={{ position: "absolute", left: pct(b.cx - b.w / 2), top: pct(b.cy - b.h / 2), width: pct(b.w), height: pct(b.h), transform: `rotate(${rotate}deg)`, cursor: "move", touchAction: "none", outline: on ? "2px solid var(--accent)" : "1px dashed rgba(255,255,255,.55)", outlineOffset: 1, borderRadius: 4 }}>
        {on && kind === "image" ? EDGES.map((c) => <span key={c.edge} role="presentation" aria-hidden title={c.edge === "left" || c.edge === "right" ? "Drag to make wider or narrower" : "Drag to make taller or shorter"} onPointerDown={(e) => start(e, { mode: "edge", kind, index, edge: c.edge })} style={{ position: "absolute", ...c.pos, background: "#fff", border: "2px solid var(--accent)", borderRadius: 4, cursor: c.cursor, touchAction: "none", boxShadow: "0 1px 4px rgba(0,0,0,.5)" }} />) : null}
        {on && kind === "image" ? CORNERS.map((c, n) => <span key={n} role="presentation" aria-hidden title="Drag to resize" onPointerDown={(e) => start(e, { mode: "resize", kind, index, sx: c.sx })} style={{ position: "absolute", ...c.pos, width: 18, height: 18, background: "var(--accent)", border: "2px solid #fff", borderRadius: 4, cursor: c.cursor, touchAction: "none", boxShadow: "0 1px 4px rgba(0,0,0,.5)" }} />) : null}
      </div>
    );
  };

  const canPan = spec.background.kind === "image" && spec.background.zoom > 1;
  return (
    <div ref={ref} onPointerDown={(e) => { if (canPan) start(e, { mode: "pan", index: -1 }); onSelect(null); }} onPointerMove={move} onPointerUp={end} onPointerCancel={end}
      style={{ position: "relative", width: "100%", maxWidth: `calc((100dvh - 200px) * ${dims.w / dims.h})`, margin: "0 auto", borderRadius: 10, overflow: "hidden", touchAction: canPan ? "none" : "auto", cursor: canPan ? "grab" : "default", userSelect: "none" }}>
      <ThumbView spec={spec} idPrefix="stage" style={{ pointerEvents: "none" }} />
      {images.map((l, i) => handle(imageBox(l, dims), "image", i, l.rotate, `Picture ${i + 1}`))}
      {spec.badges.map((b, i) => handle(badgeBox(b, dims), "badge", i, b.kind === "arrow" ? 25 : 0, `Badge ${i + 1}`))}
    </div>
  );
}
