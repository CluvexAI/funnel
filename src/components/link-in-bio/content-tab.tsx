"use client";

// The Content tab. LAYOUT: add a boxed Section or a Row of 1 to 6 columns. CONTENT: add a link, video, uploaded video, banner, heading or text.
// A section holds content and rows; a row's columns hold content. Blocks reorder by dragging at the top level, and with the arrows anywhere
// (for keyboards); a block in a column can also move to the next column. A block that is not complete yet (a link with no address) stays in
// the editor and is simply not saved until it is.

import { useState } from "react";
import { toast } from "@/components/pipeline/ui";
import { uploadFile } from "@/components/courses/upload";
import {
  LEAF_TYPES, MAX_BLOCKS, MAX_COLUMNS, MAX_SECTION_WIDTH, MAX_TEXT, MIN_SECTION_WIDTH, SECTION_WIDTH_PRESETS, cleanSectionWidth, clampColumns, parseVideoUrl, safeImageUrl, safeLinkUrl, safeVideoFileUrl,
  type BioBlock, type BlockType, type LeafBlock, type LeafType, type RowBlock, type SectionBlock, type SectionWidth,
} from "@/lib/link-in-bio/shared";

/** A content block in the editor: the saved fields, a stable key for React, and (video, link) the typed address. */
export type DraftLeaf = LeafBlock & { ck?: string; url?: string };
export type DraftRow = Omit<RowBlock, "cells"> & { ck?: string; cells: DraftLeaf[][] };
export type DraftSection = Omit<SectionBlock, "children"> & { ck?: string; children: (DraftLeaf | DraftRow)[] };
export type DraftBlock = DraftLeaf | DraftRow | DraftSection;

let seq = 0;
export const newClientId = (): string => `tmp_${Date.now().toString(36)}${++seq}`;

export function blankLeaf(type: LeafType): DraftLeaf {
  const id = newClientId();
  switch (type) {
    case "link": return { type, id, ck: id, title: "", url: "", enabled: true, clicks: 0 };
    case "banner": return { type, id, ck: id, imageUrl: "", alt: "", url: "", enabled: true, clicks: 0 };
    case "video": return { type, id, ck: id, provider: "youtube", videoId: "", title: "", enabled: true, url: "" };
    case "video_file": return { type, id, ck: id, videoUrl: "", posterUrl: "", title: "", enabled: true };
    case "heading": return { type, id, ck: id, text: "", enabled: true };
    default: return { type: "text", id, ck: id, text: "", enabled: true };
  }
}
export function blankRow(columns: number): DraftRow {
  const id = newClientId();
  const n = clampColumns(columns);
  return { type: "row", id, ck: id, columns: n, cells: Array.from({ length: n }, () => []), enabled: true };
}
export function blankSection(): DraftSection {
  const id = newClientId();
  return { type: "section", id, ck: id, title: "", width: "column", children: [], enabled: true };
}
export function blankBlock(type: BlockType): DraftBlock {
  return type === "row" ? blankRow(2) : type === "section" ? blankSection() : blankLeaf(type);
}

/** Saved blocks become editor blocks (every block, at every level, gets a stable React key). */
export function toDraftBlock(b: BioBlock): DraftBlock {
  if (b.type === "section") return { ...b, ck: b.id, children: b.children.map((c) => toDraftBlock(c) as DraftLeaf | DraftRow) };
  if (b.type === "row") return { ...b, ck: b.id, cells: b.cells.map((cell) => cell.map((c) => toDraftBlock(c) as DraftLeaf)) };
  return { ...b, ck: b.id };
}
/** Editor blocks back to what the server stores: no keys, and no typed-address helper. */
export function stripBlock(b: DraftBlock): BioBlock {
  if (b.type === "section") { const { ck: _ck, ...rest } = b; void _ck; return { ...rest, children: b.children.map((c) => stripBlock(c) as LeafBlock | RowBlock) }; }
  if (b.type === "row") { const { ck: _ck, ...rest } = b; void _ck; return { ...rest, cells: b.cells.map((cell) => cell.map((c) => stripBlock(c) as LeafBlock)) }; }
  const { ck: _ck, ...rest } = b; void _ck;
  return rest as BioBlock;
}

