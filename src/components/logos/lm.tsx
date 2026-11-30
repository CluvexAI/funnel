"use client";

import { logoFontFaceCss } from "@/lib/logos/fonts";

// The Logo Maker's look (plan §4): Cluvex orange as the accent, 16px cards, pill buttons, a stepper with check marks, a thin progress line and a
// BETA badge. Surfaces and text follow the console's own theme variables, so it works in light and dark. Orange is used for borders, dots, the
// progress bar and large shapes; small text stays in the normal text colour, so contrast holds on any theme.
const CSS = `
.lm{--lm-bg:var(--bg-base);--lm-surface:var(--bg-panel);--lm-text:var(--text-primary);--lm-text-2:var(--text-secondary);--lm-border:var(--border);--lm-accent:#F36D2E;--lm-tint:color-mix(in srgb,#F36D2E 14%,var(--bg-panel));--lm-radius-card:16px;--lm-radius-pill:999px}
.lm .lm-card{background:var(--lm-surface);border:1px solid var(--lm-border);border-radius:var(--lm-radius-card)}
.lm .lm-pill{border-radius:var(--lm-radius-pill)}
.lm :focus-visible{outline:2px solid var(--lm-accent);outline-offset:2px}
.lm .lm-beta{font-size:.62rem;font-weight:800;letter-spacing:.08em;padding:2px 8px;border-radius:var(--lm-radius-pill);background:var(--lm-tint);color:var(--lm-text);border:1px solid color-mix(in srgb,#F36D2E 40%,transparent)}
.lm .lm-steps{display:flex;align-items:center;gap:.5rem;list-style:none;margin:0;padding:0;flex-wrap:wrap}
.lm .lm-step{display:flex;align-items:center;gap:.45rem;font-size:.78rem;font-weight:600;color:var(--lm-text-2)}
.lm .lm-step[aria-current="step"]{color:var(--lm-text);font-weight:800}
.lm .lm-dot{width:22px;height:22px;border-radius:50%;display:grid;place-items:center;font-size:.7rem;font-weight:800;border:2px solid var(--lm-border);background:transparent;color:var(--lm-text-2)}
.lm .lm-step[aria-current="step"] .lm-dot{border-color:var(--lm-accent);color:var(--lm-text)}
.lm .lm-step[data-done="true"] .lm-dot{background:var(--lm-accent);border-color:var(--lm-accent);color:#131313}
.lm .lm-bar{height:3px;background:var(--lm-border);border-radius:3px;margin-top:.8rem;overflow:hidden}
.lm .lm-bar>span{display:block;height:100%;background:var(--lm-accent);transition:width .25s}
.lm .lm-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:.9rem}
@media(min-width:640px){.lm .lm-grid{grid-template-columns:repeat(3,minmax(0,1fr))}}
@media(min-width:1100px){.lm .lm-grid{grid-template-columns:repeat(4,minmax(0,1fr))}}
.lm .lm-layout{display:grid;grid-template-columns:minmax(0,1fr);gap:1rem}
@media(min-width:860px){.lm .lm-layout{grid-template-columns:230px minmax(0,1fr)}}
.lm .lm-cand{display:block;width:100%;padding:0;text-align:left;cursor:pointer;overflow:hidden;background:var(--lm-surface);border:1px solid var(--lm-border);border-radius:var(--lm-radius-card);color:inherit}
.lm .lm-cand:hover{border-color:color-mix(in srgb,#F36D2E 55%,var(--lm-border))}
.lm .lm-cand[aria-pressed="true"]{border-color:var(--lm-accent);box-shadow:0 0 0 2px var(--lm-accent)}
.lm .lm-skel{aspect-ratio:1/1;border-radius:var(--lm-radius-card);background:linear-gradient(90deg,var(--lm-border),var(--lm-surface),var(--lm-border));background-size:200% 100%;animation:lm-sh 1.2s linear infinite}
@keyframes lm-sh{to{background-position:-200% 0}}
@media(prefers-reduced-motion:reduce){.lm .lm-skel{animation:none}.lm .lm-bar>span{transition:none}}
.lm .lm-footer{position:sticky;bottom:0;z-index:5;display:flex;justify-content:space-between;gap:.5rem;flex-wrap:wrap;padding:.8rem 1rem;margin-top:1rem;background:var(--lm-surface);border:1px solid var(--lm-border);border-radius:var(--lm-radius-card)}
`;

/** Put once around a Logo Maker screen: the tokens, and the font files the logos use. */
export function LmStyle() {
  return <style>{`${logoFontFaceCss()}${CSS}`}</style>;
}

export const STEP_NAMES = ["Name", "Icon", "Layout", "Edit"] as const;

/** The four steps with check marks when done, the current one marked, and a thin progress line under them. */
export function Stepper({ step }: { step: number }) {
  return (
    <nav aria-label="Progress" style={{ marginBottom: "1.2rem" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap", justifyContent: "space-between" }}>
        <ol className="lm-steps">
          {STEP_NAMES.map((n, i) => (
            <li key={n} className="lm-step" aria-current={step === i ? "step" : undefined} data-done={i < step}>
              <span className="lm-dot" aria-hidden>{i < step ? "✓" : i + 1}</span>{n}
            </li>
          ))}
        </ol>
        <span className="lm-beta" title="Logo Maker is in beta">BETA</span>
      </div>
      <div className="lm-bar" role="progressbar" aria-valuemin={0} aria-valuemax={STEP_NAMES.length} aria-valuenow={step} aria-label={`Step ${step + 1} of ${STEP_NAMES.length}`}><span style={{ width: `${((step + (step === STEP_NAMES.length - 1 ? 1 : 0.5)) / STEP_NAMES.length) * 100}%` }} /></div>
    </nav>
  );
}
