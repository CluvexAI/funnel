"use client";

import { useState } from "react";
import { DataTable, Metric, PageHead, api, fmtTime, td, tdStrong, useApi } from "@/components/control/ui";
import { toast } from "@/components/pipeline/ui";
import type { omniView } from "@/lib/agents/omniroute-admin";
import { Field, Panel } from "./agents/shared";

type View = ReturnType<typeof omniView>;
type Run = (body: { action: string } & Record<string, unknown>, okText: string) => Promise<boolean>;

/** Admin > OmniRoute: connect the backup model router, choose which models agents may use, and set the backup for each agent. */
export function OmniRouteScreen() {
  const list = useApi<View>("/api/control/omniroute");
  const { reload } = list;
  const d = list.data;
  const [busy, setBusy] = useState("");

  const run: Run = async (body, okText) => {
    setBusy(body.action);
    const r = await api("/api/control/omniroute", body);
    setBusy("");
    if (!r.ok) toast(String(r.error ?? "That didn't work."), "error");
    else { toast(okText, "success"); reload(); }
    return !!r.ok;
  };

  const ticked = (d?.models ?? []).filter((m) => m.enabled);
  const last = d?.connection.lastTest;

  return (
    <>
      <PageHead title="OmniRoute" subtitle="The backup model route. If an agent's own model call fails, or the agent has no key, OmniRoute answers instead; if it fails too, the agent uses its built-in fallback as before.">
        <button className={d?.enabled ? "btn-secondary" : "btn-primary"} disabled={!d || busy === "set-master"} onClick={() => void run({ action: "set-master", on: !d?.enabled }, d?.enabled ? "Backup switched off for every agent." : "Backup switched on.")}>
          {d?.enabled ? "Switch backup off for all" : "Switch backup on"}
        </button>
      </PageHead>

      {list.error ? <div className="card" role="alert">{list.error}</div> : null}
      {d && !d.enabled ? <div className="card" role="status" style={{ borderColor: "var(--red-400)", marginBottom: "1rem" }}><b>Backup is off for every agent.</b> Agents behave exactly as they did before OmniRoute.</div> : null}

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: "0.75rem", marginBottom: "1rem" }}>
        <Metric label="Connection" value={!d ? "—" : !d.connection.baseUrl || !d.connection.hasKey ? "Not set up" : last ? (last.ok ? "Working" : "Failed") : "Saved"} tone={last && !last.ok ? "var(--red-400)" : undefined} hint={last ? `Tested ${fmtTime(last.at)}${last.ok ? `, ${last.latencyMs} ms` : ""}` : undefined} />
        <Metric label="Models for agents" value={d ? `${ticked.length} of ${d.models.length}` : "—"} />
        <Metric label="Backup answers (30 days)" value={d?.totals.answered ?? "—"} hint={d?.totals.rate != null ? `${d.totals.rate}% of runs` : undefined} />
        <Metric label="Last reason" value={d?.totals.lastReason || "—"} hint={d?.totals.lastModel || undefined} />
      </div>

      <ConnectionPanel d={d} busy={busy} run={run} />
      <ModelsPanel d={d} busy={busy} run={run} />
      <AgentsPanel d={d} run={run} />
    </>
  );
}

