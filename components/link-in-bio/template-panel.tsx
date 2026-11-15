"use client";

// The TEMPLATES panel: a two-column scrolling grid of all 150 designs. Each card is the real renderer in thumbnail mode, so it always matches
// the page. Rendered in chunks as you scroll (an IntersectionObserver) so 150 cards stay light, and the selected one is scrolled into view.

import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BioRenderer, SAMPLE_PAGE } from "./bio-renderer";
import { TEMPLATES, TEMPLATE_COUNT } from "@/lib/link-in-bio/templates";

const CHUNK = 30;

const Card = memo(function Card({ tplKey, name, selected, onPick }: { tplKey: string; name: string; selected: boolean; onPick: (key: string) => void }) {
  return (
    <button
      type="button"
      data-template-key={tplKey}
      aria-pressed={selected}
      aria-label={`${name} template${selected ? " (selected)" : ""}`}
      onClick={() => onPick(tplKey)}
      style={{ all: "unset", cursor: "pointer", display: "block", borderRadius: 14, overflow: "hidden", border: `1.5px solid ${selected ? "var(--accent)" : "var(--border)"}`, boxShadow: selected ? "0 0 0 2px color-mix(in srgb, var(--accent) 35%, transparent)" : "none", background: "var(--bg-elevated)", position: "relative" }}
    >
      <div style={{ borderRadius: 0 }}><BioRenderer page={{ ...SAMPLE_PAGE, template: tplKey }} mode="thumb" /></div>
      {selected ? <span aria-hidden="true" style={{ position: "absolute", top: 6, right: 6, width: 18, height: 18, borderRadius: 99, background: "var(--accent)", color: "#fff", fontSize: 10, display: "grid", placeItems: "center" }}>★</span> : null}
      <div style={{ padding: "0.4rem 0.5rem", fontSize: "0.7rem", fontWeight: 700, color: "var(--text-primary)", background: "var(--bg-panel)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{name}</div>
    </button>
  );
});

export function TemplatePanel({ selected, onPick, maxHeight = 640 }: { selected: string; onPick: (key: string) => void; maxHeight?: number | string }) {
  const selectedIndex = useMemo(() => Math.max(0, TEMPLATES.findIndex((t) => t.key === selected)), [selected]);
  // Start with enough cards to include the selected one, so it can be scrolled into view.
  const [shown, setShown] = useState(() => Math.min(TEMPLATE_COUNT, Math.max(CHUNK, Math.ceil((selectedIndex + 4) / CHUNK) * CHUNK)));
  const scroller = useRef<HTMLDivElement>(null);
  const sentinel = useRef<HTMLDivElement>(null);
  const didScroll = useRef(false);

  useEffect(() => {
    const el = sentinel.current;
    if (!el || shown >= TEMPLATE_COUNT || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver((entries) => { if (entries.some((e) => e.isIntersecting)) setShown((n) => Math.min(TEMPLATE_COUNT, n + CHUNK)); }, { root: scroller.current, rootMargin: "200px" });
    io.observe(el);
    return () => io.disconnect();
  }, [shown]);

  // Bring the selected card into view once, when the panel opens.
  useEffect(() => {
    if (didScroll.current) return;
    didScroll.current = true;
    const card = scroller.current?.querySelector<HTMLElement>(`[data-template-key="${CSS.escape(selected)}"]`);
    const box = scroller.current;
    if (card && box) box.scrollTop = Math.max(0, card.offsetTop - box.offsetTop - 8);
  }, [selected]);

  const pick = useCallback((key: string) => onPick(key), [onPick]);

  return (
    <section className="card" aria-label="Templates" style={{ padding: "0.9rem 0.8rem", display: "flex", flexDirection: "column", minHeight: 0 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "0.7rem", padding: "0 0.2rem" }}>
        <b style={{ fontSize: "0.72rem", letterSpacing: "0.08em", color: "var(--text-muted)" }}>▦ TEMPLATES</b>
        <span style={{ fontSize: "0.68rem", color: "var(--text-muted)" }}>{TEMPLATE_COUNT}</span>
      </div>
      <div ref={scroller} style={{ overflowY: "auto", maxHeight, paddingRight: 4, display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: "0.55rem", alignContent: "start" }}>
        {TEMPLATES.slice(0, shown).map((t) => <Card key={t.key} tplKey={t.key} name={t.name} selected={t.key === selected} onPick={pick} />)}
        {shown < TEMPLATE_COUNT ? <div ref={sentinel} style={{ gridColumn: "1 / -1", height: 24 }} aria-hidden="true" /> : null}
      </div>
    </section>
  );
}
