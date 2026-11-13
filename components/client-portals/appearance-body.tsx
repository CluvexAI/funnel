"use client";

/**
 * Store Studio → Appearance (the pickers). One scrolling column, top to bottom:
 *   Colour accent · Template (150 looks) · Fine-tune: Layout · Finish · Background · Premium themes · Classic themes ·
 *   Heading font · Body font · Text size · Headline size.
 * Every choice writes into the one StoreAppearance object (autosaved by the studio) and restyles the live preview.
 */

import { useEffect } from "react";
import {
  DEFAULT_APPEARANCE,
  FINISHES,
  FONTS,
  googleFontsHref,
  LAYOUTS,
  PALETTES,
  type AppearancePalette,
  type StoreAppearance,
} from "@/lib/client-portals/appearance";
import { CUSTOM_BACKGROUND_PREFIX, makeCustomBackground, resolveStoreBackground } from "@/lib/client-portals/backgrounds";
import { STORE_TEMPLATES, type StoreTemplate } from "@/lib/client-portals/store-templates";

const INDIGO = "#818CF8";
const SEL_BG = "rgba(99,102,241,0.16)";
const IDLE_BG = "rgba(255,255,255,0.03)";
const IDLE_BORDER = "1px solid rgba(255,255,255,0.08)";

/** The accent row — a violet-first swatch set, in the order the gallery shows them. */
export const ACCENT_SWATCHES = [
  { name: "Violet", color: "#8B5CF6" },
  { name: "Pink", color: "#EC4899" },
  { name: "Red", color: "#F43F5E" },
  { name: "Orange", color: "#F97316" },
  { name: "Yellow", color: "#EAB308" },
  { name: "Green", color: "#10B981" },
  { name: "Cyan", color: "#06B6D4" },
  { name: "Blue", color: "#3B82F6" },
  { name: "Purple", color: "#A855F7" },
  { name: "Dark", color: "#111827" },
];

const RAINBOW = "conic-gradient(#f00, #ff0, #0f0, #0ff, #00f, #f0f, #f00)";

// Fonts the pickers and theme names are shown in (loaded once while Appearance is open).
const PICKER_FONTS = [...FONTS.filter((f) => f.tag).map((f) => f.id), "space-grotesk"];

function Eyebrow({ children, hint }: { children: React.ReactNode; hint?: string }) {
  return (
    <div style={{ marginBottom: 10 }}>
      <div style={{ fontSize: "0.66rem", fontWeight: 800, letterSpacing: "0.09em", textTransform: "uppercase", color: "#64748B" }}>{children}</div>
      {hint ? <div style={{ fontSize: "0.7rem", color: "#475569", marginTop: 4, lineHeight: 1.45 }}>{hint}</div> : null}
    </div>
  );
}

function Check({ size = 18 }: { size?: number }) {
  return (
    <span aria-hidden="true" style={{ width: size, height: size, borderRadius: 9999, background: INDIGO, color: "#0B0C14", display: "grid", placeItems: "center", fontSize: size * 0.6, fontWeight: 900, lineHeight: 1 }}>
      ✓
    </span>
  );
}

function mixHex(a: string, b: string, t: number): string {
  const pa = /^#?([0-9a-f]{6})$/i.exec(a);
  const pb = /^#?([0-9a-f]{6})$/i.exec(b);
  if (!pa || !pb) return a;
  const na = parseInt(pa[1], 16);
  const nb = parseInt(pb[1], 16);
  const ch = (s: number) => Math.round(((na >> s) & 255) * (1 - t) + ((nb >> s) & 255) * t).toString(16).padStart(2, "0");
  return `#${ch(16)}${ch(8)}${ch(0)}`.toUpperCase();
}

// ─── Template tile ───────────────────────────────────────────────────────────

