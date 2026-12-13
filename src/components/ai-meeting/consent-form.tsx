"use client";

// Public consent page body. Loads the request from the signed link, shows what the person would agree to, and records their answer.
import { useEffect, useState } from "react";

interface View { personaName: string; botName: string; role: string; subjectName: string; scope: string }
const card: React.CSSProperties = { width: "100%", maxWidth: 520, background: "var(--bg-panel, #15151c)", border: "1px solid var(--border, #2a2a35)", borderRadius: 14, padding: "1.4rem 1.5rem", color: "var(--text, #e8e8ee)" };
const muted: React.CSSProperties = { color: "var(--text-muted, #9a9aa8)", fontSize: "0.84rem" };

export function ConsentForm({ token }: { token: string }) {
  const [view, setView] = useState<View | null>(null);
  const [state, setState] = useState<"loading" | "open" | "closed" | "agreed" | "declined">("loading");
  const [message, setMessage] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const url = `/api/ai-consent/${encodeURIComponent(token)}`;

  useEffect(() => {
    let live = true;
    fetch(url, { cache: "no-store" }).then((r) => r.json()).then((j: { ok?: boolean; request?: View; error?: string }) => {
      if (!live) return;
      if (j.ok && j.request) { setView(j.request); setState("open"); } else { setMessage(j.error ?? "This link is not valid."); setState("closed"); }
    }).catch(() => { if (live) { setMessage("Could not load this page. Try again."); setState("closed"); } });
    return () => { live = false; };
  }, [url]);

  const answer = async (agree: boolean) => {
    setBusy(true); setMessage("");
    try {
      const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ agree, name }) });
      const j = (await r.json()) as { ok?: boolean; error?: string };
      if (j.ok) setState(agree ? "agreed" : "declined"); else setMessage(j.error ?? "Could not save your answer.");
    } catch { setMessage("Could not save your answer. Try again."); }
    setBusy(false);
  };

  if (state === "loading") return <div style={card}>Loading…</div>;
  if (state === "closed") return <div style={card}><b>This link can't be used.</b><div style={{ ...muted, marginTop: "0.4rem" }}>{message}</div></div>;
  if (state === "agreed") return <div style={card}><b>Thank you. Your consent is recorded.</b><div style={{ ...muted, marginTop: "0.4rem" }}>You can withdraw it at any time by asking the person who set this up. The AI always says it is an AI.</div></div>;
  if (state === "declined") return <div style={card}><b>Understood. Nothing was created.</b><div style={{ ...muted, marginTop: "0.4rem" }}>This persona will not be used.</div></div>;
  if (!view) return null;
  return (
    <div style={card}>
      <h1 style={{ fontSize: "1.15rem", margin: 0 }}>Your consent is requested</h1>
      <p style={{ ...muted, marginTop: "0.5rem" }}>Someone wants to use an AI persona modelled on <b>{view.subjectName}</b> in video meetings.</p>
      <div style={{ border: "1px solid var(--border, #2a2a35)", borderRadius: 10, padding: "0.8rem 0.9rem", marginTop: "0.8rem", fontSize: "0.86rem", display: "grid", gap: "0.35rem" }}>
        <div><b>Shown in the call as:</b> {view.botName}{view.role ? ` (${view.role})` : ""}</div>
        <div><b>What you would agree to:</b> {view.scope}</div>
        <div style={muted}>It always introduces itself as an AI, says the meeting is recorded, and leaves prices, dates and contract terms to a person. You can withdraw consent at any time and it stops at once.</div>
      </div>
      <label style={{ display: "block", marginTop: "1rem", fontSize: "0.82rem" }}>To agree, type your name exactly as shown: <b>{view.subjectName}</b>
        <input className="input" aria-label="Your full name" value={name} onChange={(e) => setName(e.target.value)} style={{ width: "100%", marginTop: "0.3rem" }} autoComplete="off" />
      </label>
      {message ? <div role="alert" style={{ color: "var(--red-400, #f87171)", fontSize: "0.82rem", marginTop: "0.5rem" }}>{message}</div> : null}
      <div style={{ display: "flex", gap: "0.6rem", marginTop: "1rem", flexWrap: "wrap" }}>
        <button type="button" className="btn-primary" disabled={busy || !name.trim()} onClick={() => void answer(true)}>I agree</button>
        <button type="button" className="btn-secondary" disabled={busy} onClick={() => void answer(false)}>I do not agree</button>
      </div>
    </div>
  );
}
