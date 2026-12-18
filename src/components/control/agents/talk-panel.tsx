"use client";

import { useEffect, useRef, useState } from "react";
import { act, fmtTime, useApi } from "@/components/control/ui";
import { PRIORITY_LABEL, type Priority } from "@/lib/agents/notify/types";
import { MAX_MESSAGE_CHARS, type GatewayMessage } from "@/lib/agents/gateway/types";
import { Panel, type ProfileApi } from "./shared";

type P = { p: NonNullable<ProfileApi["profile"]>; a: ProfileApi };
interface Data { thread: GatewayMessage[]; notifications: { id: string; title: string; priority: Priority; at: number }[] }
const note = { fontSize: "0.76rem", color: "var(--text-muted)", lineHeight: 1.55, margin: "0 0 0.7rem" } as const;

/** Talk to this agent through the communication gateway. Its replies, and anything it queues, are kept in this thread. */
export function TalkTab({ p }: P) {
  const slug = p.agent.slug;
  const rules = p.agent.cls === "C";
  const { data, reload } = useApi<Data>(`/api/control/agent-messages?agent=${encodeURIComponent(slug)}`);
  const [text, setText] = useState("");
  const [about, setAbout] = useState("");
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const thread = data?.thread ?? [];
  useEffect(() => { end.current?.scrollIntoView({ block: "nearest" }); }, [thread.length, busy]);

  const send = async () => {
    if (!text.trim() || busy) return;
    setBusy(true);
    const ok = await act("/api/control/agent-messages", { agent: slug, text, about: about || undefined }, "Sent.");
    setBusy(false);
    if (ok) { setText(""); setAbout(""); reload(); }
  };
  const clear = async () => { if (await act("/api/control/agent-messages", { action: "clear", agent: slug }, "Conversation cleared.")) reload(); };
  const who = (m: GatewayMessage) => (m.from === "admin" ? "You" : m.from === "agent" ? p.agent.name : "Platform");

  return (
    <Panel title={`Talk to ${p.agent.name}`} subtitle={rules ? "This agent runs on rules and has no model, so it answers with a status report of what it is set to do. Use its Rules tab to change that." : "Ask it something, tell it what you want, or answer a notification. It answers as itself, with its own memory and enabled tools; anything that changes data still waits for approval. Start a message with /task to queue a long task."}>
      <div style={{ maxHeight: 380, overflowY: "auto", border: "1px solid var(--border)", borderRadius: 10, padding: "0.6rem", marginBottom: "0.7rem" }}>
        {thread.length === 0 ? <p style={note}>No messages yet.</p> : thread.map((m) => (
          <div key={m.id} style={{ marginBottom: "0.6rem", textAlign: m.from === "admin" ? "right" : "left" }}>
            <div style={{ fontSize: "0.68rem", color: "var(--text-muted)" }}>{who(m)} · {fmtTime(m.at)}{m.costUsd ? ` · $${m.costUsd.toFixed(4)}` : ""}{m.about ? " · reply to a notification" : ""}</div>
            <div style={{ display: "inline-block", maxWidth: "88%", whiteSpace: "pre-wrap", textAlign: "left", fontSize: "0.82rem", padding: "0.45rem 0.7rem", borderRadius: 10, background: m.from === "admin" ? "var(--accent-soft, rgba(236,72,153,0.16))" : "var(--bg-panel)", border: "1px solid var(--border)" }}>{m.text}</div>
          </div>
        ))}
        {busy ? <p style={note}>{p.agent.name} is thinking…</p> : null}
        <div ref={end} />
      </div>
      {data?.notifications.length ? (
        <label style={{ fontSize: "0.76rem", display: "block", marginBottom: "0.5rem" }}>Replying to{" "}
          <select className="input" style={{ maxWidth: "26rem" }} value={about} onChange={(e) => setAbout(e.target.value)}>
            <option value="">Nothing in particular</option>
            {data.notifications.map((n) => <option key={n.id} value={n.id}>{PRIORITY_LABEL[n.priority]} · {n.title.slice(0, 70)} · {fmtTime(n.at)}</option>)}
          </select>
        </label>
      ) : null}
      <textarea className="input" rows={3} maxLength={MAX_MESSAGE_CHARS} value={text} placeholder={rules ? "Ask where it stands…" : "Write to the agent…  (/task <what to do> queues a long task)"} onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) void send(); }} style={{ width: "100%", resize: "vertical" }} />
      <div style={{ display: "flex", gap: "0.5rem", marginTop: "0.5rem" }}>
        <button className="btn-primary" disabled={busy || !text.trim()} onClick={() => void send()}>{busy ? "Sending…" : "Send"}</button>
        <button className="btn-secondary" disabled={busy || thread.length === 0} onClick={() => void clear()}>Clear conversation</button>
      </div>
    </Panel>
  );
}
