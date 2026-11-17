"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Modal } from "@/components/websites/modal";
import { addIcon, addText, applyPalette, boxOf, duplicateLayer, moveLayer, removeLayer, updateLayer, withTagline } from "@/lib/logos/edit";
import { relayout } from "@/lib/logos/engine";
import { downloadBrandKit, downloadFaviconPack, downloadPng, downloadSvg, setAsBrandLogo } from "@/lib/logos/export-client";
import { monoSpec, reversedSpec } from "@/lib/logos/variants";
import { LOGO_FONTS, PAIRINGS, STYLE_LABEL, STYLE_TAGS, fontByKey, nearestWeight, type StyleTag } from "@/lib/logos/fonts";
import { ICON_GROUPS, iconLabel, isDuo, rankIcons, toneFor, searchIcons } from "@/lib/logos/icons";
import { CLUVEX_ORANGE, PALETTES, SWATCHES, paletteById, palettesForColour } from "@/lib/logos/palettes";
import { LAYOUT_KEYS, LAYOUT_LABEL, SHAPE_KINDS, type IconLayer, type LogoLayer, type LogoRecord, type LogoSpec, type Palette, type TextLayer } from "@/lib/logos/types";
import { LmStyle, Stepper } from "./lm";
import { IconGlyph, LogoView } from "./logo-view";

type SaveState = "saved" | "saving" | "unsaved" | "conflict" | "error";
const lab: React.CSSProperties = { display: "block", fontSize: "0.74rem", fontWeight: 600, color: "var(--text-label)", margin: "0.7rem 0 0.25rem" };
const chip = (on: boolean): React.CSSProperties => ({ padding: "0.28rem 0.7rem", borderRadius: 999, fontSize: "0.72rem", fontWeight: 700, cursor: "pointer", background: on ? "var(--accent-soft, transparent)" : "transparent", color: "var(--text-primary)", border: on ? "1px solid var(--accent)" : "1px solid var(--border)" });
const HIST = 50;

