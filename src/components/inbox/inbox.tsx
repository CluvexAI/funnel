"use client";

// The Inbox: every lead of this workspace is a conversation. A thread holds what the lead sent (the form they filled in), the notes and calls the
// team logged, the messages the AI agent sent, and the emails written here. Replies go out by email to the lead's own address; they come back to the
// signed-in account's email (there is no inbound mail capture). Nothing here is sample data: a new account has no conversations.

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { addNote, assignLead, isCrmLoaded, useCrm } from "@/components/pipeline/store";
import type { CrmDb, CrmLead } from "@/components/pipeline/types";

interface ServerMessage { id: string; leadId: string; at: number; to: string; subject: string; body: string; by: string; status: "sent" | "failed"; error?: string }
type Item =
  | { id: string; at: number; kind: "form"; title: string; fields: { q: string; a: string }[] }
  | { id: string; at: number; kind: "created"; title: string }
  | { id: string; at: number; kind: "note"; by: string; body: string }
  | { id: string; at: number; kind: "call"; title: string; detail: string }
  | { id: string; at: number; kind: "agent"; channel: string; body: string; status: string }
  | { id: string; at: number; kind: "email"; subject: string; body: string; by: string; failed: boolean; error?: string };

const VIEWS = [["mine", "Mine"], ["unassigned", "Unassigned"], ["all", "All"]] as const;
type View = (typeof VIEWS)[number][0];
const REFRESH_MS = 30_000;

const when = (t: number): string => new Date(t).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
function ago(t: number, now: number): string {
  const s = Math.max(0, Math.round((now - t) / 1000));
  if (s < 60) return "now";
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86_400) return `${Math.floor(s / 3600)}h`;
  if (s < 30 * 86_400) return `${Math.floor(s / 86_400)}d`;
  return new Date(t).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
}

function threadOf(db: CrmDb, lead: CrmLead, sent: ServerMessage[]): Item[] {
  const out: Item[] = [];
  if (lead.sourcePageId && lead.formSnapshot?.length) {
    out.push({ id: `f-${lead.id}`, at: lead.createdAt, kind: "form", title: `Filled in ${lead.sourceMeta?.pageTitle || "a form"}`, fields: [...lead.formSnapshot].sort((a, b) => a.order - b.order).map((f) => ({ q: f.question, a: f.answer })) });
  } else {
    out.push({ id: `c-${lead.id}`, at: lead.createdAt, kind: "created", title: lead.origin === "lead_finder" ? "Found with Lead Finder" : lead.origin === "ai_audit" ? "Added from an AI Audit" : lead.sourcePageId ? `Came from ${lead.sourceMeta?.pageTitle || "a page"}` : "Added to your pipeline" });
  }
  for (const n of db.notes) if (n.leadId === lead.id) out.push({ id: n.id, at: n.createdAt, kind: "note", by: n.authorName, body: n.body });
  for (const c of db.calls) if (c.leadId === lead.id) out.push({ id: c.id, at: c.startedAt, kind: "call", title: c.byAgent ? "AI agent call" : `Call by ${c.userName}`, detail: [c.outcome ? c.outcome.replace(/_/g, " ") : c.disposition ? String(c.disposition).replace(/_/g, " ") : "", c.durationS ? `${Math.round(c.durationS / 60) || 1} min` : "", c.notes ?? ""].filter(Boolean).join(" · ") });
  for (const a of db.actions) {
    if (a.leadId !== lead.id || a.direction !== "outbound" || !a.payload.body || a.payload.sandbox) continue;
    if (a.channel !== "sms" && a.channel !== "email") continue;
    if (!["sent", "delivered", "failed"].includes(a.status)) continue;
    out.push({ id: a.id, at: a.executedAt ?? a.at, kind: "agent", channel: a.channel, body: a.payload.body, status: a.status });
  }
  for (const m of sent) if (m.leadId === lead.id) out.push({ id: m.id, at: m.at, kind: "email", subject: m.subject, body: m.body, by: m.by, failed: m.status === "failed", error: m.error });
  return out.sort((a, b) => a.at - b.at);
}

