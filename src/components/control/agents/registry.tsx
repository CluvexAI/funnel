"use client";

import { KIE_IMAGE_MODEL, KIE_IMAGE_MODELS, KIE_VIDEO_MODEL, KIE_VIDEO_MODELS, type KieModelInfo } from "@/lib/ai-images/kie-models";
import Link from "next/link";
import { useState } from "react";
import { DataTable, Metric, PageHead, StatusBadge, api, fmtTime, td, tdStrong, useApi } from "@/components/control/ui";
import { Modal, toast } from "@/components/pipeline/ui";
import type { registrySummary } from "@/lib/agents/admin";
import { CONNECTOR_TYPES, CLASS_LABEL, type AgentClass } from "@/lib/agents/types";
import { Field, Panel, pct, usd } from "./shared";
import { RulesEditor } from "./policy-panel";

type Summary = ReturnType<typeof registrySummary>;
type Row = Summary["agents"][number];
type Conn = Summary["connectors"][number];

const CLASS_TONE: Record<AgentClass, string> = { A: "badge-accent", B: "badge-success", C: "badge-neutral" };

/** The Agent Registry: every AI agent and employee, with status, version, activity, pending approvals and test pass rate. */
export function AgentRegistryScreen() {
  const list = useApi<Summary>("/api/control/agents");
  const [adding, setAdding] = useState(false);
  const [filter, setFilter] = useState<"all" | AgentClass>("all");
  const { reload } = list;
  const data = list.data;
  const rows = (data?.agents ?? []).filter((r) => filter === "all" || r.cls === filter);

  const run = async (body: object, okText: string) => {
    const r = await api("/api/control/agents", body);
    if (!r.ok) toast(String(r.error ?? "That didn't work."), "error");
    else { toast(okText, "success"); reload(); }
    return !!r.ok;
  };

  return (
    <>
      <Link href="/control" style={{ fontSize: "0.8rem", display: "inline-block", marginBottom: "0.5rem" }}>← Back</Link>
      <PageHead title="AI agents" subtitle="Every AI agent and employee: its role, instructions, skills, limits and approvals. Changes here take effect on the next run, with no deploy.">
        <button className="btn-secondary" onClick={() => void run({ action: "master-pause", on: !data?.masterPause }, data?.masterPause ? "All agents resumed." : "All agents paused.")} style={data?.masterPause ? { color: "var(--green-400)" } : { color: "var(--red-400)" }}>
          {data?.masterPause ? "Resume all agents" : "Pause all agents"}
        </button>
        <button className="btn-primary" onClick={() => setAdding((a) => !a)}>{adding ? "Close" : "+ Add agent"}</button>
      </PageHead>

      {list.error ? <div className="card" role="alert">{list.error}</div> : null}
      {data?.masterPause ? <div className="card" role="status" style={{ borderColor: "var(--red-400)", marginBottom: "1rem" }}><b>All agents are paused.</b> They answer with their built-in behaviour only, and no scheduled task runs.</div> : null}

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: "0.75rem", marginBottom: "1rem" }}>
        <Metric label="Agents" value={data?.agents.length ?? "—"} hint={`${data?.agents.filter((a) => a.wired && a.filesFound === a.filesTotal && a.filesConnected > 0).length ?? 0} verified connected to their code`} />
        <Metric label="Active" value={data?.agents.filter((a) => a.status === "active").length ?? "—"} />
        <Metric label="Pending approvals" value={data?.pendingApprovals ?? "—"} tone={data?.pendingApprovals ? "var(--yellow-400)" : undefined} />
        <Metric label="Suggestions to review" value={data?.agents.reduce((n, a) => n + a.pendingSuggestions, 0) ?? "—"} />
        <Metric label="Model spend this month" value={data ? usd(data.globalSpendUsd) : "—"} hint={data?.settings.globalCapUsd != null ? `of ${usd(data.settings.globalCapUsd)} ceiling` : "no ceiling set"} tone={data?.settings.globalCapUsd != null && data.globalSpendUsd >= data.settings.globalCapUsd * 0.8 ? "var(--yellow-400)" : undefined} />
        <Metric label="Need an owner" value={data?.agents.filter((a) => a.needsOwner).length ?? "—"} tone={data?.agents.some((a) => a.needsOwner) ? "var(--yellow-400)" : undefined} hint="Cannot publish until named" />
      </div>

      {data ? (
        <RulesEditor
          policy={data.globalPolicy}
          title="Global rules for all AI agents and AI employees"
          subtitle="The Company's security, confidentiality, permissions, task integrity, communication and approval policies. They are added to every agent's prompt, before that agent's own rules (Rules tab in each agent). An agent's own rules may add to them, never loosen them."
          enableLabel="Apply the global rules to every agent"
          offNote="switched off: no agent gets the global rules"
          saveLabel="Save global rules"
          resetConfirm="Replace the global rules with the default?"
          collapsible
          onSave={(policy) => run({ action: "save-global-rules", policy }, "Global rules saved. Every agent follows them from its next run.")}
          onReset={() => run({ action: "reset-global-rules" }, "Default global rules restored.")}
        />
      ) : null}

      <LimitsPanel data={data} reload={reload} />

      {adding ? <AddAgent onDone={() => { setAdding(false); reload(); }} /> : null}

      <div style={{ display: "flex", gap: "0.4rem", marginBottom: "0.75rem", flexWrap: "wrap" }}>
        {(["all", "A", "B", "C"] as const).map((c) => (
          <button key={c} className={filter === c ? "btn-primary" : "btn-secondary"} style={{ fontSize: "0.74rem", padding: "0.3rem 0.8rem" }} onClick={() => setFilter(c)}>
            {c === "all" ? "All" : `${c} · ${CLASS_LABEL[c]}`}
          </button>
        ))}
      </div>

      <DataTable head={["Agent", "Class", "Model", "Status", "Version", "Last run", "Pending", "Tests", "Spend", ""]} empty={rows.length ? undefined : list.loading ? "Loading…" : "No agents."}>
        {rows.map((r) => <RegistryRow key={r.slug} r={r} onToggle={() => void run({ action: "status", slug: r.slug, status: r.status === "active" ? "paused" : "active" }, r.status === "active" ? "Paused." : "Resumed.")} />)}
      </DataTable>

      <ConnectorLibrary connectors={data?.connectors ?? []} reload={reload} />
      <ExistingControls />
    </>
  );
}

