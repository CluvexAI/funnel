"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { generateLogos } from "@/lib/logos/engine";
import { STYLE_LABEL, STYLE_TAGS, type StyleTag } from "@/lib/logos/fonts";
import { ICON_GROUPS, ICONS, iconLabel, rankIcons, searchIcons } from "@/lib/logos/icons";
import { INDUSTRIES, TONES, industryByName, type Tone } from "@/lib/logos/industries";
import { CLUVEX_ORANGE, SWATCHES, palettesForColour } from "@/lib/logos/palettes";
import { describeLogo } from "@/lib/logos/naming";
import { builtinKeywords, builtinSlogans, cleanLogoText } from "@/lib/logos/slogans";
import type { LogoSpec } from "@/lib/logos/types";
import { readBrand } from "@/lib/sync/brand";
import { LmStyle, Stepper } from "./lm";
import { IconGlyph, LogoView } from "./logo-view";

const NAME_MAX = 30, TAG_MAX = 60, KW_MAX = 8, ICON_MAX = 3;
const NAME_RE = /^[\p{L}\p{N} &.'\-]{1,30}$/u;
const DRAFT_KEY = "cluvex:logo-draft-v2";

interface Draft { step: number; name: string; tagline: string; industry: string; industryText: string; keywords: string[]; iconKeys: string[]; textOnly: boolean; styles: StyleTag[]; colour: string; tone: Tone; seed: number; projectId?: string }
const EMPTY: Draft = { step: 0, name: "", tagline: "", industry: "", industryText: "", keywords: [], iconKeys: [], textOnly: false, styles: [], colour: "", tone: "professional", seed: 1 };

const lab: React.CSSProperties = { display: "block", fontSize: "0.8rem", fontWeight: 700, color: "var(--lm-text)", marginBottom: "0.3rem" };
const hint: React.CSSProperties = { fontSize: "0.74rem", color: "var(--lm-text-2)", marginTop: "0.25rem" };
const chip = (on: boolean): React.CSSProperties => ({ padding: "0.3rem 0.8rem", borderRadius: 999, fontSize: "0.76rem", fontWeight: 700, cursor: "pointer", background: on ? "var(--lm-tint)" : "transparent", color: "var(--lm-text)", border: on ? "1.5px solid var(--lm-accent)" : "1px solid var(--lm-border)" });

async function api<T = Record<string, unknown>>(url: string, body?: unknown): Promise<{ ok: boolean; error?: string; data: T }> {
  try {
    const res = await fetch(url, { method: body ? "POST" : "GET", headers: body ? { "Content-Type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined, cache: "no-store" });
    const j = (await res.json().catch(() => ({}))) as T & { ok?: boolean; error?: string };
    return { ok: res.ok && j.ok !== false, error: j.error, data: j };
  } catch { return { ok: false, error: "Could not reach the server.", data: {} as T }; }
}

/** Steps 1–3 of the Logo Maker: Name, Icon, Layout. Step 4 (Edit) is the editor, opened when a logo is chosen. */
export function LogoWizard() {
  const router = useRouter();
  const params = useSearchParams();
  const [d, setD] = useState<Draft>(EMPTY);
  const [ready, setReady] = useState(false);
  const [chosen, setChosen] = useState<LogoSpec | null>(null);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");
  const set = (patch: Partial<Draft>) => setD((x) => ({ ...x, ...patch }));

  // Everything read from the browser (the saved draft, ?name=, the agency name) is applied after mount, so the first draw matches the server's.
  useEffect(() => {
    let draft = EMPTY;
    // "+ Create logo" from My Logos opens ?fresh=1: a new creation, so any earlier draft (and its saved logo) is left behind.
    if (params.get("fresh")) {
      try { window.sessionStorage.removeItem(DRAFT_KEY); } catch { /* ignore */ }
      router.replace("/logo-maker/new");
    } else try { const raw = window.sessionStorage.getItem(DRAFT_KEY); if (raw) draft = { ...EMPTY, ...(JSON.parse(raw) as Partial<Draft>) }; } catch { /* ignore */ }
    const fromUrl = cleanLogoText(params.get("name"), NAME_MAX);
    if (!draft.name) draft = { ...draft, name: fromUrl || cleanLogoText(readBrand().name, NAME_MAX) };
    setD(draft);
    setReady(true);
  }, [params]);
  useEffect(() => { if (ready) try { window.sessionStorage.setItem(DRAFT_KEY, JSON.stringify(d)); } catch { /* ignore */ } }, [d, ready]);

  const nameOk = NAME_RE.test(d.name.trim());
  const canNext = d.step === 0 ? nameOk && !!d.industry : d.step === 1 ? d.textOnly || d.iconKeys.length >= 1 : !!chosen;

  const keywords = useMemo(() => [...new Set([...d.keywords, ...(d.industryText ? d.industryText.toLowerCase().split(/[,\s]+/).filter((w) => w.length >= 3) : [])])].slice(0, KW_MAX), [d.keywords, d.industryText]);
  const brief = { name: d.name.trim(), industry: d.industry || "Other", keywords, slogans: d.tagline ? [d.tagline] : [], iconKeys: d.iconKeys, paletteIds: [], tone: d.tone };

  // One creation = one saved logo. The first choice creates it and remembers its id; choosing again (Back, then another logo)
  // replaces that logo's design instead of creating another. The guard ref stops a double click from sending two creates.
  const inFlight = useRef(false);
  const send = async (url: string, method: string, body: unknown) => {
    try {
      const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), cache: "no-store" });
      const j = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string; id?: string };
      return { ok: res.ok && j.ok !== false, status: res.status, error: j.error, id: j.id };
    } catch { return { ok: false, status: 0, error: "Could not reach the server.", id: undefined }; }
  };
  const choose = async () => {
    if (!chosen || inFlight.current) return;
    inFlight.current = true;
    setSaving(true); setErr("");
    try {
      let id = d.projectId;
      if (id) {
        const cur = await api<{ logo?: { rev: number } }>(`/api/logos/${id}`);
        if (cur.ok && cur.data.logo) {
          const put = await send(`/api/logos/${id}`, "PUT", { spec: chosen, baseRev: cur.data.logo.rev });
          if (!put.ok) { setErr(put.error ?? "Could not save the logo."); return; }
          await send(`/api/logos/${id}`, "PATCH", { name: d.name.trim() });
        } else id = undefined; // deleted meanwhile: make a new one
      }
      if (!id) {
        const r = await send("/api/logos", "POST", { name: d.name.trim(), brief, spec: chosen });
        if (!r.ok || !r.id) { setErr(r.error ?? "Could not save the logo."); return; }
        id = r.id;
        set({ projectId: id });
      }
      router.push(`/logo-maker/${id}`);
    } finally { inFlight.current = false; setSaving(false); }
  };

  if (!ready) return <div className="lm" style={{ minHeight: "50vh" }}><LmStyle /></div>;

  return (
    <div className="lm">
      <LmStyle />
      <div className="page-header">
        <Link href="/logo-maker" style={{ display: "inline-flex", fontSize: "0.82rem", color: "var(--lm-text-2)", textDecoration: "none", marginBottom: 8 }}>← Back to My Logos</Link>
        <h1 className="page-title">Logo maker</h1>
        <p className="page-subtitle">Tell us your brand name, pick an icon, and choose a logo to start from.</p>
      </div>
      <Stepper step={d.step} />

      <div className="lm-card" style={{ padding: "1.2rem" }}>
        {d.step === 0 ? <StepName d={d} set={set} nameOk={nameOk} /> : null}
        {d.step === 1 ? <StepIcon d={d} set={set} keywords={keywords} /> : null}
        {d.step === 2 ? <StepLayout d={d} set={set} keywords={keywords} chosen={chosen} setChosen={setChosen} /> : null}
      </div>

      {err ? <p role="alert" style={{ color: "var(--danger, #EF4444)", fontSize: "0.82rem" }}>{err}</p> : null}
      <div className="lm-footer">
        <button type="button" className="btn btn-secondary lm-pill" disabled={d.step === 0} onClick={() => set({ step: d.step - 1 })}>Back</button>
        {d.step < 2 ? (
          <button type="button" className="btn btn-primary lm-pill" disabled={!canNext} onClick={() => set({ step: d.step + 1 })}>Continue</button>
        ) : (
          <button type="button" className="btn btn-primary lm-pill" disabled={!canNext || saving} onClick={choose}>{saving ? "Opening the editor…" : chosen ? "Continue to edit" : "Choose a logo to continue"}</button>
        )}
      </div>
    </div>
  );
}

