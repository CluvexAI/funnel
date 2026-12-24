"use client";

import { useState } from "react";
import { DataTable, api, askReason, fmtTime, td, tdStrong, useApi } from "@/components/control/ui";
import { toast } from "@/components/pipeline/ui";
import { Field, Panel, mono, ta } from "@/components/control/agents/shared";

interface Body { description: string; prompt: string; model: string; tools: string[] }
interface Def { name: string; draft: Body; published: (Body & { version: number; at: number; by: string }) | null; history: unknown[]; status: "draft" | "live" | "retired"; unpublished: boolean; updatedAt: number; updatedBy: string }
interface View { agents: Def[]; tools: string[]; models: string[]; maxLive: number }

const blank: Body = { description: "", prompt: "", model: "inherit", tools: ["Read", "Glob", "Grep"] };

/** Admin > Ruflo > Subagents: define the agents the AI Coding Agent can hand work to, and publish them. */
export function SubagentsTab() {
  const { data, error, reload } = useApi<View>("/api/control/ruflo/subagents");
  const [editing, setEditing] = useState<{ name: string; isNew: boolean; body: Body } | null>(null);
  const live = data?.agents.filter((a) => a.status === "live").length ?? 0;

  const run = async (body: Record<string, unknown>, ok: string, ask?: string): Promise<boolean> => {
    if (ask && (await askReason(ask, false)) === null) return false;
    const r = await api("/api/control/ruflo/subagents", body);
    if (r.ok) { toast(ok, "success"); reload(); } else toast(String(r.error ?? "That didn't work."), "error");
    return !!r.ok;
  };

  const set = (patch: Partial<Body>) => setEditing((e) => (e ? { ...e, body: { ...e.body, ...patch } } : e));
  const toggleTool = (t: string) => { if (!editing) return; const has = editing.body.tools.includes(t); set({ tools: has ? editing.body.tools.filter((x) => x !== t) : [...editing.body.tools, t] }); };

  return (
    <>
      {error ? <div className="card" role="alert" style={{ marginBottom: "1rem" }}>{error}</div> : null}
      <Panel title="Subagents" subtitle={`When an agent is live, a reseller's next run can hand work to it, for example a reviewer after the code is written. At most ${data?.maxLive ?? 8} can be live (${live} now). Agents get file tools only, never a shell, and they cannot start other agents.`}
        action={<div style={{ display: "flex", gap: "0.5rem" }}>
          <button className="btn-secondary" style={{ fontSize: "0.75rem" }} onClick={() => void run({ action: "seed" }, "Starter agents added as drafts.")}>Add starter agents</button>
          <button className="btn-primary" style={{ fontSize: "0.75rem" }} onClick={() => setEditing({ name: "", isNew: true, body: blank })}>New agent</button>
        </div>}>
        <DataTable head={["Agent", "Status", "Tools", "Live version", "Changed", ""]} empty={data && data.agents.length === 0 ? "No agents yet. Add the starter agents to begin." : undefined}>
          {data?.agents.map((a) => (
            <tr key={a.name}>
              <td style={tdStrong}>{a.name}<div style={{ fontWeight: 400, fontSize: "0.75rem", color: "var(--text-muted)" }}>{a.draft.description}</div></td>
              <td style={td}>{a.status}{a.unpublished && a.status !== "draft" ? " · changes not published" : ""}</td>
              <td style={{ ...td, ...mono }}>{(a.published ?? a.draft).tools.join(", ")}</td>
              <td style={td}>{a.published ? `v${a.published.version}` : "—"}</td>
              <td style={td}>{fmtTime(a.updatedAt)}</td>
              <td style={{ ...td, whiteSpace: "nowrap" }}>
                <button className="btn-secondary" style={{ fontSize: "0.75rem", marginRight: 4 }} onClick={() => setEditing({ name: a.name, isNew: false, body: a.draft })}>Edit</button>
                {a.unpublished || a.status !== "live" ? <button className="btn-primary" style={{ fontSize: "0.75rem", marginRight: 4 }} onClick={() => void run({ action: "publish", name: a.name }, `${a.name} is live.`, `Publish ${a.name}? Resellers' next runs can hand work to it.`)}>Publish</button> : null}
                {a.status === "live" ? <button className="btn-secondary" style={{ fontSize: "0.75rem" }} onClick={() => void run({ action: "retire", name: a.name }, `${a.name} retired.`, `Retire ${a.name}? Runs stop handing work to it.`)}>Retire</button> : null}
                {a.status === "retired" ? <button className="btn-secondary" style={{ fontSize: "0.75rem", marginRight: 4 }} onClick={() => void run({ action: "unretire", name: a.name }, `${a.name} is live again.`)}>Bring back</button> : null}
                {a.status !== "live" ? <button className="btn-secondary" style={{ fontSize: "0.75rem" }} onClick={() => void run({ action: "delete", name: a.name }, `${a.name} deleted.`, `Delete ${a.name}? It cannot be undone.`)}>Delete</button> : null}
              </td>
            </tr>
          ))}
        </DataTable>
      </Panel>

      {editing ? (
        <Panel title={editing.isNew ? "New agent" : `Edit ${editing.name}`} subtitle="Saving keeps a draft. Nothing changes for resellers until you publish.">
          <Field label="Name" hint="Lowercase letters, digits and dashes. Shown to the main agent and in each run."><input className="input" value={editing.name} disabled={!editing.isNew} onChange={(e) => setEditing({ ...editing, name: e.target.value.toLowerCase() })} placeholder="reviewer" /></Field>
          <Field label="When should it be used?" hint="One line. The main agent reads this to decide whether to hand work over."><input className="input" value={editing.body.description} onChange={(e) => set({ description: e.target.value })} maxLength={300} /></Field>
          <Field label="Instructions"><textarea className="input" style={ta(9)} value={editing.body.prompt} onChange={(e) => set({ prompt: e.target.value })} maxLength={8000} /></Field>
          <Field label="Model" hint="Inherit uses the run's own model. A model the Coding Agent policy has switched off is ignored at run time."><select className="input" value={editing.body.model} onChange={(e) => set({ model: e.target.value })}>{["inherit", ...(data?.models ?? [])].map((m) => <option key={m}>{m}</option>)}</select></Field>
          <Field label="Tools" hint="What it may use. A run in plan mode, or without web access, narrows this further.">
            <div style={{ display: "flex", gap: "1rem", flexWrap: "wrap" }}>{data?.tools.map((t) => <label key={t} style={{ display: "flex", gap: "0.35rem", alignItems: "center", fontSize: "0.85rem" }}><input type="checkbox" checked={editing.body.tools.includes(t)} onChange={() => toggleTool(t)} />{t}</label>)}</div>
          </Field>
          <div style={{ display: "flex", gap: "0.5rem" }}>
            <button className="btn-primary" onClick={() => void run({ action: "save", name: editing.name, ...editing.body }, "Draft saved.").then((ok) => { if (ok) setEditing(null); })}>Save draft</button>
            <button className="btn-secondary" onClick={() => setEditing(null)}>Cancel</button>
          </div>
        </Panel>
      ) : null}
    </>
  );
}