function LimitsPanel({ data, reload }: { data: Summary | null; reload: () => void }) {
  const [f, setF] = useState<{ global: string; each: string; fails: string } | null>(null);
  const cur = f ?? { global: data?.settings.globalCapUsd == null ? "" : String(data.settings.globalCapUsd), each: data?.settings.defaultAgentCapUsd == null ? "" : String(data.settings.defaultAgentCapUsd), fails: String(data?.settings.maxScheduleFailures ?? 3) };
  const save = async () => {
    const r = await api("/api/control/agents", { action: "save-limits", globalCapUsd: cur.global === "" ? null : Number(cur.global), defaultAgentCapUsd: cur.each === "" ? null : Number(cur.each), maxScheduleFailures: Number(cur.fails) });
    if (!r.ok) return toast(String(r.error ?? "Could not save the limits."), "error");
    toast("Limits saved.", "success");
    setF(null);
    reload();
  };
  if (!data) return null;
  return (
    <Panel title="Spend limits and schedules" subtitle="Checked before every model call, including test runs and the learning job. An agent at its cap answers from its built-in behaviour (or says the cap was reached) until next month. Leave a box empty for no limit.">
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "0 1rem" }}>
        <Field label="Global monthly ceiling (USD)" hint="All agents together."><input className="input" inputMode="decimal" value={cur.global} onChange={(e) => setF({ ...cur, global: e.target.value.replace(/[^\d.]/g, "") })} /></Field>
        <Field label="Default monthly cap per agent (USD)" hint="Used by an agent that has no cap of its own (set one on its Performance tab)."><input className="input" inputMode="decimal" value={cur.each} onChange={(e) => setF({ ...cur, each: e.target.value.replace(/[^\d.]/g, "") })} /></Field>
        <Field label="Failures before a schedule is switched off" hint="In a row, 1 to 20."><input className="input" inputMode="numeric" value={cur.fails} onChange={(e) => setF({ ...cur, fails: e.target.value.replace(/\D/g, "") })} /></Field>
      </div>
      <button className="btn-primary" disabled={!f} onClick={() => void save()}>Save limits</button>
    </Panel>
  );
}