// ─── Step 1: name ───────────────────────────────────────────────────────────

function StepName({ d, set, nameOk }: { d: Draft; set: (p: Partial<Draft>) => void; nameOk: boolean }) {
  const [round, setRound] = useState(0);
  const [ai, setAi] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const ideas = useMemo(() => [...ai, ...builtinSlogans(d.industry || "Other", d.keywords, d.tone, 6)].filter((s, i, a) => a.indexOf(s) === i).slice(round % 3, (round % 3) + 5), [d.industry, d.keywords, d.tone, ai, round]);
  const suggest = async () => {
    setBusy(true);
    const r = await api<{ slogans?: string[] }>("/api/logos/suggest", { kind: "slogans", name: d.name, industry: d.industry || "Other", keywords: d.keywords, tone: d.tone });
    setBusy(false);
    if (r.ok && r.data.slogans?.length) setAi(r.data.slogans);
    setRound((n) => n + 1);
  };
  return (
    <div style={{ display: "grid", gap: "1.1rem", maxWidth: 640 }}>
      <div>
        <label style={lab} htmlFor="lg-name">Brand name *</label>
        <input id="lg-name" className="input" style={{ width: "100%", boxSizing: "border-box" }} maxLength={NAME_MAX} value={d.name} aria-invalid={!!d.name && !nameOk} onChange={(e) => set({ name: e.target.value })} placeholder="e.g. Cluvex" />
        {d.name && !nameOk ? <p role="alert" style={{ ...hint, color: "var(--danger, #EF4444)" }}>Use 1–{NAME_MAX} letters, numbers or spaces (and &amp; . - &apos;).</p> : <p style={hint}>{NAME_MAX} characters at most. Any language works.</p>}
      </div>
      <div>
        <label style={lab} htmlFor="lg-tag">Tagline <span style={{ fontWeight: 400, color: "var(--lm-text-2)" }}>(optional)</span></label>
        <input id="lg-tag" className="input" style={{ width: "100%", boxSizing: "border-box" }} maxLength={TAG_MAX} value={d.tagline} onChange={(e) => set({ tagline: e.target.value })} placeholder="e.g. Growth, simplified" />
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 8, alignItems: "center" }}>
          <span style={hint}>Ideas:</span>
          {ideas.map((s) => <button key={s} type="button" style={chip(d.tagline === s)} onClick={() => set({ tagline: s })}>{s}</button>)}
          <button type="button" className="btn btn-ghost" onClick={() => setRound((n) => n + 1)}>More</button>
          <button type="button" className="btn btn-ghost" disabled={busy} onClick={suggest}>{busy ? "Thinking…" : "Suggest with AI"}</button>
        </div>
        <div role="group" aria-label="Tagline tone" style={{ display: "flex", gap: 6, marginTop: 8, flexWrap: "wrap", alignItems: "center" }}>
          <span style={hint}>Tone:</span>
          {TONES.map((t) => <button key={t} type="button" style={chip(d.tone === t)} aria-pressed={d.tone === t} onClick={() => set({ tone: t })}>{t[0].toUpperCase() + t.slice(1)}</button>)}
        </div>
      </div>
      <div>
        <label style={lab} htmlFor="lg-ind">Industry *</label>
        <select id="lg-ind" className="input" style={{ width: "100%" }} value={d.industry} onChange={(e) => set({ industry: e.target.value })}>
          <option value="">Select your industry</option>
          {INDUSTRIES.map((i) => <option key={i.name}>{i.name}</option>)}
        </select>
        <label style={{ ...lab, marginTop: 10 }} htmlFor="lg-ind-free">Or describe it in a few words <span style={{ fontWeight: 400, color: "var(--lm-text-2)" }}>(optional)</span></label>
        <input id="lg-ind-free" className="input" style={{ width: "100%", boxSizing: "border-box" }} maxLength={40} value={d.industryText} onChange={(e) => set({ industryText: cleanLogoText(e.target.value, 40) })} placeholder="e.g. organic coffee roaster" />
        <p style={hint}>The industry and these words decide which icons we suggest next.</p>
      </div>
    </div>
  );
}