/** Would the server accept this content block as it stands? (The same validators it uses.) Rows and sections are always fine. */
export function isComplete(b: DraftBlock): boolean {
  switch (b.type) {
    case "link": return !!b.title.trim() && !!safeLinkUrl(b.url);
    case "banner": return !!safeImageUrl(b.imageUrl) && (!b.url.trim() || !!safeLinkUrl(b.url));
    case "video": return !!(b.videoId && parseVideoUrl(videoAddress(b)));
    case "video_file": return !!safeVideoFileUrl(b.videoUrl);
    case "heading": return !!b.text.trim();
    case "text": return !!b.text.trim();
    default: return true;
  }
}
const videoAddress = (b: Extract<DraftLeaf, { type: "video" }>): string => b.url || (b.videoId ? (b.provider === "vimeo" ? `https://vimeo.com/${b.videoId}` : `https://youtu.be/${b.videoId}`) : "");

/** What one editor block would be saved as: unfinished content is replaced by its last saved version (or left out), containers keep the rest. */
export function pruneForSave(b: DraftBlock, saved: Map<string, BioBlock>): BioBlock | null {
  if (b.type === "section") return { ...stripShallow(b), children: b.children.map((c) => pruneForSave(c, saved)).filter((c): c is LeafBlock | RowBlock => !!c) } as SectionBlock;
  if (b.type === "row") return { ...stripShallow(b), cells: b.cells.map((cell) => cell.map((c) => pruneForSave(c, saved)).filter((c): c is LeafBlock => !!c)) } as RowBlock;
  if (isComplete(b)) return stripBlock(b);
  return (saved.get(b.id) as LeafBlock | undefined) ?? null; // an unfinished edit keeps its last saved version
}
const stripShallow = (b: DraftRow | DraftSection) => { const { ck: _ck, ...rest } = b; void _ck; return rest; };

/** Every block id in page order, containers first: used to match a saved page back to what was sent. */
export function idsOf(blocks: BioBlock[]): string[] {
  const out: string[] = [];
  const walk = (b: BioBlock) => {
    out.push(b.id);
    if (b.type === "section") b.children.forEach(walk);
    else if (b.type === "row") b.cells.forEach((c) => c.forEach(walk));
  };
  blocks.forEach(walk);
  return out;
}
/** Renames editor blocks (tmp ids) to the ids the server gave them. */
export function adoptIds(blocks: DraftBlock[], map: Map<string, string>): DraftBlock[] {
  const re = (id: string) => map.get(id) ?? id;
  const one = (b: DraftBlock): DraftBlock => {
    if (b.type === "section") return { ...b, id: re(b.id), children: b.children.map((c) => one(c) as DraftLeaf | DraftRow) };
    if (b.type === "row") return { ...b, id: re(b.id), cells: b.cells.map((cell) => cell.map((c) => one(c) as DraftLeaf)) };
    return { ...b, id: re(b.id) } as DraftBlock;
  };
  return blocks.map(one);
}
/** The blocks to draw in the preview: what the page would show once saved (no banner without a picture yet). */
export function previewBlocks(blocks: DraftBlock[]): BioBlock[] {
  const one = (b: DraftBlock): BioBlock | null => {
    if (b.type === "section") return { ...stripShallow(b), children: b.children.map(one).filter((c): c is LeafBlock | RowBlock => !!c) } as SectionBlock;
    if (b.type === "row") return { ...stripShallow(b), cells: b.cells.map((cell) => cell.map(one).filter((c): c is LeafBlock => !!c)) } as RowBlock;
    if (b.type === "banner" && !safeImageUrl(b.imageUrl)) return null;
    return stripBlock(b);
  };
  return blocks.map(one).filter((b): b is BioBlock => !!b);
}
export const countDraft = (blocks: DraftBlock[]): number => blocks.reduce((n, b) => n + 1 + (b.type === "section" ? countDraft(b.children) : b.type === "row" ? b.cells.reduce((m, c) => m + countDraft(c), 0) : 0), 0);

const ADD_LEAF: { type: LeafType; icon: string; label: string }[] = [
  { type: "link", icon: "🔗", label: "Link" }, { type: "video", icon: "🎬", label: "Video" }, { type: "video_file", icon: "⬆", label: "Upload Video" },
  { type: "banner", icon: "🖼", label: "Banner" }, { type: "heading", icon: "H", label: "Heading" }, { type: "text", icon: "T", label: "Text" },
];
const KIND_LABEL: Record<BlockType, string> = { link: "Link", video: "Video", video_file: "Uploaded video", banner: "Banner", heading: "Heading", text: "Text", row: "Row", section: "Section" };

