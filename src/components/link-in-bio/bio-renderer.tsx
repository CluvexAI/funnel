// ONE renderer for the public page (/bio/<slug>), the editor's live preview and the template thumbnails. Because all three come from the same
// code and the same template data, a thumbnail can never differ from the real page. No hooks, no browser APIs: it runs in a server component.
//
// Safety: text is rendered by React (escaped), never as HTML. The only values that reach a style are colours and sizes computed in
// lib/link-in-bio/templates.ts from validated hex colours, plus a clamped logo size. A video iframe address is built from a validated id.

import type { CSSProperties } from "react";
import { BIO_BRAND, COLUMN_WIDTH, FULL_WIDTH, nominalWidth, videoEmbedUrl, type BioBlock, type LeafBlock, type RowBlock, type SectionBlock, type SectionWidth } from "@/lib/link-in-bio/shared";
import { FONT_STACK, clampLogoSize, resolveStyle, templateByKey, type ResolvedStyle } from "@/lib/link-in-bio/templates";

export type RenderMode = "live" | "preview" | "thumb";

export interface RenderPage {
  slug: string;
  name: string;
  bio: string;
  avatarUrl: string;
  template: string;
  accent: string;
  logoSize: number;
  showLogo: boolean;
  showName: boolean;
  blocks: BioBlock[];
}

/** A template shown on its own (the panel thumbnails): a sample page with no blocks. */
export const SAMPLE_PAGE: RenderPage = { slug: "", name: "", bio: "", avatarUrl: "", template: "kraft", accent: "", logoSize: 112, showLogo: true, showName: true, blocks: [] };

/** A column narrower than about 170 px gets a smaller button and heading. How narrow depends on the width of the row's section. */
const isCompact = (cols: number, avail: number): boolean => cols > 1 && avail / cols < 170;

function buttonStyle(s: ResolvedStyle, compact = false): CSSProperties {
  const b = s.button;
  return {
    display: "block", width: "100%", boxSizing: "border-box", textAlign: "center", padding: compact ? "0.65rem 0.35rem" : "0.9rem 1rem", borderRadius: b.radius, background: b.background, color: b.color, border: b.border,
    textDecoration: "none", fontWeight: 600, fontSize: compact ? "0.8rem" : "0.95rem", lineHeight: 1.3, overflowWrap: "anywhere",
    ...(b.blur ? { backdropFilter: "blur(10px)", WebkitBackdropFilter: "blur(10px)" } : {}),
  };
}

function Avatar({ page, s, size }: { page: RenderPage; s: ResolvedStyle; size: number }) {
  const radius = s.tpl.avatar === "squircle" ? "28%" : "50%";
  const base: CSSProperties = { width: size, height: size, borderRadius: radius, flex: "none", boxSizing: "border-box", border: `${Math.max(2, Math.round(size / 36))}px solid ${s.accent}` };
  if (page.avatarUrl) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={page.avatarUrl} alt="" width={size} height={size} style={{ ...base, objectFit: "cover" }} />;
  }
  return (
    <div aria-hidden="true" style={{ ...base, background: s.accent, color: s.onAccent, display: "grid", placeItems: "center", fontSize: size * 0.4, fontWeight: 700 }}>
      {(page.name.trim().slice(0, 1) || "•").toUpperCase()}
    </div>
  );
}

