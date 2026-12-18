"use client";

import { useState } from "react";
import { act, fmtTime, useApi } from "@/components/control/ui";
import { PRIORITIES, PRIORITY_LABEL, type AgentNotification, type Priority, type UserPrefs } from "@/lib/agents/notify/types";

// The signed-in admin's view of what the AI agents told them, and their own preferences: the lowest priority they want, quiet hours, and agents to mute.
interface Data { items: (AgentNotification & { read: boolean })[]; unread: number; prefs: UserPrefs; agents: { slug: string; name: string }[] }
const TONE: Record<Priority, string> = { low: "var(--text-muted)", normal: "var(--accent)", high: "#d9a441", urgent: "#e5484d" };
const note = { fontSize: "0.76rem", color: "var(--text-muted)", lineHeight: 1.55, margin: "0 0 0.7rem" } as const;
const URL = "/api/control/agent-notifications";

export function AgentNotifications() {
  const { data, error, reload } = useApi<Data>(URL);
  const [open, setOpen] = useState(false);
  if (error) return <div className="card" role="alert">{error}</div>;
  if (!data) return null;
  const p = data.prefs;
  const save = async (patch: object, msg: string) => { if (await act(URL, { action: "save-prefs", ...patch }, msg)) reload(); };
  const read = async (ids: string[] | "all") => { if (await act(URL, { action: "read", ids }, "Marked as read.")) reload(); };
  const names = new Map(data.agents.map((a) => [a.slug, a.name]));
  return (
    <div className="card" style={{ marginBottom: "1.25rem", display: "grid", gap: "0.7rem" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "1rem" }}>
        <h2 style={{ fontSize: "0.95rem", fontWeight: 700, margin: 0 }}>From the AI agents{data.unread ? ` · ${data.unread} unread` : ""}</h2>
        <span style={{ display: "flex", gap: "0.5rem" }}>
          <button className="btn-secondary" disabled={!data.unread} onClick={() => void read("all")}>Mark all read</button>
          <button className="btn-secondary" onClick={() => setOpen(!open)}>{open ? "Hide my preferences" : "My preferences"}</button>
        </span>
      </div>
      {open ? (
        <div style={{ border: "1px solid var(--border)", borderRadius: 10, padding: "0.8rem" }}>
          <p style={note}>Only for you. Each agent also has its own minimum on its Notifications tab. Urgent always reaches you. Anything held back stays in the agent's inbox.</p>
          <label style={{ fontSize: "0.82rem" }}>Lowest priority I want{" "}
            <select className="input" style={{ width: "10rem" }} value={p.minPriority} onChange={(e) => void save({ minPriority: e.target.value }, "Saved.")}>{PRIORITIES.map((x) => <option key={x} value={x}>{PRIORITY_LABEL[x]}</option>)}</select>
          </label>
          <div style={{ margin: "0.7rem 0 0", fontSize: "0.82rem" }}>
            <label>Pop up on my screen while the console is open for{" "}
              <select className="input" style={{ width: "11rem" }} value={p.popup} onChange={(e) => void save({ popup: e.target.value }, "Saved.")}>
                <option value="off">Never</option>{PRIORITIES.map((x) => <option key={x} value={x}>{PRIORITY_LABEL[x]} and above</option>)}
              </select>
            </label>
          </div>
          <div style={{ margin: "0.7rem 0", fontSize: "0.82rem" }}>
            <label><input type="checkbox" checked={p.quiet !== null} onChange={(e) => void save({ quiet: e.target.checked ? { from: 22, to: 7 } : null }, "Saved.")} /> Quiet hours (India time): lower priorities wait until they end</label>
            {p.quiet ? (
              <span style={{ marginLeft: "0.6rem" }}>
                from <input className="input" style={{ width: "4.5rem" }} type="number" min={0} max={23} value={p.quiet.from} onChange={(e) => void save({ quiet: { from: Number(e.target.value), to: p.quiet!.to } }, "Saved.")} />
                {" "}to <input className="input" style={{ width: "4.5rem" }} type="number" min={0} max={23} value={p.quiet.to} onChange={(e) => void save({ quiet: { from: p.quiet!.from, to: Number(e.target.value) } }, "Saved.")} />
              </span>
            ) : null}
          </div>
          <div style={{ fontSize: "0.82rem", fontWeight: 700, marginBottom: "0.3rem" }}>Mute agents (urgent still comes through)</div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))", gap: "0.15rem" }}>
            {data.agents.map((a) => (
              <label key={a.slug} style={{ fontSize: "0.78rem" }}><input type="checkbox" checked={p.muted.includes(a.slug)} onChange={(e) => void save({ muted: e.target.checked ? [...p.muted, a.slug] : p.muted.filter((s) => s !== a.slug) }, "Saved.")} /> {a.name}</label>
            ))}
          </div>
        </div>
      ) : null}
      {data.items.length === 0 ? <p style={note}>Nothing from the agents for you right now.</p> : data.items.slice(0, 40).map((n) => (
        <div key={n.id} style={{ padding: "0.45rem 0", borderTop: "1px solid var(--border)", fontSize: "0.82rem", opacity: n.read ? 0.6 : 1, display: "flex", justifyContent: "space-between", gap: "1rem" }}>
          <span>
            <strong style={{ color: TONE[n.priority] }}>{PRIORITY_LABEL[n.priority]}</strong> · {names.get(n.agent) ?? n.agent} · {n.title}{n.count > 1 ? ` (×${n.count})` : ""} · <span style={{ color: "var(--text-muted)" }}>{fmtTime(n.at)}</span>
            {n.body ? <span style={{ display: "block", fontSize: "0.74rem", color: "var(--text-muted)" }}>{n.body}</span> : null}
          </span>
          {n.read ? null : <button className="btn-secondary" onClick={() => void read([n.id])}>Read</button>}
        </div>
      ))}
    </div>
  );
}
