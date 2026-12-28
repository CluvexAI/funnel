// Keyword Research: search a keyword, see its numbers and a table of keyword ideas to sort, filter, select, save and export. The numbers come from the keyword data
// account on the server; without one the table still lists ideas, with dashes where a number would be.

"use client";

import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { COUNTRIES, LIMITS, SOURCES, BAND_COLOUR, INTENT_COLOUR, INTENT_LABEL, NO_FILTERS, countryByCode, difficultyBand, filterRows, filtersActive, groupSimilar, guideIntent, ideasCsv, sortRows, unitsFor, type Filters, type IdeaRow, type Source, type SortKey } from "@/lib/seo-geo/keywords/research-shared";
import type { KwIntent } from "@/lib/seo-geo/keywords/plan";
import { useSeoProject } from "./seo-shell";

interface Result { id: string; query: string; country: string; rows: IdeaRow[]; seed: IdeaRow | null; configured: boolean; notes: string[]; cached: boolean }
interface Recent { keyword: string; country: string; city: string }
const RECENT_KEY = "seo-geo:kw-recent";
const PAGE = 100;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const nf = (n: number | null) => (n === null ? "–" : n.toLocaleString("en-US"));
const money = (n: number | null) => (n === null ? "–" : `$${n.toFixed(2)}`);
const dec = (n: number | null) => (n === null ? "–" : n.toFixed(2));
const pop: React.CSSProperties = { position: "absolute", right: 0, top: "calc(100% + 6px)", zIndex: 30, width: 320, padding: 14, borderRadius: 12, background: "var(--bg-panel, #1b1b22)", border: "1px solid var(--border)", boxShadow: "0 12px 32px rgba(0,0,0,.35)", display: "grid", gap: 10 };
const sub: React.CSSProperties = { fontSize: "0.74rem", color: "var(--text-muted)" };

function Difficulty({ v }: { v: number | null }) {
  const c = BAND_COLOUR[difficultyBand(v)];
  return <span style={{ display: "inline-flex", alignItems: "center", gap: 8, justifyContent: "flex-end" }}>
    <span aria-hidden style={{ width: 26, height: 5, borderRadius: 3, background: "var(--border)", overflow: "hidden", display: "inline-block" }}><span style={{ display: "block", height: "100%", width: `${v ?? 0}%`, background: c }} /></span>
    <span style={{ minWidth: 20, textAlign: "right" }}>{v === null ? "–" : v}</span></span>;
}
const Intent = ({ i }: { i: KwIntent | null }) => (i ? <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><span aria-hidden style={{ width: 7, height: 7, borderRadius: 4, background: INTENT_COLOUR[i] }} />{INTENT_LABEL[i]}</span> : <span style={{ color: "var(--text-muted)" }}>–</span>);

function Monthly({ seed }: { seed: IdeaRow | null }) {
  const m = seed?.monthly ?? [];
  if (m.length === 0) return <div style={{ display: "grid", placeItems: "center", minHeight: 150, borderRadius: 10, background: "var(--bg-elevated, rgba(127,127,127,.08))", color: "var(--text-secondary)", fontSize: "0.86rem" }}>No monthly search data for this keyword.</div>;
  const max = Math.max(1, ...m.map((x) => x.volume));
  return (
    <div style={{ display: "flex", alignItems: "flex-end", gap: 6, height: 170, padding: "8px 4px 0" }} role="img" aria-label="Monthly searches for the last twelve months">
      {m.map((x) => (
        <div key={`${x.year}-${x.month}`} title={`${MONTHS[x.month - 1]} ${x.year}: ${x.volume.toLocaleString("en-US")}`} style={{ flex: 1, display: "grid", gap: 4, alignContent: "end", height: "100%", textAlign: "center" }}>
          <div style={{ fontSize: "0.66rem", color: "var(--text-muted)" }}>{nf(x.volume)}</div>
          <div style={{ height: Math.max(3, Math.round((x.volume / max) * 110)), borderRadius: 4, background: "var(--accent, #6366f1)" }} />
          <div style={{ fontSize: "0.66rem", color: "var(--text-muted)" }}>{MONTHS[x.month - 1]}</div>
        </div>
      ))}
    </div>
  );
}

