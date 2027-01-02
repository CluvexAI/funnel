"use client";

// The funnel canvas: drag the background to pan, the wheel zooms, drag a step to move it, drag from a step's bottom dot onto another step
// to connect them. Delete / Backspace removes the selected step or arrow.

import { useCallback, useEffect, useRef, useState } from "react";
import { NODE_H, NODE_W, STEP_LABEL, autoLayout, connect, connectProblem, removeNode, type FunnelGraph, type FunnelNode } from "@/lib/websites/funnels/graph";

export interface CanvasPage { id: string; name: string; slug: string }

interface View { x: number; y: number; zoom: number }
type Drag =
  | { kind: "pan"; startX: number; startY: number; view: View }
  | { kind: "node"; id: string; startX: number; startY: number; x: number; y: number }
  | { kind: "link"; from: string };

const clamp = (z: number) => Math.max(0.3, Math.min(1.6, z));
const arrow = (x1: number, y1: number, x2: number, y2: number) => {
  const bend = Math.max(40, Math.abs(y2 - y1) / 2);
  return `M ${x1} ${y1} C ${x1} ${y1 + bend}, ${x2} ${y2 - bend}, ${x2} ${y2}`;
};
const tool: React.CSSProperties = { padding: "0.3rem 0.65rem", fontSize: "0.8rem" };
const link: React.CSSProperties = { color: "var(--accent)", background: "none", border: "none", padding: 0, font: "inherit", cursor: "pointer", textDecoration: "none" };

export type StepAction = "qr" | "duplicate" | "delete" | "variant" | "relink";

/** The four buttons above every page step: split-test variant, link a different page, duplicate, delete. */
const TOOLS: { action: StepAction; label: string; icon: string; danger?: boolean }[] = [
  { action: "variant", label: "Add split-test variant", icon: "M6 3v5a6 6 0 0 0 6 6 6 6 0 0 0 6-6V3M12 14v7" },
  { action: "relink", label: "Link a different page", icon: "M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7" },
  { action: "duplicate", label: "Duplicate", icon: "M9 9h11v11H9zM5 15H4V4h11v1" },
  { action: "delete", label: "Delete", icon: "M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3", danger: true },
];

