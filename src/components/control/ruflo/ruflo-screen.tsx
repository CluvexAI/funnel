"use client";

import { useState } from "react";
import Link from "next/link";
import { DataTable, Metric, PageHead, api, askReason, fmtTime, td, tdStrong, useApi } from "@/components/control/ui";
import { toast } from "@/components/pipeline/ui";
import { Field, Panel, usd } from "@/components/control/agents/shared";
import { AgentsTab, MemoryTab, SettingsTab, SwarmsTab, TasksTab } from "./tools";
import { SubagentsTab } from "./subagents-tab";
import { ClaudeSignIn } from "./claude-signin";
import { ClaudeOrgGuide } from "./claude-org-guide";

const TABS = ["Overview", "Agents", "Swarms", "Tasks", "Memory", "Settings", "Coding Agent", "Subagents", "Projects and runs"] as const;
type Tab = (typeof TABS)[number];

interface Status { configured: boolean; up: boolean; error?: string; status: unknown; health: unknown }

/** Admin > Ruflo: the Ruflo agent service and the AI Coding Agent that resellers use. */
export function RufloScreen() {
  const [tab, setTab] = useState<Tab>("Overview");
  return (
    <>
      <PageHead title="Ruflo" subtitle="Control the Ruflo agent service, and the rules the AI Coding Agent follows for every reseller." />
      <div role="tablist" style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap", marginBottom: "1rem" }}>
        {TABS.map((t) => <button key={t} role="tab" aria-selected={tab === t} className={tab === t ? "btn-primary" : "btn-secondary"} style={{ fontSize: "0.8rem" }} onClick={() => setTab(t)}>{t}</button>)}
      </div>
      {tab === "Overview" ? <Overview /> : tab === "Agents" ? <AgentsTab /> : tab === "Swarms" ? <SwarmsTab /> : tab === "Tasks" ? <TasksTab /> : tab === "Memory" ? <MemoryTab /> : tab === "Settings" ? <SettingsTab /> : tab === "Coding Agent" ? <CodingPolicy /> : tab === "Subagents" ? <SubagentsTab /> : <Projects />}
    </>
  );
}

function Overview() {
  const { data, error, loading } = useApi<Status>("/api/control/ruflo");
  return (
    <>
      {error ? <div className="card" role="alert">{error}</div> : null}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: "0.75rem", marginBottom: "1rem" }}>
        <Metric label="Ruflo service" value={loading ? "…" : !data?.configured ? "Not set up" : data.up ? "Running" : "Not reachable"} tone={data?.configured && !data.up ? "var(--red-400)" : undefined} />
      </div>
      {data && !data.configured ? (
        <Panel title="Set it up" subtitle="Run Ruflo's MCP server on this machine and tell Cluvex where it is.">
          <p style={{ margin: 0, fontSize: "0.85rem", color: "var(--text-secondary)" }}>Set <code>RUFLO_ADMIN_URL</code> (for example http://127.0.0.1:3100) and <code>RUFLO_MCP_HTTP_TOKEN</code> (16 or more characters) in the server environment, start Ruflo with <code>npx ruflo@latest mcp start -t http --host 127.0.0.1 -p 3100</code> using the same token, then reload. The AI Coding Agent does not need this; only this admin area does.</p>
        </Panel>
      ) : null}
      {data?.configured && !data.up ? <div className="card" role="alert">{data.error ?? "Ruflo did not answer."}</div> : null}
      {data?.up ? (
        <>
          <Panel title="Status"><pre style={{ margin: 0, fontSize: "0.76rem", whiteSpace: "pre-wrap" }}>{JSON.stringify(data.status, null, 2)}</pre></Panel>
          <Panel title="Health"><pre style={{ margin: 0, fontSize: "0.76rem", whiteSpace: "pre-wrap" }}>{JSON.stringify(data.health, null, 2)}</pre></Panel>
        </>
      ) : null}
    </>
  );
}

interface PolicyView { previewConfigured: boolean; githubConfigured: boolean; policy: { enabled: boolean; models: string[]; maxTurns: number; runSeconds: number; web: boolean; livePreview: boolean; github: boolean; userMcp: boolean; commands: boolean; updatedAt: number; updatedBy: string }; allModels: string[]; limits: { maxTurns: number[]; runSeconds: number[] }; enabledOnServer: boolean; unavailable: string | null; runner: { up: boolean; running?: number; queued?: number; sandbox?: "off" | "unavailable" | "ready" } }

