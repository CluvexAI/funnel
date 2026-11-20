"use client";

import { useEffect, useRef, useState } from "react";

interface Item { id: string; name: string; count: number }
interface Search { id: string; name: string; count?: number }

/** The Start card's list chooser: current list with counts, a popover with a search box, a check on the chosen list, and "or create a new list". */
export function ListPicker({ lists, value, onChange, onCreate, ready, skipped, searches = [], searchId = "", onSearch, onImport }: { lists: Item[]; value: string; onChange: (id: string) => void; onCreate: (name: string) => Promise<string | null>; ready?: number; skipped?: number; searches?: Search[]; searchId?: string; onSearch?: (id: string) => void; onImport?: () => void }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [name, setName] = useState("");
  const [err, setErr] = useState("");
  const box = useRef<HTMLDivElement>(null);
  const cur = searchId ? undefined : lists.find((l) => l.id === value);
  const curSearch = searches.find((s) => s.id === searchId);

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("keydown", esc); };
  }, [open]);

  const shown = lists.filter((l) => l.name.toLowerCase().includes(q.trim().toLowerCase()));
  const shownSearches = searches.filter((s) => s.name.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <div ref={box} style={{ position: "relative", flex: 1, minWidth: 0 }}>
      <button type="button" aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen(!open)} className="input" style={{ width: "100%", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, textAlign: "left", cursor: "pointer" }}>
        <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", color: cur || curSearch ? "inherit" : "var(--text-muted)" }}>{curSearch ? `LinkedIn search: ${curSearch.name}${curSearch.count !== undefined ? ` (${curSearch.count})` : ""}` : cur ? `${cur.name} (${cur.count})` : "Choose a prospect list…"}</span>
        <span style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: "0.78rem", whiteSpace: "nowrap" }}>
          {(cur || curSearch) && ready !== undefined ? <span title={`${ready} will be contacted, ${skipped} will be skipped`}><span style={{ color: "#65A30D" }}>●</span> {ready} <span style={{ color: "#EAB308", marginLeft: 4 }}>●</span> {skipped}</span> : null}
          <span aria-hidden>{open ? "⌃" : "⌄"}</span>
        </span>
      </button>
      {open ? (
        <div role="listbox" aria-label="Prospect lists" style={{ position: "absolute", left: 0, right: 0, top: "calc(100% + 6px)", zIndex: 30, background: "var(--bg-panel)", border: "1px solid var(--border)", borderRadius: 12, padding: 10, boxShadow: "0 10px 30px rgba(0,0,0,.25)" }}>
          <input className="input" autoFocus aria-label="Search lists by name" placeholder="Search by name" value={q} onChange={(e) => setQ(e.target.value)} style={{ width: "100%", boxSizing: "border-box", marginBottom: 6 }} />
          <div style={{ maxHeight: 200, overflowY: "auto" }}>
            {searches.length ? <div style={{ fontSize: "0.7rem", fontWeight: 700, textTransform: "uppercase", letterSpacing: ".04em", color: "var(--text-muted)", padding: "4px 6px" }}>Prospect lists</div> : null}
            {shown.map((l) => (
              <button key={l.id} role="option" aria-selected={l.id === value} onClick={() => { onChange(l.id); setOpen(false); }} style={{ display: "flex", width: "100%", justifyContent: "space-between", border: 0, background: "none", padding: "7px 6px", cursor: "pointer", color: l.id === value ? "var(--accent)" : "inherit", textAlign: "left" }}>
                <span>{l.name} <span style={{ color: "var(--text-muted)" }}>({l.count})</span></span>{l.id === value && !searchId ? <span aria-hidden>✓</span> : null}
              </button>
            ))}
            {searches.length && onSearch ? <div style={{ fontSize: "0.7rem", fontWeight: 700, textTransform: "uppercase", letterSpacing: ".04em", color: "var(--text-muted)", padding: "8px 6px 4px" }}>LinkedIn searches (new matches join automatically)</div> : null}
            {onSearch ? shownSearches.map((s) => (
              <button key={s.id} role="option" aria-selected={s.id === searchId} onClick={() => { onSearch(s.id); setOpen(false); }} style={{ display: "flex", width: "100%", justifyContent: "space-between", border: 0, background: "none", padding: "7px 6px", cursor: "pointer", color: s.id === searchId ? "var(--accent)" : "inherit", textAlign: "left" }}>
                <span>🔎 {s.name} <span style={{ color: "var(--text-muted)" }}>({s.count ?? "…"} match now)</span></span>{s.id === searchId ? <span aria-hidden>✓</span> : null}
              </button>
            )) : null}
            {!shown.length ? <div style={{ padding: 8, fontSize: "0.8rem", color: "var(--text-muted)" }}>{lists.length ? "No list matches." : "No lists yet."}</div> : null}
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 8, margin: "8px 0", fontSize: "0.74rem", color: "var(--text-muted)" }}><span style={{ flex: 1, borderTop: "1px solid var(--border)" }} />or create a new list<span style={{ flex: 1, borderTop: "1px solid var(--border)" }} /></div>
          <div style={{ display: "flex", gap: 6 }}>
            <input className="input" aria-label="New list name" placeholder="Enter new list name" value={name} onChange={(e) => { setName(e.target.value); setErr(""); }} onKeyDown={(e) => { if (e.key === "Enter" && name.trim()) e.currentTarget.nextElementSibling instanceof HTMLButtonElement && e.currentTarget.nextElementSibling.click(); }} style={{ flex: 1, minWidth: 0 }} />
            <button className="btn btn-secondary" disabled={!name.trim()} onClick={async () => { const id = await onCreate(name.trim()); if (id) { onChange(id); setName(""); setOpen(false); } else setErr("Couldn't create that list (it may already exist)."); }}>Create</button>
          </div>
          {err ? <div role="alert" style={{ color: "#EF4444", fontSize: "0.76rem", marginTop: 4 }}>{err}</div> : null}
          {onImport ? <button className="btn btn-ghost" style={{ marginTop: 6, width: "100%" }} onClick={() => { setOpen(false); onImport(); }}>Import a saved file…</button> : null}
        </div>
      ) : null}
    </div>
  );
}