function TemplateTile({ t, selected, onSelect, onHover }: { t: StoreTemplate; selected: boolean; onSelect: () => void; onHover: (id: string | null) => void }) {
  const dark = t.tone === "dark";
  return (
    <button
      type="button"
      title={`${t.name} — ${t.badge}`}
      aria-label={`${t.name} template`}
      aria-pressed={selected}
      onClick={onSelect}
      onMouseEnter={() => onHover(t.id)}
      onMouseLeave={() => onHover(null)}
      onFocus={() => onHover(t.id)}
      onBlur={() => onHover(null)}
      style={{ position: "relative", aspectRatio: "91 / 64", padding: 0, borderRadius: 9, overflow: "hidden", cursor: "pointer", background: t.bg, border: selected ? `2px solid ${INDIGO}` : `1px solid ${dark ? "rgba(255,255,255,0.1)" : "rgba(15,23,42,0.12)"}`, boxShadow: selected ? "0 0 0 2px rgba(129,140,248,0.25)" : "none" }}
    >
      <span aria-hidden="true" style={{ position: "absolute", left: "12%", top: "16%", width: "38%", height: 4, borderRadius: 9999, background: t.primary }} />
      <span aria-hidden="true" style={{ position: "absolute", right: "12%", top: "16%", width: "20%", height: 4, borderRadius: 9999, background: mixHex(t.primary, dark ? "#FFFFFF" : "#000000", 0.45) }} />
      <span aria-hidden="true" style={{ position: "absolute", left: "12%", right: "12%", bottom: "14%", height: "20%", borderRadius: 9999, background: t.primary }} />
      {selected ? <span style={{ position: "absolute", top: 4, right: 4 }}><Check size={15} /></span> : null}
    </button>
  );
}

// ─── Theme (palette) card ────────────────────────────────────────────────────