export function KeywordResearch() {
  const { active } = useSeoProject();
  const [keyword, setKeyword] = useState("");
  const [country, setCountry] = useState("US");
  const [city, setCity] = useState("");
  const [limit, setLimit] = useState<number>(150);
  const [source, setSource] = useState<Source>("auto");
  const [group, setGroup] = useState(false);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [recentOpen, setRecentOpen] = useState(false);
  const [recent, setRecent] = useState<Recent[]>([]);
  const [tabs, setTabs] = useState<Result[]>([]);
  const [current, setCurrent] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [dataOn, setDataOn] = useState<boolean | null>(null);
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const [filterOpen, setFilterOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [sort, setSort] = useState<{ key: SortKey; dir: "asc" | "desc" }>({ key: "volume", dir: "desc" });
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [shown, setShown] = useState(PAGE);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [msg, setMsg] = useState("");
  const box = useRef<HTMLDivElement>(null);

  // Saved searches live in this browser; they are read after the first paint, so the first render is the same on the server and in the browser.
  useEffect(() => { try { setRecent(JSON.parse(window.localStorage.getItem(RECENT_KEY) ?? "[]") as Recent[]); } catch { /* none */ } }, []);
  useEffect(() => { fetch("/api/seo-geo/keywords", { cache: "no-store" }).then((r) => r.json()).then((j: { dataAvailable?: boolean }) => setDataOn(!!j.dataAvailable)).catch(() => setDataOn(null)); }, []);
  useEffect(() => {
    const away = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) { setOptionsOpen(false); setRecentOpen(false); setExportOpen(false); } };
    document.addEventListener("mousedown", away);
    return () => document.removeEventListener("mousedown", away);
  }, []);

  const flash = (t: string) => { setMsg(t); window.setTimeout(() => setMsg(""), 3500); };
  const result = tabs.find((t) => t.id === current) ?? null;

  const search = useCallback(async (o?: Recent) => {
    const kw = (o?.keyword ?? keyword).trim(), cn = o?.country ?? country, ct = o ? o.city : city.trim();
    if (kw.length < 2) { setErr("Enter a keyword to research."); return; }
    setErr(""); setBusy(true); setOptionsOpen(false); setRecentOpen(false);
    try {
      const r = await fetch("/api/seo-geo/keywords/research", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ keyword: kw, city: ct, country: cn, source, limit }) });
      const j = (await r.json().catch(() => ({}))) as Partial<Result> & { error?: string };
      if (!r.ok || !j.rows) { setErr(j.error ?? "The search failed."); return; }
      const id = `${(j.query ?? kw)}|${cn}`;
      const res: Result = { id, query: j.query ?? kw, country: cn, rows: j.rows, seed: j.seed ?? null, configured: !!j.configured, notes: j.notes ?? [], cached: !!j.cached };
      setTabs((t) => [...t.filter((x) => x.id !== id), res].slice(-6));
      setCurrent(id); setPicked(new Set()); setShown(PAGE); setOpen(new Set()); setFilters(NO_FILTERS);
      const next = [{ keyword: kw, country: cn, city: ct }, ...recent.filter((x) => !(x.keyword === kw && x.country === cn && x.city === ct))].slice(0, 10);
      setRecent(next);
      try { window.localStorage.setItem(RECENT_KEY, JSON.stringify(next)); } catch { /* private mode */ }
    } catch { setErr("Could not reach the server."); } finally { setBusy(false); }
  }, [keyword, country, city, source, limit, recent]);

  const view = useMemo(() => {
    if (!result) return { rows: [] as IdeaRow[], total: 0 };
    const rows = sortRows(filterRows(result.rows, filters), sort.key, sort.dir);
    return { rows, total: result.rows.length };
  }, [result, filters, sort]);
  const groups = useMemo(() => (group ? groupSimilar(view.rows) : view.rows.map((r) => ({ lead: r, similar: [] as IdeaRow[] }))), [view.rows, group]);

  const head = (k: SortKey, label: string, right = true) => (
    <th scope="col" aria-sort={sort.key === k ? (sort.dir === "asc" ? "ascending" : "descending") : "none"} style={{ padding: "0.6rem 0.8rem", textAlign: right ? "right" : "left", fontWeight: 600, fontSize: "0.76rem", whiteSpace: "nowrap" }}>
      <button type="button" onClick={() => setSort((s) => (s.key === k ? { key: k, dir: s.dir === "asc" ? "desc" : "asc" } : { key: k, dir: k === "term" ? "asc" : "desc" }))} style={{ all: "unset", cursor: "pointer", color: sort.key === k ? "var(--text-primary, inherit)" : "var(--text-muted)" }}>{sort.key === k ? (sort.dir === "asc" ? "↑ " : "↓ ") : ""}{label}</button>
    </th>
  );

  const toggle = (t: string) => setPicked((p) => { const n = new Set(p); if (n.has(t)) n.delete(t); else n.add(t); return n; });
  const download = (rows: IdeaRow[], name: string) => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([ideasCsv(rows)], { type: "text/csv" }));
    a.download = name; a.click(); window.setTimeout(() => URL.revokeObjectURL(a.href), 1000); setExportOpen(false);
  };
  const chosen = view.rows.filter((r) => picked.has(r.term));
  const slug = (result?.query ?? "keywords").replace(/[^a-z0-9]+/gi, "-").slice(0, 40);

  const save = async () => {
    if (!active) return;
    try {
      const g = await fetch(`/api/seo-geo/playbook?host=${encodeURIComponent(active.host)}`, { cache: "no-store" }).then((r) => r.json()) as { data?: { keywords?: { id: string; term: string; intent: string; volume: number | null; page: string; note: string }[] } };
      const have = g.data?.keywords ?? [];
      const fresh = chosen.filter((r) => !have.some((h) => h.term.toLowerCase() === r.term)).map((r) => ({ id: `kw_${Math.random().toString(36).slice(2, 10).padEnd(8, "0")}`, term: r.term, intent: guideIntent(r.intent), volume: r.volume, page: "", note: "" }));
      const value = [...have, ...fresh].slice(0, 80);
      const r = await fetch("/api/seo-geo/playbook/data", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ host: active.host, kind: "keywords", value }) });
      if (!r.ok) { flash("Could not save the keywords."); return; }
      const added = value.length - have.length;
      flash(`Saved ${added} keyword${added === 1 ? "" : "s"} to ${active.name}.${fresh.length > added ? " The list holds up to 80, so the rest were left out." : ""}${chosen.length - fresh.length ? ` ${chosen.length - fresh.length} already saved.` : ""}`);
      setPicked(new Set());
    } catch { flash("Could not save the keywords."); }
  };

  const credits = 5 * unitsFor(limit);
  const field: React.CSSProperties = { all: "unset", boxSizing: "border-box", height: 40, padding: "0 10px", fontSize: "0.9rem" };

  return (
    <div style={{ display: "grid", gap: 14 }} ref={box}>
      <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
        <h1 className="page-title" style={{ margin: 0 }}>Keyword Research</h1>
        {tabs.map((t) => (
          <span key={t.id} style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "4px 6px 4px 12px", borderRadius: 999, border: `1px solid ${t.id === current ? "var(--accent)" : "var(--border)"}`, fontSize: "0.82rem" }}>
            <button type="button" onClick={() => { setCurrent(t.id); setPicked(new Set()); setShown(PAGE); setFilters(NO_FILTERS); }} style={{ all: "unset", cursor: "pointer" }}>{t.query}</button>
            <button type="button" aria-label={`Close ${t.query}`} onClick={() => setTabs((x) => { const n = x.filter((y) => y.id !== t.id); if (current === t.id) setCurrent(n[n.length - 1]?.id ?? ""); return n; })} style={{ all: "unset", cursor: "pointer", padding: "0 6px", color: "var(--text-muted)" }}>×</button>
          </span>
        ))}
        <span style={{ flex: 1 }} />
        <div style={{ position: "relative" }}>
          <button type="button" className="btn btn-ghost" onClick={() => setRecentOpen((v) => !v)} aria-expanded={recentOpen}>⟲ Recent searches</button>
          {recentOpen ? (
            <div style={{ ...pop, width: 300 }} role="menu">
              {recent.length === 0 ? <span style={sub}>No searches yet.</span> : recent.map((r) => (
                <button key={`${r.keyword}|${r.country}|${r.city}`} type="button" role="menuitem" onClick={() => { setKeyword(r.keyword); setCountry(r.country); setCity(r.city); void search(r); }} style={{ all: "unset", cursor: "pointer", fontSize: "0.86rem", display: "flex", justifyContent: "space-between", gap: 8 }}>
                  <span>{r.keyword}{r.city ? ` · ${r.city}` : ""}</span><span style={sub}>{r.country}</span>
                </button>
              ))}
              {recent.length ? <button type="button" className="btn btn-ghost" onClick={() => { setRecent([]); try { window.localStorage.removeItem(RECENT_KEY); } catch { /* private mode */ } }}>Clear</button> : null}
            </div>
          ) : null}
        </div>
      </div>

      <div className="card" style={{ padding: 8, display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap", position: "relative" }}>
        <span aria-hidden style={{ padding: "0 8px", color: "var(--text-muted)" }}>⌕</span>
        <input aria-label="Keyword" value={keyword} maxLength={80} placeholder="Enter a keyword, like digital marketer" onChange={(e) => setKeyword(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") void search(); }} style={{ ...field, flex: "1 1 220px", minWidth: 160 }} />
        <select aria-label="Country" value={country} onChange={(e) => setCountry(e.target.value)} style={{ ...field, cursor: "pointer", borderLeft: "1px solid var(--border)" }}>
          {COUNTRIES.map((c) => <option key={c.code} value={c.code} style={{ background: "var(--bg-elevated)", color: "var(--text-primary)" }}>{c.name}</option>)}
        </select>
        <input aria-label="City (optional, added to the keyword)" title="Optional. The city is added to your keyword, like “digital marketer kolkata”." value={city} maxLength={60} placeholder="📍 City" onChange={(e) => setCity(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") void search(); }} style={{ ...field, width: 130, borderLeft: "1px solid var(--border)" }} />
        <div style={{ position: "relative", borderLeft: "1px solid var(--border)" }}>
          <button type="button" className="btn btn-ghost" onClick={() => setOptionsOpen((v) => !v)} aria-expanded={optionsOpen}>⚙ Options</button>
          {optionsOpen ? (
            <div style={pop} role="dialog" aria-label="Search options">
              <div style={{ display: "flex", justifyContent: "space-between" }}><strong style={{ fontSize: "0.84rem" }}>Search options</strong><span style={sub}>Apply to your next search</span></div>
              <div><div style={{ ...sub, marginBottom: 4 }}>Keyword ideas to fetch</div>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(3,1fr)", borderRadius: 8, background: "var(--bg-elevated, rgba(127,127,127,.14))", padding: 2 }}>
                  {LIMITS.map((n) => <button key={n} type="button" onClick={() => setLimit(n)} aria-pressed={limit === n} style={{ all: "unset", cursor: "pointer", textAlign: "center", padding: "6px 0", borderRadius: 6, fontSize: "0.84rem", fontWeight: limit === n ? 700 : 500, background: limit === n ? "var(--bg-panel, #222)" : "transparent" }}>{n}</button>)}
                </div></div>
              <div><div style={{ ...sub, marginBottom: 4 }}>Keyword source</div>
                {SOURCES.map((s) => (
                  <button key={s.id} type="button" onClick={() => setSource(s.id)} aria-pressed={source === s.id} style={{ all: "unset", cursor: "pointer", display: "flex", justifyContent: "space-between", gap: 8, width: "100%", padding: "5px 0" }}>
                    <span><span style={{ display: "block", fontSize: "0.86rem", fontWeight: 600 }}>{s.label}</span><span style={sub}>{s.text}</span></span>{source === s.id ? <span style={{ color: "var(--accent)" }}>✓</span> : null}
                  </button>
                ))}</div>
              <label style={{ display: "flex", justifyContent: "space-between", gap: 10, borderTop: "1px solid var(--border)", paddingTop: 10, cursor: "pointer" }}>
                <span><span style={{ display: "block", fontSize: "0.86rem", fontWeight: 600 }}>Group similar keywords</span><span style={sub}>Keywords that share one reported volume sit under the first of them.</span></span>
                <input type="checkbox" role="switch" checked={group} onChange={(e) => setGroup(e.target.checked)} />
              </label>
            </div>
          ) : null}
        </div>
        <button type="button" className="btn btn-primary" disabled={busy || keyword.trim().length < 2} onClick={() => void search()}>{busy ? "Searching…" : "Search"}</button>
      </div>
      <div style={{ ...sub, marginTop: -6 }}>{dataOn === false ? "Keyword data is not connected, so results are ideas without numbers." : `A search of ${limit} ideas uses ${credits} credits. Repeating the same search within a week is free.`}</div>
      {err ? <p role="alert" style={{ margin: 0, color: "var(--danger, #EF4444)", fontSize: "0.84rem" }}>{err}</p> : null}
      {msg ? <p role="status" style={{ margin: 0, fontSize: "0.84rem" }}>{msg}</p> : null}

      {!result ? (
        <div className="card" style={{ color: "var(--text-secondary)", fontSize: "0.9rem" }}>Search a keyword to see how often it is searched, how hard it is to rank for and a list of related keyword ideas. Pick the ones worth targeting and save them to <strong>{active ? active.name : "a project"}</strong>.</div>
      ) : (
        <>
          <div className="card" style={{ display: "grid", gap: 14 }}>
            <div style={{ display: "flex", alignItems: "baseline", gap: 10, flexWrap: "wrap" }}><h2 style={{ margin: 0, fontSize: "1.15rem" }}>{result.query}</h2><span style={sub}>{countryByCode(result.country).name}{result.cached ? " · saved result" : ""}</span></div>
            <div style={{ display: "grid", gap: 10, gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))" }}>
              {([["Monthly volume", nf(result.seed?.volume ?? null)], ["Keyword difficulty", result.seed?.difficulty == null ? "–" : String(result.seed.difficulty)], ["Cost per click", money(result.seed?.cpc ?? null)], ["Competition", dec(result.seed?.competition ?? null)]] as const).map(([k, v]) => (
                <div key={k}><div style={{ fontSize: "0.78rem", color: "var(--text-secondary)" }}>{k}</div><div style={{ fontSize: "1.5rem", fontWeight: 700 }}>{v}</div></div>
              ))}
            </div>
            <div><div style={{ fontWeight: 600, fontSize: "0.9rem", marginBottom: 6 }}>Monthly searches</div><Monthly seed={result.seed} /></div>
          </div>
          {result.notes.map((n) => <p key={n} role="note" style={{ margin: 0, fontSize: "0.82rem", color: "var(--text-secondary)", border: "1px solid var(--border)", borderRadius: 8, padding: "8px 10px" }}>{n}</p>)}

          <div className="card" style={{ padding: 0 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "12px 14px", flexWrap: "wrap" }}>
              <strong>Keyword ideas</strong><span style={sub}>{filtersActive(filters) ? `${view.rows.length} of ${view.total}` : view.total}</span>
              <button type="button" className="btn btn-ghost" onClick={() => setFilterOpen((v) => !v)} aria-expanded={filterOpen}>⚲ Filter{filtersActive(filters) ? ` (${filtersActive(filters)})` : ""}</button>
              <span style={{ flex: 1 }} />
              {picked.size ? <span style={sub}>{picked.size} selected</span> : null}
              <button type="button" className="btn btn-secondary" disabled={!active || chosen.length === 0} title={active ? "" : "Add a project first"} onClick={() => void save()}>Save to {active ? active.name : "project"}</button>
              <div style={{ position: "relative" }}>
                <button type="button" className="btn btn-secondary" onClick={() => setExportOpen((v) => !v)} aria-expanded={exportOpen}>⤓ Export ▾</button>
                {exportOpen ? (
                  <div style={{ ...pop, width: 230, padding: 8, gap: 2 }} role="menu">
                    <button type="button" role="menuitem" className="btn btn-ghost" style={{ justifyContent: "flex-start" }} disabled={!view.rows.length} onClick={() => download(view.rows, `keywords-${slug}.csv`)}>CSV: all shown ({view.rows.length})</button>
                    <button type="button" role="menuitem" className="btn btn-ghost" style={{ justifyContent: "flex-start" }} disabled={!chosen.length} onClick={() => download(chosen, `keywords-${slug}-selected.csv`)}>CSV: selected ({chosen.length})</button>
                    <button type="button" role="menuitem" className="btn btn-ghost" style={{ justifyContent: "flex-start" }} disabled={!view.rows.length} onClick={() => { void navigator.clipboard?.writeText((chosen.length ? chosen : view.rows).map((r) => r.term).join("\n")).then(() => flash("Keywords copied.")).catch(() => flash("Could not copy.")); setExportOpen(false); }}>Copy {chosen.length ? "selected" : "all"} keywords</button>
                  </div>
                ) : null}
              </div>
            </div>
            {filterOpen ? (
              <div style={{ display: "grid", gap: 10, gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", padding: "0 14px 12px", alignItems: "end" }}>
                <label style={sub}>Contains<input className="input" style={{ width: "100%", boxSizing: "border-box" }} value={filters.text} onChange={(e) => { setFilters({ ...filters, text: e.target.value }); setShown(PAGE); }} /></label>
                {([["minVolume", "Min volume"], ["maxVolume", "Max volume"], ["maxDifficulty", "Max difficulty"]] as const).map(([k, l]) => (
                  <label key={k} style={sub}>{l}<input className="input" type="number" min={0} style={{ width: "100%", boxSizing: "border-box" }} value={filters[k] ?? ""} onChange={(e) => { setFilters({ ...filters, [k]: e.target.value === "" ? null : Math.max(0, Number(e.target.value)) }); setShown(PAGE); }} /></label>
                ))}
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                  {(Object.keys(INTENT_LABEL) as KwIntent[]).map((i) => { const on = filters.intents.includes(i); return <button key={i} type="button" aria-pressed={on} onClick={() => { setFilters({ ...filters, intents: on ? filters.intents.filter((x) => x !== i) : [...filters.intents, i] }); setShown(PAGE); }} style={{ all: "unset", cursor: "pointer", fontSize: "0.76rem", padding: "3px 9px", borderRadius: 999, border: `1px solid ${on ? INTENT_COLOUR[i] : "var(--border)"}`, color: on ? INTENT_COLOUR[i] : "var(--text-secondary)" }}>{INTENT_LABEL[i]}</button>; })}
                </div>
                <button type="button" className="btn btn-ghost" onClick={() => setFilters(NO_FILTERS)}>Clear filters</button>
              </div>
            ) : null}
            <div style={{ overflowX: "auto", borderTop: "1px solid var(--border)" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.86rem" }}>
                <thead><tr style={{ color: "var(--text-muted)" }}>
                  <th style={{ width: 36, padding: "0.6rem 0.8rem" }}><input type="checkbox" aria-label="Select all shown" checked={view.rows.length > 0 && view.rows.every((r) => picked.has(r.term))} onChange={(e) => setPicked(e.target.checked ? new Set(view.rows.map((r) => r.term)) : new Set())} /></th>
                  {head("term", "Keyword", false)}{head("volume", "Volume")}{head("difficulty", "Difficulty")}{head("cpc", "CPC")}{head("competition", "Competition")}
                  <th scope="col" style={{ padding: "0.6rem 0.8rem", textAlign: "left", fontWeight: 600, fontSize: "0.76rem" }}>Intent</th>
                </tr></thead>
                <tbody>
                  {groups.slice(0, shown).map(({ lead, similar }) => (
                    <Fragment key={lead.term}>
                      {[lead, ...(open.has(lead.term) ? similar : [])].map((r, i) => (
                        <tr key={r.term} style={{ borderTop: "1px solid var(--border)", background: i > 0 ? "var(--bg-elevated, rgba(127,127,127,.06))" : undefined }}>
                          <td style={{ padding: "0.55rem 0.8rem" }}><input type="checkbox" aria-label={`Select ${r.term}`} checked={picked.has(r.term)} onChange={() => toggle(r.term)} /></td>
                          <td style={{ padding: "0.55rem 0.8rem", paddingLeft: i > 0 ? 28 : undefined }}>{r.term}{i === 0 && similar.length ? <button type="button" onClick={() => setOpen((s) => { const n = new Set(s); if (n.has(lead.term)) n.delete(lead.term); else n.add(lead.term); return n; })} style={{ all: "unset", cursor: "pointer", marginLeft: 8, fontSize: "0.72rem", color: "var(--accent)" }} aria-expanded={open.has(lead.term)}>{open.has(lead.term) ? "Hide" : `+${similar.length} similar`}</button> : null}</td>
                          <td style={{ padding: "0.55rem 0.8rem", textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{nf(r.volume)}</td>
                          <td style={{ padding: "0.55rem 0.8rem", textAlign: "right" }}><Difficulty v={r.difficulty} /></td>
                          <td style={{ padding: "0.55rem 0.8rem", textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{money(r.cpc)}</td>
                          <td style={{ padding: "0.55rem 0.8rem", textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{dec(r.competition)}</td>
                          <td style={{ padding: "0.55rem 0.8rem" }}><Intent i={r.intent} /></td>
                        </tr>
                      ))}
                    </Fragment>
                  ))}
                  {groups.length === 0 ? <tr><td colSpan={7} style={{ padding: "1.2rem", textAlign: "center", color: "var(--text-muted)" }}>No keywords match the filters.</td></tr> : null}
                </tbody>
              </table>
            </div>
            {groups.length > shown ? <div style={{ padding: 12, textAlign: "center" }}><button type="button" className="btn btn-secondary" onClick={() => setShown((n) => n + PAGE)}>Show {Math.min(PAGE, groups.length - shown)} more</button></div> : null}
          </div>
        </>
      )}
    </div>
  );
}
