"use client";

// The Design tab, shared. It was the Lead Magnet editor's Design tab; it now knows nothing about the page it designs, so the Lead Magnet editor and the
// reseller offer editor both use it: accent swatches, template gallery, the aurora switch, and the advanced background colour of each band and card.
// The page passes its own bands, cards, templates and values. For an offer there can also be extra accents, extra switches and template category tabs;
// without them the markup is exactly what the Lead Magnet tab always had (components/design/__tests__ keeps a copy of the old tab and compares).

import { useRef, useState } from "react";
import { ACCENTS, accentKeyOf } from "@/components/funnel/accents";

export interface DesignTint { color: string; alpha: number }
export interface DesignValue {
  templateKey: string;
  accentColor: string;
  aurora: boolean;
  bandBg: Record<string, DesignTint | null | undefined>;
  cardBg: Record<string, DesignTint | null | undefined>;
  /** Extra accents and extra switches of a page (an offer has a second and a third accent), read and written by their key. */
  [extra: string]: unknown;
}
export interface DesignTemplate { key: string; name: string; category?: string; bg: string; light?: boolean }
interface Row { key: string; label: string; hint?: string }

export interface DesignPanelProps {
  value: DesignValue;
  onChange: (v: DesignValue) => void;
  templates: DesignTemplate[];
  /** Full-width bands whose background can be set. */
  bands: Row[];
  /** Cards and bars whose background can be set. */
  cards: Row[];
  /** CSS variables set on the panel root so the swatches and the template bars follow the chosen accent. */
  cssVars?: React.CSSProperties;
  extraAccents?: Row[];
  extraToggles?: Row[];
  /** When given, the templates show in category tabs (in this order); otherwise one grid. */
  templateCategories?: string[];
  /** Shown at the very top (for example a "Match reference" button). */
  header?: React.ReactNode;
}

export function Toggle({ on, onChange, id }: { on: boolean; onChange: (v: boolean) => void; id: string }) {
  return (
    <button id={id} role="switch" aria-checked={on} className={`toggle-track${on ? " on" : ""}`} onClick={() => onChange(!on)}>
      <span className="toggle-knob" />
    </button>
  );
}

const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;

/** One accent picker: the registry swatches (arrow keys move between them) and a free colour. */
function AccentPicker({ value, onPick, name, id = "accent", free = false }: { value: string; onPick: (v: string) => void; name: string; id?: string; free?: boolean }) {
  const selected = accentKeyOf(value);
  const refs = useRef<Array<HTMLButtonElement | null>>([]);
  const [hex, setHex] = useState(HEX.test(value) ? value : "");
  const onKey = (e: React.KeyboardEvent, i: number) => {
    const step = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    refs.current[(i + step + ACCENTS.length) % ACCENTS.length]?.focus();
  };
  return (
    <>
      <div role="group" aria-label={`${name} colour`} style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
        {ACCENTS.map((a, i) => {
          const on = selected === a.key;
          return (
            <button
              key={a.key}
              ref={(el) => { refs.current[i] = el; }}
              id={`${id}-${a.key}`}
              title={a.label}
              aria-label={`${name} colour: ${a.label}`}
              aria-pressed={on}
              onClick={() => onPick(a.key === "neutral" ? "neutral" : a.hex)}
              onKeyDown={(e) => onKey(e, i)}
              style={{
                width: 30,
                height: 30,
                borderRadius: "50%",
                background: a.swatch,
                border: a.key === "neutral" ? "1px solid rgba(255,255,255,0.12)" : "none",
                cursor: "pointer",
                boxShadow: on ? `0 0 0 2px var(--bg-panel, #0b0b12), 0 0 0 4px #fff` : "none",
                transition: "transform 0.15s",
              }}
              onMouseEnter={(e) => (e.currentTarget.style.transform = "scale(1.08)")}
              onMouseLeave={(e) => (e.currentTarget.style.transform = "scale(1)")}
            />
          );
        })}
      </div>
      {free ? (
        <div style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 8 }}>
          <input aria-label={`${name} custom colour`} type="color" value={HEX.test(value) && value.length === 7 ? value : "#c6f432"} onChange={(e) => { setHex(e.target.value); onPick(e.target.value.toUpperCase()); }} style={{ width: 34, height: 28, padding: 0, border: "1px solid var(--border)", borderRadius: 6, background: "none" }} />
          <input aria-label={`${name} hex`} className="input" value={hex} placeholder="#C6F432" onChange={(e) => { setHex(e.target.value); if (HEX.test(e.target.value.trim())) onPick(e.target.value.trim().toUpperCase()); }} style={{ width: 100, fontSize: "0.78rem" }} />
        </div>
      ) : null}
    </>
  );
}

