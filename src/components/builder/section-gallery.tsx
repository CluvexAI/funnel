"use client";

// Section library (funnel-section-library-plan §4.4): every ready-made section shown as a real preview, drawn by the same renderer the
// page uses, so the previews take the page's own colors and fonts. Click to insert, drag onto the canvas, or browse in the wide dialog.
// Previews are built only when they scroll into view, are inert, and never carry the canvas marker the drag code looks for.

import { useEffect, useMemo, useRef, useState, type PointerEvent, type ReactNode } from "react";
import type { GlobalStyles } from "./model";
import { PREBUILT_SECTIONS, type PrebuiltCategory, type PrebuiltTemplate } from "./prebuilt";
import { DocRenderer } from "./renderer";

const PREVIEW_WIDTH = 1200;
const PREVIEW_HEIGHT = 150;
/** The order the categories are shown in: the ones a page starts with first. Anything not listed follows in its own order. */
const ORDER = ["welcome", "about", "features", "services", "plan-selection", "testimonials", "team", "cta", "stats", "partners", "faqs", "gallery", "steps", "contact", "newsletter", "footer"];

/** The library's categories in display order. */
export function galleryCategories(categories: PrebuiltCategory[] = PREBUILT_SECTIONS): PrebuiltCategory[] {
  const rank = (c: PrebuiltCategory) => {
    const i = ORDER.indexOf(c.key);
    return i === -1 ? ORDER.length : i;
  };
  return categories.map((c, i) => ({ c, i })).sort((a, b) => rank(a.c) - rank(b.c) || a.i - b.i).map((x) => x.c);
}

export function Preview({ template, global }: { template: Pick<PrebuiltTemplate, "key" | "build">; global: GlobalStyles }) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [on, setOn] = useState(false);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    setWidth(el.clientWidth);
    if (typeof IntersectionObserver === "undefined") { setOn(true); return; }
    const io = new IntersectionObserver((es) => { for (const e of es) if (e.isIntersecting) setOn(true); }, { rootMargin: "240px" });
    io.observe(el);
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => setWidth(el.clientWidth));
    ro?.observe(el);
    return () => { io.disconnect(); ro?.disconnect(); };
  }, []);
  const tree = useMemo(() => (on ? [template.build()] : null), [on, template]);
  const scale = (width || 190) / PREVIEW_WIDTH;
  return (
    <div ref={ref} aria-hidden inert style={{ position: "relative", height: PREVIEW_HEIGHT, overflow: "hidden", borderRadius: 7, background: global.pageBg }}>
      {tree ? (
        <div style={{ width: PREVIEW_WIDTH, transform: `scale(${scale})`, transformOrigin: "top left", pointerEvents: "none" }}>
          <DocRenderer tree={tree} global={global} mode="preview" pipelineId={null} scopeId={`sg-${template.key}`} thumbnail />
        </div>
      ) : null}
    </div>
  );
}

export interface AddedSection { id: string; name: string }

export interface SectionGalleryProps {
  global: GlobalStyles;
  /** The blank-width tiles: the first entry, as in the plan. */
  blank: ReactNode;
  added: AddedSection[];
  onPick: (key: string, name: string) => void;
  onDragStart: (key: string, name: string, e: PointerEvent) => void;
  onLocate: (id: string) => void;
  onRemove: (id: string) => void;
  /** Opens the wide gallery (only offered in the narrow side panel). */
  onExpand?: () => void;
  wide?: boolean;
  initialCategory?: string;
}