function RegistryRow({ r, onToggle }: { r: Row; onToggle: () => void }) {
  return (
    <tr>
      <td style={tdStrong}>
        <Link href={`/control/agents/${r.slug}`} style={{ color: "var(--text-primary)", textDecoration: "none" }}>{r.name}</Link>
        <div style={{ fontSize: "0.68rem", fontWeight: 400, color: "var(--text-muted)", marginTop: 2 }}>{r.owner ? `Owner: ${r.owner}` : <b style={{ color: "var(--yellow-400)" }}>No owner — publishing is held</b>}{r.confFail ? <b style={{ color: "var(--red-400)" }}> · {r.confFail} check{r.confFail > 1 ? "s" : ""} failing</b> : r.confWarn ? <span style={{ color: "var(--yellow-400)" }}> · {r.confWarn} to review</span> : <span style={{ color: "var(--green-400)" }}> · conforms</span>} · <code>{r.codePath || "—"}</code></div>
      </td>
      <td style={td}><span className={`badge ${CLASS_TONE[r.cls]}`}>{r.cls}</span><div style={{ fontSize: "0.68rem", color: "var(--text-muted)", marginTop: 2 }}>{r.classLabel}</div></td>
      <td style={td}>{r.model ? <><b style={{ fontWeight: 600 }}>{r.model}</b><div style={{ fontSize: "0.68rem", color: "var(--text-muted)", marginTop: 2 }}>{r.providerLabel}</div></> : <span style={{ color: "var(--text-muted)", fontSize: "0.74rem" }}>No model (rules)</span>}</td>
      <td style={td}>
        <StatusBadge value={r.status} />
        <div style={{ fontSize: "0.66rem", color: "var(--text-muted)", marginTop: 3 }}>{r.wired ? `Connected · ${r.filesConnected}/${r.filesTotal} files read this config` : "Registered, not connected yet"}</div>
      </td>
      <td style={td}>{r.liveVersion ? `v${r.liveVersion}` : "—"}{r.hasDraft ? <span className="badge badge-warning" style={{ marginLeft: 6 }}>draft</span> : null}</td>
      <td style={td}>{r.lastRunAt ? fmtTime(r.lastRunAt) : "—"}<div style={{ fontSize: "0.66rem", color: "var(--text-muted)" }}>{r.runs30d} in 30 days</div></td>
      <td style={td}>{r.pendingApprovals ? <span className="badge badge-warning">{r.pendingApprovals} approval{r.pendingApprovals > 1 ? "s" : ""}</span> : null}{r.pendingSuggestions ? <span className="badge badge-accent" style={{ marginLeft: 4 }}>{r.pendingSuggestions} idea{r.pendingSuggestions > 1 ? "s" : ""}</span> : null}{!r.pendingApprovals && !r.pendingSuggestions ? "—" : null}</td>
      <td style={td}>{pct(r.passRate)}</td>
      <td style={td}>{usd(r.spendMonthUsd)}{r.effectiveCapUsd != null ? <div style={{ fontSize: "0.66rem", color: r.capStoppedBy ? "var(--red-400)" : r.capWarn ? "var(--yellow-400)" : "var(--text-muted)" }}>of {usd(r.effectiveCapUsd)}{r.capStoppedBy ? " · cap reached" : r.capWarn ? " · 80%+" : ""}</div> : null}{r.schedulesDisabled ? <div style={{ fontSize: "0.66rem", color: "var(--red-400)" }}>{r.schedulesDisabled} schedule{r.schedulesDisabled > 1 ? "s" : ""} switched off</div> : null}</td>
      <td style={{ ...td, whiteSpace: "nowrap" }}>
        <button className="btn-secondary" style={{ fontSize: "0.72rem", padding: "0.25rem 0.6rem", marginRight: 6 }} onClick={onToggle}>{r.status === "active" ? "Pause" : "Resume"}</button>
        <Link href={`/control/agents/${r.slug}`} className="btn-primary" style={{ fontSize: "0.72rem", padding: "0.25rem 0.7rem", textDecoration: "none" }}>Open</Link>
      </td>
    </tr>
  );
}

