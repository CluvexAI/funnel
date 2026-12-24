"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { DataTable, api, askReason, td, tdStrong } from "@/components/control/ui";
import { toast } from "@/components/pipeline/ui";
import { Field, Panel, mono } from "@/components/control/agents/shared";

type Row = Record<string, unknown>;

/** Runs one allowlisted Ruflo tool through the admin API. */
export async function callTool(tool: string, args: Record<string, unknown> = {}, reason?: string): Promise<{ ok: boolean; data: unknown; error?: string }> {
  const r = await api("/api/control/ruflo", { tool, args, reason });
  return { ok: !!r.ok, data: r.result, error: r.ok ? undefined : String(r.error ?? "That didn't work.") };
}

const firstArray = (data: unknown, ...keys: string[]): Row[] => {
  const d = data as Row | null;
  for (const k of keys) if (Array.isArray(d?.[k])) return d![k] as Row[];
  return Array.isArray(data) ? (data as Row[]) : [];
};
const s = (v: unknown): string => (v == null ? "—" : typeof v === "object" ? JSON.stringify(v) : String(v));

/** Loads one read tool and keeps its answer; `reload` asks again. */
function useTool(tool: string, args: Record<string, unknown> = {}) {
  const [state, set] = useState<{ data: unknown; error: string; loading: boolean }>({ data: null, error: "", loading: true });
  const key = JSON.stringify(args);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let alive = true;
    set((p) => ({ ...p, loading: true }));
    void callTool(tool, JSON.parse(key)).then((r) => { if (alive) set({ data: r.data, error: r.error ?? "", loading: false }); });
    return () => { alive = false; };
  }, [tool, key, tick]);
  return { ...state, reload: useCallback(() => setTick((t) => t + 1), []) };
}

async function change(tool: string, args: Record<string, unknown>, ask: string | null, okText: string, after: () => void) {
  const reason = ask ? await askReason(ask) : "";
  if (reason === null) return;
  const r = await callTool(tool, args, reason || undefined);
  if (r.ok) { toast(okText, "success"); after(); } else toast(r.error ?? "That didn't work.", "error");
}

const Err = ({ text }: { text: string }) => (text ? <div className="card" role="alert" style={{ marginBottom: "1rem" }}>{text}</div> : null);
const Btn = ({ children, onClick, tone = "secondary" }: { children: ReactNode; onClick: () => void; tone?: "primary" | "secondary" }) => (
  <button className={tone === "primary" ? "btn-primary" : "btn-secondary"} style={{ fontSize: "0.75rem", padding: "0.3rem 0.65rem" }} onClick={onClick}>{children}</button>
);

export function AgentsTab() {
  const list = useTool("agent_list");
  const [type, setType] = useState("coder");
  const [name, setName] = useState("");
  const [model, setModel] = useState("");
  const rows = firstArray(list.data, "agents");
  return (
    <>
      <Err text={list.error} />
      <Panel title="Start an agent" subtitle="A Ruflo agent keeps its own memory and cost record. Leave the model empty to use Ruflo's default.">
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: "0.75rem" }}>
          <Field label="Type"><input className="input" value={type} onChange={(e) => setType(e.target.value)} placeholder="coder" /></Field>
          <Field label="Name (optional)"><input className="input" value={name} onChange={(e) => setName(e.target.value)} /></Field>
          <Field label="Model (optional)"><input className="input" value={model} onChange={(e) => setModel(e.target.value)} placeholder="sonnet" /></Field>
        </div>
        <Btn tone="primary" onClick={() => void change("agent_spawn", { agentType: type, ...(name ? { name } : {}), ...(model ? { model } : {}) }, null, "Agent started.", () => { setName(""); list.reload(); })}>Start agent</Btn>
      </Panel>
      <DataTable head={["Agent", "Type", "Status", "Tasks", "Model", ""]} empty={!list.loading && rows.length === 0 ? "No agents yet." : undefined}>
        {rows.map((a) => (
          <tr key={s(a.agentId)}>
            <td style={tdStrong}>{s(a.name ?? a.agentId)}<div style={{ ...mono, color: "var(--text-muted)", fontWeight: 400 }}>{s(a.agentId)}</div></td>
            <td style={td}>{s(a.agentType)}</td><td style={td}>{s(a.status)}</td><td style={td}>{s(a.taskCount)}</td><td style={td}>{s(a.model ?? a.modelId)}</td>
            <td style={{ ...td, whiteSpace: "nowrap" }}>
              {a.status !== "terminated" ? <Btn onClick={() => void change("agent_terminate", { agentId: a.agentId }, `Stop agent ${s(a.agentId)}?`, "Agent stopped.", list.reload)}>Stop</Btn> : null}
            </td>
          </tr>
        ))}
      </DataTable>
    </>
  );
}