const tile = { display: "flex", flexDirection: "column" as const, alignItems: "center", justifyContent: "center", gap: 4, padding: "0.7rem 0.4rem", borderRadius: 12, fontSize: "0.76rem", fontWeight: 600, cursor: "pointer", background: "var(--bg-elevated)", border: "1px solid var(--border)", color: "inherit" };
const heading = { fontSize: "0.66rem", fontWeight: 700, letterSpacing: "0.1em", color: "var(--text-muted)", margin: "0.2rem 0 0.4rem" } as const;

export function ContentTab({ blocks, onChange }: { blocks: DraftBlock[]; onChange: (next: DraftBlock[]) => void }) {
  const total = countDraft(blocks);
  const full = total >= MAX_BLOCKS;
  const add = (b: DraftBlock) => {
    if (full) return toast(`Up to ${MAX_BLOCKS} blocks per page (rows and sections count).`, "error");
    onChange([...blocks, b]);
  };

  return (
    <div>
      <div style={heading}>LAYOUT</div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(130px, 1fr))", gap: "0.5rem", marginBottom: "0.9rem" }}>
        <button type="button" style={tile} onClick={() => add(blankSection())}><span aria-hidden="true">▣</span>Section (boxed)</button>
        {Array.from({ length: MAX_COLUMNS }, (_, i) => i + 1).map((n) => (
          <button key={n} type="button" style={tile} onClick={() => add(blankRow(n))}><span aria-hidden="true">{"▥".repeat(Math.min(n, 3))}</span>Row · {n} column{n === 1 ? "" : "s"}</button>
        ))}
      </div>
      <div style={heading}>CONTENT</div>
      <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", marginBottom: "0.9rem" }}>
        {ADD_LEAF.map((a) => (
          <button key={a.type} type="button" className="btn-secondary" style={{ fontSize: "0.8rem", borderRadius: 12 }} onClick={() => add(blankLeaf(a.type))}>
            <span aria-hidden="true" style={{ marginRight: 6 }}>{a.icon}</span>Add {a.label}
          </button>
        ))}
      </div>

      {blocks.length === 0 ? (
        <div style={{ border: "1.5px dashed var(--border)", borderRadius: 16, padding: "2.4rem 1rem", textAlign: "center" }}>
          <div aria-hidden="true" style={{ width: 44, height: 44, borderRadius: 14, background: "var(--accent-glow)", display: "grid", placeItems: "center", margin: "0 auto 0.6rem", fontSize: "1.2rem" }}>🔗</div>
          <b style={{ fontSize: "0.92rem" }}>No blocks yet</b>
          <p style={{ margin: "0.3rem 0 0", fontSize: "0.78rem", color: "var(--text-muted)" }}>Add your first link, a row of columns, or a section above.</p>
        </div>
      ) : (
        <NodeList items={blocks} onChange={onChange} place="top" full={full} />
      )}
      <p style={{ fontSize: "0.7rem", color: "var(--text-muted)", margin: "0.7rem 0 0" }}>{total} of {MAX_BLOCKS} blocks used (rows and sections count).</p>
    </div>
  );
}

type Place = "top" | "section" | "cell";

/** Small "+ add" menu used inside sections and columns. */
function AddInside({ place, onAdd, full }: { place: Place; onAdd: (b: DraftBlock) => void; full: boolean }) {
  const pick = (value: string) => {
    if (!value) return;
    if (full) return toast(`Up to ${MAX_BLOCKS} blocks per page (rows and sections count).`, "error");
    onAdd(value.startsWith("row") ? blankRow(Number(value.slice(3))) : blankLeaf(value as LeafType));
  };
  return (
    <select className="input" aria-label="Add a block here" style={{ fontSize: "0.76rem", padding: "0.35rem 0.5rem" }} value="" onChange={(e) => pick(e.target.value)}>
      <option value="">＋ Add here…</option>
      {place === "section" ? <optgroup label="Row">{Array.from({ length: MAX_COLUMNS }, (_, i) => i + 1).map((n) => <option key={n} value={`row${n}`}>Row · {n} column{n === 1 ? "" : "s"}</option>)}</optgroup> : null}
      <optgroup label="Content">{LEAF_TYPES.map((t) => <option key={t} value={t}>{KIND_LABEL[t]}</option>)}</optgroup>
    </select>
  );
}