function ConnectionPanel({ d, busy, run }: { d: View | null; busy: string; run: Run }) {
  const [url, setUrl] = useState<string | null>(null);
  const [key, setKey] = useState("");
  const shown = url ?? d?.connection.baseUrl ?? "";
  return (
    <Panel title="Connection" subtitle="Run OmniRoute yourself (npm i -g omniroute, then omniroute; it listens on http://localhost:20128/v1) or use the address of a hosted one. The key is stored encrypted and is never shown again.">
      <Field label="Server address" hint="Ends in /v1. A local address only works when this server runs on the same machine as OmniRoute.">
        <input className="input" value={shown} onChange={(e) => setUrl(e.target.value)} placeholder="http://localhost:20128/v1" autoComplete="off" spellCheck={false} />
      </Field>
      <Field label="API key" hint={d?.connection.hasKey ? `A key is saved (ends in ${d.connection.last4 || "…"}${d.connection.keySource === "env" ? ", from the server environment" : ""}). Leave empty to keep it.` : "Paste the key from OmniRoute. It is sent only to the address above."}>
        <input className="input" type="password" value={key} onChange={(e) => setKey(e.target.value)} placeholder={d?.connection.hasKey ? "••••••••" : "API key"} autoComplete="new-password" spellCheck={false} />
      </Field>
      <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
        <button className="btn-primary" disabled={busy === "save-connection" || !shown.trim()} onClick={() => void run({ action: "save-connection", baseUrl: shown, apiKey: key }, "Connection saved.").then((ok) => { if (ok) { setKey(""); setUrl(null); } })}>Save</button>
        <button className="btn-secondary" disabled={busy === "test-connection"} onClick={() => void run({ action: "test-connection" }, "OmniRoute answered.")}>Test connection</button>
        {d?.connection.hasKey && d.connection.keySource === "connector" ? <button className="btn-secondary" onClick={() => void run({ action: "save-connection", baseUrl: shown, clearKey: true }, "Key removed.")}>Remove key</button> : null}
      </div>
      {d?.connection.lastTest && !d.connection.lastTest.ok ? <p role="alert" style={{ color: "var(--red-400)", fontSize: "0.78rem", marginTop: "0.6rem" }}>{d.connection.lastTest.error}</p> : null}
    </Panel>
  );
}

function ModelsPanel({ d, busy, run }: { d: View | null; busy: string; run: Run }) {
  const [sel, setSel] = useState<Set<string> | null>(null);
  const [q, setQ] = useState("");
  const models = d?.models ?? [];
  const cur = sel ?? new Set(models.filter((m) => m.enabled).map((m) => m.id));
  const shown = models.filter((m) => !q || m.id.toLowerCase().includes(q.toLowerCase()));
  const toggle = (id: string) => { const n = new Set(cur); if (n.has(id)) n.delete(id); else n.add(id); setSel(n); };
  const options = models.filter((m) => m.enabled).map((m) => m.id);
  const tierSel = (tier: string) => (d?.tierDefaults as Record<string, string | undefined> | undefined)?.[tier] ?? "";
  return (
    <Panel title="Models" subtitle="Fetch the list from OmniRoute, then tick the models agents may use as a backup. New models start unticked." action={<button className="btn-secondary" disabled={busy === "refresh-models"} onClick={() => void run({ action: "refresh-models" }, "Model list updated.").then(() => setSel(null))}>Refresh from OmniRoute</button>}>
      {models.length ? (
        <>
          <div style={{ display: "flex", gap: "0.5rem", marginBottom: "0.6rem", flexWrap: "wrap", alignItems: "center" }}>
            <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter models (for example free, claude, gpt)" aria-label="Filter models" style={{ flex: "1 1 220px" }} />
            <button className="btn-secondary" onClick={() => setSel(new Set([...cur, ...shown.map((m) => m.id)]))}>Tick shown ({shown.length})</button>
            <button className="btn-secondary" onClick={() => { const drop = new Set(shown.map((m) => m.id)); setSel(new Set([...cur].filter((id) => !drop.has(id)))); }}>Untick shown</button>
          </div>
          <div style={{ maxHeight: 260, overflow: "auto", border: "1px solid var(--border)", borderRadius: 8, padding: "0.4rem 0.6rem" }}>
            {shown.map((m) => (
              <label key={m.id} style={{ display: "flex", gap: "0.5rem", alignItems: "center", padding: "0.2rem 0", fontSize: "0.8rem", color: "var(--text-secondary)" }}>
                <input type="checkbox" checked={cur.has(m.id)} onChange={() => toggle(m.id)} /> {m.id}
              </label>
            ))}
          </div>
          <div style={{ display: "flex", gap: "0.5rem", marginTop: "0.6rem", flexWrap: "wrap" }}>
            <button className="btn-primary" disabled={busy === "set-models" || !sel} onClick={() => void run({ action: "set-models", ids: [...cur] }, "Models saved.").then(() => setSel(null))}>Save ticked models ({cur.size})</button>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))", gap: "0.75rem", marginTop: "1rem" }}>
            <Field label="Default backup model" hint="Used by every agent that has no choice of its own.">
              <ModelSelect value={d?.defaultModel ?? ""} options={options} onChange={(v) => void run({ action: "set-default", model: v }, "Default saved.")} empty="No default" />
            </Field>
            {(d?.tiers ?? []).map((t) => (
              <Field key={t} label={`${t[0].toUpperCase()}${t.slice(1)} agents`} hint="Overrides the default for this kind of agent.">
                <ModelSelect value={tierSel(t)} options={options} onChange={(v) => void run({ action: "set-tier-defaults", tierDefaults: { ...(d?.tierDefaults ?? {}), [t]: v } }, "Saved.")} empty="Use the default" />
              </Field>
            ))}
          </div>
        </>
      ) : <p style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>No models yet. Save the connection, then press Refresh from OmniRoute.</p>}
    </Panel>
  );
}