function ThemeCard({ p, selected, onSelect }: { p: AppearancePalette; selected: boolean; onSelect: () => void }) {
  const t = p.tokens;
  const light = t.mode === "light";
  const font = FONTS.find((f) => f.id === p.font)?.stack;
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      style={{
        position: "relative", textAlign: "left", display: "flex", flexDirection: "column", gap: 9, padding: "0.7rem 0.75rem 0.65rem", borderRadius: 12, cursor: "pointer", minWidth: 0,
        border: selected ? `2px solid ${t.accent}` : light ? "1px solid rgba(15,23,42,0.1)" : "1px solid rgba(255,255,255,0.09)",
        background: light
          ? `linear-gradient(120deg, rgba(255,255,255,0.7) 0%, transparent 42%), linear-gradient(135deg, ${t.bg} 0%, ${t.surface2} 100%)`
          : `linear-gradient(135deg, ${t.surface} 0%, ${t.bg} 100%)`,
      }}
    >
      <span style={{ display: "flex", alignItems: "center", gap: 9, minWidth: 0 }}>
        <span aria-hidden="true" style={{ width: 22, height: 22, borderRadius: 9999, flexShrink: 0, background: `radial-gradient(circle at 32% 28%, ${mixHex(t.accent, "#FFFFFF", 0.45)}, ${t.accent} 65%)`, boxShadow: `0 2px 8px ${t.accent}55` }} />
        <span style={{ fontSize: "0.82rem", fontWeight: 800, color: t.text, fontFamily: font, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{p.name}</span>
      </span>
      <span aria-hidden="true" style={{ display: "flex", gap: 6 }}>
        <span style={{ flex: 1, height: 5, borderRadius: 9999, background: t.accent }} />
        <span style={{ flex: 1, height: 5, borderRadius: 9999, background: mixHex(t.accent, t.bg, 0.45) }} />
        <span style={{ flex: 1, height: 5, borderRadius: 9999, background: t.muted, opacity: 0.55 }} />
      </span>
      {selected ? <span style={{ position: "absolute", top: 7, right: 8 }}><Check size={17} /></span> : null}
    </button>
  );
}

// ─── Background tile ─────────────────────────────────────────────────────────

function BgTile({ name, css, selected, onSelect, children }: { name: string; css: string; selected: boolean; onSelect?: () => void; children?: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      style={{ position: "relative", padding: 0, borderRadius: 10, overflow: "hidden", cursor: "pointer", border: selected ? `2px solid ${INDIGO}` : "1px solid rgba(255,255,255,0.1)", background: "none", height: 76, textAlign: "center" }}
    >
      <span aria-hidden="true" style={{ position: "absolute", inset: 0, background: css }} />
      {children}
      <span style={{ position: "absolute", left: 0, right: 0, bottom: 0, padding: "0.35rem 0.3rem", fontSize: "0.64rem", fontWeight: 800, color: "#B4BED0", background: "linear-gradient(180deg, transparent, rgba(8,8,14,0.85))", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{name}</span>
      {selected ? <span style={{ position: "absolute", top: 5, right: 5 }}><Check size={16} /></span> : null}
    </button>
  );
}

function Wand() {
  return (
    <svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="#C7D2FE" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ position: "absolute", left: "50%", top: 20, transform: "translateX(-50%)" }}>
      <path d="M3 17 13 7" />
      <path d="m12 4 1.2-1.7L14.4 4l1.7 1.2-1.7 1.2L13.2 8l-1.2-1.6L10.3 5.2 12 4Z" />
      <path d="M16.5 10.5v2M15.5 11.5h2" />
    </svg>
  );
}

// ─── The panel ───────────────────────────────────────────────────────────────

const BG_ORDER: { id: string; name: string }[] = [
  { id: "fx-aurora", name: "Aurora" },
  { id: "fx-glow", name: "Glow" },
  { id: "mesh", name: "Mesh" },
  { id: "fx-rays", name: "Rays" },
  { id: "fx-grid", name: "Grid" },
  { id: "waves", name: "Waves" },
  { id: "fx-beams", name: "Beams" },
  { id: "fx-stripes", name: "Stripes" },
  { id: "fx-spotlight", name: "Spotlight" },
  { id: "fx-orbit", name: "Orbit" },
  { id: "dots", name: "Dots" },
  { id: "fx-mandala", name: "Mandala" },
  { id: "fx-blockprint", name: "Block Print" },
  { id: "fx-vintage", name: "Vintage" },
  { id: "fx-weave", name: "Weave" },
];

export interface AppearanceBodyProps {
  appearance: StoreAppearance;
  setAppearance: React.Dispatch<React.SetStateAction<StoreAppearance>>;
  /** The accent currently in effect — tints the background previews and seeds the custom colour input. */
  accentColor: string;
  selectedTemplate: string;
  onSelectTemplate: (id: string) => void;
  /** Hovering a template previews it in the live store (null = back to the committed look). */
  onHoverTemplate: (id: string | null) => void;
}

export function AppearanceBody({ appearance, setAppearance, accentColor, selectedTemplate, onSelectTemplate, onHoverTemplate }: AppearanceBodyProps) {
  // The theme names and font pickers are shown in their own fonts.
  useEffect(() => {
    const href = googleFontsHref(PICKER_FONTS);
    if (!href) return;
    const id = "appearance-picker-fonts";
    if (document.getElementById(id)) return;
    const link = document.createElement("link");
    link.id = id;
    link.rel = "stylesheet";
    link.href = href;
    document.head.appendChild(link);
  }, []);

  const premium = PALETTES.filter((p) => p.group === "luxury" && !p.legacy);
  const classic = PALETTES.filter((p) => p.group === "classic" && !p.legacy);
  const featuredFonts = FONTS.filter((f) => f.tag);
  const customBg = appearance.background.startsWith(CUSTOM_BACKGROUND_PREFIX);
  const set = (patch: Partial<StoreAppearance>) => setAppearance((a) => ({ ...a, ...patch }));
  const bgCss = (id: string) => resolveStoreBackground(id, undefined, accentColor).css;

  const pickPalette = (p: AppearancePalette, type: "luxury" | "classic") => set({ palette: { type, id: p.id }, accent: "template" });

  const fontBtn = (value: string, label: string, stack: string | undefined, current: string, onPick: () => void) => {
    const on = current === value;
    return (
      <button key={value} type="button" onClick={onPick} aria-pressed={on} style={{ textAlign: "left", background: on ? SEL_BG : IDLE_BG, border: on ? `1px solid ${INDIGO}` : IDLE_BORDER, borderRadius: 10, padding: "0.7rem 0.8rem", cursor: "pointer", color: on ? "#C7D2FE" : "#94A3B8", fontSize: "0.82rem", fontFamily: stack, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", minWidth: 0 }}>
        {label}
      </button>
    );
  };

  const sizes = [
    { value: "small", label: "Small" },
    { value: "default", label: "Default" },
    { value: "large", label: "Large" },
    { value: "xlarge", label: "Extra large" },
  ] as const;
  const sizeRow = (current: string, onPick: (v: (typeof sizes)[number]["value"]) => void) => (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 8 }}>
      {sizes.map((s) => {
        const on = current === s.value;
        return (
          <button key={s.value} type="button" onClick={() => onPick(s.value)} aria-pressed={on} style={{ background: on ? SEL_BG : IDLE_BG, border: on ? `1px solid ${INDIGO}` : IDLE_BORDER, borderRadius: 10, padding: "0.65rem 0.3rem", cursor: "pointer", color: on ? "#C7D2FE" : "#94A3B8", fontSize: "0.76rem", fontWeight: on ? 800 : 600 }}>
            {s.label}
          </button>
        );
      })}
    </div>
  );

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "1.6rem" }}>
      {/* ── Colour: the accent ─────────────────────────────────────────────── */}
      <section>
        <Eyebrow>Color — your store&apos;s accent</Eyebrow>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
          <button
            type="button"
            onClick={() => set({ accent: "template" })}
            aria-pressed={appearance.accent === "template"}
            style={{ background: appearance.accent === "template" ? "rgba(99,102,241,0.22)" : IDLE_BG, color: appearance.accent === "template" ? "#C7D2FE" : "#CBD5E1", border: appearance.accent === "template" ? `1px solid ${INDIGO}` : IDLE_BORDER, borderRadius: 9999, padding: "0.55rem 1rem", fontSize: "0.78rem", fontWeight: 800, cursor: "pointer" }}
          >
            Template default
          </button>
          {ACCENT_SWATCHES.map((a) => (
            <button
              key={a.color}
              type="button"
              title={a.name}
              aria-label={`${a.name} accent`}
              aria-pressed={appearance.accent === a.color}
              onClick={() => set({ accent: a.color })}
              style={{ width: 36, height: 36, borderRadius: 9999, background: a.color, cursor: "pointer", padding: 0, border: appearance.accent === a.color ? "3px solid #FFFFFF" : "2px solid rgba(255,255,255,0.18)", boxShadow: appearance.accent === a.color ? "0 0 0 2px rgba(129,140,248,0.5)" : "none" }}
            />
          ))}
          <label title="Custom accent colour" style={{ width: 36, height: 36, borderRadius: 9999, overflow: "hidden", border: "2px solid rgba(255,255,255,0.22)", cursor: "pointer", background: RAINBOW, display: "block" }}>
            <input type="color" aria-label="Custom accent colour" value={/^#[0-9a-f]{6}$/i.test(accentColor) ? accentColor : "#8B5CF6"} onChange={(e) => set({ accent: e.target.value.toUpperCase() })} style={{ opacity: 0, width: "100%", height: "100%", cursor: "pointer" }} />
          </label>
        </div>
      </section>

      {/* ── Template: 150 looks ────────────────────────────────────────────── */}
      <section>
        <Eyebrow>Template — {STORE_TEMPLATES.length} unique store looks</Eyebrow>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: 8 }}>
          {STORE_TEMPLATES.map((t) => (
            <TemplateTile
              key={t.id}
              t={t}
              selected={selectedTemplate === t.id}
              onHover={onHoverTemplate}
              // A template brings its own colours and canvas: the overrides below start from it again.
              onSelect={() => {
                onSelectTemplate(t.id);
                set({ accent: "template", palette: { type: "template", id: "template" }, background: "template" });
              }}
            />
          ))}
        </div>
      </section>

      {/* ── Fine-tune ──────────────────────────────────────────────────────── */}
      <section>
        <Eyebrow hint="Templates already set these — adjust only if you want to.">Fine-tune (optional)</Eyebrow>
      </section>

      <section style={{ marginTop: "-0.9rem" }}>
        <Eyebrow>Layout — restyles your whole store</Eyebrow>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
          {LAYOUTS.map((l) => {
            const on = appearance.layout === l.id;
            return (
              <button key={l.id} type="button" onClick={() => set({ layout: l.id })} aria-pressed={on} style={{ position: "relative", textAlign: "left", background: on ? SEL_BG : IDLE_BG, border: on ? `2px solid ${INDIGO}` : IDLE_BORDER, borderRadius: 14, padding: "0.7rem", cursor: "pointer", display: "flex", flexDirection: "column", gap: 7, minWidth: 0 }}>
                <div style={{ width: "100%", height: 64, borderRadius: 8, background: "rgba(0,0,0,0.28)", color: on ? "#A5B4FC" : "#64748B", padding: 6, boxSizing: "border-box", overflow: "hidden" }} dangerouslySetInnerHTML={{ __html: l.wire }} />
                <div style={{ display: "flex", alignItems: "center", gap: 7 }}>
                  <span style={{ fontSize: "0.8rem", fontWeight: 800, color: on ? "#C7D2FE" : "#FFFFFF" }}>{l.name}</span>
                  {l.id === DEFAULT_APPEARANCE.layout ? <span style={{ fontSize: "0.56rem", fontWeight: 800, letterSpacing: "0.06em", color: "#94A3B8", background: "rgba(255,255,255,0.08)", borderRadius: 9999, padding: "0.12rem 0.5rem" }}>DEFAULT</span> : null}
                </div>
                <div style={{ fontSize: "0.68rem", color: "#64748B", lineHeight: 1.4 }}>{l.desc}</div>
                {on ? <span style={{ position: "absolute", top: 8, right: 9 }}><Check size={19} /></span> : null}
              </button>
            );
          })}
        </div>
      </section>

      <section>
        <Eyebrow>Finish — the premium material &amp; texture</Eyebrow>
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {FINISHES.map((f) => {
            const on = appearance.finish === f.id;
            return (
              <button key={f.id} type="button" onClick={() => set({ finish: f.id })} aria-pressed={on} style={{ position: "relative", textAlign: "left", background: on ? SEL_BG : IDLE_BG, border: on ? `1px solid ${INDIGO}` : IDLE_BORDER, borderRadius: 12, padding: "0.8rem 1rem", cursor: "pointer" }}>
                <div style={{ fontSize: "0.88rem", fontWeight: 800, color: on ? "#C7D2FE" : "#FFFFFF" }}>{f.name}</div>
                <div style={{ fontSize: "0.74rem", color: "#64748B", marginTop: 3, lineHeight: 1.4 }}>{f.desc}</div>
                {on ? <span style={{ position: "absolute", top: "50%", right: 12, transform: "translateY(-50%)" }}><Check size={18} /></span> : null}
              </button>
            );
          })}
        </div>
      </section>

      <section>
        <Eyebrow>Background — animated, like your lead pages</Eyebrow>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 8 }}>
          <BgTile name="Auto (match finish)" css="linear-gradient(180deg, #0F1020, #0A0A12)" selected={appearance.background === "template"} onSelect={() => set({ background: "template" })}>
            <Wand />
          </BgTile>
          {BG_ORDER.map((b) => (
            <BgTile key={b.id} name={b.name} css={bgCss(b.id)} selected={appearance.background === b.id} onSelect={() => set({ background: b.id })} />
          ))}
          <BgTile name="Custom colour" css={customBg ? appearance.background.slice(CUSTOM_BACKGROUND_PREFIX.length) : RAINBOW} selected={customBg}>
            <input type="color" aria-label="Custom background colour" value={customBg ? appearance.background.slice(CUSTOM_BACKGROUND_PREFIX.length) : "#7C3AED"} onChange={(e) => set({ background: makeCustomBackground(e.target.value) })} style={{ position: "absolute", inset: 0, opacity: 0, width: "100%", height: "100%", cursor: "pointer" }} />
          </BgTile>
        </div>
      </section>

      <section>
        <Eyebrow>Premium theme — {premium.length} luxury palettes</Eyebrow>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
          {premium.map((p) => (
            <ThemeCard key={p.id} p={p} selected={appearance.palette.id === p.id} onSelect={() => pickPalette(p, "luxury")} />
          ))}
        </div>
      </section>

      <section>
        <Eyebrow>Classic themes</Eyebrow>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
          {classic.map((p) => (
            <ThemeCard key={p.id} p={p} selected={appearance.palette.id === p.id} onSelect={() => pickPalette(p, "classic")} />
          ))}
        </div>
      </section>

      <section>
        <Eyebrow>Heading font</Eyebrow>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
          {fontBtn("template", "Theme default", undefined, appearance.fonts.heading, () => set({ fonts: { ...appearance.fonts, heading: "template" } }))}
          {featuredFonts.map((f) => fontBtn(f.id, `${f.name} (${f.tag})`, f.stack, appearance.fonts.heading, () => set({ fonts: { ...appearance.fonts, heading: f.id } })))}
        </div>
      </section>

      <section>
        <Eyebrow>Body font</Eyebrow>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
          {fontBtn("template", "Theme default", undefined, appearance.fonts.body, () => set({ fonts: { ...appearance.fonts, body: "template" } }))}
          {featuredFonts.map((f) => fontBtn(f.id, `${f.name} (${f.tag})`, f.stack, appearance.fonts.body, () => set({ fonts: { ...appearance.fonts, body: f.id } })))}
        </div>
      </section>

      <section>
        <Eyebrow>Text size — scales all body text</Eyebrow>
        {sizeRow(appearance.sizes.text, (v) => set({ sizes: { ...appearance.sizes, text: v } }))}
      </section>

      <section>
        <Eyebrow>Headline size — scales all headings</Eyebrow>
        {sizeRow(appearance.sizes.heading, (v) => set({ sizes: { ...appearance.sizes, heading: v } }))}
      </section>
    </div>
  );
}
