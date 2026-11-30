"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { PageHead, api, fmtTime, useApi } from "@/components/control/ui";
import { toast } from "@/components/pipeline/ui";
import type { SupportThread, ThreadSummary } from "@/lib/support/store";

// Admin side of Technical Support: the inbox of reseller conversations and the open conversation with a reply box.

const POLL_MS = 6000;

export function SupportInboxScreen() {
  const list = useApi<{ threads: ThreadSummary[]; waiting: number }>("/api/control/support");
  const [selected, setSelected] = useState<string | null>(null);
  const [thread, setThread] = useState<SupportThread | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);
  const { reload } = list;

  const open = useCallback(async (id: string) => {
    const r = await api(`/api/control/support?id=${encodeURIComponent(id)}`);
    if (r.ok) setThread(r.thread as SupportThread);
  }, []);

  useEffect(() => {
    const t = setInterval(() => { if (document.visibilityState === "visible") { reload(); if (selected) void open(selected); } }, POLL_MS);
    return () => clearInterval(t);
  }, [reload, open, selected]);

  useEffect(() => { endRef.current?.scrollIntoView({ block: "end" }); }, [thread?.messages.length]);

  const choose = (id: string) => { setSelected(id); setThread(null); void open(id).then(reload); };

  const reply = async () => {
    if (!selected || !text.trim() || busy) return;
    setBusy(true);
    const r = await api("/api/control/support", { action: "reply", resellerId: selected, text });
    setBusy(false);
    if (!r.ok) return toast(String(r.error ?? "Could not send."), "error");
    setText("");
    await open(selected);
    reload();
  };
  const setStatus = async (status: "open" | "resolved") => {
    if (!selected) return;
    const r = await api("/api/control/support", { action: "status", resellerId: selected, status });
    if (!r.ok) return toast(String(r.error ?? "Could not update."), "error");
    toast(status === "resolved" ? "Marked resolved." : "Reopened.", "success");
    await open(selected);
    reload();
  };

  const threads = list.data?.threads ?? [];
  return (
    <>
      <PageHead title="Support inbox" subtitle="Technical support chats from resellers. Waiting conversations are listed first." />
      {list.error ? <div className="card" role="alert">{list.error}</div> : null}
      <div style={{ display: "grid", gridTemplateColumns: "minmax(260px, 340px) minmax(0, 1fr)", gap: "1rem", alignItems: "start" }}>
        <div className="card" style={{ padding: 0, maxHeight: 640, overflowY: "auto" }}>
          {threads.length === 0 ? <p style={{ padding: "1.25rem", margin: 0, color: "var(--text-muted)", textAlign: "center", fontSize: "0.85rem" }}>No support chats yet.</p> : null}
          {threads.map((t) => (
            <button key={t.resellerId} type="button" onClick={() => choose(t.resellerId)}
              style={{ display: "block", width: "100%", textAlign: "left", padding: "0.75rem 0.9rem", border: 0, borderBottom: "1px solid var(--border)", cursor: "pointer", color: "inherit",
                background: selected === t.resellerId ? "var(--bg-hover)" : "transparent" }}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: "0.5rem", alignItems: "center" }}>
                <strong style={{ fontSize: "0.85rem" }}>{t.name || "Reseller"}</strong>
                <span style={{ fontSize: "0.65rem", color: "var(--text-muted)" }}>{fmtTime(t.updatedAt)}</span>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", gap: "0.5rem", marginTop: "0.2rem" }}>
                <span style={{ fontSize: "0.75rem", color: "var(--text-muted)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{t.last ? `${t.last.from === "admin" ? "You: " : ""}${t.last.text}` : "—"}</span>
                {t.adminUnread > 0 ? <span className="badge badge-accent">{t.adminUnread}</span> : t.status === "resolved" ? <span className="badge badge-success">resolved</span> : null}
              </div>
            </button>
          ))}
        </div>

        <div className="card" style={{ display: "flex", flexDirection: "column", minHeight: 420 }}>
          {!selected ? <p style={{ margin: "auto", color: "var(--text-muted)", fontSize: "0.85rem" }}>Select a conversation to read and reply.</p> : null}
          {selected && !thread ? <p style={{ margin: "auto", color: "var(--text-muted)", fontSize: "0.85rem" }}>Loading…</p> : null}
          {thread ? (
            <>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.75rem", paddingBottom: "0.7rem", borderBottom: "1px solid var(--border)" }}>
                <div><strong>{thread.name}</strong><div style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>{thread.email}</div></div>
                {thread.status === "open"
                  ? <button className="btn-secondary" style={{ fontSize: "0.78rem" }} onClick={() => void setStatus("resolved")}>Mark resolved</button>
                  : <button className="btn-secondary" style={{ fontSize: "0.78rem" }} onClick={() => void setStatus("open")}>Reopen</button>}
              </div>
              <div style={{ flex: 1, overflowY: "auto", maxHeight: 440, padding: "0.8rem 0", display: "flex", flexDirection: "column", gap: "0.5rem" }}>
                {thread.messages.map((m) => (
                  <div key={m.id} style={{ display: "flex", justifyContent: m.from === "admin" ? "flex-end" : "flex-start" }}>
                    <div style={{ maxWidth: "78%", borderRadius: 14, padding: "0.5rem 0.8rem", background: m.from === "admin" ? "var(--accent)" : "var(--bg-elevated)", color: m.from === "admin" ? "#fff" : "inherit", border: m.from === "admin" ? "none" : "1px solid var(--border)" }}>
                      <div style={{ fontSize: "0.85rem", whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{m.text}</div>
                      <div style={{ fontSize: "0.6rem", opacity: 0.65, textAlign: "right", marginTop: "0.2rem" }}>{m.from === "admin" ? m.author : thread.name} · {fmtTime(m.at)}</div>
                    </div>
                  </div>
                ))}
                <div ref={endRef} />
              </div>
              <div style={{ display: "flex", gap: "0.6rem", alignItems: "flex-end", paddingTop: "0.7rem", borderTop: "1px solid var(--border)" }}>
                <textarea className="input" rows={2} maxLength={2000} style={{ flex: 1, resize: "none", fontSize: "0.85rem" }} placeholder="Reply to the reseller…" aria-label="Reply"
                  value={text} onChange={(e) => setText(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void reply(); } }} />
                <button className="btn-primary" style={{ height: "2.5rem" }} disabled={busy || !text.trim()} onClick={() => void reply()}>{busy ? "Sending…" : "Reply"}</button>
              </div>
            </>
          ) : null}
        </div>
      </div>
    </>
  );
}