/** One content block. `cols` is how many columns its row has (1 outside a row). */
function LeafView({ block, page, s, mode, cols = 1, compact = false }: { block: LeafBlock; page: RenderPage; s: ResolvedStyle; mode: RenderMode; cols?: number; compact?: boolean }) {
  const live = mode === "live";
  const go = `/api/bio/${encodeURIComponent(page.slug)}/go/${encodeURIComponent(block.id)}`;
  const p = s.tpl.palette;

  if (block.type === "link") {
    const st = buttonStyle(s, compact);
    return live
      ? <a href={go} rel="noopener noreferrer nofollow" style={st}>{block.title}</a>
      : <div style={st}>{block.title || "Untitled link"}</div>;
  }
  if (block.type === "banner") {
    // eslint-disable-next-line @next/next/no-img-element
    const img = <img src={block.imageUrl} alt={block.alt} loading="lazy" style={{ display: "block", width: "100%", height: "auto", borderRadius: s.button.radius, border: `1px solid ${p.border}` }} />;
    return live && block.url ? <a href={go} rel="noopener noreferrer nofollow" style={{ display: "block" }}>{img}</a> : img;
  }
  if (block.type === "video") {
    const src = videoEmbedUrl(block.provider, block.videoId);
    const frame: CSSProperties = { position: "relative", width: "100%", aspectRatio: "16 / 9", borderRadius: s.button.radius, overflow: "hidden", background: "#000", border: `1px solid ${p.border}` };
    if (!src) return null;
    return live ? (
      <div style={frame}>
        <iframe
          src={src} title={block.title || "Video"} loading="lazy" referrerPolicy="strict-origin-when-cross-origin" allowFullScreen
          allow="accelerometer; encrypted-media; picture-in-picture; fullscreen"
          sandbox="allow-scripts allow-same-origin allow-presentation allow-popups"
          style={{ position: "absolute", inset: 0, width: "100%", height: "100%", border: 0 }}
        />
      </div>
    ) : (
      <div style={{ ...frame, display: "grid", placeItems: "center", color: "#fff" }}>
        <div style={{ textAlign: "center", fontSize: "0.78rem" }}><div style={{ fontSize: "1.6rem" }} aria-hidden="true">▶</div>{block.title || (block.provider === "vimeo" ? "Vimeo video" : "YouTube video")}</div>
      </div>
    );
  }
  if (block.type === "video_file") {
    if (!block.videoUrl) return null;
    return (
      <div style={{ width: "100%", borderRadius: s.button.radius, overflow: "hidden", background: "#000", border: `1px solid ${p.border}`, lineHeight: 0 }}>
        {/* The owner's own upload, played by the browser's player. Nothing loads until play (preload=metadata). */}
        <video src={block.videoUrl} poster={block.posterUrl || undefined} controls playsInline preload="metadata" aria-label={block.title || "Video"} style={{ display: "block", width: "100%", maxHeight: 520, background: "#000" }} />
      </div>
    );
  }
  if (block.type === "heading") return <h2 style={{ margin: cols > 1 ? 0 : "0.5rem 0 0", fontSize: compact ? "0.9rem" : "1.05rem", fontWeight: 800, textAlign: "center", overflowWrap: "anywhere" }}>{block.text}</h2>;
  return <p style={{ margin: 0, textAlign: "center", color: p.muted, fontSize: compact ? "0.78rem" : "0.9rem", lineHeight: 1.55, whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{block.text}</p>;
}

/** What a visitor sees of a block list: switched-off blocks are left out. */
const shown = <T extends BioBlock>(list: T[]): T[] => list.filter((b) => b.enabled);

function RowView({ block, page, s, mode, avail }: { block: RowBlock; page: RenderPage; s: ResolvedStyle; mode: RenderMode; avail: number }) {
  const compact = isCompact(block.columns, avail);
  const cells = block.cells.map(shown);
  if (cells.every((c) => c.length === 0)) return null; // an empty row takes no space
  return (
    <div style={{ display: "grid", gridTemplateColumns: `repeat(${block.columns}, minmax(0, 1fr))`, gap: compact ? "0.4rem" : "0.6rem", alignItems: "start", width: "100%" }}>
      {cells.map((cell, i) => (
        <div key={i} style={{ display: "flex", flexDirection: "column", gap: "0.5rem", minWidth: 0 }}>
          {cell.map((b) => <LeafView key={b.id} block={b} page={page} s={s} mode={mode} cols={block.columns} compact={compact} />)}
        </div>
      ))}
    </div>
  );
}

/** The box a block sits in on the page: the narrow column, or (for a section) its own width. "Full" runs edge to edge, past the page's side padding. */
function slotStyle(b: BioBlock): CSSProperties {
  const w: SectionWidth = b.type === "section" ? b.width ?? "column" : "column";
  // The page has 1rem of padding each side; centred, so it reaches both edges, and never goes wider than 1920 px.
  if (w === "full") return { width: "calc(100% + 2rem)", maxWidth: FULL_WIDTH };
  return { width: "100%", maxWidth: w === "column" ? COLUMN_WIDTH : w };
}

function SectionView({ block, page, s, mode }: { block: SectionBlock; page: RenderPage; s: ResolvedStyle; mode: RenderMode }) {
  const kids = shown(block.children);
  if (kids.length === 0 && !block.title) return null;
  const p = s.tpl.palette;
  const w = block.width ?? "column";
  const full = w === "full";
  const avail = nominalWidth(w) - 32; // what a row inside has to work with, minus the section's padding
  const wide = nominalWidth(w) > COLUMN_WIDTH;
  return (
    <section
      data-section-width={String(w)}
      style={{
        width: "100%", boxSizing: "border-box", display: "flex", flexDirection: "column", gap: "0.7rem", padding: full ? "0.9rem 1rem" : "0.9rem", color: p.text,
        background: `${p.card}40`, border: `1px solid ${p.border}`, borderRadius: full ? 0 : s.button.radius, ...(full ? { borderLeft: "none", borderRight: "none" } : {}),
      }}
    >
      {block.title ? <h2 style={{ margin: 0, fontSize: "1rem", fontWeight: 800, textAlign: "center", overflowWrap: "anywhere" }}>{block.title}</h2> : null}
      {kids.map((b) => {
        if (b.type === "row") return <RowView key={b.id} block={b} page={page} s={s} mode={mode} avail={avail} />;
        // In a wide section a lone link, heading or paragraph stays a comfortable reading width instead of stretching across the screen.
        const narrow = wide && (b.type === "link" || b.type === "heading" || b.type === "text");
        return narrow
          ? <div key={b.id} style={{ width: "100%", maxWidth: COLUMN_WIDTH, margin: "0 auto" }}><LeafView block={b} page={page} s={s} mode={mode} /></div>
          : <LeafView key={b.id} block={b} page={page} s={s} mode={mode} />;
      })}
    </section>
  );
}

function BlockView({ block, page, s, mode }: { block: BioBlock; page: RenderPage; s: ResolvedStyle; mode: RenderMode }) {
  if (block.type === "section") return <SectionView block={block} page={page} s={s} mode={mode} />;
  if (block.type === "row") return <RowView block={block} page={page} s={s} mode={mode} avail={COLUMN_WIDTH} />;
  return <LeafView block={block} page={page} s={s} mode={mode} />;
}

/** The miniature shown in the templates panel: an avatar and two buttons in this template's own look. */
function Thumb({ s }: { s: ResolvedStyle }) {
  const bar = (w: string): CSSProperties => ({ width: w, height: 9, borderRadius: Math.min(s.button.radius, 6), background: s.button.background, border: s.button.border, boxSizing: "border-box", ...(s.button.blur ? { backdropFilter: "blur(2px)" } : {}) });
  const av = s.tpl.avatar === "squircle" ? "28%" : "50%";
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 6, paddingTop: 4 }}>
      <div aria-hidden="true" style={{ width: 24, height: 24, borderRadius: av, background: s.accent }} />
      <div aria-hidden="true" style={{ width: "34%", height: 4, borderRadius: 3, background: s.tpl.palette.text, opacity: 0.85 }} />
      <div aria-hidden="true" style={bar("78%")} />
      <div aria-hidden="true" style={bar("66%")} />
    </div>
  );
}

