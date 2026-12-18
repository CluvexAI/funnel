"use client";

import { useMemo, useState } from "react";
import { DataTable, PageHead, act, fmtTime, td, tdStrong, useApi } from "@/components/control/ui";
import { AgentNotifications } from "./agent-notifications";
import type { SentRow } from "@/lib/notifications/store";

// Admin: write a notification, choose who gets it, and see what was sent and how many resellers have read it.

interface Data { sent: SentRow[]; resellers: { resellerId: string; name: string; email: string }[] }
const LEVELS = [["info", "Info"], ["success", "Good news"], ["warning", "Heads up"], ["urgent", "Urgent"]] as const;

export function NotificationsAdminScreen() {
  const { data, error, reload } = useApi<Data>("/api/control/notifications");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [level, setLevel] = useState<string>("info");
  const [link, setLink] = useState("");
  const [everyone, setEveryone] = useState(true);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [filter, setFilter] = useState("");
  const [busy, setBusy] = useState(false);

  const resellers = data?.resellers ?? [];
  const shown = useMemo(() => resellers.filter((r) => `${r.name} ${r.email}`.toLowerCase().includes(filter.trim().toLowerCase())), [resellers, filter]);
  const names = useMemo(() => new Map(resellers.map((r) => [r.resellerId, r.name])), [resellers]);
  const toggle = (id: string) => setPicked((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const ready = title.trim() && body.trim() && (everyone || picked.size > 0);

  const send = async () => {
    if (!ready || busy) return;
    setBusy(true);
    const ok = await act("/api/control/notifications", { action: "send", title, body, level, link, audience: everyone ? "all" : [...picked] }, everyone ? "Sent to all resellers." : `Sent to ${picked.size} reseller${picked.size === 1 ? "" : "s"}.`);
    setBusy(false);
    if (ok) { setTitle(""); setBody(""); setLink(""); setLevel("info"); setPicked(new Set()); setEveryone(true); reload(); }
  };
  const remove = async (id: string) => { if (await act("/api/control/notifications", { action: "delete", id }, "Deleted.")) reload(); };

  return (
    <>
      <PageHead title="Notifications" subtitle="Send updates and alerts to resellers. They see them behind the bell at the top right of their dashboard." />
      {error ? <div className="card" role="alert">{error}</div> : null}
      <AgentNotifications />
      <div className="card" style={{ marginBottom: "1.25rem", display: "grid", gap: "0.8rem" }}>
        <h2 style={{ fontSize: "0.95rem", fontWeight: 700, margin: 0 }}>New notification</h2>
        <label style={{ display: "grid", gap: "0.3rem", fontSize: "0.75rem", fontWeight: 700 }}>Title
          <input className="input" maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. New training batch starts Monday" />
        </label>
        <label style={{ display: "grid", gap: "0.3rem", fontSize: "0.75rem", fontWeight: 700 }}>Message
          <textarea className="input" rows={4} maxLength={2000} value={body} onChange={(e) => setBody(e.target.value)} style={{ resize: "vertical" }} />
        </label>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: "0.8rem" }}>
          <label style={{ display: "grid", gap: "0.3rem", fontSize: "0.75rem", fontWeight: 700 }}>Type
            <select className="input" value={level} onChange={(e) => setLevel(e.target.value)}>{LEVELS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
          </label>
          <label style={{ display: "grid", gap: "0.3rem", fontSize: "0.75rem", fontWeight: 700 }}>Link (optional)
            <input className="input" value={link} onChange={(e) => setLink(e.target.value)} placeholder="/reselling or https://…" />
          </label>
        </div>
        <div style={{ display: "grid", gap: "0.5rem" }}>
          <div style={{ fontSize: "0.75rem", fontWeight: 700 }}>Send to</div>
          <label style={{ display: "flex", gap: "0.5rem", alignItems: "center", fontSize: "0.85rem" }}><input type="radio" checked={everyone} onChange={() => setEveryone(true)} /> All resellers ({resellers.length})</label>
          <label style={{ display: "flex", gap: "0.5rem", alignItems: "center", fontSize: "0.85rem" }}><input type="radio" checked={!everyone} onChange={() => setEveryone(false)} /> Selected resellers{!everyone ? ` (${picked.size} chosen)` : ""}</label>
          {!everyone ? (
            <div style={{ border: "1px solid var(--border)", borderRadius: 10, padding: "0.6rem" }}>
              <input className="input" placeholder="Search by name or email" value={filter} onChange={(e) => setFilter(e.target.value)} style={{ marginBottom: "0.5rem" }} />
              <div style={{ maxHeight: 200, overflowY: "auto", display: "grid", gap: "0.2rem" }}>
                {shown.map((r) => (
                  <label key={r.resellerId} style={{ display: "flex", gap: "0.5rem", alignItems: "center", fontSize: "0.82rem", padding: "0.2rem 0.3rem" }}>
                    <input type="checkbox" checked={picked.has(r.resellerId)} onChange={() => toggle(r.resellerId)} />
                    <span>{r.name}</span><span style={{ color: "var(--text-muted)", fontSize: "0.72rem" }}>{r.email}</span>
                  </label>
                ))}
                {shown.length === 0 ? <span style={{ color: "var(--text-muted)", fontSize: "0.8rem" }}>No resellers match.</span> : null}
              </div>
            </div>
          ) : null}
        </div>
        <div><button className="btn-primary" disabled={!ready || busy} onClick={() => void send()}>{busy ? "Sending…" : "Send notification"}</button></div>
      </div>

      <h2 style={{ fontSize: "0.95rem", fontWeight: 700, margin: "1rem 0 0.5rem" }}>Sent</h2>
      <DataTable head={["When", "Title", "Type", "To", "Read", ""]} empty={data && data.sent.length === 0 ? "Nothing sent yet." : undefined}>
        {data?.sent.map((n) => (
          <tr key={n.id}>
            <td style={td}>{fmtTime(n.createdAt)}</td>
            <td style={tdStrong}>{n.title}<div style={{ fontWeight: 400, color: "var(--text-muted)", fontSize: "0.75rem", maxWidth: 380, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{n.body}</div></td>
            <td style={td}>{n.level}</td>
            <td style={td}>{n.audience === "all" ? "All resellers" : n.audience.map((id) => names.get(id) ?? id).join(", ")}</td>
            <td style={td}>{n.readCount}{n.audience === "all" ? ` / ${resellers.length}` : ` / ${n.audience.length}`}</td>
            <td style={td}><button className="btn-ghost" style={{ fontSize: "0.75rem", color: "var(--red-400)" }} onClick={() => void remove(n.id)}>Delete</button></td>
          </tr>
        ))}
      </DataTable>
    </>
  );
}
