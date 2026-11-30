"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useMe } from "@/components/auth/use-me";
import type { SupportMessage } from "@/lib/support/store";

// Reseller-side Technical Support: a live-ish chat (the page asks for new messages every few seconds) with the admin
// technical team. Class names are prefixed "ts-"; colours come from the theme variables.

type Thread = { status: "open" | "resolved"; messages: SupportMessage[] };

const POLL_MS = 5000;
const HOURS: { day: number; label: string; open: [number, number] | null }[] = [
  { day: 1, label: "Mon", open: [750, 1230] }, { day: 2, label: "Tue", open: [750, 1230] }, { day: 3, label: "Wed", open: [750, 1230] },
  { day: 4, label: "Thu", open: [750, 1230] }, { day: 5, label: "Fri", open: [750, 1230] }, { day: 6, label: "Sat", open: [750, 1020] }, { day: 0, label: "Sun", open: null },
];
const TOPICS = ["My Facebook ad isn't publishing", "I can't sign in", "Credits or billing question", "A client portal isn't working", "Help setting up a tool"];

const fmtMin = (m: number) => `${((Math.floor(m / 60) + 11) % 12) + 1}:${String(m % 60).padStart(2, "0")} ${m >= 720 ? "PM" : "AM"}`;
const istNow = () => { const d = new Date(Date.now() + 330 * 60_000); return { day: d.getUTCDay(), min: d.getUTCHours() * 60 + d.getUTCMinutes() }; };
const clock = (t: number) => new Date(t).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });
const dayLabel = (t: number) => new Date(t).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });

export default function TechnicalSupport() {
  const me = useMe();
  const [thread, setThread] = useState<Thread | null>(null);
  const [error, setError] = useState("");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState<{ day: number; min: number } | null>(null); // after mount only: keeps hydration identical
  const endRef = useRef<HTMLDivElement>(null);
  const lastCount = useRef(0);

  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/support/chat", { cache: "no-store" });
      const d = (await r.json()) as { ok?: boolean; thread?: Thread; error?: string };
      if (d.ok && d.thread) { setThread(d.thread); setError(""); } else setError(d.error ?? "Could not load your conversation.");
    } catch { setError("Could not reach the server."); }
  }, []);

  useEffect(() => {
    setNow(istNow());
    void load();
    const id = setInterval(() => { if (document.visibilityState === "visible") { void load(); setNow(istNow()); } }, POLL_MS);
    return () => clearInterval(id);
  }, [load]);

  useEffect(() => {
    const n = thread?.messages.length ?? 0;
    if (n !== lastCount.current) { lastCount.current = n; endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" }); }
  }, [thread]);

  const send = async () => {
    const body = text.trim();
    if (!body || busy) return;
    setBusy(true);
    setError("");
    try {
      const r = await fetch("/api/support/chat", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: body }) });
      const d = (await r.json()) as { ok?: boolean; error?: string };
      if (d.ok) { setText(""); await load(); } else setError(d.error ?? "Could not send your message.");
    } catch { setError("Could not reach the server."); }
    setBusy(false);
  };

  const today = now ? HOURS.find((h) => h.day === now.day) : undefined;
  const openNow = !!(now && today?.open && now.min >= today.open[0] && now.min < today.open[1]);
  const messages = thread?.messages ?? [];

  return (
    <div className="ts-page">
      <style>{CSS}</style>
      <div className="ts-head">
        <span className="ts-badge" aria-hidden="true">🛠️</span>
        <div>
          <h1 className="ts-h1">Technical Support</h1>
          <p className="ts-sub">Chat with the Cluvex technical team. Describe the problem and we reply right here.</p>
        </div>
      </div>

      <div className="ts-grid">
        <section className="ts-card ts-chat" aria-label="Conversation with the technical team">
          <div className="ts-chat-top">
            <div><strong>Cluvex Technical Team</strong><div className="ts-sub" style={{ margin: 0 }}>{thread?.status === "resolved" ? "Marked resolved — write again to reopen" : "Usually replies within support hours"}</div></div>
            {now ? <span className={`ts-pill ${openNow ? "ts-pill-on" : "ts-pill-off"}`}>{openNow ? "TEAM ONLINE" : "OFFLINE — WE'LL REPLY SOON"}</span> : null}
          </div>

          <div className="ts-msgs" role="log" aria-live="polite">
            {thread && messages.length === 0 ? (
              <div className="ts-empty">
                <div style={{ fontSize: "1.6rem" }} aria-hidden="true">💬</div>
                <strong>No messages yet</strong>
                <span>Pick a topic below or write your own message to start.</span>
              </div>
            ) : null}
            {!thread && !error ? <div className="ts-empty"><span>Loading…</span></div> : null}
            {messages.map((m, i) => {
              const mine = m.from === "reseller";
              const newDay = i === 0 || dayLabel(messages[i - 1].at) !== dayLabel(m.at);
              return (
                <div key={m.id}>
                  {newDay ? <div className="ts-day">{dayLabel(m.at)}</div> : null}
                  <div className={`ts-row ${mine ? "ts-mine" : "ts-theirs"}`}>
                    <div className="ts-bubble">
                      {!mine ? <div className="ts-author">{m.author}</div> : null}
                      <div className="ts-text">{m.text}</div>
                      <div className="ts-time">{clock(m.at)}</div>
                    </div>
                  </div>
                </div>
              );
            })}
            <div ref={endRef} />
          </div>

          {messages.length === 0 ? (
            <div className="ts-topics">{TOPICS.map((t) => <button key={t} type="button" className="ts-topic" onClick={() => setText(t)}>{t}</button>)}</div>
          ) : null}
          {error ? <div className="ts-err" role="alert">{error}</div> : null}
          <div className="ts-compose">
            <textarea
              className="input ts-input"
              rows={2}
              maxLength={2000}
              placeholder={`Message the technical team${me?.name ? `, ${me.name.split(/\s+/)[0]}` : ""}…`}
              aria-label="Message"
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void send(); } }}
            />
            <button type="button" className="btn-primary ts-send" onClick={() => void send()} disabled={busy || !text.trim()}>{busy ? "Sending…" : "Send"}</button>
          </div>
          <div className="ts-hint">Enter to send · Shift+Enter for a new line · Never share passwords or OTP codes here.</div>
        </section>

        <aside className="ts-side">
          <div className="ts-card">
            <div className="ts-title">How it works</div>
            <ol className="ts-steps">
              <li><b>Tell us what&apos;s wrong</b><span>What you were doing, what you expected and what happened.</span></li>
              <li><b>We reply here</b><span>Replies show up in this chat. Keep the page open or come back later.</span></li>
              <li><b>Resolved?</b><span>We mark the chat resolved. Write again any time to reopen it.</span></li>
            </ol>
          </div>
          <div className="ts-card">
            <div className="ts-title">Support hours <span className="ts-sub" style={{ margin: 0 }}>(IST)</span></div>
            <div className="ts-hours">
              {HOURS.map((h) => (
                <div key={h.day} className={`ts-hour${now?.day === h.day ? " ts-hour-today" : ""}`}>
                  <span>{h.label}</span><span>{h.open ? `${fmtMin(h.open[0])} – ${fmtMin(h.open[1])}` : "Closed"}</span>
                </div>
              ))}
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}