function NodeList({ items, onChange, place, full, onMoveSide }: {
  items: DraftBlock[]; onChange: (next: DraftBlock[]) => void; place: Place; full: boolean;
  /** In a row: move block i to the neighbouring column (-1 left, 1 right). */
  onMoveSide?: (i: number, dir: -1 | 1) => void;
}) {
  const [drag, setDrag] = useState<number | null>(null);
  const [over, setOver] = useState<number | null>(null);
  const dnd = place === "top"; // dragging is for the page's own list; elsewhere the arrows do it

  const set = (i: number, next: DraftBlock) => onChange(items.map((b, j) => (j === i ? next : b)));
  const patch = (i: number, p: Partial<DraftBlock>) => set(i, { ...items[i], ...p } as DraftBlock);
  const move = (from: number, to: number) => {
    if (from === to || to < 0 || to >= items.length) return;
    const next = [...items];
    const [b] = next.splice(from, 1);
    next.splice(to, 0, b);
    onChange(next);
  };

  return (
    <div style={{ display: "grid", gap: "0.6rem" }}>
      {items.map((b, i) => (
        <div
          key={b.ck ?? b.id}
          draggable={dnd}
          onDragStart={dnd ? (e) => { setDrag(i); e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", String(i)); } : undefined}
          onDragOver={dnd ? (e) => { e.preventDefault(); if (over !== i) setOver(i); } : undefined}
          onDrop={dnd ? (e) => { e.preventDefault(); if (drag !== null) move(drag, i); setDrag(null); setOver(null); } : undefined}
          onDragEnd={dnd ? () => { setDrag(null); setOver(null); } : undefined}
          style={{ border: `1px solid ${over === i && drag !== null && drag !== i ? "var(--accent)" : "var(--border)"}`, borderRadius: 14, padding: "0.65rem 0.7rem", background: place === "top" ? "var(--bg-elevated)" : "var(--bg-panel)", opacity: drag === i ? 0.5 : b.enabled ? 1 : 0.65, display: "grid", gap: "0.45rem", minWidth: 0 }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "0.4rem", flexWrap: "wrap" }}>
            {dnd ? <span aria-hidden="true" title="Drag to reorder" style={{ cursor: "grab", color: "var(--text-muted)", userSelect: "none", fontSize: "1rem", lineHeight: 1 }}>⋮⋮</span> : null}
            <b style={{ fontSize: "0.74rem", textTransform: "uppercase", letterSpacing: "0.06em", color: "var(--text-muted)" }}>{b.type === "row" ? `Row · ${b.columns} column${b.columns === 1 ? "" : "s"}` : KIND_LABEL[b.type]}</b>
            {!isComplete(b) ? <span className="badge badge-warning" style={{ fontSize: "0.6rem" }}>not saved yet</span> : null}
            <span style={{ flex: 1 }} />
            {(b.type === "link" || b.type === "banner") && b.clicks > 0 ? <span style={{ fontSize: "0.7rem", color: "var(--text-muted)" }}>{b.clicks} click{b.clicks === 1 ? "" : "s"}</span> : null}
            <label style={{ display: "flex", gap: 4, alignItems: "center", fontSize: "0.72rem" }}><input type="checkbox" checked={b.enabled} onChange={(e) => patch(i, { enabled: e.target.checked })} /> Shown</label>
            {onMoveSide ? <>
              <button className="btn-ghost" style={{ fontSize: "0.72rem" }} aria-label="Move to the previous column" onClick={() => onMoveSide(i, -1)}>←</button>
              <button className="btn-ghost" style={{ fontSize: "0.72rem" }} aria-label="Move to the next column" onClick={() => onMoveSide(i, 1)}>→</button>
            </> : null}
            <button className="btn-ghost" style={{ fontSize: "0.72rem" }} aria-label="Move up" disabled={i === 0} onClick={() => move(i, i - 1)}>↑</button>
            <button className="btn-ghost" style={{ fontSize: "0.72rem" }} aria-label="Move down" disabled={i === items.length - 1} onClick={() => move(i, i + 1)}>↓</button>
            <button className="btn-ghost" style={{ fontSize: "0.72rem", color: "var(--red-400)" }} aria-label="Delete block" onClick={() => onChange(items.filter((_, j) => j !== i))}>Delete</button>
          </div>

          {b.type === "section" ? <SectionBody block={b} onChange={(next) => set(i, next)} full={full} />
            : b.type === "row" ? <RowBody block={b} onChange={(next) => set(i, next)} full={full} />
            : <BlockFields block={b} onPatch={(p) => patch(i, p as Partial<DraftBlock>)} />}
        </div>
      ))}
    </div>
  );
}

function SectionBody({ block, onChange, full }: { block: DraftSection; onChange: (b: DraftSection) => void; full: boolean }) {
  return (
    <>
      <input className="input" aria-label="Section title" placeholder="Section title (optional)" maxLength={80} value={block.title} onChange={(e) => onChange({ ...block, title: e.target.value })} />
      <WidthPicker value={block.width ?? "column"} onChange={(width) => onChange({ ...block, width })} />
      <div style={{ display: "grid", gap: "0.5rem", paddingLeft: "0.6rem", borderLeft: "2px solid var(--border)" }}>
        {block.children.length === 0 ? <small style={{ color: "var(--text-muted)" }}>Empty section. Add content or a row below.</small> : (
          <NodeList items={block.children} onChange={(children) => onChange({ ...block, children: children as (DraftLeaf | DraftRow)[] })} place="section" full={full} />
        )}
        <AddInside place="section" full={full} onAdd={(b) => onChange({ ...block, children: [...block.children, b as DraftLeaf | DraftRow] })} />
      </div>
    </>
  );
}

/** Column (the default), 850 / 1000 / 1200 px, full width, or a width of your own. */
function WidthPicker({ value, onChange }: { value: SectionWidth; onChange: (w: SectionWidth) => void }) {
  const isPreset = typeof value === "number" && (SECTION_WIDTH_PRESETS as readonly number[]).includes(value);
  const [custom, setCustom] = useState(typeof value === "number" && !isPreset);
  const shown = custom ? "custom" : typeof value === "number" ? String(value) : value;
  const choose = (v: string) => {
    if (v === "custom") { setCustom(true); if (typeof value !== "number") onChange(1100); return; }
    setCustom(false);
    onChange(v === "column" || v === "full" ? v : cleanSectionWidth(Number(v)));
  };
  return (
    <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", flexWrap: "wrap", fontSize: "0.74rem" }}>
      <label style={{ display: "flex", alignItems: "center", gap: 6 }}>
        Width
        <select className="input" aria-label="Section width" style={{ width: "auto", fontSize: "0.76rem", padding: "0.3rem 0.5rem" }} value={shown} onChange={(e) => choose(e.target.value)}>
          <option value="column">Page column (default)</option>
          {SECTION_WIDTH_PRESETS.map((w) => <option key={w} value={w}>{w} px</option>)}
          <option value="full">Full width · 1920 px</option>
          <option value="custom">Custom…</option>
        </select>
      </label>
      {custom ? (
        <label style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <input className="input" type="number" aria-label="Custom width in pixels" style={{ width: 90, fontSize: "0.76rem", padding: "0.3rem 0.5rem" }} min={MIN_SECTION_WIDTH} max={MAX_SECTION_WIDTH} step={10} value={typeof value === "number" ? value : ""} onChange={(e) => { const n = Number(e.target.value); if (Number.isFinite(n) && n > 0) onChange(Math.min(MAX_SECTION_WIDTH, Math.round(n))); }} onBlur={(e) => onChange(cleanSectionWidth(Number(e.target.value)))} />
          px <small style={{ color: "var(--text-muted)" }}>({MIN_SECTION_WIDTH} to {MAX_SECTION_WIDTH})</small>
        </label>
      ) : null}
      <small style={{ color: "var(--text-muted)" }}>Narrower screens always shrink it to fit.</small>
    </div>
  );
}

function RowBody({ block, onChange, full }: { block: DraftRow; onChange: (b: DraftRow) => void; full: boolean }) {
  /** Changing the number of columns never loses content: removed columns' blocks join the last remaining column. */
  const resize = (n: number) => {
    const cols = clampColumns(n);
    const cells = block.cells.slice(0, cols).map((c) => [...c]);
    while (cells.length < cols) cells.push([]);
    for (const extra of block.cells.slice(cols)) cells[cols - 1].push(...extra);
    onChange({ ...block, columns: cols, cells });
  };
  const setCell = (c: number, list: DraftLeaf[]) => onChange({ ...block, cells: block.cells.map((cell, j) => (j === c ? list : cell)) });
  const side = (c: number, i: number, dir: -1 | 1) => {
    const to = c + dir;
    if (to < 0 || to >= block.cells.length) return;
    const item = block.cells[c][i];
    onChange({ ...block, cells: block.cells.map((cell, j) => (j === c ? cell.filter((_, k) => k !== i) : j === to ? [...cell, item] : cell)) });
  };
  return (
    <>
      <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: "0.74rem" }}>
        Columns
        <select className="input" aria-label="Number of columns" style={{ width: "auto", fontSize: "0.76rem", padding: "0.3rem 0.5rem" }} value={block.columns} onChange={(e) => resize(Number(e.target.value))}>
          {Array.from({ length: MAX_COLUMNS }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n}</option>)}
        </select>
      </label>
      <div style={{ display: "grid", gridTemplateColumns: `repeat(${Math.min(block.columns, 2)}, minmax(0, 1fr))`, gap: "0.5rem" }}>
        {block.cells.map((cell, c) => (
          <div key={c} style={{ display: "grid", gap: "0.45rem", alignContent: "start", padding: "0.45rem", border: "1.5px dashed var(--border)", borderRadius: 12, minWidth: 0 }}>
            <b style={{ fontSize: "0.66rem", letterSpacing: "0.08em", color: "var(--text-muted)" }}>COLUMN {c + 1}</b>
            {cell.length ? <NodeList items={cell} onChange={(next) => setCell(c, next as DraftLeaf[])} place="cell" full={full} onMoveSide={(i, dir) => side(c, i, dir)} /> : null}
            <AddInside place="cell" full={full} onAdd={(b) => setCell(c, [...cell, b as DraftLeaf])} />
          </div>
        ))}
      </div>
    </>
  );
}