function AddAgent({ onDone }: { onDone: () => void }) {
  const [f, setF] = useState({ slug: "", name: "", cls: "B", codePath: "", summary: "", owner: "" });
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF((x) => ({ ...x, [k]: e.target.value }));
  const submit = async () => {
    setBusy(true);
    const r = await api("/api/control/agents", { action: "create", ...f });
    setBusy(false);
    if (!r.ok) return toast(String(r.error ?? "Could not add the agent."), "error");
    toast("Agent registered.", "success");
    onDone();
  };
  return (
    <Panel title="Add an agent" subtitle="Register an agent or employee that isn't in the list yet. You can then give it a role, skills, tiers and tests. Its code still has to read this config (the loader) for the changes to affect it.">
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "0 1rem" }}>
        <Field label="Name"><input className="input" value={f.name} onChange={set("name")} placeholder="e.g. Review Reply agent" /></Field>
        <Field label="Id" hint="Lowercase letters, numbers and hyphens."><input className="input" value={f.slug} onChange={set("slug")} placeholder="review-reply-agent" /></Field>
        <Field label="Class"><select className="input" value={f.cls} onChange={set("cls")}>{(["A", "B", "C"] as const).map((c) => <option key={c} value={c}>{c} · {CLASS_LABEL[c]}</option>)}</select></Field>
        <Field label="Owner (a named person)"><input className="input" value={f.owner} onChange={set("owner")} /></Field>
        <Field label="Code path"><input className="input" value={f.codePath} onChange={set("codePath")} placeholder="lib/…" /></Field>
      </div>
      <Field label="What it does"><textarea className="input" rows={2} value={f.summary} onChange={set("summary")} /></Field>
      <button className="btn-primary" disabled={busy || !f.name || !f.slug} onClick={() => void submit()}>{busy ? "Adding…" : "Add agent"}</button>
    </Panel>
  );
}