function CodingPolicy() {
  const { data, error, reload } = useApi<PolicyView>("/api/control/ruflo/policy");
  const [turns, setTurns] = useState<number | null>(null);
  const [secs, setSecs] = useState<number | null>(null);
  const p = data?.policy;
  const save = async (patch: Record<string, unknown>, ok: string) => {
    const r = await api("/api/control/ruflo/policy", patch);
    if (r.ok) { toast(ok, "success"); setTurns(null); setSecs(null); reload(); } else toast(String(r.error ?? "That didn't work."), "error");
  };
  const toggleModel = (m: string) => { if (!p) return; const next = p.models.includes(m) ? p.models.filter((x) => x !== m) : [...p.models, m]; void save({ models: next }, "Models saved."); };
  return (
    <>
      {error ? <div className="card" role="alert">{error}</div> : null}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: "0.75rem", marginBottom: "1rem" }}>
        <Metric label="Coding Agent" value={!p ? "…" : p.enabled ? "On" : "Off"} tone={p && !p.enabled ? "var(--red-400)" : undefined} />
        <Metric label="Runner" value={!data ? "…" : data.unavailable ? "Not set up" : data.runner.up ? "Running" : "Stopped"} hint={data?.runner.up ? `${data.runner.running ?? 0} running · ${data.runner.queued ?? 0} waiting` : data?.unavailable ?? undefined} />
      </div>
      <ClaudeSignIn />
      <ClaudeOrgGuide />
      <Panel title="Kill switch" subtitle="Off stops every new run for every reseller at once. Projects can still be opened.">
        <button className={p?.enabled ? "btn-secondary" : "btn-primary"} disabled={!p} onClick={() => void save({ enabled: !p?.enabled }, p?.enabled ? "Coding Agent switched off." : "Coding Agent switched on.")}>{p?.enabled ? "Switch off for everyone" : "Switch on"}</button>
      </Panel>
      <Panel title="Models" subtitle="The first one ticked in this list order is the default for a run.">
        <div style={{ display: "flex", gap: "1rem", flexWrap: "wrap" }}>
          {data?.allModels.map((m) => <label key={m} style={{ display: "flex", gap: "0.4rem", alignItems: "center", fontSize: "0.85rem" }}><input type="checkbox" checked={!!p?.models.includes(m)} onChange={() => toggleModel(m)} />{m}</label>)}
        </div>
      </Panel>
      <Panel title="Extras" subtitle="Each is off until you switch it on here and the server is set up for it.">
        <label style={{ display: "flex", gap: "0.5rem", alignItems: "flex-start", fontSize: "0.85rem", marginBottom: "0.6rem" }}>
          <input type="checkbox" checked={!!p?.livePreview} onChange={() => void save({ livePreview: !p?.livePreview }, "Saved.")} />
          <span><b>Live preview on its own address.</b> Opens the project's page with its scripts running, on a separate hostname so it can never reach the console. {data && !data.previewConfigured ? <i style={{ color: "var(--red-400)" }}>Not set up: set AI_CODING_PREVIEW_ORIGIN to a second hostname that reaches this server.</i> : null}</span>
        </label>
        <label style={{ display: "flex", gap: "0.5rem", alignItems: "flex-start", fontSize: "0.85rem" }}>
          <input type="checkbox" checked={!!p?.github} onChange={() => void save({ github: !p?.github }, "Saved.")} />
          <span><b>Push to the reseller&apos;s own GitHub.</b> Each reseller connects their own account and chooses which repositories the app may touch (a GitHub App, contents only). The platform holds no GitHub token. {data && !data.githubConfigured ? <i style={{ color: "var(--red-400)" }}>Not set up: create a GitHub App (not an OAuth app) with Contents read and write, and set AI_CODING_GITHUB_CLIENT_ID, AI_CODING_GITHUB_CLIENT_SECRET, AI_CODING_GITHUB_REDIRECT and AI_CODING_GITHUB_APP_SLUG.</i> : null}</span>
        </label>
        <label style={{ display: "flex", gap: "0.5rem", alignItems: "flex-start", fontSize: "0.85rem", marginTop: "0.6rem" }}>
          <input type="checkbox" checked={!!p?.userMcp} onChange={() => void save({ userMcp: !p?.userMcp }, "Saved.")} />
          <span><b>Resellers&apos; own MCP servers.</b> Each reseller can add remote MCP servers (public https addresses only, nothing is started on this machine) and the agent may call their tools in edit runs. Their tools can change things on those servers, so leave this off unless you trust your resellers with that.</span>
        </label>
        <label style={{ display: "flex", gap: "0.5rem", alignItems: "flex-start", fontSize: "0.85rem", marginTop: "0.6rem" }}>
          <input type="checkbox" checked={!!p?.commands} onChange={() => void save({ commands: !p?.commands }, "Saved.")} />
          <span><b>Run commands in a sandbox.</b> The agent can install packages, build and test (Node, Java, Python, Go, PHP, Rust) inside locked-down Docker containers, never on the runner itself. Needs the sandbox set up on the runner's Linux server (CODING_SANDBOX=1, see the sandbox README), and a reseller&apos;s command can reach the public internet unless you restrict it there. {data?.runner?.sandbox === "ready" ? <i>Sandbox ready on the runner.</i> : data?.runner?.sandbox === "unavailable" ? <i style={{ color: "var(--red-400)" }}>The runner has a sandbox set up but Docker did not answer.</i> : <i style={{ color: "var(--red-400)" }}>Not set up on the runner: it has no sandbox (CODING_SANDBOX=1).</i>}</span>
        </label>
      </Panel>
      <Panel title="Limits for one run" subtitle={`Turns ${data?.limits.maxTurns.join("–") ?? ""}, seconds ${data?.limits.runSeconds.join("–") ?? ""}. The price is set in Credits.`} action={<Link href="/control/credits" className="btn-secondary" style={{ fontSize: "0.75rem" }}>Credits</Link>}>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: "0.75rem" }}>
          <Field label="Most turns"><input className="input" type="number" value={turns ?? p?.maxTurns ?? ""} onChange={(e) => setTurns(Number(e.target.value))} /></Field>
          <Field label="Most seconds"><input className="input" type="number" value={secs ?? p?.runSeconds ?? ""} onChange={(e) => setSecs(Number(e.target.value))} /></Field>
        </div>
        <label style={{ display: "flex", gap: "0.4rem", alignItems: "center", fontSize: "0.85rem", margin: "0.6rem 0" }}><input type="checkbox" checked={!!p?.web} onChange={() => void save({ web: !p?.web }, "Saved.")} />Allow the agent to read web pages</label>
        <button className="btn-primary" disabled={turns === null && secs === null} onClick={() => void save({ ...(turns !== null ? { maxTurns: turns } : {}), ...(secs !== null ? { runSeconds: secs } : {}) }, "Limits saved.")}>Save limits</button>
        {p?.updatedAt ? <p style={{ fontSize: "0.72rem", color: "var(--text-muted)", margin: "0.6rem 0 0" }}>Last changed {fmtTime(p.updatedAt)} by {p.updatedBy}</p> : null}
      </Panel>
    </>
  );
}

