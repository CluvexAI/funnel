"use client";

// "Ask the customer analyst": a chat about the customer's saved personas. The person picks up to 3 saved sets to talk about,
// asks in their own words (or taps a suggestion) and the analyst answers from those personas. The chat is kept on the page only.

import { useRef, useState } from "react";
import { MAX_SETS_IN_CONTEXT, MAX_TURNS, type Turn } from "@/lib/ideal-persona/agent";

export interface AgentSet { id: string; businessName: string; market: string }
export interface AgentInfo { ready: boolean; model: string; price: number; problem?: string | null }

const SUGGESTIONS = [
  "Which persona should I advertise to first, and why?",
  "Compare these personas on budget and how urgently they need this.",
  "Write one short Facebook ad for each persona.",
  "What objections will each persona raise, and how do I answer them?",
  "Which persona is the weakest fit for my business?",
];

const box: React.CSSProperties = { background: "var(--bg-panel)", border: "1px solid var(--border)", borderRadius: 16, padding: 18 };
const small: React.CSSProperties = { fontSize: 12, color: "var(--text-muted)" };

export function IcpAgent({ sets, currentId, agent, balance }: { sets: AgentSet[]; currentId: string | null; agent: AgentInfo | null; balance: number | null }) {
  const [picked, setPicked] = useState<string[] | null>(null); // null = follow the set that is open, or the newest saved one
  const [turns, setTurns] = useState<Turn[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [usedModel, setUsedModel] = useState("");
  const end = useRef<HTMLDivElement>(null);

  const chosen = (picked ?? (currentId ? [currentId] : sets[0] ? [sets[0].id] : [])).filter((id) => sets.some((s) => s.id === id));
  const full = turns.length >= MAX_TURNS - 1;

  function toggle(id: string) {
    const now = chosen.includes(id) ? chosen.filter((x) => x !== id) : [...chosen, id].slice(-MAX_SETS_IN_CONTEXT);
    setPicked(now);
  }

  async function send(question: string) {
    const q = question.trim();
    if (!q || busy || full) return;
    const next: Turn[] = [...turns, { role: "user", content: q }];
    setTurns(next); setText(""); setError(""); setBusy(true);
    try {
      const res = await fetch("/api/ideal-persona/agent", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ messages: next, setIds: chosen }) });
      const body = (await res.json().catch(() => ({}))) as { ok?: boolean; reply?: string; model?: string; error?: string };
      if (!res.ok || body.ok === false || typeof body.reply !== "string") {
        setTurns(turns); setText(q); // take the question back so nothing is lost
        setError(res.status === 401 ? "Your sign-in has expired. Reload the page and sign in again, then try once more." : typeof body.error === "string" ? body.error : "The analyst could not answer. Try again.");
      } else {
        setTurns([...next, { role: "assistant", content: body.reply }]);
        setUsedModel(body.model ?? "");
        setTimeout(() => end.current?.scrollIntoView?.({ block: "nearest" }), 0);
      }
    } catch {
      setTurns(turns); setText(q);
      setError("Could not reach the server.");
    }
    setBusy(false);
  }

  if (agent && !agent.ready) {
    return (
      <section style={box} aria-label="Customer analyst">
        <div style={{ fontWeight: 700, fontSize: 15, color: "var(--text-primary)" }}>Ask the customer analyst</div>
        <p style={{ ...small, margin: "6px 0 0" }}>{agent.problem ?? "The analyst is not set up yet. Ask your admin to add the OpenAI key, and optionally the model, in the server settings."}</p>
      </section>
    );
  }

  return (
    <section style={box} aria-label="Customer analyst">
      <div style={{ display: "flex", alignItems: "baseline", gap: 8, flexWrap: "wrap" }}>
        <div style={{ fontWeight: 700, fontSize: 15, color: "var(--text-primary)" }}>Ask the customer analyst</div>
        <span style={small}>{agent ? `${agent.price} credit per question${balance === null ? "" : ` · ${balance} left`}` : ""}</span>
      </div>
      <p style={{ ...small, margin: "4px 0 10px" }}>
        Ask about your saved personas in your own words. The analyst answers only from the sets you tick, and says when it is assuming something.
      </p>

      {sets.length === 0 ? (
        <p style={{ ...small, margin: 0 }}>Create personas first, then come back to ask about them.</p>
      ) : (
        <>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 10 }} role="group" aria-label="Sets to talk about">
            {sets.map((s) => {
              const on = chosen.includes(s.id);
              return (
                <button key={s.id} type="button" aria-pressed={on} onClick={() => toggle(s.id)} style={{ padding: "5px 12px", borderRadius: 999, fontSize: 12, cursor: "pointer", border: "1px solid var(--border)", background: on ? "color-mix(in srgb, var(--accent) 16%, transparent)" : "transparent", color: "var(--text-primary)" }}>
                  {on ? "✓ " : ""}{s.businessName}
                </button>
              );
            })}
          </div>

          {turns.length === 0 && (
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 10 }}>
              {SUGGESTIONS.map((q) => (
                <button key={q} type="button" disabled={busy || chosen.length === 0} onClick={() => void send(q)} style={{ padding: "5px 12px", borderRadius: 999, fontSize: 12, cursor: "pointer", border: "1px dashed var(--border)", background: "transparent", color: "var(--text-muted)", opacity: chosen.length === 0 ? 0.5 : 1 }}>{q}</button>
              ))}
            </div>
          )}
          {chosen.length === 0 && <p style={{ ...small, margin: "0 0 10px" }}>Tick at least one saved set above to ask about it.</p>}

          {turns.length > 0 && (
            <div style={{ display: "flex", flexDirection: "column", gap: 8, marginBottom: 10 }} aria-live="polite">
              {turns.map((t, i) => (
                <div key={i} data-role={t.role} style={{ alignSelf: t.role === "user" ? "flex-end" : "flex-start", maxWidth: "92%", padding: "9px 12px", borderRadius: 14, fontSize: 14, lineHeight: 1.55, whiteSpace: "pre-wrap", color: "var(--text-primary)", background: t.role === "user" ? "color-mix(in srgb, var(--accent) 14%, transparent)" : "transparent", border: "1px solid var(--border)" }}>{t.content}</div>
              ))}
              {busy && <div style={small}>The analyst is thinking…</div>}
              <div ref={end} />
            </div>
          )}
          {usedModel && turns.length > 0 && <div style={{ ...small, marginBottom: 8 }}>Answered by {usedModel}</div>}
          {error && <div role="alert" style={{ marginBottom: 8, fontSize: 13, color: "var(--red-400)" }}>{error}</div>}
          {full && <div style={{ ...small, marginBottom: 8 }}>This chat is full. Start a new one to keep asking.</div>}

          <form onSubmit={(e) => { e.preventDefault(); void send(text); }} style={{ display: "flex", gap: 8, alignItems: "flex-end" }}>
            <textarea aria-label="Your question" value={text} maxLength={2000} rows={2} disabled={full} onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void send(text); } }}
              placeholder="For example: which persona is most likely to pay for the premium package?"
              style={{ flex: 1, padding: "9px 11px", borderRadius: 10, border: "1px solid var(--border)", background: "transparent", color: "var(--text-primary)", fontSize: 14, fontFamily: "inherit", resize: "vertical", boxSizing: "border-box" }} />
            <button type="submit" disabled={busy || full || !text.trim() || chosen.length === 0} style={{ padding: "9px 18px", borderRadius: 999, fontSize: 13, fontWeight: 600, cursor: "pointer", border: "none", background: "var(--accent)", color: "#fff", opacity: busy || full || !text.trim() || chosen.length === 0 ? 0.5 : 1 }}>Ask</button>
            {turns.length > 0 && <button type="button" onClick={() => { setTurns([]); setError(""); setUsedModel(""); }} style={{ padding: "9px 14px", borderRadius: 999, fontSize: 13, cursor: "pointer", border: "1px solid var(--border)", background: "transparent", color: "var(--text-primary)" }}>New chat</button>}
          </form>
        </>
      )}
    </section>
  );
}
