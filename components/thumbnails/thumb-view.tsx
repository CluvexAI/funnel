"use client";

import { logoFontFaceCss } from "@/lib/logos/fonts";
import { specToSvg } from "@/lib/thumbnails/render-svg";
import type { ThumbnailSpec } from "@/lib/thumbnails/types";

/** The bundled font files the thumbnails use (the same families as the Logo Maker), once per screen. */
export function TgStyle() {
  return <style>{`${logoFontFaceCss()}.tg-card{background:var(--bg-panel);border:1px solid var(--border);border-radius:14px}.tg-pick{outline:3px solid var(--accent);outline-offset:1px}.tg-chip{font-size:.7rem;font-weight:700;padding:2px 8px;border-radius:999px;border:1px solid var(--border);background:var(--bg-elevated);color:var(--text-secondary)}.tg-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(320px,100%),1fr));gap:1rem}.tg-lbl{display:block;font-size:.76rem;font-weight:600;margin:0 0 4px}.tg-fit{height:100%;display:flex;justify-content:center}.tg-fit svg{width:auto!important;height:100%!important;max-width:100%}
/* A scrollbar that is always there and easy to grab (the browser's own overlay scrollbars hide until you scroll). */
.tg-scroll{overflow-y:scroll;scrollbar-width:auto;scrollbar-color:var(--accent) var(--bg-elevated)}
.tg-scroll::-webkit-scrollbar{width:16px;height:16px}
.tg-scroll::-webkit-scrollbar-track{background:var(--bg-elevated);border-left:1px solid var(--border)}
.tg-scroll::-webkit-scrollbar-thumb{background:var(--accent);border-radius:10px;border:4px solid var(--bg-elevated);min-height:48px}
.tg-scroll::-webkit-scrollbar-thumb:hover{filter:brightness(1.15)}
/* The editor: the canvas on the left and the controls on the right, each with its own scrollbar; on a narrow screen one column that scrolls as a whole. */
.tg-ed{position:fixed;inset:0;display:grid;grid-template-columns:minmax(0,1fr) 420px;height:100dvh;overflow:hidden}
.tg-ed>section,.tg-ed>aside{min-height:0;max-height:100dvh}
@media(max-width:900px){.tg-ed{display:block;overflow-y:scroll}.tg-ed>section,.tg-ed>aside{max-height:none;overflow:visible!important;border-left:0!important}}`}</style>;
}

/** One thumbnail drawn from its spec. The markup comes from specToSvg (escaped text, validated numbers and colours), never from user HTML. */
export function ThumbView({ spec, label, idPrefix, style, fit }: { spec: ThumbnailSpec; label?: string; idPrefix: string; style?: React.CSSProperties; /** Fill the height of the box (and centre) instead of the width: for tall pictures in a small box. */ fit?: boolean }) {
  return <div role="img" aria-label={label ?? spec.hook.join(" ")} className={fit ? "tg-fit" : undefined} style={{ lineHeight: 0, ...style }} dangerouslySetInnerHTML={{ __html: specToSvg(spec, { responsive: true, idPrefix, title: label }) }} />;
}