export function SwarmsTab() {
  const st = useTool("swarm_status");
  const hp = useTool("swarm_health");
  const [topology, setTopology] = useState("hierarchical");
  const [max, setMax] = useState(8);
  const swarm = (st.data ?? {}) as Row;
  const id = typeof swarm.swarmId === "string" ? swarm.swarmId : "";
  return (
    <>
      <Err text={st.error} />
      <Panel title="Start a swarm" subtitle="A swarm lets several agents work together. Smaller teams drift less.">
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: "0.75rem" }}>
          <Field label="Topology"><select className="input" value={topology} onChange={(e) => setTopology(e.target.value)}>{["hierarchical", "hierarchical-mesh", "mesh", "ring", "star", "hybrid", "adaptive"].map((t) => <option key={t}>{t}</option>)}</select></Field>
          <Field label="Most agents (1–50)"><input className="input" type="number" min={1} max={50} value={max} onChange={(e) => setMax(Number(e.target.value))} /></Field>
        </div>
        <Btn tone="primary" onClick={() => void change("swarm_init", { topology, maxAgents: max }, null, "Swarm started.", () => { st.reload(); hp.reload(); })}>Start swarm</Btn>
      </Panel>
      <Panel title="Current swarm" subtitle="The most recent one.">
        <pre style={{ ...mono, margin: 0, whiteSpace: "pre-wrap" }}>{st.loading ? "Loading…" : JSON.stringify(st.data, null, 2)}</pre>
        {id ? <div style={{ marginTop: "0.75rem" }}><Btn onClick={() => void change("swarm_shutdown", { swarmId: id }, `Shut down swarm ${id}?`, "Swarm shut down.", () => { st.reload(); hp.reload(); })}>Shut down</Btn></div> : null}
      </Panel>
      <Panel title="Health"><pre style={{ ...mono, margin: 0, whiteSpace: "pre-wrap" }}>{hp.loading ? "Loading…" : JSON.stringify(hp.data, null, 2)}</pre></Panel>
    </>
  );
}

export function TasksTab() {
  const tasks = useTool("task_list");
  const wf = useTool("workflow_list");
  const [type, setType] = useState("feature");
  const [desc, setDesc] = useState("");
  const [prio, setPrio] = useState("normal");
  const rows = firstArray(tasks.data, "tasks");
  const flows = firstArray(wf.data, "workflows");
  return (
    <>
      <Err text={tasks.error} />
      <Panel title="New task" subtitle="Queued in Ruflo; an agent picks it up.">
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: "0.75rem" }}>
          <Field label="Type"><input className="input" value={type} onChange={(e) => setType(e.target.value)} /></Field>
          <Field label="Priority"><select className="input" value={prio} onChange={(e) => setPrio(e.target.value)}>{["low", "normal", "high", "critical"].map((p) => <option key={p}>{p}</option>)}</select></Field>
        </div>
        <Field label="What should be done?"><textarea className="input" rows={3} value={desc} onChange={(e) => setDesc(e.target.value)} /></Field>
        <Btn tone="primary" onClick={() => void change("task_create", { type, description: desc, priority: prio }, null, "Task created.", () => { setDesc(""); tasks.reload(); })}>Create task</Btn>
      </Panel>
      <DataTable head={["Task", "Type", "Status", "Priority", ""]} empty={!tasks.loading && rows.length === 0 ? "No tasks." : undefined}>
        {rows.map((t) => (
          <tr key={s(t.taskId)}>
            <td style={tdStrong}>{s(t.description ?? t.taskId)}<div style={{ ...mono, color: "var(--text-muted)", fontWeight: 400 }}>{s(t.taskId)}</div></td>
            <td style={td}>{s(t.type)}</td><td style={td}>{s(t.status)}</td><td style={td}>{s(t.priority)}</td>
            <td style={td}>{t.status === "pending" || t.status === "in_progress" || t.status === "running" ? <Btn onClick={() => void change("task_cancel", { taskId: t.taskId }, `Cancel task ${s(t.taskId)}?`, "Task cancelled.", tasks.reload)}>Cancel</Btn> : null}</td>
          </tr>
        ))}
      </DataTable>
      <h3 style={{ fontSize: "0.9rem", margin: "1.25rem 0 0.5rem" }}>Workflows</h3>
      <DataTable head={["Workflow", "Status", ""]} empty={!wf.loading && flows.length === 0 ? "No workflows." : undefined}>
        {flows.map((w) => (
          <tr key={s(w.workflowId ?? w.id)}><td style={tdStrong}>{s(w.name ?? w.workflowId ?? w.id)}</td><td style={td}>{s(w.status)}</td>
            <td style={td}>{w.status === "running" ? <Btn onClick={() => void change("workflow_cancel", { workflowId: w.workflowId ?? w.id }, "Cancel this workflow?", "Workflow cancelled.", wf.reload)}>Cancel</Btn> : null}</td></tr>
        ))}
      </DataTable>
    </>
  );
}