export function DesignPanel({ value, onChange, templates, bands, cards, cssVars, extraAccents = [], extraToggles = [], templateCategories, header }: DesignPanelProps) {
  const set = (patch: Partial<DesignValue>) => onChange({ ...value, ...patch });
  const setTint = (key: string, kind: "band" | "card", tint: DesignTint | null) =>
    set(kind === "band" ? { bandBg: { ...value.bandBg, [key]: tint } } : { cardBg: { ...value.cardBg, [key]: tint } });
  const [cat, setCat] = useState(templateCategories?.[0] ?? "");

  const eyebrow: React.CSSProperties = { fontSize: "0.7rem", fontWeight: 700, letterSpacing: "0.12em", textTransform: "uppercase", color: "var(--text-muted)", margin: "1rem 0 0.6rem" };
  const rows = [...bands.map((r) => ({ ...r, kind: "band" as const })), ...cards.map((r) => ({ ...r, kind: "card" as const }))];
  const shown = templateCategories ? templates.filter((t) => t.category === cat) : templates;

  return (
    <div style={cssVars}>
      {header}
      <div style={{ ...eyebrow, marginTop: 0 }}>Accent</div>
      <AccentPicker value={value.accentColor} onPick={(v) => set({ accentColor: v })} name="Accent" free={extraAccents.length > 0} />

      {extraAccents.map((a) => (
        <div key={a.key}>
          <div style={eyebrow}>{a.label}</div>
          <AccentPicker value={String(value[a.key] ?? "")} onPick={(v) => set({ [a.key]: v })} name={a.label} id={`accent-${a.key}`} free />
          {a.hint ? <div style={{ fontSize: "0.7rem", color: "var(--text-muted)", marginTop: 6 }}>{a.hint}</div> : null}
        </div>
      ))}

      <div style={eyebrow}>Template</div>
      {templateCategories ? (
        <div role="tablist" aria-label="Template categories" style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 8 }}>
          {templateCategories.map((c) => (
            <button key={c} role="tab" aria-selected={cat === c} type="button" onClick={() => setCat(c)} className={cat === c ? "btn-primary" : "btn-secondary"} style={{ fontSize: "0.72rem", padding: "3px 9px", textTransform: "capitalize" }}>{c}</button>
          ))}
        </div>
      ) : null}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: "7px" }}>
        {shown.map((tmpl) => {
          const on = value.templateKey === tmpl.key;
          return (
            <button
              key={tmpl.key}
              id={`template-select-${tmpl.key}`}
              onClick={() => set({ templateKey: tmpl.key })}
              aria-label={`Select template: ${tmpl.name}`}
              aria-pressed={on}
              title={tmpl.name}
              style={{
                position: "relative",
                height: 50,
                borderRadius: 8,
                border: "1px solid rgba(255,255,255,0.08)",
                background: tmpl.bg,
                cursor: "pointer",
                padding: 0,
                outline: on ? "2px solid #fff" : "none",
                outlineOffset: 1,
                contentVisibility: "auto",
                containIntrinsicSize: "auto 50px",
              }}
            >
              <span aria-hidden="true" style={{ position: "absolute", left: "15%", bottom: 8, width: "70%", height: 8, borderRadius: 4, background: "var(--accent)", boxShadow: "0 2px 6px rgba(0,0,0,0.25)" }} />
            </button>
          );
        })}
      </div>

      {/* Aurora toggle */}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.75rem", marginTop: "1.1rem", padding: "0.75rem 1rem", border: "1px solid var(--border)", borderRadius: 12, background: "var(--bg-elevated)" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "0.6rem", fontSize: "0.9rem", fontWeight: 600, color: "var(--text-primary)" }}>
          <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" style={{ color: "var(--accent-light)" }}>
            <path d="M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8z M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z" />
          </svg>
          Aurora background
        </div>
        <Toggle id="aurora-toggle" on={value.aurora} onChange={(v) => set({ aurora: v })} />
      </div>
      <div style={{ fontSize: "0.72rem", color: "var(--text-muted)", lineHeight: 1.5, margin: "0.5rem 0.25rem 1rem" }}>
        Slowly shifting color glow built from your accent, so the page gently breathes. Automatically calms down for visitors who prefer reduced motion.
      </div>

      {extraToggles.map((t) => (
        <div key={t.key} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.75rem", marginBottom: "0.5rem", padding: "0.6rem 1rem", border: "1px solid var(--border)", borderRadius: 12, background: "var(--bg-elevated)" }}>
          <div title={t.hint} style={{ fontSize: "0.86rem", fontWeight: 600, color: "var(--text-primary)" }}>{t.label}</div>
          <Toggle id={`toggle-${t.key}`} on={Boolean(value[t.key])} onChange={(v) => set({ [t.key]: v })} />
        </div>
      ))}

      <details style={{ borderTop: "1px solid var(--border)", paddingTop: "0.75rem" }}>
        <summary style={{ cursor: "pointer", fontSize: "0.8125rem", fontWeight: 600, color: "var(--text-label)", marginBottom: "0.75rem" }}>
          Section backgrounds (advanced)
        </summary>
        {/* Section backgrounds */}
        <div style={{ marginBottom: "0.75rem" }}>
          <div style={{ fontSize: "0.8125rem", fontWeight: 600, color: "var(--text-label)" }}>Section backgrounds</div>
          <div style={{ fontSize: "0.7rem", color: "var(--text-muted)", margin: "0.25rem 0 0.75rem" }}>
            Give any band or card its own background color. Each starts at the template&apos;s default —
            tweak it here, or reset it back.
          </div>
          {rows.map((row) => {
            const isBand = row.kind === "band";
            const override = (isBand ? value.bandBg?.[row.key] : value.cardBg?.[row.key]) ?? null;
            // Controls edit the override; with no override they start from a neutral value.
            const effective = override ?? { color: "var(--white)", alpha: 0.5 };
            return (
              <div key={row.key} style={{ display: "flex", alignItems: "center", gap: "0.5rem", marginBottom: "0.55rem" }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: "0.775rem", fontWeight: 600, color: "var(--text-primary)" }}>{row.label}</div>
                  <div style={{ fontSize: "0.65rem", color: "var(--text-muted)" }}>
                    {isBand ? "Full-width band" : "Card / bar"}
                    {override ? "" : " · theme default"}
                  </div>
                </div>
                <input
                  type="color"
                  id={`section-color-${row.key}`}
                  aria-label={`${row.label} color`}
                  value={effective.color}
                  onChange={(e) => setTint(row.key, row.kind, { ...effective, color: e.target.value })}
                  style={{ width: "2.15rem", height: "1.75rem", padding: 0, border: "1px solid var(--border)", borderRadius: "6px", background: "none", cursor: "pointer" }}
                />
                <input
                  type="range"
                  min={0}
                  max={100}
                  id={`section-alpha-${row.key}`}
                  aria-label={`${row.label} opacity`}
                  value={Math.round(effective.alpha * 100)}
                  onChange={(e) => setTint(row.key, row.kind, { ...effective, alpha: Number(e.target.value) / 100 })}
                  style={{ width: "72px", accentColor: "var(--accent)", cursor: "pointer" }}
                />
                <button
                  type="button"
                  id={`section-reset-${row.key}`}
                  onClick={() => setTint(row.key, row.kind, null)}
                  disabled={!override}
                  style={{ fontSize: "0.65rem", padding: "0.3rem 0.55rem", borderRadius: "6px", border: "1px solid var(--border)", background: "var(--bg-elevated)", color: override ? "var(--text-secondary)" : "var(--text-muted)", cursor: override ? "pointer" : "not-allowed", opacity: override ? 1 : 0.6 }}
                >
                  Reset
                </button>
              </div>
            );
          })}
        </div>
      </details>
    </div>
  );
}