const CSS = `
.ts-page{padding:1.5rem 2rem;max-width:1100px}
@media(max-width:700px){.ts-page{padding:1rem}}
.ts-head{display:flex;gap:.9rem;align-items:center;margin-bottom:1.25rem}
.ts-badge{display:inline-flex;align-items:center;justify-content:center;width:2.8rem;height:2.8rem;border-radius:12px;background:rgba(34,197,94,.16);font-size:1.3rem}
.ts-h1{font-size:1.6rem;font-weight:800;color:var(--text-primary);margin:0}
.ts-sub{font-size:.8rem;color:var(--text-muted);margin:.15rem 0 0}
.ts-grid{display:grid;grid-template-columns:minmax(0,1fr) 300px;gap:1.1rem;align-items:start}
@media(max-width:900px){.ts-grid{grid-template-columns:1fr}}
.ts-card{background:var(--bg-panel);border:1px solid var(--border-accent);border-radius:var(--radius-card);padding:1rem 1.1rem}
.ts-side{display:flex;flex-direction:column;gap:1rem}
.ts-title{font-weight:700;font-size:.9rem;color:var(--text-primary);margin-bottom:.7rem}
.ts-chat{display:flex;flex-direction:column;padding:0;overflow:hidden;min-height:560px}
.ts-chat-top{display:flex;justify-content:space-between;align-items:center;gap:.75rem;padding:.85rem 1.1rem;border-bottom:1px solid var(--border);font-size:.9rem;color:var(--text-primary)}
.ts-pill{font-size:.6rem;font-weight:800;letter-spacing:.08em;border-radius:99px;padding:.25rem .6rem;white-space:nowrap}
.ts-pill-on{background:rgba(34,197,94,.15);color:var(--green-400);border:1px solid rgba(34,197,94,.4)}
.ts-pill-off{background:rgba(245,158,11,.12);color:var(--amber-400);border:1px solid rgba(245,158,11,.35)}
.ts-msgs{flex:1;overflow-y:auto;padding:1rem 1.1rem;display:flex;flex-direction:column;gap:.5rem;max-height:520px;min-height:300px}
.ts-empty{margin:auto;text-align:center;display:flex;flex-direction:column;gap:.35rem;align-items:center;color:var(--text-muted);font-size:.8rem}
.ts-empty strong{color:var(--text-primary);font-size:.95rem}
.ts-day{text-align:center;font-size:.65rem;color:var(--text-muted);margin:.4rem 0}
.ts-row{display:flex;margin-bottom:.35rem}
.ts-mine{justify-content:flex-end}
.ts-bubble{max-width:78%;border-radius:14px;padding:.55rem .8rem;background:var(--bg-elevated);border:1px solid var(--border)}
.ts-mine .ts-bubble{background:var(--accent);border-color:transparent;color:#fff}
.ts-author{font-size:.65rem;font-weight:700;color:var(--accent-light);margin-bottom:.15rem}
.ts-text{font-size:.85rem;white-space:pre-wrap;overflow-wrap:anywhere}
.ts-time{font-size:.6rem;opacity:.65;text-align:right;margin-top:.2rem}
.ts-topics{display:flex;flex-wrap:wrap;gap:.45rem;padding:0 1.1rem .75rem}
.ts-topic{font-size:.72rem;border:1px solid var(--border);background:var(--bg-elevated);color:var(--text-secondary);border-radius:99px;padding:.3rem .7rem;cursor:pointer}
.ts-topic:hover{border-color:var(--accent);color:var(--text-primary)}
.ts-err{margin:0 1.1rem .5rem;font-size:.78rem;color:var(--red-400)}
.ts-compose{display:flex;gap:.6rem;padding:.75rem 1.1rem;border-top:1px solid var(--border);align-items:flex-end}
.ts-input{flex:1;resize:none;font-size:.85rem}
.ts-send{height:2.5rem;padding:0 1.2rem}
.ts-hint{font-size:.65rem;color:var(--text-muted);padding:0 1.1rem .8rem}
.ts-steps{margin:0;padding-left:1.1rem;display:flex;flex-direction:column;gap:.6rem;font-size:.8rem;color:var(--text-primary)}
.ts-steps span{display:block;color:var(--text-muted);font-size:.72rem}
.ts-hours{display:flex;flex-direction:column;gap:.25rem}
.ts-hour{display:flex;justify-content:space-between;font-size:.75rem;color:var(--text-muted);padding:.3rem .5rem;border-radius:8px}
.ts-hour-today{background:rgba(34,197,94,.12);color:var(--green-400);font-weight:700}
`;
