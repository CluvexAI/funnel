"use client";

// Admin control center: Cluvex AI Assistant. Plan limits, per-reseller overrides, usage, and which Apps, Tool Library tools and assistant
// tools the assistant may use. Counts and cost only: no chat text is shown here.

import { useState } from "react";
import { DataTable, Metric, PageHead, StatusBadge, act, askNumber, askReason, fmtDate, fmtTime, td, tdStrong, useApi } from "./ui";

interface Counts { chat: number; tool: number; refused: number; errors: number; tokensIn: number; tokensOut: number; costUsd: number }
interface Plan { daily: number; monthly: number; enabled: boolean; custom: boolean }
interface Row { ws: string; name: string; email: string; plan: string; chat: number; today: number; tool: number; refused: number; errors: number; costUsd: number; lastDay: string | null; override: boolean }
interface Ov { ws: string; name: string; daily?: number; monthly?: number; paused?: boolean; expiresAt: number | null; reason: string; setBy: string; setAt: number }
interface Item { key: string; name: string; on: boolean; openable?: boolean; group?: string; status?: string }
interface ToolItem { name: string; label: string; note: string; on: boolean }
interface Audit { id: string; at: number; actorEmail: string; action: string; targetId: string; reason: string }
interface Data {
  enabled: boolean; plans: Record<"trial" | "active", Plan>; overrides: Ov[];
  usage: { today: Counts; month: Counts; activeToday: number }; resellers: Row[]; company: unknown;
  access: { apps: Item[]; library: Item[]; tools: ToolItem[] }; audit: Audit[];
}
const TABS = ["Overview", "Plan limits", "Resellers", "Access", "Audit log"] as const;
const usd = (n: number) => `$${n.toFixed(n < 1 ? 3 : 2)}`;
const btn = { fontSize: "0.72rem", padding: "0.25rem 0.6rem" } as const;
const card = { marginBottom: "1rem" } as const;

function Switch({ on, label, onChange }: { on: boolean; label: string; onChange: (v: boolean) => void }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)}
      style={{ width: 40, height: 22, borderRadius: 999, border: "1px solid var(--border)", cursor: "pointer", padding: 2, background: on ? "var(--accent)" : "transparent", display: "inline-flex", justifyContent: on ? "flex-end" : "flex-start", flex: "none" }}>
      <span style={{ width: 16, height: 16, borderRadius: "50%", background: on ? "#fff" : "var(--text-muted)" }} />
    </button>
  );
}