export function MemoryTab() {
  const [q, setQ] = useState("");
  const [asked, setAsked] = useState("");
  const list = useTool(asked ? "memory_search" : "memory_list", asked ? { query: asked, limit: 25 } : { limit: 50 });
  const stats = useTool("memory_stats");
  const rows = firstArray(list.data, "results", "entries");
  return (
    <>
      <Err text={list.error} />
      <Panel title="Memory" subtitle="What Ruflo remembers. Search by meaning, or leave empty to list.">
        <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
          <input className="input" style={{ flex: 1, minWidth: 220 }} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search memory…" onKeyDown={(e) => { if (e.key === "Enter") setAsked(q.trim()); }} />
          <Btn tone="primary" onClick={() => setAsked(q.trim())}>Search</Btn>
          {asked ? <Btn onClick={() => { setQ(""); setAsked(""); }}>Clear</Btn> : null}
        </div>
        <p style={{ fontSize: "0.75rem", color: "var(--text-muted)", margin: "0.6rem 0 0" }}>{stats.data ? s(stats.data).slice(0, 300) : ""}</p>
      </Panel>
      <DataTable head={["Key", "Namespace", "Value", ""]} empty={!list.loading && rows.length === 0 ? "Nothing stored." : undefined}>
        {rows.map((m, i) => (
          <tr key={`${s(m.namespace)}/${s(m.key)}/${i}`}>
            <td style={tdStrong}>{s(m.key)}</td><td style={td}>{s(m.namespace)}</td>
            <td style={{ ...td, maxWidth: 420, ...mono }}>{s(m.value ?? m.content).slice(0, 220)}</td>
            <td style={td}><Btn onClick={() => void change("memory_delete", { key: m.key, namespace: m.namespace }, `Delete "${s(m.key)}" from memory? It cannot be undone.`, "Deleted.", list.reload)}>Delete</Btn></td>
          </tr>
        ))}
      </DataTable>
    </>
  );
}

export function SettingsTab() {
  const cfg = useTool("config_list");
  const [key, setKey] = useState("");
  const [value, setValue] = useState("");
  const entries = Object.entries(((cfg.data as Row | null)?.config ?? (cfg.data as Row | null)?.values ?? {}) as Row);
  return (
    <>
      <Err text={cfg.error} />
      <Panel title="Change a setting" subtitle="Text, a number, or true / false. Every change is recorded in the audit log.">
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "0.75rem" }}>
          <Field label="Key"><input className="input" value={key} onChange={(e) => setKey(e.target.value)} placeholder="swarm.topology" /></Field>
          <Field label="Value"><input className="input" value={value} onChange={(e) => setValue(e.target.value)} /></Field>
        </div>
        <Btn tone="primary" onClick={() => { const v = value.trim(); const parsed: string | number | boolean = v === "true" ? true : v === "false" ? false : v !== "" && Number.isFinite(Number(v)) ? Number(v) : value; void change("config_set", { key, value: parsed }, null, "Saved.", () => { setKey(""); setValue(""); cfg.reload(); }); }}>Save</Btn>
      </Panel>
      <DataTable head={["Key", "Value"]} empty={!cfg.loading && entries.length === 0 ? "No settings returned." : undefined}>
        {entries.map(([k, v]) => <tr key={k}><td style={tdStrong}>{k}</td><td style={{ ...td, ...mono }}>{s(v)}</td></tr>)}
      </DataTable>
    </>
  );
}