export function LogoEditor({ id }: { id: string }) {
  const [rec, setRec] = useState<LogoRecord | null | undefined>(undefined);
  // The logo and its undo history live in one object, so every change is a single pure update (safe under React's double-run in development).
  const [h, setH] = useState<{ spec: LogoSpec | null; past: LogoSpec[]; future: LogoSpec[] }>({ spec: null, past: [], future: [] });
  const { spec, past, future } = h;
  const [sel, setSel] = useState<string | null>(null);
  const [save, setSave] = useState<SaveState>("saved");
  const [bgPreview, setBgPreview] = useState<"" | "light" | "dark">("");
  const [picker, setPicker] = useState<null | { mode: "replace" | "add" }>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [msg, setMsg] = useState("");
  const [tab, setTab] = useState<"text" | "font" | "colour" | "icon" | "layout">("text");
  const [fontStyle, setFontStyle] = useState<StyleTag | "">("");
  const [hex, setHex] = useState("");
  const rev = useRef(0);
  const first = useRef<LogoSpec | null>(null);
  const last = useRef<{ key: string; at: number }>({ key: "", at: 0 });
  const drag = useRef<{ id: string; sx: number; sy: number; ox: number; oy: number; w: number } | null>(null);
  const stage = useRef<HTMLDivElement | null>(null);
  const timer = useRef<number | null>(null);

  useEffect(() => {
    let off = false;
    fetch(`/api/logos/${encodeURIComponent(id)}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { logo?: LogoRecord } | null) => { if (off) return; if (!j?.logo) { setRec(null); return; } rev.current = j.logo.rev; first.current = j.logo.spec; setRec(j.logo); setH({ spec: j.logo.spec, past: [], future: [] }); })
      .catch(() => { if (!off) setRec(null); });
    return () => { off = true; };
  }, [id]);

  /** One undoable change. Typing in a field passes a `key`, so a burst of keystrokes is one undo step. */
  const commit = useCallback((next: LogoSpec, key = "") => {
    const now = Date.now();
    const merge = !!key && last.current.key === key && now - last.current.at < 900;
    last.current = { key, at: now };
    setH((cur) => (cur.spec ? { spec: next, past: merge ? cur.past : [...cur.past.slice(-(HIST - 1)), cur.spec], future: merge ? cur.future : [] } : cur));
    setSave("unsaved");
  }, []);
  const undo = useCallback(() => {
    last.current = { key: "", at: 0 };
    setH((cur) => (cur.spec && cur.past.length ? { spec: cur.past[cur.past.length - 1], past: cur.past.slice(0, -1), future: [cur.spec, ...cur.future] } : cur));
    setSave("unsaved");
  }, []);
  const redo = useCallback(() => {
    last.current = { key: "", at: 0 };
    setH((cur) => (cur.spec && cur.future.length ? { spec: cur.future[0], past: [...cur.past, cur.spec], future: cur.future.slice(1) } : cur));
    setSave("unsaved");
  }, []);

  // Autosave about 1.5 s after the last change.
  useEffect(() => {
    if (save !== "unsaved" || !spec) return;
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(async () => {
      setSave("saving");
      try {
        const res = await fetch(`/api/logos/${id}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ spec, baseRev: rev.current }) });
        const j = (await res.json().catch(() => ({}))) as { rev?: number };
        if (res.ok && typeof j.rev === "number") { rev.current = j.rev; setSave("saved"); }
        else setSave(res.status === 409 ? "conflict" : "error");
      } catch { setSave("error"); }
    }, 1500);
    return () => { if (timer.current) window.clearTimeout(timer.current); };
  }, [spec, save, id]);

  const layer = useMemo(() => spec?.layers.find((l) => l.id === sel) ?? null, [spec, sel]);
  const patch = (p: Partial<LogoLayer>, key = "") => { if (spec && layer) commit(updateLayer(spec, layer.id, p), key ? `${layer.id}:${key}` : ""); };

  // Dragging a layer: one undo step for the whole drag.
  const startDrag = (l: LogoLayer, e: React.PointerEvent) => {
    if (!spec || !stage.current) return;
    e.preventDefault(); e.stopPropagation();
    setSel(l.id);
    const rect = stage.current.getBoundingClientRect();
    drag.current = { id: l.id, sx: e.clientX, sy: e.clientY, ox: l.x, oy: l.y, w: rect.width };
    last.current = { key: "", at: 0 };
    setH((cur) => (cur.spec ? { ...cur, past: [...cur.past.slice(-(HIST - 1)), cur.spec], future: [] } : cur));
    const move = (ev: PointerEvent) => {
      const d = drag.current;
      if (!d) return;
      const k = 1000 / d.w;
      setH((cur) => (cur.spec ? { ...cur, spec: updateLayer(cur.spec, d.id, { x: Math.round((d.ox + (ev.clientX - d.sx) * k) * 10) / 10, y: Math.round((d.oy + (ev.clientY - d.sy) * k) * 10) / 10 }) } : cur));
      setSave("unsaved");
    };
    const up = () => { drag.current = null; window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); };
    window.addEventListener("pointermove", move); window.addEventListener("pointerup", up);
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (!spec) return;
    const t = e.target as HTMLElement;
    if (t.tagName === "INPUT" || t.tagName === "SELECT" || t.tagName === "TEXTAREA") return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") { e.preventDefault(); redo(); return; }
    if (!layer) return;
    const step = e.shiftKey ? 10 : 1;
    const nudge: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    if (nudge[e.key]) { e.preventDefault(); commit(updateLayer(spec, layer.id, { x: layer.x + nudge[e.key][0], y: layer.y + nudge[e.key][1] }), `${layer.id}:nudge`); }
    if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); commit(removeLayer(spec, layer.id)); setSel(null); }
  };

  const flash = (m: string) => { setMsg(m); window.setTimeout(() => setMsg(""), 4000); };
  const run = (p: Promise<void>, ok: string) => { setMsg("Preparing…"); p.then(() => flash(ok), (e: Error) => flash(e.message || "That didn't work.")); };

  if (rec === undefined) return <p style={{ color: "var(--text-muted)" }}>Loading…</p>;
  if (!rec || !spec) return <div className="card"><p style={{ margin: 0 }}>Logo not found. <Link href="/logo-maker" style={{ color: "var(--accent)" }}>Back to My Logos</Link></p></div>;

  const choices: Palette[] = [...new Map([...rec.brief.paletteIds.map((i) => paletteById(i)), spec.palette, ...PALETTES.slice(0, 8)].filter((p): p is Palette => !!p).map((p) => [p.id, p])).values()];
  // The palette's own colours plus white and black, each once (a palette often repeats a colour, such as white as its background and text).
  const colours = [...new Map([spec.palette.primary, spec.palette.secondary, spec.palette.accent, spec.palette.ink, "#FFFFFF", "#000000"].map((c) => [c.toUpperCase(), c.toUpperCase()])).values()];
  const colourField = (label: string, value: string, onChange: (c: string) => void, key: string, allowNone = false) => (
    <div>
      <label style={lab}>{label}</label>
      <div style={{ display: "flex", gap: 4, flexWrap: "wrap", alignItems: "center" }}>
        {colours.map((c, i) => <button key={`${i}-${c}`} type="button" aria-label={`${label} ${c}`} onClick={() => onChange(c)} style={{ width: 22, height: 22, borderRadius: "50%", background: c, border: value.toUpperCase() === c.toUpperCase() ? "2px solid var(--accent)" : "1px solid var(--border)", cursor: "pointer", padding: 0 }} />)}
        {allowNone ? <button type="button" style={chip(value === "none")} onClick={() => onChange("none")}>None</button> : null}
        <input aria-label={`${label} hex`} className="input" value={value === "none" ? "" : value} placeholder="#RRGGBB" maxLength={7} style={{ width: 92 }} onChange={(e) => { if (/^#[0-9a-fA-F]{6}$/.test(e.target.value)) onChange(e.target.value.toUpperCase()); }} key={`${key}-${value}`} />
      </div>
    </div>
  );
  const range = (label: string, value: number, min: number, max: number, step: number, onChange: (n: number) => void, key: string) => (
    <div><label style={lab}>{label}: {Math.round(value * 100) / 100}</label><input type="range" aria-label={label} min={min} max={max} step={step} value={value} style={{ width: "100%" }} onChange={(e) => onChange(Number(e.target.value))} data-k={key} /></div>
  );

  const nameL = spec.layers.find((l): l is TextLayer => l.kind === "text" && l.role === "name");
  const sloganL = spec.layers.find((l): l is TextLayer => l.kind === "text" && l.role === "slogan");
  const iconL = spec.layers.find((l): l is IconLayer => l.kind === "icon");
  const stateText: Record<SaveState, string> = { saved: "Saved ✓", saving: "Saving…", unsaved: "Unsaved ●", conflict: "Changed in another tab", error: "Couldn't save" };
  const bgOf = bgPreview === "dark" ? "#111318" : bgPreview === "light" ? "#FFFFFF" : spec.bg.kind === "none" ? "#FFFFFF" : undefined;

  return (
    <div className="lm" onKeyDown={onKey}>
      <LmStyle />
      <Stepper step={3} />
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", marginBottom: 12 }}>
        <Link href="/logo-maker" style={{ fontSize: "0.82rem", color: "var(--text-secondary)", textDecoration: "none" }}>← My Logos</Link>
        <strong>{rec.name}</strong>
        <span role="status" style={{ fontSize: "0.7rem", padding: "3px 9px", borderRadius: 999, border: "1px solid var(--border)", color: save === "saved" ? "var(--emerald-400, #34D399)" : save === "conflict" || save === "error" ? "var(--danger, #EF4444)" : "var(--text-muted)" }}>{stateText[save]}</span>
        {save === "conflict" ? <button type="button" className="btn btn-secondary" onClick={() => window.location.reload()}>Reload</button> : null}
        <span style={{ flex: 1 }} />
        <button type="button" className="btn btn-secondary" onClick={undo} disabled={!past.length} title="Undo (Ctrl+Z)">↶</button>
        <button type="button" className="btn btn-secondary" onClick={redo} disabled={!future.length} title="Redo (Ctrl+Y)">↷</button>
        <button type="button" className="btn btn-secondary lm-pill" onClick={() => setConfirmReset(true)}>Reset</button>
        <details style={{ position: "relative" }}>
          <summary className="btn btn-primary lm-pill" style={{ listStyle: "none", cursor: "pointer" }}>Download ▾</summary>
          <div style={{ position: "absolute", right: 0, zIndex: 10, background: "var(--bg-elevated)", border: "1px solid var(--border)", borderRadius: 12, padding: 4, display: "grid", minWidth: 250 }}>
            <button type="button" className="btn btn-ghost" onClick={() => run(downloadSvg(spec), "SVG downloaded (text as shapes).")}>SVG (text as shapes)</button>
            {[512, 1024, 2048].map((w) => <button key={w} type="button" className="btn btn-ghost" onClick={() => run(downloadPng(spec, w), `PNG ${w}px downloaded.`)}>PNG {w}px (transparent)</button>)}
            <button type="button" className="btn btn-ghost" onClick={() => run(downloadPng(monoSpec(spec, "black"), 1024), "Black version downloaded.")}>Black version (PNG)</button>
            <button type="button" className="btn btn-ghost" onClick={() => run(downloadPng(monoSpec(spec, "white"), 1024), "White version downloaded.")}>White version (PNG)</button>
            <button type="button" className="btn btn-ghost" onClick={() => run(downloadPng(reversedSpec(spec), 1024), "Reversed version downloaded.")}>Reversed on brand colour (PNG)</button>
            <button type="button" className="btn btn-ghost" onClick={() => run(downloadFaviconPack(spec), "Favicon pack downloaded (16, 32, 180, 512).")}>Favicon pack (16 · 32 · 180 · 512)</button>
            <button type="button" className="btn btn-ghost" onClick={() => run(downloadBrandKit(spec), "Brand kit downloaded.")}>Brand kit (ZIP)</button>
            <button type="button" className="btn btn-ghost" onClick={() => void navigator.clipboard.writeText([spec.palette.primary, spec.palette.secondary, spec.palette.accent, spec.palette.ink].join(", ")).then(() => flash("Brand colours copied."))}>Copy brand colours</button>
            <button type="button" className="btn btn-ghost" onClick={() => run(setAsBrandLogo(spec), "Saved to Branding (Settings → Branding).")}>Save to Branding</button>
          </div>
        </details>
      </div>
      {msg ? <p role="status" style={{ background: "var(--bg-elevated)", border: "1px solid var(--border)", borderRadius: 8, padding: "0.45rem 0.8rem", fontSize: "0.8rem" }}>{msg}</p> : null}

      <div style={{ display: "flex", gap: 14, flexWrap: "wrap", alignItems: "flex-start" }}>
        {/* Layers */}
        <aside className="card" style={{ flex: "0 0 200px" }} aria-label="Layers">
          <strong style={{ fontSize: "0.82rem" }}>Layers</strong>
          <div style={{ display: "grid", gap: 4, marginTop: 8 }}>
            {[...spec.layers].reverse().map((l) => (
              <button key={l.id} type="button" aria-pressed={l.id === sel} onClick={() => setSel(l.id)} style={{ textAlign: "left", padding: "0.4rem 0.55rem", borderRadius: 8, cursor: "pointer", fontSize: "0.76rem", background: l.id === sel ? "var(--accent-soft, var(--bg-elevated))" : "transparent", color: "var(--text-primary)", border: l.id === sel ? "1px solid var(--accent)" : "1px solid var(--border)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {l.kind === "text" ? `✎ ${l.text}` : l.kind === "icon" ? `◆ ${iconLabel(l.iconKey)}` : `▣ ${l.shape}`}
              </button>
            ))}
          </div>
          <div style={{ display: "grid", gap: 4, marginTop: 10 }}>
            <button type="button" className="btn btn-secondary" onClick={() => { commit(addText(spec)); }}>+ Text</button>
            <button type="button" className="btn btn-secondary" onClick={() => setPicker({ mode: "add" })}>+ Icon</button>
          </div>
          <p style={{ fontSize: "0.68rem", color: "var(--text-muted)", marginTop: 10 }}>Drag on the logo to move. Arrow keys nudge (Shift = 10). Delete removes.</p>
        </aside>

        {/* Artboard */}
        <section style={{ flex: "1 1 360px", minWidth: 0 }} aria-label="Logo">
          <div ref={stage} tabIndex={0} onClick={() => setSel(null)} style={{ position: "relative", border: "1px solid var(--border)", borderRadius: 14, overflow: "hidden", touchAction: "none", outlineOffset: 2, backgroundImage: "linear-gradient(45deg, #e5e7eb 25%, transparent 25%), linear-gradient(-45deg, #e5e7eb 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #e5e7eb 75%), linear-gradient(-45deg, transparent 75%, #e5e7eb 75%)", backgroundSize: "20px 20px", backgroundPosition: "0 0, 0 10px, 10px -10px, -10px 0" }}>
            <LogoView spec={spec} previewBg={bgOf} label={`${rec.name} logo`} />
            {spec.layers.map((l) => {
              const b = boxOf(l);
              return <div key={l.id} onPointerDown={(e) => startDrag(l, e)} onClick={(e) => e.stopPropagation()} aria-hidden style={{ position: "absolute", left: `${(b.x / 1000) * 100}%`, top: `${(b.y / spec.canvas.h) * 100}%`, width: `${(b.w / 1000) * 100}%`, height: `${(b.h / spec.canvas.h) * 100}%`, cursor: "move", outline: l.id === sel ? "2px solid var(--accent)" : "1px dashed transparent", outlineOffset: 2 }} />;
            })}
          </div>
          <div style={{ display: "flex", gap: 6, marginTop: 8, flexWrap: "wrap" }}>
            <span style={{ fontSize: "0.74rem", fontWeight: 700, alignSelf: "center" }}>Preview on</span>
            {([["", "Logo"], ["light", "White"], ["dark", "Dark"]] as const).map(([k, t]) => <button key={k} type="button" style={chip(bgPreview === k)} aria-pressed={bgPreview === k} onClick={() => setBgPreview(k)}>{t}</button>)}
          </div>
        </section>

        {/* Properties */}
        <aside className="card" style={{ flex: "0 0 270px", maxHeight: "75vh", overflowY: "auto" }} aria-label="Properties">
          {!layer ? (
            <>
              <div role="tablist" aria-label="Edit" style={{ display: "flex", gap: 4, flexWrap: "wrap", marginBottom: 6 }}>
                {([["text", "Text"], ["font", "Font"], ["colour", "Color"], ["icon", "Icon"], ["layout", "Layout"]] as const).map(([k, t]) => <button key={k} type="button" role="tab" aria-selected={tab === k} style={chip(tab === k)} onClick={() => setTab(k)}>{t}</button>)}
              </div>

              {tab === "text" ? (
                <>
                  <label style={lab} htmlFor="lg-name-edit">Brand name</label>
                  <input id="lg-name-edit" className="input" style={{ width: "100%", boxSizing: "border-box" }} maxLength={40} value={nameL?.text ?? ""} onChange={(e) => { const t = e.target.value.replace(/[<>]/g, ""); if (nameL && t.trim()) commit(updateLayer(spec, nameL.id, { text: t } as Partial<LogoLayer>), "brand-name"); }} />
                  <label style={lab} htmlFor="lg-tag-edit">Tagline</label>
                  <input id="lg-tag-edit" className="input" style={{ width: "100%", boxSizing: "border-box" }} maxLength={60} placeholder="Add a tagline (optional)" value={sloganL?.text ?? ""} onChange={(e) => commit(withTagline(spec, e.target.value), "tagline")} />
                  <p style={{ fontSize: "0.7rem", color: "var(--text-muted)" }}>Changed the words? Use Layout → a layout button to centre everything again.</p>
                </>
              ) : null}

              {tab === "font" ? (
                <>
                  <label style={lab}>Style</label>
                  <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
                    <button type="button" style={chip(fontStyle === "")} onClick={() => setFontStyle("")}>All</button>
                    {STYLE_TAGS.map((t) => <button key={t} type="button" style={chip(fontStyle === t)} onClick={() => setFontStyle(t)}>{STYLE_LABEL[t]}</button>)}
                  </div>
                  <label style={lab}>Font pair</label>
                  <div style={{ display: "grid", gap: 4 }}>
                    {PAIRINGS.filter((p) => !fontStyle || p.style === fontStyle).map((p) => {
                      const f = fontByKey(p.name);
                      return <button key={p.key} type="button" aria-pressed={spec.pairing === p.key} onClick={() => commit(relayout({ ...spec, pairing: p.key }, spec.layout))} style={{ textAlign: "left", padding: "0.4rem 0.6rem", borderRadius: 10, cursor: "pointer", background: "transparent", color: "var(--text-primary)", border: spec.pairing === p.key ? "2px solid var(--accent)" : "1px solid var(--border)", fontFamily: f?.stack, fontWeight: p.nameWeight, fontSize: "1.05rem", textTransform: p.upper ? "uppercase" : "none" }}>{nameL?.text || "Brand"}<span style={{ display: "block", fontFamily: "inherit", fontWeight: 400, fontSize: "0.62rem", opacity: 0.7, textTransform: "none" }}>{f?.name} · {STYLE_LABEL[p.style]}</span></button>;
                    })}
                  </div>
                  {nameL ? (
                    <>
                      <label style={lab} htmlFor="lg-nfont">Name font</label>
                      <select id="lg-nfont" className="input" style={{ width: "100%" }} value={nameL.font} onChange={(e) => { const f = fontByKey(e.target.value); commit(updateLayer(spec, nameL.id, { font: e.target.value, weight: f ? nearestWeight(f, nameL.weight) : nameL.weight } as Partial<LogoLayer>)); }}>{LOGO_FONTS.map((f) => <option key={f.key} value={f.key}>{f.name}</option>)}</select>
                      <label style={lab} htmlFor="lg-nweight">Weight</label>
                      <select id="lg-nweight" className="input" style={{ width: "100%" }} value={nearestWeight(fontByKey(nameL.font) ?? LOGO_FONTS[0], nameL.weight)} onChange={(e) => commit(updateLayer(spec, nameL.id, { weight: Number(e.target.value) } as Partial<LogoLayer>))}>{(fontByKey(nameL.font)?.weights ?? [400, 700]).map((w) => <option key={w} value={w}>{w >= 700 ? `Bold (${w})` : w >= 500 ? `Medium (${w})` : `Regular (${w})`}</option>)}</select>
                    </>
                  ) : null}
                </>
              ) : null}

              {tab === "colour" ? (
                <>
                  <label style={lab}>Preferred colour</label>
                  <div role="radiogroup" aria-label="Preferred colour" style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                    {SWATCHES.map((sw) => <button key={sw.key} type="button" role="radio" aria-checked={spec.palette.id.startsWith("pref") && spec.palette.primary.toUpperCase() === sw.hex} aria-label={sw.name} title={sw.name} onClick={() => commit(applyPalette(spec, palettesForColour(sw.hex)[0]))} style={{ width: 28, height: 28, borderRadius: 8, background: sw.hex, cursor: "pointer", padding: 0, border: "1px solid var(--border)" }} />)}
                  </div>
                  <div style={{ display: "flex", gap: 6, marginTop: 8 }}>
                    <input className="input" aria-label="Your own colour as #RRGGBB" placeholder="#RRGGBB" value={hex} maxLength={7} style={{ width: 100 }} onChange={(e) => setHex(e.target.value)} />
                    <button type="button" className="btn btn-secondary" disabled={!/^#[0-9a-fA-F]{6}$/.test(hex)} onClick={() => commit(applyPalette(spec, palettesForColour(hex.toUpperCase())[0]))}>Use</button>
                  </div>
                  <label style={lab}>Colour sets</label>
                  <div style={{ display: "grid", gap: 4 }}>
                    {[...palettesForColour(spec.palette.primary || CLUVEX_ORANGE).slice(1), ...choices].map((p, i) => (
                      <button key={`${p.id}-${p.bg}-${i}`} type="button" aria-pressed={spec.palette.id === p.id} onClick={() => commit(applyPalette(spec, p))} style={{ display: "flex", alignItems: "center", gap: 8, padding: "0.35rem 0.5rem", borderRadius: 8, cursor: "pointer", background: "transparent", color: "var(--text-primary)", border: spec.palette.id === p.id ? "2px solid var(--accent)" : "1px solid var(--border)", fontSize: "0.74rem" }}>
                        <span aria-hidden style={{ display: "inline-flex", borderRadius: 6, overflow: "hidden", border: "1px solid var(--border)", background: p.bg }}>{[p.primary, p.secondary, p.accent, p.ink].map((c, i) => <span key={i} style={{ width: 14, height: 20, background: c }} />)}</span>{p.name}
                      </button>
                    ))}
                  </div>
                  <p style={{ fontSize: "0.7rem", color: "var(--text-muted)" }}>Select a layer on the logo to colour just that part.</p>
                </>
              ) : null}

              {tab === "icon" ? (
                <>
                  {iconL ? (
                    <>
                      <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 8 }}><span style={{ color: "var(--text-primary)" }}><IconGlyph iconKey={iconL.iconKey} size={36} /></span><button type="button" className="btn btn-secondary" onClick={() => { setSel(iconL.id); setPicker({ mode: "replace" }); }}>Change icon</button></div>
                      {colourField(isDuo(iconL.iconKey) ? "Outline colour" : "Icon colour", iconL.fill, (c) => commit(updateLayer(spec, iconL.id, { fill: c } as Partial<LogoLayer>)), "ic-t")}
                      {isDuo(iconL.iconKey) ? colourField("Second colour", iconL.tone ?? iconL.fill, (c) => commit(updateLayer(spec, iconL.id, { tone: c } as Partial<LogoLayer>)), "ic-t2") : null}
                      {range("Size", iconL.size, 20, 800, 2, (n) => commit(updateLayer(spec, iconL.id, { size: n } as Partial<LogoLayer>), "ic-size"), "ic-size")}
                      {isDuo(iconL.iconKey) ? null : range("Line weight", iconL.strokeW, 0.5, 4, 0.25, (n) => commit(updateLayer(spec, iconL.id, { strokeW: n } as Partial<LogoLayer>), "ic-w"), "ic-w")}
                    </>
                  ) : <p style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>This logo has no icon yet.</p>}
                  <button type="button" className="btn btn-secondary" style={{ marginTop: 10 }} onClick={() => setPicker({ mode: "add" })}>{iconL ? "+ Add a second icon" : "+ Add an icon"}</button>
                </>
              ) : null}

              {tab === "layout" ? (
                <>
                  <label style={lab}>Layout</label>
                  <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>{LAYOUT_KEYS.map((k) => <button key={k} type="button" style={chip(spec.layout === k)} onClick={() => { commit(relayout(spec, k)); setSel(null); }}>{LAYOUT_LABEL[k]}</button>)}</div>
                  <label style={lab}>Background</label>
                  <div style={{ display: "flex", gap: 4 }}>
                    {(["none", "solid", "gradient"] as const).map((k) => <button key={k} type="button" style={chip(spec.bg.kind === k)} onClick={() => commit({ ...spec, bg: { ...spec.bg, kind: k } })}>{k === "none" ? "Transparent" : k[0].toUpperCase() + k.slice(1)}</button>)}
                  </div>
                  {spec.bg.kind !== "none" ? colourField("Background colour", spec.bg.a, (c) => commit({ ...spec, bg: { ...spec.bg, a: c, b: spec.bg.kind === "solid" ? c : spec.bg.b } }), "bga") : null}
                  {spec.bg.kind === "gradient" ? colourField("Gradient to", spec.bg.b, (c) => commit({ ...spec, bg: { ...spec.bg, b: c } }), "bgb") : null}
                </>
              ) : null}
            </>
          ) : (
            <>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <strong style={{ fontSize: "0.82rem" }}>{layer.kind === "text" ? "Text" : layer.kind === "icon" ? "Icon" : "Shape"}</strong>
                <button type="button" className="btn btn-ghost" onClick={() => setSel(null)}>Done</button>
              </div>
              {layer.kind === "text" ? (
                <>
                  <label style={lab} htmlFor="lg-text">Text</label>
                  <input id="lg-text" className="input" style={{ width: "100%", boxSizing: "border-box" }} value={layer.text} maxLength={layer.role === "slogan" ? 60 : 40} onChange={(e) => { const t = e.target.value.replace(/[<>]/g, ""); if (t.trim()) patch({ text: t }, "text"); }} />
                  <label style={lab} htmlFor="lg-font">Font</label>
                  <select id="lg-font" className="input" style={{ width: "100%" }} value={layer.font} onChange={(e) => { const f = fontByKey(e.target.value); patch({ font: e.target.value, weight: f && !f.weights.includes(layer.weight) ? f.weights[f.weights.length - 1] : layer.weight }); }}>{LOGO_FONTS.map((f) => <option key={f.key} value={f.key}>{f.name}</option>)}</select>
                  <label style={lab} htmlFor="lg-weight">Weight</label>
                  <select id="lg-weight" className="input" style={{ width: "100%" }} value={layer.weight} onChange={(e) => patch({ weight: Number(e.target.value) })}>{(fontByKey(layer.font)?.weights ?? [400, 700]).map((w) => <option key={w} value={w}>{w >= 700 ? `Bold (${w})` : `Regular (${w})`}</option>)}</select>
                  {range("Size", layer.size, 10, 300, 1, (n) => patch({ size: n }, "size"), "size")}
                  {range("Letter spacing", layer.tracking, -5, 40, 1, (n) => patch({ tracking: n }, "track"), "track")}
                  <label style={{ ...lab, display: "flex", gap: 6, alignItems: "center" }}><input type="checkbox" checked={layer.textCase === "upper"} onChange={(e) => patch({ textCase: e.target.checked ? "upper" : "none" })} /> Capital letters</label>
                  <div style={{ display: "flex", gap: 4 }}>{(["start", "middle", "end"] as const).map((a) => <button key={a} type="button" style={chip(layer.anchor === a)} onClick={() => patch({ anchor: a })}>{a === "start" ? "Left" : a === "middle" ? "Centre" : "Right"}</button>)}</div>
                  {colourField("Colour", layer.fill, (c) => patch({ fill: c }), "tf")}
                </>
              ) : null}
              {layer.kind === "icon" ? (
                <>
                  <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 8 }}><span style={{ color: "var(--text-primary)" }}><IconGlyph iconKey={layer.iconKey} size={36} /></span><button type="button" className="btn btn-secondary" onClick={() => setPicker({ mode: "replace" })}>Change icon</button></div>
                  {colourField(isDuo(layer.iconKey) ? "Outline colour" : "Colour", layer.fill, (c) => patch({ fill: c }), "if")}
                  {isDuo(layer.iconKey) ? colourField("Second colour", layer.tone ?? layer.fill, (c) => patch({ tone: c }), "if2") : null}
                  {range("Size", layer.size, 20, 800, 2, (n) => patch({ size: n }, "isize"), "isize")}
                  {isDuo(layer.iconKey) ? null : range("Line weight", layer.strokeW, 0.5, 4, 0.25, (n) => patch({ strokeW: n }, "iw"), "iw")}
                  {range("Rotate", layer.rotate, -180, 180, 1, (n) => patch({ rotate: n }, "ir"), "ir")}
                  <label style={{ ...lab, display: "flex", gap: 6, alignItems: "center" }}><input type="checkbox" checked={layer.flip} onChange={(e) => patch({ flip: e.target.checked })} /> Flip sideways</label>
                </>
              ) : null}
              {layer.kind === "shape" ? (
                <>
                  <label style={lab} htmlFor="lg-shape">Shape</label>
                  <select id="lg-shape" className="input" style={{ width: "100%" }} value={layer.shape} onChange={(e) => patch({ shape: e.target.value as typeof layer.shape })}>{SHAPE_KINDS.map((s) => <option key={s} value={s}>{s}</option>)}</select>
                  {colourField("Fill", layer.fill, (c) => patch({ fill: c }), "sf", true)}
                  {colourField("Outline", layer.stroke, (c) => patch({ stroke: c, strokeW: layer.strokeW || 8 }), "ss", true)}
                  {range("Outline width", layer.strokeW, 0, 40, 1, (n) => patch({ strokeW: n }, "sw"), "sw")}
                  {range("Width", layer.w, 20, 900, 2, (n) => patch({ w: n }, "w"), "w")}
                  {range("Height", layer.h, 8, 900, 2, (n) => patch({ h: n }, "h"), "h")}
                  {range("Corner radius", layer.radius, 0, 300, 2, (n) => patch({ radius: n }, "r"), "r")}
                </>
              ) : null}
              <div style={{ display: "flex", gap: 4, flexWrap: "wrap", marginTop: 12 }}>
                <button type="button" className="btn btn-secondary" onClick={() => commit(moveLayer(spec, layer.id, 1))}>Forward</button>
                <button type="button" className="btn btn-secondary" onClick={() => commit(moveLayer(spec, layer.id, -1))}>Back</button>
                <button type="button" className="btn btn-secondary" disabled={layer.kind === "text" && layer.role === "name"} onClick={() => { commit(duplicateLayer(spec, layer.id)); }}>Duplicate</button>
                <button type="button" className="btn btn-secondary" disabled={layer.kind === "text" && layer.role === "name"} onClick={() => { commit(removeLayer(spec, layer.id)); setSel(null); }}>Delete</button>
              </div>
            </>
          )}
        </aside>
      </div>

      {confirmReset ? (
        <Modal title="Reset logo?" onClose={() => setConfirmReset(false)} footer={<>
          <button type="button" className="btn btn-secondary" onClick={() => setConfirmReset(false)}>Cancel</button>
          <button type="button" className="btn btn-primary" onClick={() => { if (first.current) commit(first.current); setSel(null); setConfirmReset(false); flash("Reset to the logo you started from. Undo brings your changes back."); }}>Reset logo</button>
        </>}>
          <p style={{ margin: 0 }}>Reset to the logo you started from? Your changes can still be undone.</p>
        </Modal>
      ) : null}

      {picker ? <IconPicker preferred={rec.brief.iconKeys} industry={rec.brief.industry} keywords={rec.brief.keywords} onClose={() => setPicker(null)} onPick={(key) => { if (picker.mode === "replace" && layer?.kind === "icon") commit(updateLayer(spec, layer.id, { iconKey: key, tone: isDuo(key) ? toneFor(layer.fill, spec.palette.primary, spec.palette.accent, spec.palette.secondary) : undefined } as Partial<LogoLayer>)); else commit(addIcon(spec, key)); setPicker(null); }} /> : null}
    </div>
  );
}

function IconPicker({ preferred, industry, keywords, onPick, onClose }: { preferred: string[]; industry: string; keywords: string[]; onPick: (key: string) => void; onClose: () => void }) {
  const [q, setQ] = useState("");
  const [group, setGroup] = useState("");
  const [more, setMore] = useState(90);
  const list = useMemo(() => (q || group ? searchIcons(q, group) : rankIcons(industry || "Other", keywords)), [q, group, industry, keywords]);
  const tile = (key: string) => <button key={key} type="button" title={iconLabel(key)} onClick={() => onPick(key)} style={{ width: 58, height: 58, borderRadius: 10, display: "grid", placeItems: "center", cursor: "pointer", background: "var(--bg-elevated)", color: "var(--text-primary)", border: "1px solid var(--border)" }}><IconGlyph iconKey={key} size={28} /></button>;
  return (
    <Modal title="Choose an icon" onClose={onClose} footer={<button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>}>
      {preferred.length && !q && !group ? <><div style={lab}>Your selected icons</div><div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>{preferred.map(tile)}</div></> : null}
      <div style={{ display: "flex", gap: 8, margin: "0.8rem 0", flexWrap: "wrap" }}>
        <input className="input" aria-label="Search icons" placeholder="Search icons" value={q} onChange={(e) => { setQ(e.target.value); setMore(90); }} style={{ flex: 1, minWidth: 160 }} />
        <select className="input" aria-label="Category" value={group} onChange={(e) => { setGroup(e.target.value); setMore(90); }}><option value="">All categories</option>{ICON_GROUPS.map((g) => <option key={g.key} value={g.key}>{g.label}</option>)}</select>
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>{list.slice(0, more).map((i) => tile(i.key))}</div>
      {list.length > more ? <button type="button" className="btn btn-secondary" style={{ marginTop: 10 }} onClick={() => setMore(more + 90)}>Show more</button> : null}
    </Modal>
  );
}