export function BioRenderer({ page, mode = "live", showFooter = true }: { page: RenderPage; mode?: RenderMode; showFooter?: boolean }) {
  const tpl = templateByKey(page.template);
  const s = resolveStyle(tpl, page.accent);
  const p = tpl.palette;
  const blocks = page.blocks.filter((b) => b.enabled);
  const size = clampLogoSize(page.logoSize);

  const root: CSSProperties = {
    position: "relative", overflow: "hidden", background: tpl.bg, color: p.text, fontFamily: FONT_STACK[tpl.font], boxSizing: "border-box",
    ...(mode === "thumb" ? { aspectRatio: "5 / 6", padding: "0.7rem 0.6rem", borderRadius: "inherit" } : mode === "live" ? { minHeight: "100vh", padding: "2.5rem 1rem 3rem" } : { minHeight: "100%", padding: "1.6rem 1rem 3rem" }),
  };

  return (
    <div data-bio-template={tpl.key} style={root}>
      {s.overlay ? <div aria-hidden="true" style={{ position: "absolute", inset: 0, backgroundImage: s.overlay.image, backgroundSize: s.overlay.size, pointerEvents: "none" }} /> : null}
      {mode === "thumb" ? <div style={{ position: "relative" }}><Thumb s={s} /></div> : (
        <div style={{ position: "relative", width: "100%", margin: "0 auto", display: "flex", flexDirection: "column", alignItems: "center", gap: "0.9rem" }}>
          {page.showLogo ? <Avatar page={page} s={s} size={size} /> : null}
          {page.showName && page.name ? (mode === "live"
            ? <h1 style={{ margin: 0, maxWidth: COLUMN_WIDTH, fontSize: "1.6rem", fontWeight: 800, textAlign: "center", overflowWrap: "anywhere" }}>{page.name}</h1>
            : <div style={{ maxWidth: COLUMN_WIDTH, fontSize: "1.6rem", fontWeight: 800, textAlign: "center", overflowWrap: "anywhere" }}>{page.name}</div>) : null}
          {page.bio ? <p style={{ margin: 0, textAlign: "center", color: p.muted, fontSize: "0.95rem", lineHeight: 1.5, maxWidth: 380, overflowWrap: "anywhere" }}>{page.bio}</p> : null}
          <div style={{ width: "100%", display: "flex", flexDirection: "column", alignItems: "center", gap: "0.7rem", marginTop: "0.5rem" }}>
            {blocks.length === 0 ? (
              <div style={{ width: "100%", maxWidth: COLUMN_WIDTH, boxSizing: "border-box", textAlign: "center", padding: "1.2rem 1rem", borderRadius: s.button.radius, border: `1.5px dashed ${p.border}`, color: p.muted, fontSize: "0.9rem", fontWeight: 600 }}>No links yet</div>
            ) : blocks.map((b) => <div key={b.id} style={slotStyle(b)}><BlockView block={b} page={page} s={s} mode={mode} /></div>)}
          </div>
          {showFooter ? (
            <div style={{ marginTop: "1.2rem", padding: "0.4rem 0.9rem", borderRadius: 999, fontSize: "0.72rem", fontWeight: 600, color: p.muted, border: `1px solid ${p.border}`, background: `${p.card}55` }}>
              <span aria-hidden="true">✦ </span>Made with {BIO_BRAND}
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}
