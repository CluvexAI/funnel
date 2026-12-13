"use client";

import { useRef, useState } from "react";
import { Panel, type ProfileApi } from "./shared";
import type { AskEvent, AskResult } from "@/lib/agents/ask";
import { MAX_ASK_CHARS } from "@/lib/agents/ask-limits";

type P = { p: NonNullable<ProfileApi["profile"]>; a: ProfileApi };
interface Turn { message: string; which: "draft" | "live"; result: AskResult }
interface Live { message: string; steps: { text: string; at: number }[]; reply: string; startedAt: number }
type Line = AskEvent | { type: "done"; result: AskResult } | { type: "error"; error: string };

const usd = (n: number) => (n < 0.01 ? `$${n.toFixed(4)}` : `$${n.toFixed(2)}`);

/** Talk to the agent from the Testing tab: type a message, read its reply from its own provider and model. Nothing here can change anything: tools are off. */
export function AskPanel({ p, a }: P) {
  const [text, setText] = useState("");
  const [which, setWhich] = useState<"draft" | "live">(p.draft ? "draft" : "live");
  const [busy, setBusy] = useState(false);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [problem, setProblem] = useState("");
  const box = useRef<HTMLTextAreaElement>(null);
  const abort = useRef<AbortController | null>(null);
  const [live, setLive] = useState<Live | null>(null);
  const noModel = p.agent.cls === "C" || p.live?.model === "—";

  const stop = () => abort.current?.abort();

  /** Sends the message and shows the agent working: each step and the reply as it is written, line by line from the server. */
  const send = async () => {
    const message = text.trim();
    if (!message || busy) return;
    setBusy(true); setProblem("");
    const t0 = Date.now();
    const ctl = new AbortController();
    abort.current = ctl;
    let cur: Live = { message, steps: [], reply: "", startedAt: t0 };
    setLive(cur);
    let result: AskResult | null = null;
    let failed = "";
    try {
      const res = await fetch(`/api/control/agents/${encodeURIComponent(p.agent.slug)}/ask-stream`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ message, which }), signal: ctl.signal });
      if (res.status === 401) { setTimeout(() => { window.location.href = `/admin/login?next=${encodeURIComponent(window.location.pathname)}`; }, 1500); throw new Error("Your session has expired. Taking you to the sign-in page…"); }
      if (!res.ok || !res.body) throw new Error((await res.json().catch(() => ({} as { error?: string }))).error ?? `The server answered ${res.status}.`);
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = "";
      const apply = (line: Line) => {
        if (line.type === "done") result = line.result;
        else if (line.type === "error") failed = line.error;
        else if (line.type === "text") cur = { ...cur, reply: cur.reply + line.delta };
        else if (line.type === "status") cur = { ...cur, steps: [...cur.steps, { text: line.text, at: Date.now() - t0 }] };
        setLive(cur);
      };
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let i: number;
        while ((i = buf.indexOf("\n")) >= 0) {
          const raw = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
          if (raw) { try { apply(JSON.parse(raw) as Line); } catch { /* a partial line */ } }
        }
      }
    } catch (e) {
      failed = (e as { name?: string }).name === "AbortError" ? "Stopped. The model may still finish on the server; the call is logged." : (e as Error).message || "Could not ask the agent.";
    }
    abort.current = null;
    setBusy(false);
    setLive(null);
    if (!result) { setProblem(failed || "Could not ask the agent."); if (cur.reply) setTurns((t) => [{ message, which, result: { reply: cur.reply, error: "", mode: "model" as const, provider: p.apiKey.provider, providerLabel: p.apiKey.providerLabel, model: "", backupModel: "", version: null, which, tokensIn: 0, tokensOut: 0, costUsd: 0, latencyMs: Date.now() - t0 } }, ...t].slice(0, 20)); return; }
    setTurns((t) => [{ message, which, result: result! }, ...t].slice(0, 20));
    setText("");
    box.current?.focus();
  };

  return (
    <Panel
      title={`Ask ${p.agent.name}`}
      subtitle={`Send it one message and read what it answers, from its own provider (${p.apiKey.providerLabel}), model, key and prompt, including its rules, duties and files. Tools are off here, so nothing can be changed. Each question is logged as a test call and counts toward the spend cap.`}
    >
      {noModel ? <p style={{ fontSize: "0.78rem", color: "var(--text-muted)", margin: "0 0 0.6rem" }}>This agent runs on rules. It has no model to ask, but any built-in answer it has is shown.</p> : null}
      <textarea
        ref={box} className="input" rows={4} aria-label="Message for the agent" value={text} maxLength={MAX_ASK_CHARS} placeholder="Type a message, for example: Write one offer for a dentist in Pune."
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void send(); } }}
        style={{ width: "100%", fontSize: "0.84rem" }}
      />
      <div style={{ display: "flex", gap: "0.6rem", alignItems: "center", flexWrap: "wrap", marginTop: "0.5rem" }}>
        <button className="btn-primary" disabled={busy || !text.trim()} onClick={() => void send()}>{busy ? "Working…" : "Send"}</button>
        {busy ? <button className="btn-secondary" onClick={stop}>Stop</button> : null}
        {p.draft ? (
          <select className="input" aria-label="Version to ask" value={which} onChange={(e) => setWhich(e.target.value as "draft" | "live")} style={{ fontSize: "0.78rem" }}>
            <option value="draft">Draft v{p.draft.n}</option>
            <option value="live">Live{p.live ? ` v${p.live.n}` : ""}</option>
          </select>
        ) : <span style={{ fontSize: "0.74rem", color: "var(--text-muted)" }}>Asking the live version{p.live ? ` (v${p.live.n})` : ""}</span>}
        <span style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>Ctrl+Enter sends · {text.length}/{MAX_ASK_CHARS}</span>
        {turns.length ? <button className="btn-secondary" style={{ marginLeft: "auto" }} onClick={() => setTurns([])}>Clear</button> : null}
      </div>
      {problem ? <p role="alert" style={{ color: "var(--red-400)", fontSize: "0.8rem", margin: "0.6rem 0 0" }}>{problem}</p> : null}

      <div style={{ display: "grid", gap: "0.8rem", marginTop: turns.length || live ? "1rem" : 0 }} aria-live="polite">
        {live ? (
          <div style={{ border: "1px solid var(--accent)", borderRadius: 10, background: "var(--bg-panel)", padding: "0.7rem 0.9rem" }}>
            <div style={{ fontSize: "0.72rem", fontWeight: 600, color: "var(--text-secondary)" }}>You</div>
            <div style={{ fontSize: "0.84rem", whiteSpace: "pre-wrap", margin: "0.15rem 0 0.6rem" }}>{live.message}</div>
            <ol style={{ listStyle: "none", margin: "0 0 0.5rem", padding: 0, display: "grid", gap: "0.2rem" }}>
              {live.steps.map((st, i) => <li key={i} style={{ fontSize: "0.74rem", color: "var(--text-muted)" }}>{i === live.steps.length - 1 && !live.reply ? "⏳" : "✓"} {st.text} <span style={{ opacity: 0.7 }}>({(st.at / 1000).toFixed(1)} s)</span></li>)}
            </ol>
            <div style={{ fontSize: "0.72rem", fontWeight: 600, color: "var(--text-secondary)" }}>{p.agent.name}</div>
            <pre style={{ margin: "0.15rem 0 0", fontSize: "0.84rem", whiteSpace: "pre-wrap", fontFamily: "inherit" }}>{live.reply}<span aria-hidden style={{ opacity: 0.6 }}>▍</span></pre>
          </div>
        ) : null}
        {turns.map((t, i) => (
          <div key={i} style={{ border: "1px solid var(--border)", borderRadius: 10, background: "var(--bg-panel)", padding: "0.7rem 0.9rem" }}>
            <div style={{ fontSize: "0.72rem", fontWeight: 600, color: "var(--text-secondary)" }}>You</div>
            <div style={{ fontSize: "0.84rem", whiteSpace: "pre-wrap", margin: "0.15rem 0 0.6rem" }}>{t.message}</div>
            <div style={{ fontSize: "0.72rem", fontWeight: 600, color: "var(--text-secondary)" }}>{p.agent.name}</div>
            {t.result.reply
              ? <pre style={{ margin: "0.15rem 0 0", fontSize: "0.84rem", whiteSpace: "pre-wrap", fontFamily: "inherit" }}>{t.result.reply}</pre>
              : <div role="alert" style={{ margin: "0.15rem 0 0", fontSize: "0.82rem", color: "var(--red-400)" }}>{t.result.error || "No reply."}</div>}
            <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap", marginTop: "0.6rem" }}>
              {t.result.mode === "fallback" ? <span className="badge badge-warning">built-in answer, no model</span> : null}
              {t.result.model ? <span className="badge">{t.result.backupModel || t.result.model}</span> : null}
              {t.result.model ? <span className="badge">{t.result.backupModel ? "OmniRoute backup" : t.result.providerLabel}</span> : null}
              <span className="badge">{t.which === "draft" ? "draft" : "live"}{t.result.version ? ` v${t.result.version}` : ""}</span>
              {t.result.latencyMs ? <span className="badge">{(t.result.latencyMs / 1000).toFixed(1)} s</span> : null}
              {t.result.tokensIn || t.result.tokensOut ? <span className="badge">{t.result.tokensIn} in · {t.result.tokensOut} out</span> : null}
              {t.result.costUsd ? <span className="badge" title="An estimate from the model's price list">≈ {usd(t.result.costUsd)}</span> : null}
            </div>
          </div>
        ))}
      </div>
    </Panel>
  );
}