export function SectionGallery({ global, blank, added, onPick, onDragStart, onLocate, onRemove, onExpand, wide, initialCategory }: SectionGalleryProps) {
  const cats = useMemo(() => galleryCategories(), []);
  const [cat, setCat] = useState(initialCategory ?? cats[0]?.key ?? "");
  const [q, setQ] = useState("");
  const needle = q.trim().toLowerCase();
  const searching = needle.length > 0;
  const shown: { category: PrebuiltCategory; template: PrebuiltTemplate }[] = useMemo(() => {
    const pool = searching ? cats : cats.filter((c) => c.key === cat);
    return pool.flatMap((category) => category.templates.filter((t) => !searching || `${category.name} ${t.name}`.toLowerCase().includes(needle)).map((template) => ({ category, template })));
  }, [cats, cat, needle, searching]);
  const min = wide ? 250 : 170;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }} aria-label="Section library">
      {added.length > 0 && (
        <details style={{ border: "1px solid var(--border)", borderRadius: 8, background: "var(--bg-elevated)" }}>
          <summary style={{ cursor: "pointer", padding: "7px 10px", fontSize: "0.72rem", fontWeight: 800, color: "var(--text-primary)" }}>Added Sections <span style={{ color: "var(--text-muted)", fontWeight: 600 }}>· {added.length}</span></summary>
          <ul style={{ listStyle: "none", margin: 0, padding: "0 8px 8px", display: "grid", gap: 4 }}>
            {added.map((s) => (
              <li key={s.id} style={{ display: "flex", alignItems: "center", gap: 6, fontSize: "0.68rem", color: "var(--text-secondary)" }}>
                <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{s.name}</span>
                <button type="button" aria-label={`Locate ${s.name}`} onClick={() => onLocate(s.id)} style={miniBtn}>Locate</button>
                <button type="button" aria-label={`Remove ${s.name}`} onClick={() => onRemove(s.id)} style={{ ...miniBtn, color: "var(--danger, #EF4444)" }}>Remove</button>
              </li>
            ))}
          </ul>
        </details>
      )}

      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="🔍 Search sections" aria-label="Search sections" style={{ width: "100%", padding: "7px 9px", borderRadius: 8, border: "1px solid var(--border)", background: "var(--bg-elevated)", color: "var(--text-primary)", fontSize: "0.76rem", boxSizing: "border-box" }} />

      <div role="group" aria-label="Section categories" style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
        <Chip on={cat === "__blank" && !searching} onClick={() => { setQ(""); setCat("__blank"); }} label="Blank section" />
        {cats.map((c) => <Chip key={c.key} on={cat === c.key && !searching} onClick={() => { setQ(""); setCat(c.key); }} label={c.name} count={c.templates.length} />)}
      </div>

      {onExpand && (
        <button type="button" onClick={onExpand} style={{ alignSelf: "flex-start", border: "none", background: "none", color: "var(--accent-light)", fontSize: "0.7rem", fontWeight: 700, cursor: "pointer", padding: 0 }}>Open the larger gallery ↗</button>
      )}

      {cat === "__blank" && !searching ? (
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>{blank}</div>
      ) : shown.length === 0 ? (
        <div style={{ fontSize: "0.72rem", color: "var(--text-muted)", textAlign: "center", padding: "18px 8px" }}>No section matches that search.</div>
      ) : (
        <div style={{ display: "grid", gridTemplateColumns: `repeat(auto-fill, minmax(min(100%, ${min}px), 1fr))`, gap: 10 }}>
          {shown.map(({ category, template }) => (
            <div
              key={template.key}
              role="button"
              tabIndex={0}
              title="Drag onto the canvas or click to insert"
              aria-label={`Add ${template.name}`}
              onPointerDown={(e) => { if (e.button === 0) onDragStart(template.key, template.name, e); }}
              onClick={() => onPick(template.key, template.name)}
              onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onPick(template.key, template.name); } }}
              style={{ padding: 6, borderRadius: 10, border: "1px solid var(--border)", background: "var(--bg-elevated)", cursor: "grab", touchAction: "none", userSelect: "none" }}
            >
              <Preview template={template} global={global} />
              <div style={{ marginTop: 6, fontSize: "0.68rem", fontWeight: 700, color: "var(--text-primary)" }}>{template.name}</div>
              {searching && <div style={{ fontSize: "0.6rem", color: "var(--text-muted)" }}>{category.name}</div>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

const miniBtn: React.CSSProperties = { border: "none", background: "none", color: "var(--accent-light)", fontSize: "0.66rem", fontWeight: 700, cursor: "pointer", padding: "2px 4px" };

function Chip({ on, onClick, label, count }: { on: boolean; onClick: () => void; label: string; count?: number }) {
  return (
    <button type="button" aria-pressed={on} onClick={onClick} style={{ padding: "6px 10px", borderRadius: 999, border: `1px solid ${on ? "var(--border-accent)" : "var(--border)"}`, background: on ? "var(--accent-glow)" : "var(--bg-elevated)", color: on ? "var(--accent-light)" : "var(--text-secondary)", fontSize: "0.68rem", fontWeight: 700, cursor: "pointer" }}>
      {label}{count !== undefined ? <span style={{ opacity: 0.65, marginLeft: 5 }}>{count}</span> : null}
    </button>
  );
}
