"use client";

// Cluvex AI Assistant: the cards under a reply. A card is plain data stored with the message; links only go to Cluvex pages (a path)
// or to WhatsApp, and a business's own text is shown as text, never as markup.

import type { Card } from "@/lib/assistant/store";

const box: React.CSSProperties = { border: "1px solid var(--border)", borderRadius: 12, padding: "10px 12px", marginTop: 8, background: "var(--bg-panel)", fontSize: 13 };
const muted: React.CSSProperties = { fontSize: 12, color: "var(--text-muted)" };
const btn = (primary = false): React.CSSProperties => ({ padding: "6px 14px", borderRadius: 999, fontSize: 12, fontWeight: 600, cursor: "pointer", border: primary ? "none" : "1px solid var(--border)", background: primary ? "var(--accent)" : "transparent", color: primary ? "#fff" : "var(--text-primary)", textDecoration: "none", display: "inline-block" });

const s = (v: unknown): string => (typeof v === "string" ? v : "");
const n = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const arr = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter((x): x is Record<string, unknown> => !!x && typeof x === "object") : []);
/** A path inside Cluvex, or nothing: a stored card can never point somewhere else. */
const why = (b: Record<string, unknown>): string[] => (Array.isArray(b.why) ? b.why.filter((x): x is string => typeof x === "string") : []);
const inside = (v: unknown): string => (typeof v === "string" && /^\/[a-z0-9\-/]*$/i.test(v) ? v : "");

export interface CardActions { decide: (actionId: string, decision: "confirm" | "cancel") => void; ask: (text: string) => void; busyAction: string; now: number }

export function CardView({ card, act }: { card: Card; act: CardActions }) {
  if (card.type === "confirm") {
    const id = s(card.actionId), status = s(card.status) || "pending";
    const expired = status === "expired" || (status === "pending" && n(card.expiresAt) !== null && act.now > Number(card.expiresAt));
    const credits = n(card.credits) ?? 0;
    return (
      <div style={{ ...box, borderColor: "color-mix(in srgb, var(--accent) 50%, var(--border))" }} role="group" aria-label="Confirm this action">
        <div style={{ fontWeight: 700 }}>{s(card.summary)}</div>
        <div style={muted}>{credits === 0 ? "Free" : `${credits} credit${credits === 1 ? "" : "s"}`}. Nothing happens until you confirm.</div>
        {status === "pending" && !expired ? (
          <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
            <button style={btn(true)} disabled={act.busyAction === id} onClick={() => act.decide(id, "confirm")}>{act.busyAction === id ? "Working…" : "Confirm"}</button>
            <button style={btn()} disabled={act.busyAction === id} onClick={() => act.decide(id, "cancel")}>Cancel</button>
          </div>
        ) : (
          <div style={{ ...muted, marginTop: 6 }}>{expired ? "Expired. Ask me again." : status === "done" ? "Done." : status === "failed" ? `Failed. ${s(card.result)}` : status === "cancelled" ? "Cancelled." : "Running…"}</div>
        )}
      </div>
    );
  }
  if (card.type === "leads") {
    const items = arr(card.items);
    return (
      <div style={box} aria-label="Leads found">
        {items.map((b, i) => (
          <div key={i} style={{ padding: "6px 0", borderTop: i ? "1px solid var(--border)" : "none" }}>
            <div style={{ fontWeight: 600 }}>{s(b.name)} <span style={muted}>{s(b.category)}</span></div>
            <div style={muted}>{[s(b.phone), n(b.rating) !== null ? `${n(b.rating)}★ (${n(b.reviews) ?? 0})` : "", s(b.website) ? "has website" : "no website"].filter(Boolean).join(" · ")}</div>
            {why(b).length > 0 && <div style={muted}>{why(b).join(", ")}</div>}
            <button style={{ ...btn(), marginTop: 4 }} onClick={() => act.ask(`Run a quick audit for ${s(b.name)}${s(b.website) ? ` (${s(b.website)})` : ""}${s(card.city) ? ` in ${s(card.city)}` : ""}`)}>Audit this business</button>
          </div>
        ))}
      </div>
    );
  }
  if (card.type === "audit") {
    const href = inside(card.href), share = inside(card.shareHref);
    const score = n(card.score);
    return (
      <div style={box} aria-label="Audit">
        <div style={{ fontWeight: 600 }}>{s(card.name)}</div>
        <div style={muted}>{s(card.status) === "ready" ? `Ready${score !== null ? ` · score ${score}/100` : ""}` : s(card.status) === "failed" ? "Failed" : `Running · ${n(card.percent) ?? 0}%`}</div>
        <div style={{ display: "flex", gap: 8, marginTop: 6 }}>
          {href && <a style={btn(true)} href={href}>Open</a>}
          {share && <a style={btn()} href={share} target="_blank" rel="noopener noreferrer">Share link</a>}
        </div>
      </div>
    );
  }
  if (card.type === "funnel") {
    const href = inside(card.href), edit = inside(card.editHref);
    const steps = Array.isArray(card.steps) ? card.steps.filter((x): x is string => typeof x === "string") : [];
    return (
      <div style={box} aria-label="Funnel">
        <div style={{ fontWeight: 600 }}>{s(card.name)}</div>
        <div style={muted}>{steps.join(" → ")}</div>
        <div style={{ display: "flex", gap: 8, marginTop: 6, flexWrap: "wrap" }}>
          {href && <a style={btn(true)} href={href}>Open funnel</a>}
          {edit && <a style={btn()} href={edit}>Edit pages</a>}
        </div>
      </div>
    );
  }
  if (card.type === "link") {
    const href = inside(card.href);
    return href ? <div style={box}><a style={btn(true)} href={href}>Open {s(card.label)}</a></div> : null;
  }
  if (card.type === "whatsapp") {
    const href = s(card.href);
    return (
      <div style={box} aria-label="WhatsApp draft">
        <div style={{ whiteSpace: "pre-wrap" }}>{s(card.text)}</div>
        {href.startsWith("https://wa.me/") && <a style={{ ...btn(true), marginTop: 8 }} href={href} target="_blank" rel="noopener noreferrer">Open in WhatsApp</a>}
        <div style={{ ...muted, marginTop: 4 }}>Nothing is sent until you press send in WhatsApp.</div>
      </div>
    );
  }
  if (card.type === "pipeline") {
    return (
      <div style={box} aria-label="Pipeline">
        {arr(card.pipelines).map((p, i) => (
          <div key={i} style={{ marginBottom: 6 }}>
            <div style={{ fontWeight: 600 }}>{s(p.name)}</div>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 4 }}>
              {arr(p.lanes).map((l, j) => <span key={j} style={{ ...muted, border: "1px solid var(--border)", borderRadius: 999, padding: "2px 10px" }}>{s(l.name)}: {n(l.count) ?? 0}</span>)}
            </div>
          </div>
        ))}
        {arr(card.overdue).length > 0 && (
          <div style={{ marginTop: 6 }}>
            <div style={{ fontWeight: 600, color: "var(--red-400)" }}>Overdue follow-ups</div>
            {arr(card.overdue).map((o, i) => <div key={i} style={muted}>{s(o.name)} · {s(o.lane)}</div>)}
          </div>
        )}
      </div>
    );
  }
  return null;
}