export function FunnelCanvas({ graph, pages, siteId, funnelId, funnelName, onChange, onNotice, onAction }: {
  graph: FunnelGraph; pages: CanvasPage[]; siteId: string; funnelId: string; funnelName: string; onChange: (g: FunnelGraph) => void; onNotice: (message: string) => void;
  onAction: (action: StepAction, nodeId: string) => void;
}) {
  const box = useRef<HTMLDivElement | null>(null);
  const drag = useRef<Drag | null>(null);
  const [view, setView] = useState<View>({ x: 0, y: 40, zoom: 1 });
  const [size, setSize] = useState({ w: 800, h: 500 });
  const [selected, setSelected] = useState("");
  const [pointer, setPointer] = useState<{ from: string; x: number; y: number } | null>(null);
  const [hover, setHover] = useState("");

  const fit = useCallback((g: FunnelGraph) => {
    const el = box.current;
    if (!el || !el.clientWidth) return;
    const minX = Math.min(...g.nodes.map((n) => n.x)), maxX = Math.max(...g.nodes.map((n) => n.x)) + NODE_W;
    const minY = Math.min(...g.nodes.map((n) => n.y)), maxY = Math.max(...g.nodes.map((n) => n.y)) + NODE_H;
    const zoom = clamp(Math.min(1, (el.clientWidth - 80) / (maxX - minX), (el.clientHeight - 80) / (maxY - minY)));
    setView({ zoom, x: (el.clientWidth - (maxX - minX) * zoom) / 2 - minX * zoom, y: 40 - minY * zoom });
  }, []);

  // Fit once when the funnel opens, and keep the size for the minimap. The wheel listener is attached by hand so it can stop the page scrolling.
  const first = useRef(graph);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    fit(first.current);
    const measure = () => setSize({ w: el.clientWidth || 800, h: el.clientHeight || 500 });
    measure();
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    ro?.observe(el);
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      const px = e.clientX - r.left, py = e.clientY - r.top;
      setView((v) => {
        const zoom = clamp(v.zoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1));
        return { zoom, x: px - ((px - v.x) / v.zoom) * zoom, y: py - ((py - v.y) / v.zoom) * zoom };
      });
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => { ro?.disconnect(); el.removeEventListener("wheel", wheel); };
  }, [fit]);

  // A step added from the menu may land off screen: bring everything into view.
  const count = useRef(graph.nodes.length);
  useEffect(() => {
    if (graph.nodes.length > count.current) fit(graph);
    count.current = graph.nodes.length;
  }, [graph, fit]);

  const toWorld = (e: React.PointerEvent) => {
    const r = box.current!.getBoundingClientRect();
    return { x: (e.clientX - r.left - view.x) / view.zoom, y: (e.clientY - r.top - view.y) / view.zoom };
  };
  const join = (from: string, to: string) => {
    const source = graph.nodes.find((n) => n.id === from);
    const kept = source?.kind === "page" ? graph.edges.filter((x) => x.from !== from) : graph.edges;
    const problem = connectProblem({ nodes: graph.nodes, edges: kept }, from, to);
    if (problem) onNotice(problem); else onChange(connect(graph, from, to));
  };
  const removeSelected = () => {
    if (graph.edges.some((e) => e.id === selected)) onChange({ nodes: graph.nodes, edges: graph.edges.filter((e) => e.id !== selected) });
    else onChange(removeNode(graph, selected));
    setSelected("");
  };

  const down = (e: React.PointerEvent, d: Drag) => {
    e.stopPropagation();
    box.current?.setPointerCapture?.(e.pointerId);
    drag.current = d;
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    if (d.kind === "pan") setView({ ...d.view, x: d.view.x + e.clientX - d.startX, y: d.view.y + e.clientY - d.startY });
    else if (d.kind === "link") setPointer({ from: d.from, ...toWorld(e) });
    else {
      const x = Math.round(d.x + (e.clientX - d.startX) / view.zoom), y = Math.round(d.y + (e.clientY - d.startY) / view.zoom);
      onChange({ nodes: graph.nodes.map((n) => (n.id === d.id ? { ...n, x, y } : n)), edges: graph.edges });
    }
  };
  const up = (e: React.PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    setPointer(null);
    if (d?.kind !== "link") return;
    const p = toWorld(e);
    const over = graph.nodes.find((n) => p.x >= n.x && p.x <= n.x + NODE_W && p.y >= n.y - 10 && p.y <= n.y + NODE_H);
    if (over && over.id !== d.from) join(d.from, over.id);
  };

  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const label = (n: FunnelNode) => (n.kind === "campaign" ? funnelName : pages.find((p) => p.id === n.pageId)?.name ?? "Missing page");
  const picked = byId.get(selected);
  const linking = pointer ? byId.get(pointer.from) : undefined;
  const starts = graph.edges.filter((e) => byId.get(e.from)?.kind === "campaign").length;

  // Minimap: every step and the part of the canvas on screen.
  const shown = { x: -view.x / view.zoom, y: -view.y / view.zoom, w: size.w / view.zoom, h: size.h / view.zoom };
  const mx = Math.min(shown.x, ...graph.nodes.map((n) => n.x)), my = Math.min(shown.y, ...graph.nodes.map((n) => n.y));
  const mw = Math.max(shown.x + shown.w, ...graph.nodes.map((n) => n.x + NODE_W)) - mx, mh = Math.max(shown.y + shown.h, ...graph.nodes.map((n) => n.y + NODE_H)) - my;

  return (
    <div style={{ position: "relative" }}>
      <div style={{ position: "absolute", right: 10, top: 10, zIndex: 3, display: "flex", gap: 6, flexWrap: "wrap", justifyContent: "flex-end" }}>
        {picked && graph.nodes.length > 1 ? (
          <select className="input" aria-label="Connect selected step to" value="" onChange={(e) => { if (e.target.value) join(picked.id, e.target.value); }} style={{ ...tool, width: "auto" }}>
            <option value="">Connect to…</option>
            {graph.nodes.filter((n) => n.id !== picked.id && n.kind !== "campaign").map((n) => <option key={n.id} value={n.id}>{label(n)}</option>)}
          </select>
        ) : null}
        {(picked ? picked.kind !== "campaign" : graph.edges.some((e) => e.id === selected)) ? <button type="button" className="btn btn-secondary" style={tool} onClick={removeSelected}>{picked ? "Remove step" : "Remove arrow"}</button> : null}
        <button type="button" className="btn btn-secondary" style={tool} onClick={() => { const g = autoLayout(graph); onChange(g); fit(g); }}>Auto layout</button>
        <button type="button" className="btn btn-secondary" style={tool} onClick={() => fit(graph)}>Fit view</button>
        <button type="button" className="btn btn-secondary" style={tool} aria-label="Zoom out" onClick={() => setView((v) => ({ ...v, zoom: clamp(v.zoom / 1.2) }))}>−</button>
        <button type="button" className="btn btn-secondary" style={tool} aria-label="Zoom in" onClick={() => setView((v) => ({ ...v, zoom: clamp(v.zoom * 1.2) }))}>+</button>
      </div>

      <div ref={box} data-testid="funnel-canvas" tabIndex={0} role="application" aria-label="Funnel canvas"
        onPointerDown={(e) => { setSelected(""); down(e, { kind: "pan", startX: e.clientX, startY: e.clientY, view }); }}
        onPointerMove={move} onPointerUp={up} onPointerCancel={() => { drag.current = null; setPointer(null); }}
        onKeyDown={(e) => { if (!(e.target as HTMLElement).closest("a, button, select") && selected && (e.key === "Delete" || e.key === "Backspace")) { e.preventDefault(); removeSelected(); } }}
        style={{ position: "relative", height: "70vh", minHeight: 420, overflow: "hidden", border: "1px solid var(--border)", borderRadius: 12, cursor: "grab", touchAction: "none", userSelect: "none",
          backgroundColor: "var(--bg-panel)", backgroundImage: "radial-gradient(var(--border) 1px, transparent 1px)", backgroundSize: `${22 * view.zoom}px ${22 * view.zoom}px`, backgroundPosition: `${view.x}px ${view.y}px` }}>
        <div style={{ position: "absolute", transformOrigin: "0 0", transform: `translate(${view.x}px, ${view.y}px) scale(${view.zoom})` }}>
          <svg width={1} height={1} style={{ position: "absolute", overflow: "visible" }}>
            <defs><marker id="fnl-head" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0 L10 5 L0 10 z" fill="var(--accent)" /></marker></defs>
            {graph.edges.map((e) => {
              const a = byId.get(e.from), b = byId.get(e.to);
              if (!a || !b) return null;
              const d = arrow(a.x + NODE_W / 2, a.y + NODE_H, b.x + NODE_W / 2, b.y);
              return (
                <g key={e.id} style={{ cursor: "pointer" }} onPointerDown={(ev) => { ev.stopPropagation(); setSelected(e.id); box.current?.focus(); }}>
                  <path d={d} fill="none" stroke="transparent" strokeWidth={16} />
                  <path d={d} fill="none" stroke="var(--accent)" strokeWidth={selected === e.id ? 4 : 2} markerEnd="url(#fnl-head)" />
                </g>
              );
            })}
            {pointer && linking ? (
              <path d={arrow(linking.x + NODE_W / 2, linking.y + NODE_H, pointer.x, pointer.y)} fill="none" stroke="var(--accent)" strokeDasharray="6 4" strokeWidth={2} />
            ) : null}
          </svg>
          {graph.nodes.map((n) => {
            const page = n.kind === "page" ? pages.find((p) => p.id === n.pageId) : undefined;
            const missing = n.kind === "page" && !page;
            const variants = n.kind === "page" && !n.variantOf ? graph.nodes.filter((x) => x.kind === "page" && x.variantOf === n.id).length : 0;
            const tools = n.kind === "page" && (hover === n.id || selected === n.id);
            return (
              <div key={n.id} role="group" tabIndex={0} aria-label={`${n.kind === "page" ? STEP_LABEL[n.stepType] : "Campaign"}: ${label(n)}`}
                onPointerDown={(e) => { setSelected(n.id); box.current?.focus(); down(e, { kind: "node", id: n.id, startX: e.clientX, startY: e.clientY, x: n.x, y: n.y }); }}
                onFocus={() => setSelected(n.id)}
                onPointerEnter={() => setHover(n.id)} onPointerLeave={() => setHover((h) => (h === n.id ? "" : h))}
                style={{ position: "absolute", left: n.x, top: n.y, width: NODE_W, height: NODE_H, boxSizing: "border-box", padding: "0.7rem 0.8rem", borderRadius: 14, background: "var(--bg-elevated)", cursor: "move",
                  border: `2px solid ${selected === n.id ? "var(--accent)" : missing ? "var(--danger, #EF4444)" : "var(--border)"}`, display: "grid", alignContent: "start", gap: 3 }}>
                {tools ? (
                  <span role="toolbar" aria-label="Page actions" onPointerDown={(e) => e.stopPropagation()} style={{ position: "absolute", right: 6, top: -16, display: "flex", gap: 6, zIndex: 3 }}>
                    {TOOLS.map((t) => (
                      <button key={t.action} type="button" title={t.label} aria-label={t.label} disabled={t.action === "variant" && missing} onClick={() => onAction(t.action, n.id)}
                        style={{ width: 28, height: 28, display: "grid", placeItems: "center", padding: 0, borderRadius: "50%", cursor: "pointer", background: "var(--bg-panel)", border: "1px solid var(--border)", color: t.danger ? "var(--danger, #EF4444)" : "var(--accent)", opacity: t.action === "variant" && missing ? 0.4 : 1 }}>
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={t.icon} /></svg>
                      </button>
                    ))}
                  </span>
                ) : null}
                <span style={{ display: "flex", gap: 6, alignItems: "center", fontSize: "0.65rem", fontWeight: 800, letterSpacing: "0.06em", textTransform: "uppercase", color: "var(--accent)" }}>
                  {n.kind === "page" ? STEP_LABEL[n.stepType] : "Campaign"}
                  {variants > 0 ? <span title="Split test: this page and its variants share the visitors" style={{ padding: "1px 7px", borderRadius: 999, background: "color-mix(in srgb, var(--accent) 16%, transparent)" }}>A/B ×{variants + 1}</span> : null}
                  {n.kind === "page" && n.variantOf ? <span title="A split-test variant: edit it like any other page" style={{ padding: "1px 7px", borderRadius: 999, background: "color-mix(in srgb, var(--accent) 16%, transparent)" }}>Variant</span> : null}
                </span>
                <span style={{ fontWeight: 700, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{label(n)}</span>
                <span style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>{n.kind === "campaign" ? `Start pages: ${starts}` : page ? `/${page.slug}` : "This page was deleted from the website."}</span>
                {n.kind === "page" ? (
                  <span style={{ display: "flex", gap: 8, fontSize: "0.7rem", whiteSpace: "nowrap", flexShrink: 0, cursor: "default" }} onPointerDown={(e) => e.stopPropagation()}>
                    {page ? (
                      <>
                        <a href={`/website-builder/${siteId}/editor?page=${encodeURIComponent(page.id)}&funnel=${funnelId}`} style={link}>Edit</a>
                        <a href={`/website-builder/${siteId}/preview?page=${encodeURIComponent(page.slug)}`} target="_blank" rel="noreferrer" style={link}>Preview</a>
                        <button type="button" style={link} onClick={() => onAction("qr", n.id)}>QR code</button>
                      </>
                    ) : null}
                  </span>
                ) : null}
                {n.kind === "page" ? <span aria-hidden style={{ position: "absolute", left: NODE_W / 2 - 8, top: -9, width: 12, height: 12, borderRadius: "50%", background: "var(--accent)" }} /> : null}
                <span aria-hidden title="Drag to connect" data-testid={`handle-${n.id}`} onPointerDown={(e) => down(e, { kind: "link", from: n.id })}
                  style={{ position: "absolute", left: NODE_W / 2 - 10, bottom: -11, width: 16, height: 16, borderRadius: "50%", background: "var(--accent)", border: "2px solid var(--bg-panel)", cursor: "crosshair" }} />
              </div>
            );
          })}
        </div>
        <svg aria-hidden width={160} height={110} viewBox={`${mx} ${my} ${mw} ${mh}`} style={{ position: "absolute", left: 10, bottom: 10, background: "var(--bg-elevated)", border: "1px solid var(--border)", borderRadius: 8, pointerEvents: "none" }}>
          {graph.nodes.map((n) => <rect key={n.id} x={n.x} y={n.y} width={NODE_W} height={NODE_H} rx={14} fill="var(--accent)" opacity={n.id === selected ? 1 : 0.55} />)}
          <rect x={shown.x} y={shown.y} width={shown.w} height={shown.h} fill="none" stroke="var(--text-muted)" vectorEffect="non-scaling-stroke" />
        </svg>
      </div>
    </div>
  );
}