function ConnectorLibrary({ connectors, reload }: { connectors: Conn[]; reload: () => void }) {
  const [edit, setEdit] = useState<(Partial<Conn> & { apiKey?: string }) | null>(null);
  const save = async (extra: { clearKey?: boolean } = {}) => {
    if (!edit) return;
    const r = await api("/api/control/agents", { action: "save-connector", ...edit, ...extra });
    if (!r.ok) return toast(String(r.error ?? "Could not save."), "error");
    toast("Connector saved.", "success");
    setEdit(null);
    reload();
  };
  const remove = async (id: string) => {
    const r = await api("/api/control/agents", { action: "delete-connector", id });
    if (!r.ok) return toast(String(r.error ?? "Could not delete."), "error");
    reload();
  };
  return (
    <div style={{ marginTop: "1.5rem" }}>
      <Panel
        title="Shared connector library"
        subtitle="Tools and data sources agents can be allowed to use. A connector can point at a secret by NAME (an environment variable) and/or hold an API key typed into the API key box: that key is encrypted, never shown again (only its last four characters) and shared by every agent that uses the connector. LM Studio's server address and model are set on its connector."
        action={<button className="btn-secondary" style={{ fontSize: "0.74rem" }} onClick={() => setEdit({ type: "other", name: "", secretRef: "", notes: "", baseUrl: "", model: "" })}>+ Add connector</button>}
      >
        <DataTable head={["Connector", "Type", "Secret reference", "Health", ""]} empty={connectors.length ? undefined : "No connectors."}>
          {connectors.map((c) => (
            <tr key={c.id}>
              <td style={tdStrong}>{c.name}<div style={{ fontSize: "0.68rem", fontWeight: 400, color: "var(--text-muted)" }}>{c.notes}</div></td>
              <td style={td}>{c.type}</td>
              <td style={td}><code>{c.secretRef || "—"}</code></td>
              <td style={td}>{c.hasKey ? <span className="badge badge-success">key saved (ends in {c.last4})</span> : c.secretRef ? <span className={`badge ${c.configured ? "badge-success" : "badge-danger"}`}>{c.configured ? "key is set" : "key missing"}</span> : <span className="badge badge-neutral">no secret</span>}{c.baseUrl ? <div style={{ fontSize: "0.68rem", color: "var(--text-muted)" }}>{c.baseUrl}</div> : null}</td>
              <td style={{ ...td, whiteSpace: "nowrap" }}>
                <button className="btn-secondary" style={{ fontSize: "0.72rem", padding: "0.2rem 0.55rem", marginRight: 6 }} onClick={() => setEdit(c)}>Edit</button>
                <button className="btn-secondary" style={{ fontSize: "0.72rem", padding: "0.2rem 0.55rem", color: "var(--red-400)" }} onClick={() => void remove(c.id)}>Delete</button>
              </td>
            </tr>
          ))}
        </DataTable>
        {edit ? (
          <Modal title={edit.id ? `Edit connector: ${edit.name ?? ""}` : "Add connector"} onClose={() => setEdit(null)} width={760}
            footer={<div style={{ display: "flex", gap: "0.5rem", justifyContent: "flex-end", width: "100%" }}>
              {edit.hasKey ? <button className="btn-secondary" style={{ color: "var(--red-400)", marginRight: "auto" }} onClick={() => void save({ clearKey: true })}>Remove saved key</button> : null}
              <button className="btn-secondary" onClick={() => setEdit(null)}>Cancel</button>
              <button className="btn-primary" onClick={() => void save()}>Save connector</button>
            </div>}>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: "0 1rem" }}>
            <Field label="Name"><input className="input" value={edit.name ?? ""} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></Field>
            <Field label="Type"><select className="input" value={edit.type ?? "other"} onChange={(e) => setEdit({ ...edit, type: e.target.value as Conn["type"] })}>{CONNECTOR_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}</select></Field>
            <Field label="Secret reference (optional)" hint="The NAME of an environment variable, like LMSTUDIO_API_KEY. Not the key itself: type the key in the API key box."><input className="input" value={edit.secretRef ?? ""} onChange={(e) => setEdit({ ...edit, secretRef: e.target.value.toUpperCase() })} /></Field>
            <Field label={edit.hasKey ? "Replace API key" : "API key"} hint={edit.hasKey ? `A key is saved (ends in ${edit.last4}). Type a new one to replace it, or leave blank to keep it.` : "Paste the key once. It is encrypted and never shown again."}><input className="input" type="password" autoComplete="off" spellCheck={false} value={edit.apiKey ?? ""} onChange={(e) => setEdit({ ...edit, apiKey: e.target.value })} /></Field>
            {edit.type === "openai" ? (
              <>
                <Field label="OpenAI address (optional)" hint="Leave blank for OpenAI itself (https://api.openai.com/v1). Set it only for an OpenAI-compatible service."><input className="input" value={edit.baseUrl ?? ""} placeholder="https://api.openai.com/v1" onChange={(e) => setEdit({ ...edit, baseUrl: e.target.value })} /></Field>
                <Field label="Default model" hint="Used by every agent on OpenAI unless its Role tab names its own, for example gpt-4o-mini."><input className="input" value={edit.model ?? ""} placeholder="gpt-4o-mini" onChange={(e) => setEdit({ ...edit, model: e.target.value })} /></Field>
              </>
            ) : null}
            {edit.type === "lmstudio" ? (
              <>
                <Field label="LM Studio server address" hint="Where LM Studio's local server answers, for example http://localhost:1234/v1. The server running Cluvex must be able to reach it."><input className="input" value={edit.baseUrl ?? ""} placeholder="http://localhost:1234/v1" onChange={(e) => setEdit({ ...edit, baseUrl: e.target.value })} /></Field>
                <Field label="Default model" hint="The model name shown in LM Studio. Used by every agent on LM Studio unless it names its own."><input className="input" value={edit.model ?? ""} placeholder="local-model" onChange={(e) => setEdit({ ...edit, model: e.target.value })} /></Field>
              </>
            ) : null}
            {edit.type === "kie" ? (
              <>
                <Field label="Image model" hint={KIE_IMAGE_MODELS.find((m) => m.id === (edit.model || KIE_IMAGE_MODEL))?.note ?? "Used for every Client Portal picture. If it fails, the default model is tried once."}>
                  <KieModelSelect models={KIE_IMAGE_MODELS} def={KIE_IMAGE_MODEL} value={edit.model ?? ""} onChange={(v) => setEdit({ ...edit, model: v })} />
                </Field>
                <Field label="Video model" hint={KIE_VIDEO_MODELS.find((m) => m.id === (edit.videoModel || KIE_VIDEO_MODEL))?.note ?? "Used for the brand video."}>
                  <KieModelSelect models={KIE_VIDEO_MODELS} def={KIE_VIDEO_MODEL} value={edit.videoModel ?? ""} onChange={(v) => setEdit({ ...edit, videoModel: v })} />
                </Field>
              </>
            ) : null}
            {edit.type === "brightdata" ? (
              <Field label="SERP API zone" hint="The name of your SERP API zone in Bright Data (Proxies & Scraping > SERP API). Needed for Google results; the LinkedIn profile data needs only the API key."><input className="input" value={edit.model ?? ""} placeholder="serp_api1" onChange={(e) => setEdit({ ...edit, model: e.target.value })} /></Field>
            ) : null}
            <Field label="Notes"><input className="input" value={edit.notes ?? ""} onChange={(e) => setEdit({ ...edit, notes: e.target.value })} /></Field>
          </div>
          </Modal>
        ) : null}
      </Panel>
    </div>
  );
}

