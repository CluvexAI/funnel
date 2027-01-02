"use client";

// The website editor's Elements panel: search, the category rail, the groups of the chosen category with their counts and "Added X",
// and a flyout of live previews for the chosen group. Click a preview to insert it; nothing here is dragged.

import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { EditorIcon } from "./editor-icons";
import { catalog, type CatalogItem } from "./element-catalog";
import { sectionTitle } from "./design-ops";
import { childrenOf, type AnyNode, type GlobalStyles } from "./model";
import { Preview } from "./section-gallery";

export interface ElementsPanelProps {
  global: GlobalStyles;
  tree: AnyNode[];
  onInsert: (item: CatalogItem) => void;
  onLocate: (id: string) => void;
  onRemove: (id: string) => void;
  /** Extra rows at the top of a category (the Store's "Create store", the forms already on the site). */
  extra?: (category: string) => ReactNode;
}

const flatten = (nodes: AnyNode[]): AnyNode[] => nodes.flatMap((n) => [n, ...flatten(childrenOf(n))]);

export function ElementsPanel({ global, tree, onInsert, onLocate, onRemove, extra }: ElementsPanelProps) {
  const all = useMemo(() => catalog(), []);
  const [category, setCategory] = useState("sections");
  const [groupKey, setGroupKey] = useState<string | null>(null);
  const [addedOpen, setAddedOpen] = useState(false);
  const [q, setQ] = useState("");
  const [at, setAt] = useState({ left: 0, top: 0 });
  const root = useRef<HTMLDivElement | null>(null);
  const current = all.find((c) => c.key === category) ?? all[0];
  const needle = q.trim().toLowerCase();

  const found = useMemo(
    () => (needle ? all.flatMap((c) => c.groups.flatMap((g) => g.items.filter((i) => `${c.label} ${g.name} ${i.name}`.toLowerCase().includes(needle)))).slice(0, 40) : []),
    [all, needle],
  );
  const group = current.groups.find((g) => g.key === groupKey) ?? null;
  const flyout = needle ? { name: `Results for “${q.trim()}”`, items: found } : group;

  const added = current.added
    ? current.added.types.includes("section") ? tree : flatten(tree).filter((n) => current.added!.types.includes(n.type))
    : [];

  useEffect(() => {
    if (!flyout) return;
    const place = () => {
      const r = root.current?.getBoundingClientRect();
      if (r) setAt({ left: r.right, top: r.top });
    };
    place();
    window.addEventListener("resize", place);
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { setGroupKey(null); setQ(""); } };
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener("resize", place); window.removeEventListener("keydown", onKey); };
  }, [flyout]);

  const close = () => { setGroupKey(null); setQ(""); };
  const pick = (item: CatalogItem) => { onInsert(item); close(); };

  return (
    <div ref={root} style={{ flex: 1, display: "flex", flexDirection: "column", minHeight: 0 }}>
      <div style={{ padding: 8, borderBottom: "1px solid var(--border)", position: "relative" }}>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search elements" aria-label="Search elements" style={{ width: "100%", boxSizing: "border-box", padding: "8px 10px 8px 30px", borderRadius: 8, border: "1px solid var(--border)", background: "var(--bg-panel)", color: "var(--text-primary)", fontSize: "0.8rem" }} />
        <span style={{ position: "absolute", left: 17, top: 16, color: "var(--text-muted)" }}><EditorIcon name="search" size={13} /></span>
      </div>
      <div style={{ flex: 1, display: "flex", minHeight: 0 }}>
        <nav aria-label="Element categories" style={{ width: 122, flexShrink: 0, overflowY: "auto", borderRight: "1px solid var(--border)", paddingTop: 4 }}>
          {all.map((c) => (
            <button key={c.key} type="button" aria-pressed={category === c.key} title={c.label} onClick={() => { setCategory(c.key); setAddedOpen(false); close(); }} style={{ ...railBtn, background: category === c.key ? "var(--accent-glow)" : "transparent", color: category === c.key ? "var(--accent)" : "var(--text-primary)" }}>
              <EditorIcon name={c.icon} />
              <span style={ellipsis}>{c.label}</span>
            </button>
          ))}
        </nav>
        <div style={{ flex: 1, minWidth: 0, overflowY: "auto" }}>
          {current.added && added.length > 0 && (
            <div style={{ borderBottom: "1px solid var(--border)" }}>
              <button type="button" aria-expanded={addedOpen} onClick={() => setAddedOpen((v) => !v)} style={{ ...listBtn, fontWeight: 700 }}>
                <span aria-hidden style={{ color: "var(--text-muted)" }}>{addedOpen ? "⌄" : "›"}</span>
                <span style={{ flex: 1 }}>{current.added.label}</span>
                <span style={badge}>{added.length}</span>
              </button>
              {addedOpen && added.map((n, i) => (
                <div key={n.id} style={{ display: "flex", alignItems: "center", gap: 2, paddingRight: 6 }}>
                  <button type="button" aria-label={`Locate item ${i + 1}`} onClick={() => onLocate(n.id)} style={{ ...listBtn, flex: 1, minWidth: 0, fontSize: "0.74rem" }}>
                    <span style={ellipsis}>{current.added!.types.includes("section") ? sectionTitle(n) : current.added!.types.includes("row") ? `Container ${i + 1}` : String(("props" in n && (n.props.text ?? n.props.alt ?? n.props.title)) || n.type)}</span>
                  </button>
                  <button type="button" aria-label={`Remove item ${i + 1}`} title="Remove" onClick={() => onRemove(n.id)} style={{ border: "none", background: "none", color: "var(--text-muted)", cursor: "pointer" }}><EditorIcon name="trash" size={13} /></button>
                </div>
              ))}
            </div>
          )}
          {extra?.(current.key)}
          {current.groups.length === 1 && (current.key === "forms" || current.key === "store")
            ? current.groups[0].items.map((item) => (
              <button key={item.key} type="button" onClick={() => pick(item)} style={listBtn}>
                <EditorIcon name={current.icon} size={14} />
                <span style={ellipsis}>{item.name}</span>
              </button>
            ))
            : current.groups.map((g) => (
              <button key={g.key} type="button" aria-expanded={groupKey === g.key} onClick={() => { setQ(""); setGroupKey(groupKey === g.key ? null : g.key); }} style={{ ...listBtn, background: groupKey === g.key ? "var(--accent-glow)" : "transparent", color: groupKey === g.key ? "var(--accent)" : "var(--text-primary)", fontWeight: groupKey === g.key ? 700 : 500 }}>
                <span style={{ ...ellipsis, flex: 1 }}>{g.name}</span>
                <span style={{ color: "var(--text-muted)", fontSize: "0.72rem" }}>{g.items.length}</span>
              </button>
            ))}
        </div>
      </div>

      {flyout && (
        <div role="dialog" aria-label={flyout.name} style={{ position: "fixed", left: at.left, top: at.top, bottom: 0, width: 340, zIndex: 70, display: "flex", flexDirection: "column", background: "var(--bg-panel)", borderRight: "1px solid var(--border)", boxShadow: "18px 0 40px rgba(15,23,42,0.18)" }}>
          <div style={{ display: "flex", alignItems: "center", padding: "10px 12px", borderBottom: "1px solid var(--border)" }}>
            <strong style={{ flex: 1, fontSize: "0.85rem", color: "var(--text-primary)" }}>{flyout.name}</strong>
            <button type="button" aria-label="Close previews" onClick={close} style={{ border: "none", background: "none", cursor: "pointer", color: "var(--text-muted)" }}>✕</button>
          </div>
          <div style={{ flex: 1, overflowY: "auto", padding: 10, display: "flex", flexDirection: "column", gap: 10 }}>
            {flyout.items.length === 0 && <p style={{ fontSize: "0.78rem", color: "var(--text-muted)" }}>Nothing matches that search.</p>}
            {flyout.items.map((item) => (
              <button key={item.key} type="button" aria-label={`Add ${item.name}`} onClick={() => pick(item)} style={{ padding: 6, borderRadius: 10, border: "1px solid var(--border)", background: "var(--bg-panel)", cursor: "pointer", textAlign: "left", flexShrink: 0 }}>
                <Preview template={item} global={global} />
                <span style={{ display: "block", marginTop: 6, fontSize: "0.72rem", fontWeight: 600, color: "var(--text-primary)" }}>{item.name}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

const ellipsis: CSSProperties = { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" };
const railBtn: CSSProperties = { display: "flex", alignItems: "center", gap: 7, width: "100%", padding: "7px 8px", border: "none", cursor: "pointer", fontSize: "0.76rem", textAlign: "left" };
const listBtn: CSSProperties = { display: "flex", alignItems: "center", gap: 8, width: "100%", padding: "8px 10px", border: "none", background: "transparent", color: "var(--text-primary)", cursor: "pointer", fontSize: "0.78rem", textAlign: "left" };
const badge: CSSProperties = { fontSize: "0.68rem", fontWeight: 700, padding: "1px 7px", borderRadius: 999, background: "var(--accent-glow)", color: "var(--accent)" };