function ModelSelect({ value, options, onChange, empty }: { value: string; options: string[]; onChange: (v: string) => void; empty: string }) {
  return (
    <select className="input" value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">{empty}</option>
      {value && !options.includes(value) ? <option value={value}>{value}</option> : null}
      {options.map((id) => <option key={id} value={id}>{id}</option>)}
    </select>
  );
}

function AgentsPanel({ d, run }: { d: View | null; run: Run }) {
  const models = (d?.models ?? []).filter((m) => m.enabled).map((m) => m.id);
  const [testing, setTesting] = useState("");
  const test = async (slug: string) => {
    setTesting(slug);
    const r = await api("/api/control/omniroute", { action: "test-agent", slug });
    setTesting("");
    const t = r.test as { ok: boolean; model: string; latencyMs: number; error?: string } | undefined;
    if (r.ok && t?.ok) toast(`${slug}: ${t.model} answered in ${t.latencyMs} ms.`, "success");
    else toast(String(t?.error ?? r.error ?? "That didn't work."), "error");
  };
  return (
    <Panel title="Agents" subtitle="Backup per agent. “Works alone” lets OmniRoute answer when the agent has no key of its own."
      action={<div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap" }}>
        <button className="btn-secondary" onClick={() => void run({ action: "set-backup-all", enabled: true }, "Backup on for every agent.")}>All on</button>
        <button className="btn-secondary" onClick={() => void run({ action: "set-backup-all", enabled: false }, "Backup off for every agent.")}>All off</button>
        <button className="btn-secondary" onClick={() => void run({ action: "set-backup-all", model: "" }, "Every agent uses the default model.")}>Reset models</button>
      </div>}>
      <DataTable head={["Agent", "Backup", "Model", "Works alone", "Status", "30 days", ""]} empty={d ? undefined : "Loading…"}>
        {(d?.agents ?? []).map((a) => (
          <tr key={a.slug}>
            <td style={tdStrong}>{a.name}<div style={{ fontSize: "0.68rem", fontWeight: 400, color: "var(--text-muted)" }}>{a.slug}</div></td>
            <td style={td}><input type="checkbox" aria-label={`Backup for ${a.name}`} checked={a.enabled} onChange={(e) => void run({ action: "set-agent-backup", slug: a.slug, enabled: e.target.checked }, "Saved.")} /></td>
            <td style={td}><ModelSelect value={a.model} options={models} onChange={(v) => void run({ action: "set-agent-backup", slug: a.slug, model: v }, "Saved.")} empty={a.effectiveModel ? `Default (${a.effectiveModel})` : "Default"} /></td>
            <td style={td}><input type="checkbox" aria-label={`Works alone for ${a.name}`} checked={a.onMissingKey} onChange={(e) => void run({ action: "set-agent-backup", slug: a.slug, onMissingKey: e.target.checked }, "Saved.")} /></td>
            <td style={td}>{a.ready ? <span className="badge badge-success">Ready</span> : <span title={a.reason} className="badge badge-neutral">Not ready</span>}</td>
            <td style={td}>{a.stats.answered}{a.stats.rate != null ? ` (${a.stats.rate}%)` : ""}{a.stats.lastReason ? <div style={{ fontSize: "0.68rem", color: "var(--text-muted)" }}>last: {a.stats.lastReason}</div> : null}</td>
            <td style={td}><button className="btn-secondary" style={{ fontSize: "0.72rem", padding: "0.25rem 0.6rem" }} disabled={!a.ready || testing === a.slug} onClick={() => void test(a.slug)}>{testing === a.slug ? "Testing…" : "Test"}</button></td>
          </tr>
        ))}
      </DataTable>
    </Panel>
  );
}
