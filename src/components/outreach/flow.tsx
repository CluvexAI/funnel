"use client";

import { useMemo, useRef, useState } from "react";
import type { Step } from "@/lib/outreach/model";
import { FLOW, treeLayout, type Slot } from "./canvas-model";
import { ListPicker } from "./list-picker";

export const KINDS: Record<Step["type"], { label: string; pill: string; ink: string; bubble: string }> = {
  email: { label: "Email", pill: "#DBEAFE", ink: "#2563EB", bubble: "#DBEAFE" },
  linkedin: { label: "LinkedIn", pill: "#C7D2FE", ink: "#3730A3", bubble: "#C7D2FE" },
  condition: { label: "Condition", pill: "#FECACA", ink: "#B91C1C", bubble: "#FECACA" },
  delay: { label: "Delay", pill: "#FEF08A", ink: "#A16207", bubble: "#FEF08A" },
  goal: { label: "Goal", pill: "#DDD6FE", ink: "#6D28D9", bubble: "#DDD6FE" },
};

export function KindIcon({ type, size = 16 }: { type: Step["type"]; size?: number }) {
  const c = KINDS[type].ink;
  const p = { width: size, height: size, viewBox: "0 0 24 24", fill: "none", stroke: c, strokeWidth: 2, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true };
  if (type === "email") return <svg {...p}><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m3 7 9 6 9-6" /></svg>;
  if (type === "linkedin") return <svg {...p}><circle cx="9" cy="8" r="3" /><path d="M3 20c0-3 2.5-5 6-5s6 2 6 5" /><circle cx="17" cy="9" r="2.2" /><path d="M16.5 14.2c2.6.2 4.5 1.8 4.5 4.3" /></svg>;
  if (type === "condition") return <svg {...p}><path d="M12 4v16M5 7l14 10M19 7 5 17" /></svg>;
  if (type === "delay") return <svg {...p}><path d="M6 3h12M6 21h12M7 3c0 5 5 6 5 9s-5 4-5 9M17 3c0 5-5 6-5 9s5 4 5 9" /></svg>;
  return <svg {...p}><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="5" /><circle cx="12" cy="12" r="1.5" /></svg>;
}

const ACTION_LABEL: Record<string, string> = { "view-profile": "View profile", "like-post": "Like a recent post", follow: "Follow", connect: "Send connection request", message: "Send a message", endorse: "Endorse a skill" };
const COND_LABEL: Record<string, string> = { opened: "Opened the email?", clicked: "Clicked a link?", replied: "Replied?", connected: "Accepted the connection?" };

/** The one line a step shows on its card, or a placeholder that says what to do. */
export function summary(s: Step): { text: string; placeholder: boolean } {
  if (s.type === "email") return s.subject?.trim() ? { text: s.subject, placeholder: false } : { text: "Add email content", placeholder: true };
  if (s.type === "linkedin") return s.action ? { text: ACTION_LABEL[s.action], placeholder: false } : { text: "Select LinkedIn action", placeholder: true };
  if (s.type === "condition") return s.condition ? { text: `${COND_LABEL[s.condition]} (wait ${s.waitDays ?? 3}d)`, placeholder: false } : { text: "Set a condition", placeholder: true };
  if (s.type === "delay") return { text: `Wait ${[s.days ? `${s.days} day${s.days === 1 ? "" : "s"}` : "", s.hours ? `${s.hours} h` : ""].filter(Boolean).join(" ") || "0 days"}`, placeholder: false };
  return { text: `Mark as ${s.goal ?? "warm"} lead`, placeholder: false };
}

interface Props {
  steps: Step[];
  lists: { id: string; name: string; count: number; readyEmail: number; readyLinkedin: number }[];
  listId: string;
  onList: (id: string) => void;
  onCreateList: (name: string) => Promise<string | null>;
  searches?: { id: string; name: string; count?: number }[];
  searchId?: string;
  onSearch?: (id: string) => void;
  onImport?: () => void;
  slot: Slot | null;
  onSlot: (s: Slot | null) => void;
  onOpen: (id: string) => void;
  onToggleAB: (id: string) => void;
  /** A step was dragged (or moved with the arrow keys) to here; x is the centre of its card, y its top. */
  onMove?: (id: string, x: number, y: number) => void;
  /** The empty background was dragged: scroll the page by this much. */
  /** Several steps moved at once (the Start card was dragged, which carries the whole workflow with it). */
  onMoveMany?: (to: Record<string, { x: number; y: number }>) => void;
}