interface Project { id: string; name: string; ws: string | null; runs: number; costUsd: number; credits: number; updatedAt: number }
interface RunRow { id: string; ws: string | null; project: string; startedAt: number; endedAt: number; ok: boolean; costUsd: number; credits: number; note: string; subagents?: { name: string; tokens: number; toolUses: number }[] }

function Projects() {
  const { data, error, reload } = useApi<{ projects: Project[]; runs: RunRow[] }>("/api/control/ruflo/projects");
  const remove = async (p: Project) => {
    const reason = await askReason(`Delete the project "${p.name}"? Its run log goes too. Its files stay in the runner until cleared there.`, false);
    if (reason === null) return;
    const r = await api("/api/control/ruflo/projects", { action: "delete", ws: p.ws ?? "agency", projectId: p.id });
    if (r.ok) { toast("Project deleted.", "success"); reload(); } else toast(String(r.error ?? "That didn't work."), "error");
  };
  return (
    <>
      {error ? <div className="card" role="alert">{error}</div> : null}
      <DataTable head={["Project", "Workspace", "Runs", "Cost", "Credits", "Updated", ""]} empty={data && data.projects.length === 0 ? "No coding projects yet." : undefined}>
        {data?.projects.map((p) => (
          <tr key={`${p.ws}/${p.id}`}><td style={tdStrong}>{p.name}</td><td style={td}>{p.ws ?? "agency"}</td><td style={td}>{p.runs}</td><td style={td}>{usd(p.costUsd)}</td><td style={td}>{p.credits}</td><td style={td}>{fmtTime(p.updatedAt)}</td>
            <td style={td}><button className="btn-secondary" style={{ fontSize: "0.75rem" }} onClick={() => void remove(p)}>Delete</button></td></tr>
        ))}
      </DataTable>
      <h3 style={{ fontSize: "0.9rem", margin: "1.25rem 0 0.5rem" }}>Recent runs</h3>
      <DataTable head={["When", "Project", "Workspace", "Result", "Cost", "Credits", "Subagents"]} empty={data && data.runs.length === 0 ? "No runs yet." : undefined}>
        {data?.runs.map((r) => (
          <tr key={`${r.ws}/${r.id}`}><td style={td}>{fmtTime(r.endedAt)}</td><td style={tdStrong}>{r.project}</td><td style={td}>{r.ws ?? "agency"}</td><td style={td}>{r.ok ? "Done" : r.note || "Failed"}</td><td style={td}>{usd(r.costUsd)}</td><td style={td}>{r.credits}</td><td style={td}>{r.subagents?.length ? r.subagents.map((u) => `${u.name} ${u.tokens.toLocaleString("en-US")} tokens`).join(", ") : "—"}</td></tr>
        ))}
      </DataTable>
    </>
  );
}
