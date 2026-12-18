"use client";

import { fmtTime } from "@/components/control/ui";
import { KINDS, PRIORITIES, PRIORITY_LABEL, type Priority } from "@/lib/agents/notify/types";
import { Panel, type ProfileApi } from "./shared";

type P = { p: NonNullable<ProfileApi["profile"]>; a: ProfileApi };
const note = { fontSize: "0.76rem", color: "var(--text-muted)", lineHeight: 1.55, margin: "0 0 0.7rem" } as const;
const TONE: Record<Priority, string> = { low: "var(--text-muted)", normal: "var(--accent)", high: "#d9a441", urgent: "#e5484d" };

/** One agent's notification control: whether it notifies the admins, and the lowest priority it delivers. Everything it sends is kept in its inbox below. */
export function NotifyTab({ p, a }: P) {
  const n = p.notify;
  const save = (patch: object, msg: string) => a.act({ action: "save-notify", ...patch }, msg);
  return (
    <>
      <Panel title="Notifications" subtitle="What this agent tells the admins, and how important it must be to reach them. Each admin also sets their own minimum and quiet hours on the Notifications page; urgent always gets through.">
        <label style={{ display: "flex", gap: "0.55rem", alignItems: "flex-start", fontSize: "0.82rem", marginBottom: "0.8rem" }}>
          <input type="checkbox" checked={n.config.enabled} onChange={(e) => void save({ enabled: e.target.checked }, e.target.checked ? "This agent notifies the admins." : "This agent no longer notifies the admins.")} style={{ marginTop: "0.2rem" }} />
          <span><strong>Notify the admins</strong><span style={{ display: "block", fontSize: "0.74rem", color: "var(--text-muted)" }}>When off, nothing from this agent reaches an admin. It is still written to the inbox below.</span></span>
        </label>
        <label style={{ fontSize: "0.82rem" }}>Lowest priority it delivers{" "}
          <select className="input" style={{ width: "10rem" }} value={n.config.minPriority} disabled={!n.config.enabled} onChange={(e) => void save({ minPriority: e.target.value }, "Saved.")}>
            {PRIORITIES.map((x) => <option key={x} value={x}>{PRIORITY_LABEL[x]}</option>)}
          </select>
        </label>
        <p style={{ ...note, marginTop: "0.8rem" }}>What each kind of event is worth:</p>
        {(Object.keys(KINDS) as (keyof typeof KINDS)[]).map((k) => (
          <div key={k} style={{ fontSize: "0.78rem", padding: "0.25rem 0", borderTop: "1px solid var(--border)", display: "flex", justifyContent: "space-between", gap: "1rem" }}>
            <span>{KINDS[k].label}</span><strong style={{ color: TONE[KINDS[k].priority] }}>{PRIORITY_LABEL[KINDS[k].priority]}{PRIORITIES.indexOf(KINDS[k].priority) < PRIORITIES.indexOf(n.config.minPriority) ? " (below its minimum: inbox only)" : ""}</strong>
          </div>
        ))}
      </Panel>
      <Panel title="Inbox" subtitle="Everything this agent has told the admins, whatever its priority. Repeats within ten minutes are folded into one line.">
        {n.inbox.length === 0 ? <p style={note}>It has not sent any notification yet.</p> : n.inbox.map((x) => (
          <div key={x.id} style={{ padding: "0.5rem 0", borderTop: "1px solid var(--border)", fontSize: "0.8rem" }}>
            <strong style={{ color: TONE[x.priority] }}>{PRIORITY_LABEL[x.priority]}</strong> · {x.title}{x.count > 1 ? ` (×${x.count})` : ""} · <span style={{ color: "var(--text-muted)" }}>{fmtTime(x.at)}</span>
            {x.body ? <div style={{ fontSize: "0.74rem", color: "var(--text-muted)", marginTop: "0.15rem" }}>{x.body}</div> : null}
          </div>
        ))}
      </Panel>
    </>
  );
}