function BlockFields({ block: b, onPatch }: { block: DraftLeaf; onPatch: (p: Partial<DraftLeaf>) => void }) {
  const [busy, setBusy] = useState(false);
  if (b.type === "link") {
    return (
      <>
        <input className="input" aria-label="Link title" placeholder="Title (e.g. Book a call)" maxLength={80} value={b.title} onChange={(e) => onPatch({ title: e.target.value })} />
        <input className="input" aria-label="Link address" placeholder="https://… or mailto: / tel:" value={b.url ?? ""} onChange={(e) => onPatch({ url: e.target.value })} />
        {b.url && !safeLinkUrl(b.url) ? <small role="alert" style={{ color: "var(--red-400)" }}>Use a web address, mailto: or tel:.</small> : null}
      </>
    );
  }
  if (b.type === "video") {
    const ref = parseVideoUrl(videoAddress(b));
    return (
      <>
        <input className="input" aria-label="Video address" placeholder="Paste a YouTube or Vimeo address" value={b.url ?? (b.videoId ? videoAddress(b) : "")} onChange={(e) => { const r = parseVideoUrl(e.target.value); onPatch({ url: e.target.value, ...(r ? { provider: r.provider, videoId: r.videoId } : { videoId: "" }) } as Partial<DraftLeaf>); }} />
        {ref ? <small style={{ color: "var(--green-400)" }}>{ref.provider === "vimeo" ? "Vimeo" : "YouTube"} video found.</small> : (b.url ?? "").trim() ? <small role="alert" style={{ color: "var(--red-400)" }}>Only YouTube and Vimeo addresses work.</small> : null}
        <input className="input" aria-label="Video title" placeholder="Title (optional)" maxLength={80} value={b.title} onChange={(e) => onPatch({ title: e.target.value })} />
      </>
    );
  }
  if (b.type === "video_file") {
    const pickVideo = async (f: File | undefined) => {
      if (!f) return;
      setBusy(true);
      try { onPatch({ videoUrl: await uploadFile(f, "video") } as Partial<DraftLeaf>); } catch (e) { toast(e instanceof Error ? e.message : "Could not upload that video.", "error"); } finally { setBusy(false); }
    };
    const pickPoster = async (f: File | undefined) => {
      if (!f) return;
      setBusy(true);
      try { onPatch({ posterUrl: await uploadFile(f, "image") } as Partial<DraftLeaf>); } catch (e) { toast(e instanceof Error ? e.message : "Could not upload that picture.", "error"); } finally { setBusy(false); }
    };
    return (
      <>
        {b.videoUrl ? (
          <video src={b.videoUrl} poster={b.posterUrl || undefined} controls preload="metadata" playsInline aria-label="Uploaded video preview" style={{ width: "100%", maxHeight: 220, borderRadius: 10, background: "#000" }} />
        ) : (
          <div style={{ border: "1.5px dashed var(--border)", borderRadius: 12, padding: "1rem", textAlign: "center", fontSize: "0.78rem", color: "var(--text-muted)" }}>
            Upload an MP4, WebM or MOV video (up to 200 MB). It plays right on your page.
          </div>
        )}
        <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", alignItems: "center" }}>
          <label className="btn-secondary" style={{ fontSize: "0.76rem", cursor: busy ? "wait" : "pointer" }}>
            {busy ? "Uploading… (large files take a while)" : b.videoUrl ? "Replace video" : "⬆ Upload video"}
            <input type="file" accept="video/mp4,video/webm,video/quicktime,video/x-m4v,video/ogg" hidden disabled={busy} onChange={(e) => void pickVideo(e.target.files?.[0])} />
          </label>
          <label className="btn-ghost" style={{ fontSize: "0.74rem", cursor: busy ? "wait" : "pointer" }}>
            {b.posterUrl ? "Replace cover picture" : "Add a cover picture (optional)"}
            <input type="file" accept="image/png,image/jpeg,image/webp" hidden disabled={busy} onChange={(e) => void pickPoster(e.target.files?.[0])} />
          </label>
          {b.posterUrl ? <button type="button" className="btn-ghost" style={{ fontSize: "0.72rem" }} onClick={() => onPatch({ posterUrl: "" } as Partial<DraftLeaf>)}>Remove cover</button> : null}
        </div>
        <input className="input" aria-label="Video title" placeholder="Title (optional)" maxLength={80} value={b.title} onChange={(e) => onPatch({ title: e.target.value } as Partial<DraftLeaf>)} />
      </>
    );
  }
  if (b.type === "banner") {
    const upload = async (f: File | undefined) => {
      if (!f) return;
      setBusy(true);
      try { onPatch({ imageUrl: await uploadFile(f, "image") } as Partial<DraftLeaf>); } catch (e) { toast(e instanceof Error ? e.message : "Could not upload that picture.", "error"); } finally { setBusy(false); }
    };
    return (
      <>
        <div style={{ display: "flex", gap: "0.5rem", alignItems: "center", flexWrap: "wrap" }}>
          {b.imageUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={b.imageUrl} alt="" width={96} height={54} style={{ objectFit: "cover", borderRadius: 8, border: "1px solid var(--border)" }} />
          ) : null}
          <label className="btn-secondary" style={{ fontSize: "0.76rem", cursor: "pointer" }}>{busy ? "Uploading…" : b.imageUrl ? "Replace image" : "Upload image"}<input type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden disabled={busy} onChange={(e) => void upload(e.target.files?.[0])} /></label>
          <input className="input" style={{ flex: 1, minWidth: 160 }} aria-label="Banner image address" placeholder="…or an https picture address" value={b.imageUrl} onChange={(e) => onPatch({ imageUrl: e.target.value } as Partial<DraftLeaf>)} />
        </div>
        <input className="input" aria-label="Banner description" placeholder="Describe the picture (for screen readers)" maxLength={120} value={b.alt} onChange={(e) => onPatch({ alt: e.target.value } as Partial<DraftLeaf>)} />
        <input className="input" aria-label="Banner link" placeholder="Link when tapped (optional)" value={b.url ?? ""} onChange={(e) => onPatch({ url: e.target.value })} />
        {b.url && !safeLinkUrl(b.url) ? <small role="alert" style={{ color: "var(--red-400)" }}>Use a web address, mailto: or tel:.</small> : null}
      </>
    );
  }
  if (b.type === "heading") return <input className="input" aria-label="Heading" placeholder="Heading" maxLength={80} value={b.text} onChange={(e) => onPatch({ text: e.target.value } as Partial<DraftLeaf>)} />;
  return (
    <>
      <textarea className="input" aria-label="Text" rows={3} placeholder="Write something short" maxLength={MAX_TEXT} value={b.text} onChange={(e) => onPatch({ text: e.target.value } as Partial<DraftLeaf>)} />
      <small style={{ color: "var(--text-muted)", textAlign: "right" }}>{b.text.length}/{MAX_TEXT}</small>
    </>
  );
}
