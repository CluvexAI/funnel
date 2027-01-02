"use client";

// The website editor's Global Styles: a Colors tab (scheme, brand, foundation, advanced) and a Fonts tab. Every change restyles all pages.

import { useState, type CSSProperties } from "react";
import { EditorIcon } from "./editor-icons";
import type { GlobalStyles } from "./model";
import { COLOR_SCHEMES, DARK_FOUNDATION, LIGHT_FOUNDATION, PAGE_FONTS, hexOf, readableOn, schemePatch } from "./theme";

type Key = keyof GlobalStyles;
type Patch = Partial<GlobalStyles>;

export function GlobalStylesPanel({ global, onChange }: { global: GlobalStyles; onChange: (patch: Patch) => void }) {
  const [tab, setTab] = useState<"colors" | "fonts">("colors");
  const [menu, setMenu] = useState(false);
  const [advanced, setAdvanced] = useState(false);
  const mode = global.scheme ?? "auto";
  const primary = hexOf(global.buttonBg) ?? "#2563EB";
  const secondary = hexOf(global.secondary) ?? "#7C3AED";
  const accent = hexOf(global.accent) ?? "#06B6D4";
  const current = COLOR_SCHEMES.find((s) => s.primary === primary && s.secondary === secondary && s.accent === accent);

  const setMode = (next: "auto" | "light" | "dark") => {
    if (next === "light") onChange({ scheme: next, ...LIGHT_FOUNDATION });
    else if (next === "dark") onChange({ scheme: next, ...DARK_FOUNDATION });
    else onChange({ scheme: next, text: readableOn(global.pageBg), heading: readableOn(global.pageBg) });
  };
  /** In Auto the text follows the background so it can always be read. */
  const setBackground = (pageBg: string) => onChange(mode === "auto" ? { pageBg, text: readableOn(pageBg), heading: readableOn(pageBg) } : { pageBg });

  const row = (label: string, hint: string, value: string, onColor: (v: string) => void, on?: { key: Key; value: string; bg: string }) => (
    <div key={label} style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 10 }}>
      <label style={{ ...swatch, background: value }} title={`Change ${label.toLowerCase()}`}>
        <input type="color" aria-label={`${label} colour`} value={hexOf(value) ?? "#000000"} onChange={(e) => onColor(e.target.value.toUpperCase())} style={hidden} />
      </label>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: "0.8rem", color: "var(--text-primary)" }}>{label}</div>
        <div style={{ fontSize: "0.68rem", color: "var(--text-muted)" }}>{hint}</div>
      </div>
      {on && (
        <>
          <label style={{ ...swatch, background: value, color: on.value, display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 800, fontSize: "0.78rem" }} title={`Text colour on ${label.toLowerCase()}`}>
            A
            <input type="color" aria-label={`Text colour on ${label.toLowerCase()}`} value={hexOf(on.value) ?? "#FFFFFF"} onChange={(e) => onChange({ [on.key]: e.target.value.toUpperCase() })} style={hidden} />
          </label>
          <button type="button" onClick={() => onChange({ [on.key]: readableOn(on.bg) })} title="Pick the readable text colour" style={{ border: "none", background: "none", color: "var(--accent-light)", fontSize: "0.66rem", cursor: "pointer", padding: 0 }}>AUTO</button>
        </>
      )}
      <span style={{ width: 58, textAlign: "right", fontSize: "0.66rem", fontFamily: "monospace", color: "var(--text-secondary)" }}>{hexOf(value) ?? "—"}</span>
    </div>
  );

  const font = (label: string, value: string, onPick: (stack: string) => void, inherit?: string) => (
    <div style={{ marginBottom: 12 }}>
      <div style={heading}>{label}</div>
      <select aria-label={label} value={value} onChange={(e) => onPick(e.target.value)} style={select}>
        {inherit && <option value="">{inherit}</option>}
        {value && !PAGE_FONTS.some((f) => f.stack === value) && <option value={value}>Current font</option>}
        {PAGE_FONTS.map((f) => <option key={f.name} value={f.stack}>{f.name}</option>)}
      </select>
    </div>
  );

  return (
    <div style={{ padding: 12 }}>
      <div role="tablist" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 3, padding: 3, borderRadius: 10, background: "var(--bg-elevated)", marginBottom: 12 }}>
        {(["colors", "fonts"] as const).map((t) => (
          <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => setTab(t)} style={{ padding: "7px 0", borderRadius: 8, border: "none", cursor: "pointer", fontSize: "0.8rem", fontWeight: 600, background: tab === t ? "var(--bg-panel)" : "transparent", color: tab === t ? "var(--text-primary)" : "var(--text-muted)" }}>{t === "colors" ? "Colors" : "Fonts"}</button>
        ))}
      </div>

      {tab === "fonts" ? (
        <>
          {font("HEADING FONT", global.headingFont ?? "", (v) => onChange({ headingFont: v }), "Same as body")}
          {font("BODY FONT", global.font, (v) => onChange({ font: v }))}
          <div style={heading}>CORNER ROUNDNESS</div>
          <input type="range" min={0} max={32} aria-label="Corner roundness" value={parseInt(global.radius, 10) || 0} onChange={(e) => onChange({ radius: `${e.target.value}px` })} style={{ width: "100%" }} />
          <div style={{ fontSize: "0.68rem", color: "var(--text-muted)" }}>{global.radius}</div>
          <div style={{ marginTop: 14, padding: 14, borderRadius: 10, background: global.pageBg, color: global.text, fontFamily: global.font, border: "1px solid var(--border)" }}>
            <div style={{ fontFamily: global.headingFont || global.font, color: global.heading ?? global.text, fontSize: "1.2rem", fontWeight: 800 }}>Your heading looks like this</div>
            <div style={{ fontSize: "0.8rem" }}>And your body text looks like this.</div>
          </div>
        </>
      ) : (
        <>
          <div style={heading}>COLOR SCHEME</div>
          <div style={{ position: "relative", marginBottom: 14 }}>
            <button type="button" aria-expanded={menu} onClick={() => setMenu((v) => !v)} style={{ ...select, display: "flex", alignItems: "center", gap: 6, cursor: "pointer", textAlign: "left" }}>
              {[primary, secondary, accent, "#64748B", hexOf(global.text) ?? "#0F172A", hexOf(global.pageBg) ?? "#FFFFFF"].map((c, i) => <span key={i} aria-hidden style={{ ...dot, background: c }} />)}
              <span style={{ flex: 1, marginLeft: 4 }}>{current?.name ?? "Custom"}</span>
              <span aria-hidden>⌄</span>
            </button>
            {menu && (
              <div style={{ position: "absolute", left: 0, right: 0, top: "calc(100% + 4px)", zIndex: 5, padding: 4, borderRadius: 10, border: "1px solid var(--border)", background: "var(--bg-panel)", boxShadow: "0 16px 40px rgba(0,0,0,0.4)" }}>
                {COLOR_SCHEMES.map((s) => (
                  <button key={s.key} type="button" onClick={() => { onChange(schemePatch(s)); setMenu(false); }} style={{ display: "flex", alignItems: "center", gap: 6, width: "100%", padding: "7px 8px", border: "none", borderRadius: 7, background: current?.key === s.key ? "var(--accent-glow)" : "transparent", color: "var(--text-primary)", fontSize: "0.78rem", cursor: "pointer", textAlign: "left" }}>
                    {[s.primary, s.secondary, s.accent].map((c) => <span key={c} aria-hidden style={{ ...dot, background: c }} />)}
                    <span style={{ marginLeft: 4 }}>{s.name}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div style={heading}>BRAND</div>
          {row("Primary", "Buttons & primary actions", primary, (v) => onChange({ buttonBg: v, buttonText: readableOn(v) }), { key: "buttonText", value: global.buttonText, bg: primary })}
          {row("Secondary", "Secondary accents", secondary, (v) => onChange({ secondary: v, secondaryText: readableOn(v) }), { key: "secondaryText", value: global.secondaryText ?? readableOn(secondary), bg: secondary })}
          {row("Accent", "Links & highlights", accent, (v) => onChange({ accent: v, accentText: readableOn(v) }), { key: "accentText", value: global.accentText ?? readableOn(accent), bg: accent })}

          <div style={{ display: "flex", alignItems: "center", margin: "14px 0 4px" }}>
            <span style={{ ...heading, flex: 1, marginBottom: 0 }}>FOUNDATION</span>
            <div role="group" aria-label="Foundation mode" style={{ display: "flex", border: "1px solid var(--border)", borderRadius: 8, padding: 2 }}>
              {(["auto", "light", "dark"] as const).map((m) => (
                <button key={m} type="button" aria-pressed={mode === m} onClick={() => setMode(m)} style={{ border: "none", borderRadius: 6, padding: "3px 8px", fontSize: "0.68rem", fontWeight: 700, cursor: "pointer", textTransform: "capitalize", background: mode === m ? "var(--accent)" : "transparent", color: mode === m ? "#fff" : "var(--text-muted)" }}>{m}</button>
              ))}
            </div>
          </div>
          <div style={{ fontSize: "0.68rem", color: "var(--text-muted)", marginBottom: 10 }}>Each section&apos;s text flips to stay readable on its own background.</div>
          {row("Text", "Body text & headings", global.text, (v) => onChange({ text: v }))}
          {row("Headings", "Heading text", global.heading ?? global.text, (v) => onChange({ heading: v }))}
          {row("Background", "Page background", global.pageBg, setBackground)}
          {row("Borders", "Borders & dividers", global.border ?? "#64748B", (v) => onChange({ border: v }))}

          <button type="button" aria-expanded={advanced} onClick={() => setAdvanced((v) => !v)} style={{ ...heading, border: "none", background: "none", padding: 0, cursor: "pointer", marginTop: 6 }}>{advanced ? "⌄" : "›"} ADVANCED</button>
          {advanced && (
            <>
              {row("Surface", "Cards & wells", global.surface ?? "#CBD5E1", (v) => onChange({ surface: v }))}
              {row("Destructive", "Errors & deletion", global.destructive ?? "#EF4444", (v) => onChange({ destructive: v }))}
            </>
          )}
          <button
            type="button"
            onClick={() => onChange({ ...schemePatch(COLOR_SCHEMES[0]), ...LIGHT_FOUNDATION, scheme: "auto", surface: undefined, border: undefined, destructive: undefined, headingFont: undefined })}
            style={{ ...select, display: "flex", alignItems: "center", justifyContent: "center", gap: 8, cursor: "pointer", marginTop: 8 }}
          >
            <EditorIcon name="undo" size={14} /> Reset to default
          </button>
        </>
      )}
    </div>
  );
}

const heading: CSSProperties = { fontSize: "0.7rem", fontWeight: 800, letterSpacing: "0.04em", color: "var(--text-muted)", marginBottom: 8, display: "block" };
const swatch: CSSProperties = { position: "relative", width: 28, height: 28, borderRadius: 7, border: "1px solid var(--border)", cursor: "pointer", flexShrink: 0, overflow: "hidden" };
const hidden: CSSProperties = { position: "absolute", inset: 0, opacity: 0, width: "100%", height: "100%", cursor: "pointer" };
const dot: CSSProperties = { width: 18, height: 18, borderRadius: 5, border: "1px solid var(--border)", flexShrink: 0 };
const select: CSSProperties = { width: "100%", padding: "8px 10px", borderRadius: 8, border: "1px solid var(--border)", background: "var(--bg-panel)", color: "var(--text-primary)", fontSize: "0.8rem", boxSizing: "border-box" };