export function AssistantAdmin() {
  const { data, error, reload } = useApi<Data>("/api/control/assistant");
  const [tab, setTab] = useState<(typeof TABS)[number]>("Overview");
  const [q, setQ] = useState("");
  const [planFilter, setPlanFilter] = useState("");

  const post = async (body: object, ok = "Saved.") => { if (await act("/api/control/assistant", body, ok)) reload(); };
  const setEnabled = async (enabled: boolean) => {
    const reason = await askReason(enabled ? "Switch the assistant on for everyone" : "Switch the assistant off for everyone", false);
    if (reason !== null) await post({ action: "set-enabled", enabled, reason });
  };
  const editPlan = async (plan: "trial" | "active") => {
    const p = data!.plans[plan];
    const daily = await askNumber(`${plan === "trial" ? "Free trial" : "Paid"}: messages a day`, "Messages one person may send each day (1 to 1000)", p.daily);
    if (daily === null) return;
    const monthly = await askNumber("Messages a month", "Cap for the whole account each month. 0 means no monthly cap.", p.monthly);
    if (monthly === null) return;
    const reason = await askReason(`Set the ${plan} plan to ${daily} a day, ${monthly || "no"} a month`, false);
    if (reason !== null) await post({ action: "set-plan", plan, daily, monthly, enabled: p.enabled, reason });
  };
  const planSwitch = async (plan: "trial" | "active", enabled: boolean) => {
    const p = data!.plans[plan];
    const reason = await askReason(`${enabled ? "Turn on" : "Turn off"} the assistant for the ${plan} plan`, false);
    if (reason !== null) await post({ action: "set-plan", plan, daily: p.daily, monthly: p.monthly, enabled, reason });
  };
  const override = async (r: Row) => {
    const daily = await askNumber(`Daily messages for ${r.name}`, "Messages a day for this reseller only (1 to 1000)", data!.plans[r.plan as "trial" | "active"]?.daily ?? 10);
    if (daily === null) return;
    const monthly = await askNumber("Messages a month", "0 means no monthly cap.", 0);
    if (monthly === null) return;
    const days = await askNumber("For how many days?", "The override ends by itself. 0 means until you remove it.", 30);
    if (days === null) return;
    const reason = await askReason(`Override ${r.name}: ${daily} a day`, true);
    if (reason !== null) await post({ action: "set-override", ws: r.ws, daily, monthly, expiresAt: days > 0 ? Date.now() + days * 86_400_000 : null, reason });
  };
  const pause = async (r: Row, pausedNow: boolean) => {
    if (pausedNow) { const reason = await askReason(`Resume ${r.name}`, false); if (reason !== null && (await act("/api/control/assistant", { action: "clear-override", ws: r.ws, reason }, "Resumed."))) reload(); return; }
    const reason = await askReason(`Pause the assistant for ${r.name}`, true);
    if (reason !== null) await post({ action: "set-override", ws: r.ws, paused: true, reason }, "Paused.");
  };
  const access = (kind: "apps" | "library" | "tools", key: string, on: boolean) => post({ action: "set-access", kind, key, on, reason: "" }, "Saved.");

  const rows = (data?.resellers ?? []).filter((r) => (!planFilter || r.plan === planFilter) && (!q || `${r.name} ${r.email}`.toLowerCase().includes(q.toLowerCase())));
  const paused = new Set((data?.overrides ?? []).filter((o) => o.paused).map((o) => o.ws));

  return (
    <>
      <PageHead title="AI Assistant" subtitle="Message limits, usage and what the assistant may use. You see counts and cost only, never what a reseller wrote.">
        {data ? <label style={{ display: "flex", gap: "0.5rem", alignItems: "center", fontSize: "0.85rem" }}>Assistant for everyone <Switch on={data.enabled} label="Assistant on for everyone" onChange={(v) => void setEnabled(v)} /></label> : null}
        <a className="btn-ghost" style={btn} href="/api/control/assistant/export" download>Export CSV</a>
      </PageHead>
      {error ? <div className="card" role="alert">{error}</div> : null}
      <div role="tablist" style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap", marginBottom: "1rem" }}>
        {TABS.map((t) => <button key={t} role="tab" aria-selected={tab === t} className={tab === t ? "btn-primary" : "btn-ghost"} style={btn} onClick={() => setTab(t)}>{t}</button>)}
      </div>

      {data && tab === "Overview" && (
        <>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: "0.75rem", ...card }}>
            <Metric label="Messages today" value={data.usage.today.chat} />
            <Metric label="Messages this month" value={data.usage.month.chat} />
            <Metric label="Active resellers today" value={data.usage.activeToday} />
            <Metric label="Estimated cost this month" value={usd(data.usage.month.costUsd)} hint="From the model's token use, in US dollars" />
            <Metric label="Hit their limit this month" value={data.usage.month.refused} hint="Messages refused" />
            <Metric label="Errors this month" value={data.usage.month.errors} hint={data.usage.month.chat + data.usage.month.errors ? `${Math.round((data.usage.month.errors / (data.usage.month.chat + data.usage.month.errors)) * 100)}% of turns` : undefined} />
          </div>
          <div className="card" style={{ fontSize: "0.82rem", color: "var(--text-secondary)" }}>
            Limits are checked in this order: a reseller&apos;s own override, then their plan, then the default. A day runs on India time. A message the assistant could not answer is given back, so it does not count.
          </div>
        </>
      )}

      {data && tab === "Plan limits" && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: "1rem" }}>
          {(["trial", "active"] as const).map((plan) => {
            const p = data.plans[plan];
            return (
              <div key={plan} className="card">
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <h2 style={{ fontSize: "0.95rem", fontWeight: 700 }}>{plan === "trial" ? "Free trial" : "Paid"}</h2>
                  <Switch on={p.enabled} label={`Assistant on for the ${plan} plan`} onChange={(v) => void planSwitch(plan, v)} />
                </div>
                <div style={{ display: "flex", justifyContent: "space-between", padding: "0.5rem 0", fontSize: "0.85rem" }}><span>Messages a day</span><b>{p.daily}</b></div>
                <div style={{ display: "flex", justifyContent: "space-between", padding: "0.5rem 0", fontSize: "0.85rem", borderTop: "1px solid var(--border)" }}><span>Messages a month</span><b>{p.monthly || "No cap"}</b></div>
                {!p.custom ? <p style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>Using the default until you save a value.</p> : null}
                <button className="btn-primary" style={{ ...btn, marginTop: "0.5rem" }} onClick={() => void editPlan(plan)}>Edit limits</button>
              </div>
            );
          })}
        </div>
      )}

      {data && tab === "Resellers" && (
        <>
          <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", marginBottom: "0.75rem" }}>
            <input className="input" placeholder="Search name or email" aria-label="Search resellers" value={q} onChange={(e) => setQ(e.target.value)} style={{ maxWidth: 280 }} />
            <select className="input" aria-label="Filter by plan" value={planFilter} onChange={(e) => setPlanFilter(e.target.value)} style={{ maxWidth: 160 }}>
              <option value="">All plans</option><option value="trial">Free trial</option><option value="active">Paid</option>
            </select>
          </div>
          <DataTable head={["Reseller", "Plan", "Today", "This month", "Tool runs", "Refused", "Errors", "Est. cost", "Last active", ""]} empty={rows.length === 0 ? "No resellers match." : undefined}>
            {rows.map((r) => {
              const limit = data.plans[r.plan as "trial" | "active"]?.daily ?? 0;
              return (
                <tr key={r.ws}>
                  <td style={tdStrong}>{r.name}<div style={{ fontWeight: 400, fontSize: "0.72rem", color: "var(--text-muted)" }}>{r.email}</div></td>
                  <td style={td}><StatusBadge value={r.plan === "trial" ? "trial" : "paid"} />{r.override ? <span className="badge badge-neutral" style={{ marginLeft: 4 }}>{paused.has(r.ws) ? "paused" : "override"}</span> : null}</td>
                  <td style={{ ...td, color: limit && r.today >= limit ? "var(--red-400)" : undefined }}>{r.today}{limit ? ` / ${limit}` : ""}</td>
                  <td style={td}>{r.chat}</td><td style={td}>{r.tool}</td><td style={td}>{r.refused}</td><td style={td}>{r.errors}</td>
                  <td style={td}>{usd(r.costUsd)}</td><td style={td}>{r.lastDay ?? "—"}</td>
                  <td style={td}>
                    <button className="btn-ghost" style={btn} onClick={() => void override(r)}>Override</button>{" "}
                    <button className="btn-ghost" style={btn} onClick={() => void pause(r, paused.has(r.ws))}>{paused.has(r.ws) ? "Resume" : "Pause"}</button>
                  </td>
                </tr>
              );
            })}
          </DataTable>
          {data.overrides.length > 0 && (
            <>
              <h2 style={{ fontSize: "0.95rem", fontWeight: 700, margin: "1rem 0 0.5rem" }}>Overrides in force</h2>
              <DataTable head={["Reseller", "Limit", "Ends", "Reason", "Set by", ""]}>
                {data.overrides.map((o) => (
                  <tr key={o.ws}>
                    <td style={tdStrong}>{o.name}</td>
                    <td style={td}>{o.paused ? "Paused" : `${o.daily ?? "plan"} a day${o.monthly !== undefined ? `, ${o.monthly || "no"} a month` : ""}`}</td>
                    <td style={td}>{o.expiresAt ? fmtDate(o.expiresAt) : "Until removed"}</td>
                    <td style={td}>{o.reason}</td><td style={td}>{o.setBy}</td>
                    <td style={td}><button className="btn-ghost" style={btn} onClick={async () => { const reason = await askReason(`Remove the override for ${o.name}`, false); if (reason !== null) await post({ action: "clear-override", ws: o.ws, reason }, "Removed."); }}>Remove</button></td>
                  </tr>
                ))}
              </DataTable>
            </>
          )}
        </>
      )}

      {data && tab === "Access" && (
        <>
          <div className="card" style={{ ...card, fontSize: "0.82rem", color: "var(--text-secondary)" }}>
            Choose what the assistant may use. <b>Apps</b> are on unless you turn them off; an app turned off shows as off in the assistant&apos;s &quot;Your tools&quot; panel and the assistant will not open it. <b>Tool Library</b> tools are off until you turn them on. <b>Assistant tools</b> are the actions the assistant itself can take.
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: "1rem" }}>
            <div className="card"><h2 style={{ fontSize: "0.95rem", fontWeight: 700, marginBottom: "0.4rem" }}>Assistant tools</h2>
              {data.access.tools.map((t) => <Line key={t.name} title={t.label} note={t.note} on={t.on} onChange={(v) => void access("tools", t.name, v)} />)}
            </div>
            <div className="card"><h2 style={{ fontSize: "0.95rem", fontWeight: 700, marginBottom: "0.4rem" }}>Apps</h2>
              {data.access.apps.map((a) => <Line key={a.key} title={a.name} note={a.openable ? "The assistant can open it" : "Shown in the panel only"} on={a.on} onChange={(v) => void access("apps", a.key, v)} />)}
            </div>
            <div className="card"><h2 style={{ fontSize: "0.95rem", fontWeight: 700, marginBottom: "0.4rem" }}>Tool Library</h2>
              {data.access.library.map((t) => <Line key={t.key} title={t.name} note={t.openable ? "The assistant can open it when on" : "Coming soon: nothing to open yet"} on={t.on} disabled={!t.openable} onChange={(v) => void access("library", t.key, v)} />)}
            </div>
          </div>
        </>
      )}

      {data && tab === "Audit log" && (
        <DataTable head={["When", "Who", "Change", "Target", "Reason"]} empty={data.audit.length === 0 ? "No changes yet." : undefined}>
          {data.audit.map((e) => (
            <tr key={e.id}><td style={td}>{fmtTime(e.at)}</td><td style={td}>{e.actorEmail}</td><td style={tdStrong}>{e.action.replace("assistant.", "")}</td><td style={td}>{e.targetId}</td><td style={td}>{e.reason}</td></tr>
          ))}
        </DataTable>
      )}
    </>
  );
}

function Line({ title, note, on, onChange, disabled }: { title: string; note: string; on: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <div style={{ display: "flex", gap: "0.6rem", alignItems: "center", justifyContent: "space-between", padding: "0.45rem 0", borderTop: "1px solid var(--border)", opacity: disabled ? 0.55 : 1 }}>
      <span style={{ minWidth: 0 }}><span style={{ fontSize: "0.85rem", fontWeight: 600 }}>{title}</span><span style={{ display: "block", fontSize: "0.72rem", color: "var(--text-muted)" }}>{note}</span></span>
      {disabled ? <span style={{ fontSize: "0.7rem", color: "var(--text-muted)" }}>Soon</span> : <Switch on={on} label={`${title} for the assistant`} onChange={onChange} />}
    </div>
  );
}