// ─── Step 2: icon ───────────────────────────────────────────────────────────

function StepIcon({ d, set, keywords }: { d: Draft; set: (p: Partial<Draft>) => void; keywords: string[] }) {
  const [q, setQ] = useState("");
  const [group, setGroup] = useState("");
  const [more, setMore] = useState(96);
  const [msg, setMsg] = useState("");
  const [kw, setKw] = useState("");
  const [busy, setBusy] = useState(false);
  const suggested = useMemo(() => rankIcons(d.industry || "Other", keywords, 16), [d.industry, keywords]);
  const all = useMemo(() => (q || group ? searchIcons(q, group) : rankIcons(d.industry || "Other", keywords)), [q, group, d.industry, keywords]);
  const toggle = (key: string) => {
    if (d.iconKeys.includes(key)) { set({ iconKeys: d.iconKeys.filter((k) => k !== key) }); setMsg(""); return; }
    if (d.iconKeys.length >= ICON_MAX) { setMsg(`Choose up to ${ICON_MAX} icons. Remove one first.`); return; }
    setMsg(""); set({ iconKeys: [...d.iconKeys, key], textOnly: false });
  };
  const addKw = (raw: string) => { const w = cleanLogoText(raw, 24).toLowerCase(); if (w.length >= 2) set({ keywords: [...new Set([...d.keywords, w])].slice(0, KW_MAX) }); setKw(""); };
  const suggestKw = async () => {
    setBusy(true);
    const r = await api<{ keywords?: string[] }>("/api/logos/suggest", { kind: "keywords", name: d.name, industry: d.industry || "Other", keywords: d.keywords });
    setBusy(false);
    const list = r.ok && r.data.keywords?.length ? r.data.keywords : builtinKeywords(d.industry || "Other", d.name);
    set({ keywords: [...new Set([...d.keywords, ...list.map((w) => w.toLowerCase())])].slice(0, KW_MAX) });
  };
  const tile = (key: string) => {
    const on = d.iconKeys.includes(key);
    return (
      <button key={key} type="button" aria-pressed={on} title={iconLabel(key)} onClick={() => toggle(key)} style={{ width: 84, display: "grid", justifyItems: "center", gap: 3, padding: "8px 4px", borderRadius: 14, cursor: "pointer", background: on ? "var(--lm-tint)" : "var(--lm-surface)", color: "var(--lm-text)", border: on ? "2px solid var(--lm-accent)" : "1px solid var(--lm-border)" }}>
        <IconGlyph iconKey={key} size={32} />
        <span style={{ fontSize: "0.62rem", color: "var(--lm-text-2)", maxWidth: 76, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{iconLabel(key)}</span>
      </button>
    );
  };
  return (
    <div style={{ display: "grid", gap: "1rem" }}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        <strong>Pick an icon for {d.name || "your brand"}: {d.iconKeys.length} of {ICON_MAX} selected</strong>
        <button type="button" style={chip(d.textOnly)} aria-pressed={d.textOnly} onClick={() => set({ textOnly: !d.textOnly, iconKeys: !d.textOnly ? [] : d.iconKeys })}>No icon (name only)</button>
      </div>
      {msg ? <p role="status" style={{ ...hint, color: "var(--warning, #EAB308)", margin: 0 }}>{msg}</p> : null}
      <div>
        <label style={lab} htmlFor="lg-kw">Describe the brand in a few words <span style={{ fontWeight: 400, color: "var(--lm-text-2)" }}>(optional, up to {KW_MAX})</span></label>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 6 }}>{d.keywords.map((k) => <button key={k} type="button" style={chip(true)} aria-label={`Remove ${k}`} onClick={() => set({ keywords: d.keywords.filter((x) => x !== k) })}>{k} ✕</button>)}</div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <input id="lg-kw" className="input" style={{ flex: 1, minWidth: 180 }} value={kw} maxLength={24} placeholder="Type a word and press Enter" onChange={(e) => setKw(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === ",") { e.preventDefault(); addKw(kw); } }} />
          <button type="button" className="btn btn-secondary lm-pill" disabled={!kw.trim()} onClick={() => addKw(kw)}>Add</button>
          <button type="button" className="btn btn-secondary lm-pill" disabled={busy} onClick={suggestKw}>{busy ? "…" : "Suggest words"}</button>
        </div>
        <p style={hint}>Suggestions may use your configured AI provider.</p>
      </div>
      <div>
        <div style={{ ...lab }}>Suggested for you</div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>{suggested.map((i) => tile(i.key))}</div>
      </div>
      <div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 8 }}>
          <input className="input" aria-label="Search icons" placeholder={`Search ${ICONS.length} icons`} value={q} onChange={(e) => { setQ(e.target.value); setMore(96); }} style={{ flex: 1, minWidth: 180 }} />
          <select className="input" aria-label="Icon category" value={group} onChange={(e) => { setGroup(e.target.value); setMore(96); }}><option value="">All categories</option>{ICON_GROUPS.map((g) => <option key={g.key} value={g.key}>{g.label}</option>)}</select>
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>{all.slice(0, more).map((i) => tile(i.key))}</div>
        {all.length > more ? <button type="button" className="btn btn-secondary lm-pill" style={{ marginTop: 10 }} onClick={() => setMore(more + 96)}>Show more ({all.length - more} left)</button> : null}
        {all.length === 0 ? <p style={hint}>No icons match.</p> : null}
      </div>
    </div>
  );
}

