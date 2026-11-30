"use client";

import type { OfferContent } from "@/lib/offers/types";
import { GradientPane, IconTile, Rich } from "./common";

const clip: React.CSSProperties = { WebkitBackgroundClip: "text", backgroundClip: "text", color: "transparent", WebkitTextFillColor: "transparent" };
// The first highlighted words are orange into gold, the second lime into teal, the third teal: as in the reference.
const WORD_STYLES: React.CSSProperties[] = [
  { background: "linear-gradient(90deg, var(--accent-2), color-mix(in srgb, var(--accent-2) 45%, #FFD23F))", ...clip },
  { background: "linear-gradient(90deg, var(--accent), var(--accent-3))", ...clip },
  { color: "var(--accent-3)" },
];
const TONES: ("accent" | "second" | "third")[] = ["accent", "second", "third"];
const toneVar = (t: "accent" | "second" | "third") => (t === "second" ? "var(--accent-2)" : t === "third" ? "var(--accent-3)" : "var(--accent)");

/** With no list of words to colour, a leading "Mr. Name" and a trailing "First 3 Sales" are found in the title. */
export function autoHighlights(title: string): string[] {
  const out: string[] = [];
  const who = /^(?:Mr|Mrs|Ms|Miss|Dr|Prof)\.?\s+[A-Za-z][\w'-]*/.exec(title);
  if (who) out.push(who[0]);
  const last = /first\s+\d+\s+sales?/i.exec(title);
  if (last) out.push(last[0]);
  return out;
}

/** The title, with each word listed in titleHighlights (or found by autoHighlights) painted in turn. */
function Title({ text, highlights }: { text: string; highlights: string[] }) {
  const listed = highlights.map((h) => h.trim()).filter(Boolean);
  const marks = listed.length ? listed : autoHighlights(text);
  if (!marks.length) return <>{text}</>;
  const esc = marks.map((m) => m.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const parts = text.split(new RegExp(`(${esc.join("|")})`, "i"));
  let n = 0;
  return (
    <>
      {parts.map((p, i) => {
        const hit = marks.some((m) => m.toLowerCase() === p.toLowerCase());
        return hit ? <span key={i} style={WORD_STYLES[n++ % WORD_STYLES.length]}>{p}</span> : <span key={i}>{p}</span>;
      })}
    </>
  );
}

/** The founder commitment: an icon, a pill, the big title, a sentence and up to three tinted cards. */
export function FounderCard({ content, over, cardOver }: { content: OfferContent["founder"]; over?: { background: string }; cardOver?: { background: string } }) {
  if (!content.enabled) return null;
  return (
    <GradientPane from="var(--accent-3)" via="var(--accent)" to="var(--accent-2)" over={over} style={{ maxWidth: 860, margin: "0 auto" }}>
      <div style={{ padding: "0.8rem 0.4rem", textAlign: "center" }}>
        <div style={{ display: "flex", justifyContent: "center" }}><IconTile value={content.icon} size={58} /></div>
        {content.pill ? (
          <div style={{ marginTop: "1rem" }}>
            <span className="offer-mono" style={{ display: "inline-flex", alignItems: "center", gap: 6, color: "var(--accent-2)", background: "color-mix(in srgb, var(--accent-2) 10%, transparent)", border: "1px solid color-mix(in srgb, var(--accent-2) 38%, transparent)", borderRadius: 999, padding: "0.3rem 0.85rem", fontSize: "0.6rem", fontWeight: 800, letterSpacing: "0.1em" }}>🚀 {content.pill}</span>
          </div>
        ) : null}
        <h3 style={{ fontSize: "clamp(1.5rem, 5vw, 2.3rem)", lineHeight: 1.18, fontWeight: 800, margin: "0.9rem auto 0.7rem", maxWidth: 660 }}><Title text={content.title} highlights={content.titleHighlights} /></h3>
        {content.body ? <p style={{ color: "var(--offer-muted)", maxWidth: 560, margin: "0 auto 1.4rem", lineHeight: 1.65, fontSize: "0.92rem" }}><Rich text={content.body} /></p> : null}
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))", gap: "0.8rem" }}>
          {content.cards.slice(0, 6).map((c, i) => {
            const tone = TONES[i % 3];
            return (
              <div key={i} style={{ borderRadius: 14, padding: "1rem 0.9rem", textAlign: "center", background: cardOver?.background ?? `color-mix(in srgb, ${toneVar(tone)} 7%, transparent)`, border: `1px solid color-mix(in srgb, ${toneVar(tone)} 28%, transparent)` }}>
                <div style={{ display: "flex", justifyContent: "center" }}><IconTile value={c.icon} tone={tone} size={34} /></div>
                <div style={{ fontWeight: 800, fontSize: "0.88rem", margin: "0.6rem 0 0.25rem" }}>{c.title}</div>
                <div style={{ color: "var(--offer-muted)", fontSize: "0.74rem", lineHeight: 1.5 }}>{c.text}</div>
              </div>
            );
          })}
        </div>
      </div>
    </GradientPane>
  );
}