/** Three existing pieces are controls, not agents: they stay where they are and are listed here so nothing is hidden. */
function ExistingControls() {
  return (
    <Panel title="Existing controls (not agents)" subtitle="These keep working as they do today. They are configuration, so they are not in the registry.">
      <ul style={{ margin: 0, paddingLeft: "1.1rem", fontSize: "0.8rem", color: "var(--text-secondary)", lineHeight: 1.8 }}>
        <li><b>AI agent master switch</b> — Settings → AI agent master switch (stops every pipeline agent from sending, calling or moving leads).</li>
        <li><b>Consent capture</b> — the lead-magnet editor (what the Sales Agent&apos;s Policy Gate checks before any send).</li>
        <li><b>Pipeline kill switch</b> — each pipeline&apos;s own pause control.</li>
      </ul>
    </Panel>
  );
}

const CUSTOM = "__custom__";

/** A drop-down of the Kie AI models, grouped by maker, with the default first and "Other model id" for one that is not listed. */
function KieModelSelect({ models, def, value, onChange }: { models: KieModelInfo[]; def: string; value: string; onChange: (v: string) => void }) {
  const listed = !value || models.some((m) => m.id === value);
  const [custom, setCustom] = useState(!listed);
  const groups = [...new Set(models.map((m) => m.provider))];
  return (
    <>
      <select className="input" value={custom ? CUSTOM : value} onChange={(e) => { if (e.target.value === CUSTOM) setCustom(true); else { setCustom(false); onChange(e.target.value); } }}>
        <option value="">Default ({models.find((m) => m.id === def)?.label ?? def})</option>
        {groups.map((g) => <optgroup key={g} label={g}>{models.filter((m) => m.provider === g).map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}</optgroup>)}
        <option value={CUSTOM}>Other model id…</option>
      </select>
      {custom ? <input className="input" style={{ marginTop: "0.4rem" }} value={value} placeholder="vendor/model-name" onChange={(e) => onChange(e.target.value)} /> : null}
    </>
  );
}