// ─── Step 3: layout ─────────────────────────────────────────────────────────

function StepLayout({ d, set, keywords, chosen, setChosen }: { d: Draft; set: (p: Partial<Draft>) => void; keywords: string[]; chosen: LogoSpec | null; setChosen: (s: LogoSpec | null) => void }) {
  const [logos, setLogos] = useState<LogoSpec[] | null>(null);
  const [customHex, setCustomHex] = useState("");
  const industry = industryByName(d.industry || "Other").name;
  const palettes = useMemo(() => palettesForColour(d.colour || CLUVEX_ORANGE), [d.colour]);

  // Generated after the first paint so the grid can show skeleton cards, then the logos, within a moment of any filter change.
  useEffect(() => {
    setLogos(null);
    const t = window.setTimeout(() => setLogos(generateLogos({ name: d.name.trim(), industry, iconKeys: d.textOnly ? [] : d.iconKeys, palettes, slogans: d.tagline ? [d.tagline] : [], seed: d.seed, styles: d.styles, max: 24 })), 30);
    return () => window.clearTimeout(t);
  }, [d.name, d.tagline, industry, d.iconKeys, d.textOnly, palettes, d.seed, d.styles, keywords]);
  useEffect(() => { setChosen(null); }, [d.seed, d.styles, d.colour, setChosen]);

  const toggleStyle = (s: StyleTag) => set({ styles: d.styles.includes(s) ? d.styles.filter((x) => x !== s) : [...d.styles, s] });
  const key = (s: LogoSpec) => `${s.seed}-${s.layout}-${s.palette.id}-${s.pairing}`;

  return (
    <div className="lm-layout">
      <aside aria-label="Filters" style={{ display: "grid", gap: "1.2rem", alignContent: "start", minWidth: 0 }}>
        <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
          <legend style={lab}>Filter by style</legend>
          <div style={{ display: "grid", gap: 8 }}>
            {STYLE_TAGS.map((s) => (
              <label key={s} style={{ display: "flex", gap: 8, alignItems: "center", fontSize: "0.88rem", cursor: "pointer" }}>
                <input type="checkbox" checked={d.styles.includes(s)} onChange={() => toggleStyle(s)} style={{ width: 16, height: 16, accentColor: "var(--lm-accent)" }} /> {STYLE_LABEL[s]}
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
          <legend style={lab}>Preferred color</legend>
          <div role="radiogroup" aria-label="Preferred colour" style={{ display: "grid", gridTemplateColumns: "repeat(4, 34px)", gap: 8 }}>
            {SWATCHES.map((s) => (
              <button key={s.key} type="button" role="radio" aria-checked={d.colour.toUpperCase() === s.hex} aria-label={s.name} title={s.name} onClick={() => set({ colour: d.colour.toUpperCase() === s.hex ? "" : s.hex })}
                style={{ width: 34, height: 34, borderRadius: 8, background: s.hex, cursor: "pointer", padding: 0, border: d.colour.toUpperCase() === s.hex ? "3px solid var(--lm-accent)" : "1px solid var(--lm-border)", boxShadow: d.colour.toUpperCase() === s.hex ? "0 0 0 2px var(--lm-surface) inset" : "none" }} />
            ))}
          </div>
          <div style={{ display: "flex", gap: 6, marginTop: 10 }}>
            <input className="input" aria-label="Custom colour as #RRGGBB" placeholder="#1F7A4D" value={customHex} maxLength={7} style={{ width: 96 }} onChange={(e) => { setCustomHex(e.target.value); if (/^#[0-9a-fA-F]{6}$/.test(e.target.value)) set({ colour: e.target.value.toUpperCase() }); }} />
            <button type="button" className="btn btn-ghost" onClick={() => { const b = readBrand().brandColour; if (b) { set({ colour: b.toUpperCase() }); setCustomHex(b); } }}>My brand</button>
          </div>
          <p style={hint}>{d.colour ? "Showing your colour on white, on a tint and reversed." : "Cluvex orange by default."}</p>
        </fieldset>
        <button type="button" className="btn btn-secondary lm-pill" onClick={() => set({ seed: d.seed + 1 })}>Shuffle</button>
      </aside>

      <section aria-label="Logos" style={{ minWidth: 0 }}>
        <h2 style={{ margin: "0 0 0.8rem", fontSize: "1.15rem" }}>Choose a logo to start from</h2>
        {logos === null ? (
          <div className="lm-grid" aria-busy="true">{Array.from({ length: 8 }, (_, i) => <div key={i} className="lm-skel" />)}</div>
        ) : logos.length === 0 ? (
          <p style={{ color: "var(--lm-text-2)" }}>We couldn&apos;t make a logo from these choices. Untick a style, or go back and try another icon or a shorter name.</p>
        ) : (
          <div className="lm-grid">
            {logos.map((s) => {
              const on = !!chosen && key(chosen) === key(s);
              return (
                <button key={key(s)} type="button" className="lm-cand" aria-pressed={on} aria-label={`${d.name} · ${describeLogo(s, d.industry)}`} onClick={() => setChosen(s)}>
                  <LogoView spec={s} previewBg={s.bg.kind === "none" ? "#FFFFFF" : undefined} label={`${d.name} · ${describeLogo(s, d.industry)}`} />
                </button>
              );
            })}
          </div>
        )}
        <p style={{ ...hint, marginTop: 12 }}>These logos are made from stock icons and shapes, so others may end up with similar ones. Check your name and logo against registered trademarks before you use them.</p>
      </section>
    </div>
  );
}
