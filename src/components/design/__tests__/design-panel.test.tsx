// The Design panel moved out of the Lead Magnet editor and is shared with the offer editor. This test keeps a COPY of the old Lead Magnet Design tab
// (as it was before the move) and checks the shared panel renders exactly the same markup for it: same ids, labels, styles and order.
import { describe, expect, it } from "vitest";
import { useRef } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ACCENTS, accentKeyOf } from "@/components/funnel/accents";
import { DEFAULT_PAGE_STATE, PAGE_TEMPLATES, accentVars, type BandKey, type CardKey, type PageState, type Tint } from "@/components/funnel/state";
import { DesignPanel, type DesignValue } from "../design-panel";

// ── the old tab, copied ──────────────────────────────────────────────────────
const SECTION_ROWS: Array<{ key: BandKey | CardKey; kind: "band" | "card"; label: string }> = [
  { key: "hero", kind: "band", label: "Hero band" },
  { key: "testimonials", kind: "band", label: "Testimonials band" },
  { key: "faq", kind: "band", label: "FAQ band" },
  { key: "announcement", kind: "card", label: "Announcement bar" },
  { key: "formCard", kind: "card", label: "Form card" },
  { key: "testimonialCard", kind: "card", label: "Testimonial cards" },
  { key: "faqRow", kind: "card", label: "FAQ rows" },
  { key: "eventCard", kind: "card", label: "Event / date card" },
];

function Toggle({ on, onChange, id }: { on: boolean; onChange: (v: boolean) => void; id: string }) {
  return (
    <button
      id={id}
      role="switch"
      aria-checked={on}
      className={`toggle-track${on ? " on" : ""}`}
      onClick={() => onChange(!on)}
    >
      <span className="toggle-knob" />
    </button>
  );
}