export function InboxApp() {
  const db = useCrm();
  const [mounted, setMounted] = useState(false);
  const [view, setView] = useState<View>("all");
  const [query, setQuery] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const [sent, setSent] = useState<ServerMessage[]>([]);
  const [reads, setReads] = useState<Record<string, number>>({});
  const [loadError, setLoadError] = useState("");
  const [now, setNow] = useState(0);

  const pull = useCallback(async () => {
    if (document.visibilityState === "hidden") return;
    try {
      const res = await fetch("/api/inbox", { cache: "no-store" });
      const j = (await res.json().catch(() => null)) as { ok?: boolean; messages?: ServerMessage[]; reads?: Record<string, number>; error?: string } | null;
      if (res.ok && j?.ok) { setSent(j.messages ?? []); setReads(j.reads ?? {}); setLoadError(""); } else setLoadError(j?.error || "Your sent emails couldn't be loaded.");
    } catch { setLoadError("Your sent emails couldn't be loaded."); }
    setNow(Date.now());
  }, []);

  useEffect(() => {
    setMounted(true); // browser-only data (the pipeline lives in this browser) is read after mount so the first render matches the server's
    void pull();
    const t = window.setInterval(() => void pull(), REFRESH_MS);
    const onVisible = () => { if (document.visibilityState === "visible") void pull(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => { window.clearInterval(t); document.removeEventListener("visibilitychange", onVisible); };
  }, [pull]);

  const loaded = mounted && isCrmLoaded();
  const me = db.currentUserId;

  const rows = useMemo(() => {
    const last = new Map<string, number>();
    for (const l of db.leads) last.set(l.id, Math.max(l.createdAt, l.lastContactedAt ?? 0));
    for (const n of db.notes) last.set(n.leadId, Math.max(last.get(n.leadId) ?? 0, n.createdAt));
    for (const c of db.calls) last.set(c.leadId, Math.max(last.get(c.leadId) ?? 0, c.startedAt));
    for (const m of sent) last.set(m.leadId, Math.max(last.get(m.leadId) ?? 0, m.at));
    const q = query.trim().toLowerCase();
    return db.leads
      .map((l) => ({ lead: l, at: last.get(l.id) ?? l.createdAt, unread: !!l.sourcePageId && l.createdAt > (reads[l.id] ?? 0) }))
      .filter((r) => (view === "mine" ? r.lead.ownerId === me : view === "unassigned" ? r.lead.ownerId === null : true))
      .filter((r) => !q || `${r.lead.name} ${r.lead.email} ${r.lead.phone}`.toLowerCase().includes(q))
      .sort((a, b) => Number(b.unread) - Number(a.unread) || b.at - a.at);
  }, [db.leads, db.notes, db.calls, sent, reads, query, view, me]);

  const counts = useMemo(() => ({ mine: db.leads.filter((l) => l.ownerId === me).length, unassigned: db.leads.filter((l) => l.ownerId === null).length, all: db.leads.length }), [db.leads, me]);
  const unreadTotal = useMemo(() => db.leads.filter((l) => !!l.sourcePageId && l.createdAt > (reads[l.id] ?? 0)).length, [db.leads, reads]);
  const open = openId ? db.leads.find((l) => l.id === openId) ?? null : null;

  const select = (id: string) => {
    setOpenId(id);
    const lead = db.leads.find((l) => l.id === id);
    if (lead?.sourcePageId && lead.createdAt > (reads[id] ?? 0)) {
      setReads((r) => ({ ...r, [id]: Date.now() }));
      void fetch("/api/inbox/read", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ leadId: id }) }).catch(() => undefined);
    }
  };

  return (
    <>
      <div className="page-header animate-fade-up">
        <h1 className="page-title">Inbox</h1>
        <p className="page-subtitle">Every lead is a conversation: what they sent, your notes and calls, and the emails you write to them.</p>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "minmax(260px, 320px) 1fr", gap: "1rem", height: "calc(100vh - 200px)", minHeight: 420 }}>
        {/* Conversation list */}
        <div className="card animate-fade-up" style={{ padding: 0, overflow: "hidden", display: "flex", flexDirection: "column" }}>
          <div style={{ padding: "0.75rem", borderBottom: "1px solid var(--border)", display: "grid", gap: "0.6rem" }}>
            <div className="cat-tabs" role="tablist" aria-label="Conversations">
              {VIEWS.map(([k, label]) => (
                <button key={k} type="button" role="tab" aria-selected={view === k} id={`inbox-view-${k}`} className={`cat-tab${view === k ? " active" : ""}`} style={{ fontSize: "0.72rem", padding: "0.3rem 0.6rem" }} onClick={() => setView(k)}>
                  {label} <span style={{ opacity: 0.7, fontSize: "0.65rem" }}>({mounted ? counts[k] : 0})</span>
                </button>
              ))}
            </div>
            <input className="input" aria-label="Search conversations" placeholder="Search name, email or phone" value={query} onChange={(e) => setQuery(e.target.value)} style={{ height: 34, fontSize: "0.8rem" }} />
            {mounted && unreadTotal ? <div style={{ fontSize: "0.72rem", color: "var(--accent-light)" }} aria-live="polite">{unreadTotal} new {unreadTotal === 1 ? "lead" : "leads"} to read</div> : null}
          </div>
          <div style={{ flex: 1, overflow: "auto" }} role="list" aria-label="Conversation list">
            {!loaded ? <p style={{ padding: "1.5rem 1rem", color: "var(--text-muted)", fontSize: "0.8rem" }}>Loading…</p> : null}
            {loaded && rows.length === 0 ? (
              <div style={{ padding: "2.5rem 1rem", textAlign: "center", color: "var(--text-muted)", fontSize: "0.8rem" }}>
                <div style={{ fontSize: "2rem", marginBottom: "0.5rem" }}>💬</div>
                {db.leads.length === 0 ? (<>No conversations yet. When someone fills in one of your pages, they show up here.<div style={{ marginTop: "0.75rem" }}><Link href="/lead-magnets" className="btn-secondary" style={{ fontSize: "0.78rem", textDecoration: "none" }}>Open Lead Magnets</Link></div></>) : query ? "No conversation matches your search." : view === "mine" ? "Nothing is assigned to you." : "Everything is assigned."}
              </div>
            ) : null}
            {loaded ? rows.map(({ lead, at, unread }) => (
              <button key={lead.id} type="button" role="listitem" onClick={() => select(lead.id)} aria-current={openId === lead.id} style={{ display: "flex", gap: 10, width: "100%", textAlign: "left", padding: "0.7rem 0.85rem", border: 0, borderBottom: "1px solid var(--border)", background: openId === lead.id ? "var(--bg-elevated)" : "transparent", cursor: "pointer", color: "inherit" }}>
                <span aria-hidden style={{ width: 34, height: 34, borderRadius: "50%", display: "grid", placeItems: "center", flexShrink: 0, fontWeight: 700, background: "var(--accent-soft, var(--bg-elevated))", color: "var(--accent)" }}>{(lead.name[0] ?? "?").toUpperCase()}</span>
                <span style={{ minWidth: 0, flex: 1 }}>
                  <span style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                    <span style={{ fontWeight: unread ? 800 : 600, fontSize: "0.85rem", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{lead.name || "Unnamed lead"}</span>
                    <span style={{ fontSize: "0.7rem", color: "var(--text-muted)", flexShrink: 0 }}>{now ? ago(at, now) : ""}</span>
                  </span>
                  <span style={{ display: "block", fontSize: "0.74rem", color: "var(--text-muted)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{lead.email || lead.phone || "No contact details"}</span>
                </span>
                {unread ? <span aria-label="Unread" style={{ width: 9, height: 9, borderRadius: "50%", background: "var(--accent)", alignSelf: "center", flexShrink: 0 }} /> : null}
              </button>
            )) : null}
          </div>
        </div>

        {/* Thread */}
        <div className="card animate-fade-up animate-delay-100" style={{ display: "flex", flexDirection: "column", padding: 0, overflow: "hidden" }}>
          {open ? <Thread key={open.id} db={db} lead={open} sent={sent} loadError={loadError} onSent={pull} /> : (
            <div style={{ flex: 1, display: "grid", placeItems: "center", color: "var(--text-muted)", textAlign: "center", padding: "1rem" }}>
              <div><div style={{ fontSize: "2.5rem", marginBottom: "0.75rem" }}>💬</div><p style={{ fontSize: "0.875rem" }}>{loaded && db.leads.length ? "Select a conversation to read it and reply." : "Your conversations will appear here."}</p></div>
            </div>
          )}
        </div>
      </div>
    </>
  );
}

function Thread({ db, lead, sent, loadError, onSent }: { db: CrmDb; lead: CrmLead; sent: ServerMessage[]; loadError: string; onSent: () => Promise<void> }) {
  const items = useMemo(() => threadOf(db, lead, sent), [db, lead, sent]);
  const [mode, setMode] = useState<"email" | "note">("email");
  const first = (lead.name || "").split(/\s+/)[0];
  const [subject, setSubject] = useState(`Hello${first ? ` ${first}` : ""}`);
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { end.current?.scrollIntoView({ block: "end" }); }, [items.length]);

  const canEmail = !!lead.email && !lead.doNotContact;
  const send = async () => {
    if (busy) return;
    setErr("");
    if (mode === "note") { addNote(lead.id, body); setBody(""); return; }
    if (!subject.trim() || !body.trim()) { setErr("Write a subject and a message."); return; }
    setBusy(true);
    try {
      const res = await fetch("/api/inbox/reply", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ leadId: lead.id, subject, body }) });
      const j = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (!res.ok || !j?.ok) setErr(j?.error || "The email could not be sent.");
      else { setBody(""); if (!subject.startsWith("Re:")) setSubject(`Re: ${subject}`); }
      await onSent();
    } catch { setErr("The email could not be sent. Check your connection and try again."); }
    setBusy(false);
  };

  const users = db.users;
  return (
    <>
      <div style={{ padding: "0.85rem 1.1rem", borderBottom: "1px solid var(--border)", display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
        <div style={{ minWidth: 0, flex: 1 }}>
          <div style={{ fontWeight: 700 }}>{lead.name || "Unnamed lead"}</div>
          <div style={{ fontSize: "0.76rem", color: "var(--text-muted)" }}>{[lead.email, lead.phone, lead.city].filter(Boolean).join(" · ") || "No contact details"}</div>
        </div>
        <label style={{ fontSize: "0.74rem", color: "var(--text-muted)", display: "flex", alignItems: "center", gap: 6 }}>
          Assigned to
          <select className="input" aria-label="Assign this conversation" value={lead.ownerId ?? ""} onChange={(e) => assignLead(lead.id, e.target.value || null)} style={{ height: 32, fontSize: "0.78rem", width: "auto" }}>
            <option value="">Unassigned</option>
            {users.map((u) => <option key={u.id} value={u.id}>{u.name}{u.id === db.currentUserId ? " (you)" : ""}</option>)}
          </select>
        </label>
        <Link href="/pipeline" className="btn-secondary" style={{ fontSize: "0.76rem", textDecoration: "none" }}>Open in Pipeline</Link>
      </div>

      <div style={{ flex: 1, overflow: "auto", padding: "1rem 1.1rem", display: "grid", gap: "0.75rem", alignContent: "start" }} role="log" aria-label="Conversation">
        {loadError ? <p role="status" style={{ fontSize: "0.76rem", color: "var(--text-muted)" }}>{loadError}</p> : null}
        {items.map((it) => <Bubble key={it.id} it={it} />)}
        <div ref={end} />
      </div>

      <div style={{ padding: "0.75rem 1rem", borderTop: "1px solid var(--border)", display: "grid", gap: "0.5rem" }}>
        <div className="cat-tabs" role="tablist" aria-label="Write">
          <button type="button" role="tab" aria-selected={mode === "email"} className={`cat-tab${mode === "email" ? " active" : ""}`} style={{ fontSize: "0.72rem", padding: "0.3rem 0.7rem" }} onClick={() => { setMode("email"); setErr(""); }}>Reply by email</button>
          <button type="button" role="tab" aria-selected={mode === "note"} className={`cat-tab${mode === "note" ? " active" : ""}`} style={{ fontSize: "0.72rem", padding: "0.3rem 0.7rem" }} onClick={() => { setMode("note"); setErr(""); }}>Private note</button>
        </div>
        {mode === "email" && !canEmail ? (
          <p style={{ fontSize: "0.78rem", color: "var(--warning, #EAB308)", margin: 0 }}>{lead.doNotContact ? "This person asked not to be contacted, so email is switched off." : "This lead has no email address. Add one in Pipeline to write to them."}</p>
        ) : (
          <>
            {mode === "email" ? <input className="input" aria-label="Subject" placeholder="Subject" maxLength={150} value={subject} onChange={(e) => setSubject(e.target.value)} style={{ height: 34, fontSize: "0.82rem" }} /> : null}
            <textarea className="input" aria-label={mode === "email" ? "Message" : "Note"} placeholder={mode === "email" ? "Write your message…" : "Only your team sees this note."} maxLength={mode === "email" ? 5000 : 2000} value={body} onChange={(e) => setBody(e.target.value)} onKeyDown={(e) => { if ((e.ctrlKey || e.metaKey) && e.key === "Enter") void send(); }} style={{ minHeight: 84, fontSize: "0.84rem", resize: "vertical" }} />
            <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
              <button type="button" className="btn-primary" id="send-new-message-btn" disabled={busy || !body.trim()} onClick={() => void send()} style={{ fontSize: "0.8rem" }}>{busy ? "Sending…" : mode === "email" ? "Send email" : "Save note"}</button>
              <span style={{ fontSize: "0.7rem", color: "var(--text-muted)" }}>{mode === "email" ? "Replies come to your own email address. Ctrl+Enter sends." : "Notes are never sent to the lead."}</span>
              {err ? <span role="alert" style={{ fontSize: "0.78rem", color: "var(--danger, #EF4444)" }}>{err}</span> : null}
            </div>
          </>
        )}
      </div>
    </>
  );
}

function Bubble({ it }: { it: Item }) {
  const meta = { fontSize: "0.68rem", color: "var(--text-muted)", marginBottom: 3 } as const;
  if (it.kind === "created") return <div style={{ textAlign: "center", fontSize: "0.72rem", color: "var(--text-muted)" }}>{it.title} · {when(it.at)}</div>;
  if (it.kind === "call") return <div style={{ textAlign: "center", fontSize: "0.74rem", color: "var(--text-muted)" }}>📞 {it.title}{it.detail ? ` — ${it.detail}` : ""} · {when(it.at)}</div>;
  if (it.kind === "form") {
    return (
      <div style={{ justifySelf: "start", maxWidth: "85%" }}>
        <div style={meta}>{it.title} · {when(it.at)}</div>
        <div style={{ background: "var(--bg-elevated)", border: "1px solid var(--border)", borderRadius: 12, padding: "0.65rem 0.85rem", display: "grid", gap: 4, fontSize: "0.82rem" }}>
          {it.fields.map((f, i) => <div key={i}><span style={{ color: "var(--text-muted)" }}>{f.q}: </span>{f.a || "—"}</div>)}
        </div>
      </div>
    );
  }
  if (it.kind === "note") {
    return (
      <div style={{ justifySelf: "center", maxWidth: "85%" }}>
        <div style={{ ...meta, textAlign: "center" }}>Private note · {it.by} · {when(it.at)}</div>
        <div style={{ background: "color-mix(in srgb, var(--warning, #EAB308) 12%, transparent)", border: "1px dashed color-mix(in srgb, var(--warning, #EAB308) 40%, transparent)", borderRadius: 10, padding: "0.5rem 0.75rem", fontSize: "0.82rem", whiteSpace: "pre-wrap" }}>{it.body}</div>
      </div>
    );
  }
  const mine = it.kind === "email";
  return (
    <div style={{ justifySelf: "end", maxWidth: "85%" }}>
      <div style={{ ...meta, textAlign: "right" }}>{it.kind === "agent" ? `AI agent · ${it.channel === "sms" ? "SMS" : "Email"}${it.status === "failed" ? " · failed" : ""}` : `${it.by} · Email${it.failed ? " · not sent" : ""}`} · {when(it.at)}</div>
      <div style={{ background: mine && it.failed ? "color-mix(in srgb, var(--danger, #EF4444) 14%, transparent)" : "color-mix(in srgb, var(--accent) 16%, transparent)", border: "1px solid var(--border)", borderRadius: 12, padding: "0.6rem 0.85rem", fontSize: "0.84rem", whiteSpace: "pre-wrap" }}>
        {it.kind === "email" ? <div style={{ fontWeight: 700, marginBottom: 4 }}>{it.subject}</div> : null}
        {it.body}
        {it.kind === "email" && it.failed ? <div style={{ marginTop: 6, fontSize: "0.72rem", color: "var(--danger, #EF4444)" }}>{it.error || "Could not be sent."}</div> : null}
      </div>
    </div>
  );
}