/** The sequence, drawn top to bottom like Snov: a Start card with the list, then each step with an arrow to the next. */
export function FlowCanvas({ steps, lists, listId, onList, onCreateList, searches, searchId, onSearch, onImport, slot, onSlot, onOpen, onToggleAB, onMove, onMoveMany }: Props) {
  const L = useMemo(() => treeLayout(steps), [steps]);
  // A step the owner has dragged keeps its own place; every other step sits where the automatic layout puts it.
  const P = useMemo(() => { const out = { ...L.pos }; for (const st of steps) if (st.x !== undefined && st.y !== undefined) out[st.id] = { x: st.x, y: st.y }; return out; }, [L, steps]);
  const W = Math.max(L.width, ...Object.values(P).map((p) => p.x + FLOW.cardW / 2 + FLOW.pad));
  const H = Math.max(L.height, ...Object.values(P).map((p) => p.y + FLOW.cardH + 130));
  // The Start card sits above the first step and follows it. With no steps yet it has a place of its own that can be dragged.
  const baseTop = 6;
  const [sd, setSd] = useState({ x: 0, y: 0 });
  const first = steps[0] && P[steps[0].id] ? P[steps[0].id] : null;
  const startX = first ? first.x : L.startX + sd.x;
  const startTop = first ? first.y - (FLOW.top - baseTop) : baseTop + sd.y;
  const drag = useRef<{ id: string; sx: number; sy: number; ox: number; oy: number; moved: boolean } | null>(null);
  const justDragged = useRef(false);
  const byId = new Map(steps.map((s) => [s.id, s]));
  const list = lists.find((l) => l.id === listId);
  const needsEmail = steps.some((s) => s.type === "email");
  const ready = list ? (needsEmail ? list.readyEmail : list.readyLinkedin) : 0;
  const skipped = list ? list.count - ready : 0;
  const startW = 340, startH = 92;
  const port = (s: Step, kind: Slot["kind"]) => {
    const p = P[s.id];
    const dx = s.type === "condition" ? (kind === "no" ? -FLOW.cardW * 0.28 : FLOW.cardW * 0.28) : 0;
    return { x: p.x + dx, y: p.y + FLOW.cardH + (s.type === "condition" ? 22 : 0) };
  };
  const arrow = "#7B8794";

  return (
    <div
      style={{ position: "relative", width: W, height: H, margin: "0 auto", }}
    >
      <svg width={W} height={H} style={{ position: "absolute", inset: 0, pointerEvents: "none" }} aria-hidden>
        <defs><marker id="flow-arrow" viewBox="0 0 10 10" refX="5" refY="9" markerWidth="8" markerHeight="8" orient="auto"><path d="M0 0L10 0L5 10z" fill={arrow} /></marker></defs>
        {steps[0] && P[steps[0].id] ? (() => { const a = { x: startX, y: startTop + startH }, b = P[steps[0].id]; return <path d={`M${a.x},${a.y} L${b.x},${b.y - 2}`} stroke={arrow} strokeWidth={3} fill="none" markerEnd="url(#flow-arrow)" />; })() : null}
        {steps.flatMap((s) => {
          if (!P[s.id]) return [];
          const outs = s.type === "condition" ? ([["no", s.no], ["yes", s.yes]] as const) : s.type === "goal" ? [] : ([["next", s.next]] as const);
          return outs.map(([kind, to]) => {
            const a = port(s, kind);
            const t = to && to !== "end" ? byId.get(to) : undefined;
            if (!t || !P[t.id]) return null; // open ends are drawn as a stub with a "+" below
            const b = P[t.id];
            const dy = Math.max(36, Math.abs(b.y - a.y) / 2);
            return <path key={`${s.id}-${kind}`} d={`M${a.x},${a.y} C${a.x},${a.y + dy} ${b.x},${b.y - dy} ${b.x},${b.y - 2}`} stroke={arrow} strokeWidth={3} fill="none" markerEnd="url(#flow-arrow)" />;
          });
        })}
        {L.openEnds.map((o) => { const s = byId.get(o.from); if (!s || !P[s.id]) return null; const a = port(s, o.kind); return <line key={`${o.from}-${o.kind}`} x1={a.x} y1={a.y} x2={a.x} y2={a.y + 34} stroke={arrow} strokeWidth={3} markerEnd="url(#flow-arrow)" />; })}
      </svg>

      <div title="Drag to move the whole workflow"
        onPointerDown={(e) => {
          if (e.button !== 0 || (e.target as HTMLElement).closest("button,input,select,[role=listbox]")) return;
          const sx = e.clientX, sy = e.clientY, base = { ...P }, from = { ...sd };
          const xs = Object.values(base).map((p) => p.x), ys = Object.values(base).map((p) => p.y);
          const minDx = xs.length ? FLOW.cardW / 2 - Math.min(...xs) : -from.x, minDy = ys.length ? -Math.min(...ys) : -from.y;
          const move = (m: PointerEvent) => {
            const dx = Math.max(minDx, Math.min(5000, m.clientX - sx)), dy = Math.max(minDy, Math.min(5000, m.clientY - sy));
            if (steps.length && onMoveMany) onMoveMany(Object.fromEntries(Object.entries(base).map(([id, p]) => [id, { x: p.x + dx, y: p.y + dy }])));
            else setSd({ x: Math.max(-startW / 2 + 20, from.x + dx), y: Math.max(0, from.y + dy) });
          };
          const up = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); };
          window.addEventListener("pointermove", move);
          window.addEventListener("pointerup", up);
        }}
        style={{ position: "absolute", left: startX - startW / 2, top: startTop, width: startW, boxSizing: "border-box", background: "var(--bg-panel)", border: "1px solid var(--border)", borderRadius: 12, padding: "16px 14px 12px", boxShadow: "0 1px 3px rgba(0,0,0,.12)", cursor: "grab", touchAction: "none" }}>
        <span style={{ position: "absolute", top: -12, left: "50%", transform: "translateX(-50%)", background: "#BBF7D0", color: "#166534", borderRadius: 14, padding: "3px 22px", fontWeight: 700, fontSize: "0.78rem", cursor: "grab" }}>⠿ Start</span>
        <div style={{ fontSize: "0.76rem", marginBottom: 4 }}>Send campaign to</div>
        <ListPicker lists={lists} value={listId} onChange={onList} onCreate={onCreateList} ready={list ? ready : undefined} skipped={list ? skipped : undefined} searches={searches} searchId={searchId} onSearch={onSearch} onImport={onImport} />
      </div>

      {steps.map((s) => {
        const p = P[s.id];
        if (!p) return null;
        const k = KINDS[s.type];
        const sm = summary(s);
        return (
          <div key={s.id}>
            <div role="button" tabIndex={0} aria-label={`${k.label} step ${s.id}: ${sm.text}. Drag to move, press Enter to edit, arrow keys to nudge.`}
              onClick={() => { if (justDragged.current) return; onOpen(s.id); }}
              onKeyDown={(e) => {
                const d = e.shiftKey ? 40 : 10;
                if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onOpen(s.id); }
                else if (onMove && e.key.startsWith("Arrow")) { e.preventDefault(); onMove(s.id, Math.max(FLOW.cardW / 2, p.x + (e.key === "ArrowRight" ? d : e.key === "ArrowLeft" ? -d : 0)), Math.max(0, p.y + (e.key === "ArrowDown" ? d : e.key === "ArrowUp" ? -d : 0))); }
              }}
              onPointerDown={(e) => {
                if (!onMove || e.button !== 0 || (e.target as HTMLElement).closest("button")) return;
                drag.current = { id: s.id, sx: e.clientX, sy: e.clientY, ox: p.x, oy: p.y, moved: false };
                const move = (m: PointerEvent) => {
                  const d = drag.current;
                  if (!d) return;
                  if (!d.moved && Math.hypot(m.clientX - d.sx, m.clientY - d.sy) < 5) return; // a click, not a drag
                  d.moved = true;
                  onMove(d.id, Math.min(5000, Math.max(FLOW.cardW / 2, d.ox + m.clientX - d.sx)), Math.min(5000, Math.max(0, d.oy + m.clientY - d.sy)));
                };
                const up = () => {
                  window.removeEventListener("pointermove", move);
                  window.removeEventListener("pointerup", up);
                  if (drag.current?.moved) { justDragged.current = true; setTimeout(() => { justDragged.current = false; }, 0); }
                  drag.current = null;
                };
                window.addEventListener("pointermove", move);
                window.addEventListener("pointerup", up);
              }}
              style={{ position: "absolute", left: p.x - FLOW.cardW / 2, top: p.y, width: FLOW.cardW, minHeight: FLOW.cardH, boxSizing: "border-box", background: "var(--bg-panel)", border: "1px solid var(--border)", borderRadius: 12, padding: "18px 12px 10px", textAlign: "center", cursor: onMove ? "grab" : "pointer", touchAction: "none", userSelect: "none", boxShadow: "0 1px 3px rgba(0,0,0,.12)" }}>
              <span style={{ position: "absolute", top: -13, left: "50%", transform: "translateX(-50%)", background: k.pill, color: "#111", borderRadius: 14, padding: "3px 16px", fontWeight: 700, fontSize: "0.8rem", display: "inline-flex", alignItems: "center", gap: 6, whiteSpace: "nowrap" }}><KindIcon type={s.type} size={14} />{k.label}</span>
              <div style={{ fontSize: "0.88rem", color: sm.placeholder ? "var(--text-muted)" : "inherit", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{sm.text}</div>
              {s.type === "email" && s.variantB ? <div style={{ fontSize: "0.7rem", color: "#7C3AED", marginTop: 2 }}>A/B test on</div> : null}
            </div>
            {s.type === "condition" ? (
              <>
                <span style={{ position: "absolute", left: p.x - FLOW.cardW * 0.28 - 12, top: p.y + FLOW.cardH + 2, color: "#EF4444", fontSize: "0.78rem", fontWeight: 600 }}>No</span>
                <span style={{ position: "absolute", left: p.x + FLOW.cardW * 0.28 - 12, top: p.y + FLOW.cardH + 2, color: "#65A30D", fontSize: "0.78rem", fontWeight: 600 }}>Yes</span>
              </>
            ) : null}
            {s.type === "email" ? (
              <button className="btn btn-ghost" onClick={() => onToggleAB(s.id)} style={{ position: "absolute", left: p.x + FLOW.cardW / 2 - 86, top: p.y + FLOW.cardH + 8, fontSize: "0.74rem", padding: "2px 8px", background: "var(--bg-panel)", border: "1px solid var(--border)", borderRadius: 14, color: "#7C3AED" }}>{s.variantB ? "✓ A/B test" : "+ A/B test"}</button>
            ) : null}
          </div>
        );
      })}

      {L.openEnds.map((o) => {
        const s = byId.get(o.from);
        if (!s || !P[s.id]) return null;
        const a = port(s, o.kind);
        const on = slot?.from === o.from && slot.kind === o.kind;
        return (
          <button key={`${o.from}-${o.kind}`} aria-label={`Add a step after ${o.from}${o.kind === "next" ? "" : ` (${o.kind})`}`} aria-pressed={on} onClick={() => onSlot(on ? null : o)}
            style={{ position: "absolute", left: a.x - 13, top: a.y + 38, width: 26, height: 26, borderRadius: 26, border: `2px solid ${on ? "var(--accent)" : arrow}`, background: on ? "var(--accent)" : "var(--bg-panel)", color: on ? "#fff" : arrow, fontWeight: 800, lineHeight: "20px", padding: 0, cursor: "pointer" }}>+</button>
        );
      })}
      {!steps.length ? <div style={{ position: "absolute", left: startX - 150, top: startTop + startH + 30, width: 300, textAlign: "center", color: "var(--text-muted)", fontSize: "0.85rem" }}>Choose a list above, then pick a step from the panel on the right, or start from a template.</div> : null}
    </div>
  );
}