function DesignTab({ state, setState }: { state: PageState; setState: (s: PageState) => void }) {
  const setSectionTint = (key: BandKey | CardKey, kind: "band" | "card", tint: Tint | null) => {
    if (kind === "band") {
      setState({
        ...state,
        designBandBg: { ...state.designBandBg, [key]: tint } as Record<BandKey, Tint | null>,
      });
    } else {
      setState({
        ...state,
        designCardBg: { ...state.designCardBg, [key]: tint } as Record<CardKey, Tint | null>,
      });
    }
  };

  const eyebrow: React.CSSProperties = { fontSize: "0.7rem", fontWeight: 700, letterSpacing: "0.12em", textTransform: "uppercase", color: "var(--text-muted)", margin: "1rem 0 0.6rem" };
  const selectedAccent = accentKeyOf(state.designAccentColor);
  const vars = accentVars(state) as React.CSSProperties;
  const swatchRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const onSwatchKey = (e: React.KeyboardEvent, i: number) => {
    const step = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const next = (i + step + ACCENTS.length) % ACCENTS.length;
    swatchRefs.current[next]?.focus();
  };

  return (
    <div style={vars}>
      <div style={{ ...eyebrow, marginTop: 0 }}>Accent</div>
      <div role="group" aria-label="Accent colour" style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
        {ACCENTS.map((a, i) => {
          const on = selectedAccent === a.key;
          return (
            <button
              key={a.key}
              ref={(el) => { swatchRefs.current[i] = el; }}
              id={`accent-${a.key}`}
              title={a.label}
              aria-label={`Accent colour: ${a.label}`}
              aria-pressed={on}
              onClick={() => setState({ ...state, designAccentColor: a.key === "neutral" ? "neutral" : a.hex })}
              onKeyDown={(e) => onSwatchKey(e, i)}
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

      <div style={eyebrow}>Template</div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: "7px" }}>
        {PAGE_TEMPLATES.map((tmpl) => {
          const on = state.designTemplateKey === tmpl.key;
          return (
            <button
              key={tmpl.key}
              id={`template-select-${tmpl.key}`}
              onClick={() => setState({ ...state, designTemplateKey: tmpl.key })}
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
              <span
                aria-hidden="true"
                style={{
                  position: "absolute",
                  left: "15%",
                  bottom: 8,
                  width: "70%",
                  height: 8,
                  borderRadius: 4,
                  background: "var(--accent)",
                  boxShadow: "0 2px 6px rgba(0,0,0,0.25)",
                }}
              />
            </button>
          );
        })}
      </div>

      {/* Aurora toggle */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "0.75rem",
          marginTop: "1.1rem",
          padding: "0.75rem 1rem",
          border: "1px solid var(--border)",
          borderRadius: 12,
          background: "var(--bg-elevated)",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "0.6rem", fontSize: "0.9rem", fontWeight: 600, color: "var(--text-primary)" }}>
          <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" style={{ color: "var(--accent-light)" }}>
            <path d="M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8z M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z" />
          </svg>
          Aurora background
        </div>
        <Toggle id="aurora-toggle" on={state.designAuroraBackground} onChange={(v) => setState({ ...state, designAuroraBackground: v })} />
      </div>
      <div style={{ fontSize: "0.72rem", color: "var(--text-muted)", lineHeight: 1.5, margin: "0.5rem 0.25rem 1rem" }}>
        Slowly shifting color glow built from your accent, so the page gently breathes. Automatically calms down for visitors who prefer reduced motion.
      </div>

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
        {SECTION_ROWS.map((row) => {
          const isBand = row.kind === "band";
          const override = isBand
            ? state.designBandBg?.[row.key as BandKey] ?? null
            : state.designCardBg?.[row.key as CardKey] ?? null;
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
                onChange={(e) => setSectionTint(row.key, row.kind, { ...effective, color: e.target.value })}
                style={{
                  width: "2.15rem",
                  height: "1.75rem",
                  padding: 0,
                  border: "1px solid var(--border)",
                  borderRadius: "6px",
                  background: "none",
                  cursor: "pointer",
                }}
              />
              <input
                type="range"
                min={0}
                max={100}
                id={`section-alpha-${row.key}`}
                aria-label={`${row.label} opacity`}
                value={Math.round(effective.alpha * 100)}
                onChange={(e) => setSectionTint(row.key, row.kind, { ...effective, alpha: Number(e.target.value) / 100 })}
                style={{ width: "72px", accentColor: "var(--accent)", cursor: "pointer" }}
              />
              <button
                type="button"
                id={`section-reset-${row.key}`}
                onClick={() => setSectionTint(row.key, row.kind, null)}
                disabled={!override}
                style={{
                  fontSize: "0.65rem",
                  padding: "0.3rem 0.55rem",
                  borderRadius: "6px",
                  border: "1px solid var(--border)",
                  background: "var(--bg-elevated)",
                  color: override ? "var(--text-secondary)" : "var(--text-muted)",
                  cursor: override ? "pointer" : "not-allowed",
                  opacity: override ? 1 : 0.6,
                }}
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

// ── the comparison ───────────────────────────────────────────────────────────
const asValue = (s: PageState): DesignValue => ({ templateKey: s.designTemplateKey, accentColor: s.designAccentColor, aurora: s.designAuroraBackground, bandBg: s.designBandBg as DesignValue["bandBg"], cardBg: s.designCardBg as DesignValue["cardBg"] });
const legacy = (s: PageState) => renderToStaticMarkup(<DesignTab state={s} setState={() => {}} />);
const shared = (s: PageState) => renderToStaticMarkup(
  <DesignPanel
    value={asValue(s)} onChange={() => {}} templates={PAGE_TEMPLATES} cssVars={accentVars(s) as React.CSSProperties}
    bands={SECTION_ROWS.filter((r) => r.kind === "band").map(({ key, label }) => ({ key, label }))}
    cards={SECTION_ROWS.filter((r) => r.kind === "card").map(({ key, label }) => ({ key, label }))}
  />,
);

describe("the shared Design panel renders the Lead Magnet Design tab exactly", () => {
  const states: [string, PageState][] = [
    ["the default page", DEFAULT_PAGE_STATE],
    ["a chosen accent and template", { ...DEFAULT_PAGE_STATE, designAccentColor: "#3B82F6", designTemplateKey: PAGE_TEMPLATES[3].key }],
    ["the neutral accent with aurora on", { ...DEFAULT_PAGE_STATE, designAccentColor: "neutral", designAuroraBackground: true }],
    ["section backgrounds set", { ...DEFAULT_PAGE_STATE, designBandBg: { hero: { color: "#112233", alpha: 0.4 } } as unknown as PageState["designBandBg"], designCardBg: { formCard: { color: "#445566", alpha: 0.9 }, faqRow: null } as unknown as PageState["designCardBg"] }],
  ];
  for (const [name, s] of states) it(name, () => expect(shared(s)).toBe(legacy(s)));
  it("has the same controls: every accent, every template, the aurora switch and a row for every band and card", () => {
    const h = shared(DEFAULT_PAGE_STATE);
    for (const a of ACCENTS) expect(h).toContain(`id="accent-${a.key}"`);
    expect((h.match(/id="template-select-/g) ?? []).length).toBe(PAGE_TEMPLATES.length);
    expect(h).toContain('id="aurora-toggle"');
    for (const r of SECTION_ROWS) expect(h).toContain(`id="section-color-${r.key}"`);
    expect(accentKeyOf("#3B82F6")).toBe("blue");
  });
});
