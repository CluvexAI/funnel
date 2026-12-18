"use client";

import { useState } from "react";
import { DataTable, fmtTime, td, tdStrong } from "@/components/control/ui";
import { isToolType, SCHEDULE_TASKS, SCHEDULE_TASK_LABEL, TEST_TYPES, TEST_TYPE_LABEL, type AgentConnector, type ScheduleTask, type TestType } from "@/lib/agents/types";
import { Field, Panel, pct, ta, usd, type ProfileApi } from "./shared";
import { ToolsPanel } from "./tools-panel";
import { AskPanel } from "./ask-panel";
import { confirmDialog } from "@/components/ui/dialogs";
import { toast } from "@/components/pipeline/ui";

type P = { p: NonNullable<ProfileApi["profile"]>; a: ProfileApi };
const lines = (s: string): string[] => s.split("\n").map((x) => x.trim()).filter(Boolean);

// ─── Connectors ───────────────────────────────────────────────────────────────────────────────────────────────────

function ApiKeyPanel({ p, a }: P) {
  const k = p.apiKey;
  const [key, setKey] = useState("");
  const noModel = p.agent.cls === "C" || p.live?.model === "—";
  const where =
    k.source === "agent" ? `Using this agent's own key (ends in ${k.last4}), saved by ${k.setBy || "an admin"} ${k.at ? fmtTime(k.at) : ""}.`.trim()
    : k.source === "connector" ? `Using the ${k.providerLabel} key saved in the Shared connector library${k.last4 ? ` (ends in ${k.last4})` : ""}.`
    : k.source === "shared" ? `Using the shared ${k.providerLabel} key from the server (${k.sharedEnv}).`
    : k.keyOptional ? "No key is needed unless your LM Studio server asks for one." : `No key: this agent runs on its built-in path until you connect one or the server has ${k.sharedEnv} set.`;
  return (
    <Panel title="Model provider and API key" subtitle="Choose which model this agent calls and connect it to its own API key. The key is encrypted when saved, never shown again (only the last four characters) and never written to the run log. Without one the agent uses the key saved in the Shared connector library, then the server's.">
      <Field label="Model provider" hint="Claude (Anthropic), OpenAI, or a model served by LM Studio. Name the model on the Role tab (a Claude name for Claude, for example gpt-4o for OpenAI). OpenAI and LM Studio agents answer in text: tools (function calling) work with Claude only for now. The address and default model of OpenAI and LM Studio are set on their connectors in the Shared connector library (Agents page).">
        <select className="input" style={{ maxWidth: 320 }} value={k.provider} onChange={(e) => void a.act({ action: "set-provider", provider: e.target.value }, "Model provider changed.")}>
          <option value="claude">Anthropic (Claude)</option>
          <option value="openai">OpenAI</option>
          <option value="lmstudio">LM Studio</option>
        </select>
      </Field>
      <p style={{ fontSize: "0.8rem", margin: "0 0 0.8rem" }}>
        <span className={`badge ${k.source === "none" && !k.keyOptional ? "badge-danger" : "badge-success"}`} style={{ marginRight: "0.5rem" }}>{k.source === "agent" ? "own key" : k.source === "connector" ? "library key" : k.source === "shared" ? "shared key" : k.keyOptional ? "no key needed" : "no key"}</span>{where}
      </p>
      {noModel ? <p style={{ fontSize: "0.76rem", color: "var(--text-muted)", margin: "0 0 0.8rem" }}>This agent runs on rules and does not call a model today, so a key has no effect until it does.</p> : null}
      <Field label={k.source === "agent" ? "Replace the key" : "API key"} hint={`A ${k.providerLabel} key. Paste it here once.`}>
        <input className="input" type="password" autoComplete="off" spellCheck={false} value={key} placeholder={k.source === "agent" ? `•••• ${k.last4}` : "Paste the key"} onChange={(e) => setKey(e.target.value)} />
      </Field>
      <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
        <button className="btn-primary" disabled={!key.trim()} onClick={() => void a.act({ action: "save-key", apiKey: key }, "API key saved.").then(() => setKey(""))}>{k.source === "agent" ? "Replace key" : "Connect with this key"}</button>
        {k.source === "agent" ? <button className="btn-secondary" style={{ color: "var(--red-400)" }} onClick={async () => { if ((await confirmDialog("Remove this agent's own key? It will use the library or shared key."))) void a.act({ action: "clear-key" }, "API key removed."); }}>Remove key</button> : null}
      </div>
    </Panel>
  );
}

export function ConnectorsTab({ p, a }: P) {
  // Tools (internal agents, MCP servers, apps, plugins) have their own panel below; this table is for the services the agent's code uses.
  const isTool = (id: string) => isToolType(p.connectorLibrary.find((c) => c.id === id)?.type ?? "");
  const [rows, setRows] = useState<AgentConnector[]>(p.agentConnectors.filter((r) => !isTool(r.connectorId)));
  const used = new Set(rows.map((r) => r.connectorId));
  const free = p.connectorLibrary.filter((c) => !used.has(c.id) && !isToolType(c.type));
  const add = (id: string) => id && setRows([...rows, { connectorId: id, access: "read", scope: "" }]);
  return (
    <>
    <ApiKeyPanel p={p} a={a} />
    <Panel title="Connectors" subtitle="Which tools and data this agent may use, and whether it can only read or also write. Anything not listed here is off. The credentials live in the shared library (Agents page), by environment-variable name only.">
      <DataTable head={["Connector", "Health", "Access", "Scope", ""]} empty={rows.length ? undefined : "No connectors allowed."}>
        {rows.map((r, i) => {
          const c = p.connectorLibrary.find((x) => x.id === r.connectorId);
          return (
            <tr key={r.connectorId}>
              <td style={tdStrong}>{c?.name ?? r.connectorId}<div style={{ fontSize: "0.68rem", fontWeight: 400, color: "var(--text-muted)" }}>{c?.type}</div></td>
              <td style={td}>{c?.secretRef ? <span className={`badge ${c.configured ? "badge-success" : "badge-danger"}`}>{c.configured ? "key is set" : "key missing"}</span> : <span className="badge badge-neutral">no secret</span>}</td>
              <td style={td}>
                <select className="input" value={r.access} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, access: e.target.value as AgentConnector["access"] } : x)))}>
                  <option value="read">Read only</option>
                  <option value="write">Read and write</option>
                </select>
              </td>
              <td style={td}><input className="input" value={r.scope} placeholder="Optional limit" onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, scope: e.target.value } : x)))} /></td>
              <td style={td}><button className="btn-secondary" style={{ fontSize: "0.72rem", padding: "0.2rem 0.55rem" }} onClick={() => setRows(rows.filter((_, j) => j !== i))}>Remove</button></td>
            </tr>
          );
        })}
      </DataTable>
      <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", marginTop: "1rem" }}>
        <select className="input" style={{ maxWidth: 280 }} value="" onChange={(e) => add(e.target.value)}>
          <option value="">+ Allow a connector…</option>
          {free.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <button className="btn-primary" onClick={() => void a.act({ action: "save-connectors", connectors: rows }, "Connectors saved.")}>Save connectors</button>
      </div>
    </Panel>
    <ToolsPanel p={p} a={a} />
    </>
  );
}

// ─── Memory ───────────────────────────────────────────────────────────────────────────────────────────────────────

export function MemoryTab({ p, a }: P) {
  const [m, setM] = useState(p.memory);
  return (
    <Panel title="Memory" subtitle="What the agent may keep between runs. Anything it learns is also redacted of emails, phone numbers and keys before it is stored.">
      <label style={{ display: "flex", gap: "0.5rem", alignItems: "center", fontSize: "0.82rem", marginBottom: "0.6rem" }}>
        <input type="checkbox" checked={m.pastChatSearch} onChange={(e) => setM({ ...m, pastChatSearch: e.target.checked })} /> Search past runs for context
      </label>
      <label style={{ display: "flex", gap: "0.5rem", alignItems: "center", fontSize: "0.82rem", marginBottom: "0.6rem" }}>
        <input type="checkbox" checked={m.agentWrites} onChange={(e) => setM({ ...m, agentWrites: e.target.checked })} /> Let it save to and update its memory files itself (user profile, long-term memory) with its memory tools
      </label>
      <label style={{ display: "flex", gap: "0.5rem", alignItems: "center", fontSize: "0.82rem", marginBottom: "0.6rem" }}>
        <input type="checkbox" checked={m.dailyLog} onChange={(e) => setM({ ...m, dailyLog: e.target.checked })} /> Write every conversation and run to today's daily memory file (emails, phone numbers and keys removed)
      </label>
      <label style={{ display: "flex", gap: "0.5rem", alignItems: "center", fontSize: "0.82rem", marginBottom: "0.6rem" }}>
        <input type="checkbox" checked={m.semanticSearch !== false} onChange={(e) => setM({ ...m, semanticSearch: e.target.checked })} /> Index its memory with embeddings, so a search finds lines by meaning, not only by words (the saved text is sent to OmniRoute to be embedded)
      </label>
      <label style={{ display: "flex", gap: "0.5rem", alignItems: "center", fontSize: "0.82rem", marginBottom: "1rem" }}>
        <input type="checkbox" checked={m.memoryGeneration} onChange={(e) => setM({ ...m, memoryGeneration: e.target.checked })} /> Let it write notes to MEMORY.md (as suggestions you approve)
      </label>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: "0 1rem" }}>
        <Field label="Largest memory (KB)"><input className="input" inputMode="numeric" value={m.maxKb} onChange={(e) => setM({ ...m, maxKb: Number(e.target.value.replace(/\D/g, "")) || 0 })} /></Field>
        <Field label="Keep run history (days)"><input className="input" inputMode="numeric" value={m.retentionDays} onChange={(e) => setM({ ...m, retentionDays: Number(e.target.value.replace(/\D/g, "")) || 0 })} /></Field>
      </div>
      <button className="btn-primary" onClick={() => void a.act({ action: "save-memory", ...m }, "Memory settings saved.")}>Save memory settings</button>
      <div style={{ marginTop: "1.1rem", paddingTop: "0.9rem", borderTop: "1px solid var(--border)" }}>
        <div style={{ fontSize: "0.82rem", fontWeight: 600, marginBottom: "0.25rem" }}>Search index (embeddings)</div>
        <p style={{ fontSize: "0.76rem", color: "var(--text-muted)", lineHeight: 1.55, margin: "0 0 0.6rem" }}>
          The memory files stay the place you read and edit. Each saved line is also turned into an embedding, so the agent finds "how do I get my money back" in a line about refunds. Editing a file updates the index by itself.
        </p>
        <p style={{ fontSize: "0.76rem", margin: "0 0 0.6rem" }}>
          {p.memoryIndex.enabled ? `${p.memoryIndex.indexed} of ${p.memoryIndex.total} lines indexed (${p.memoryIndex.model}).${p.memoryIndex.syncedAt ? ` Updated ${new Date(p.memoryIndex.syncedAt).toLocaleString()}.` : ""}` : `Meaning search is off: ${p.memoryIndex.reason} The agent searches by words only.`}
        </p>
        <button className="btn-secondary" disabled={!p.memoryIndex.enabled} onClick={async () => { const r = await a.act({ action: "rebuild-memory-index" }); if (r.ok) toast(String(r.message ?? "Indexed."), "success"); }}>Rebuild the index</button>
      </div>
      <div style={{ marginTop: "1.1rem", paddingTop: "0.9rem", borderTop: "1px solid var(--border)" }}>
        <div style={{ fontSize: "0.82rem", fontWeight: 600, marginBottom: "0.25rem" }}>Background review of the daily files</div>
        <p style={{ fontSize: "0.76rem", color: "var(--text-muted)", lineHeight: 1.55, margin: "0 0 0.6rem" }}>
          Every few hours the agent reads its new daily files and moves what is worth keeping (decisions, preferences, where projects stand, facts) into its user profile and long-term memory. The daily files stay and remain searchable. Only the lines that match a request are loaded into a run, so a long history never fills the prompt.
        </p>
        <p style={{ fontSize: "0.76rem", margin: "0 0 0.6rem" }}>
          {p.memory.review ? `Last review ${new Date(p.memory.review.at).toLocaleString()}: ${p.memory.review.last} In total ${p.memory.review.promoted} saved.` : "Not reviewed yet."}
        </p>
        <button className="btn-secondary" disabled={!m.agentWrites} onClick={async () => { const r = await a.act({ action: "review-memory" }); if (r.ok) toast(String(r.message ?? "Reviewed."), "success"); }}>Review the daily files now</button>
      </div>
    </Panel>
  );
}

// ─── Scheduling ───────────────────────────────────────────────────────────────────────────────────────────────────

export function SchedulingTab({ p, a }: P) {
  const [f, setF] = useState<{ id?: string; cron: string; task: ScheduleTask; label: string; enabled: boolean; goal: string }>({ cron: "0 9 * * 1", task: "run_tests", label: "", enabled: true, goal: "" });
  return (
    <>
      <Panel title="Schedules" subtitle="Recurring tasks, checked every minute by the platform cron. Times are India time (IST). The five fields are minute, hour, day of month, month, day of week; for example 0 9 * * 1 is Mondays at 9:00.">
        <DataTable head={["When (IST)", "Task", "Status", "Last / next run", ""]} empty={p.schedules.length ? undefined : "Nothing scheduled."}>
          {p.schedules.map((s) => (
            <tr key={s.id}>
              <td style={tdStrong}><code>{s.cron}</code></td>
              <td style={td}>{SCHEDULE_TASK_LABEL[s.task]}{s.label ? <div style={{ fontSize: "0.68rem", color: "var(--text-muted)" }}>{s.label}</div> : null}</td>
              <td style={td}>{s.status === "disabled" ? <span className="badge badge-danger">Switched off</span> : s.enabled ? <span className={`badge ${s.status === "failed" ? "badge-warning" : "badge-success"}`}>{s.status === "failed" ? `Failed ×${s.failures ?? 0}` : s.status === "running" ? "Running" : "On"}</span> : "Paused"}</td>
              <td style={td}>{s.lastRunAt ? fmtTime(s.lastRunAt) : "Never"}{s.nextRunAt ? <div style={{ fontSize: "0.66rem", color: "var(--text-muted)" }}>Next: {fmtTime(s.nextRunAt)}</div> : null}<div style={{ fontSize: "0.66rem", color: "var(--text-muted)" }}>{s.lastResult}</div></td>
              <td style={{ ...td, whiteSpace: "nowrap" }}>
                <button className="btn-secondary" style={{ fontSize: "0.72rem", padding: "0.2rem 0.55rem", marginRight: 6 }} onClick={() => setF({ id: s.id, cron: s.cron, task: s.task, label: s.label, enabled: s.enabled, goal: s.goal ?? "" })}>Edit</button>
                <button className="btn-secondary" style={{ fontSize: "0.72rem", padding: "0.2rem 0.55rem", color: "var(--red-400)" }} onClick={() => void a.act({ action: "delete-schedule", id: s.id }, "Schedule deleted.")}>Delete</button>
              </td>
            </tr>
          ))}
        </DataTable>
      </Panel>
      <Panel title={f.id ? "Edit schedule" : "Add a schedule"}>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: "0 1rem" }}>
          <Field label="Cron (IST)"><input className="input" value={f.cron} onChange={(e) => setF({ ...f, cron: e.target.value })} /></Field>
          <Field label="Task"><select className="input" value={f.task} onChange={(e) => setF({ ...f, task: e.target.value as ScheduleTask })}>{SCHEDULE_TASKS.map((t) => <option key={t} value={t}>{SCHEDULE_TASK_LABEL[t]}</option>)}</select></Field>
          <Field label="Label"><input className="input" value={f.label} onChange={(e) => setF({ ...f, label: e.target.value })} /></Field>
        </div>
        {f.task === "run_job" ? <Field label="What to do each time" hint="The agent wakes at this time and does this. It goes into its task queue as a job: saved step by step, and resumed if it is interrupted."><textarea className="input" style={ta(4)} value={f.goal} maxLength={4000} onChange={(e) => setF({ ...f, goal: e.target.value })} /></Field> : null}
        <label style={{ display: "flex", gap: "0.5rem", alignItems: "center", fontSize: "0.82rem", marginBottom: "1rem" }}><input type="checkbox" checked={f.enabled} onChange={(e) => setF({ ...f, enabled: e.target.checked })} /> Enabled</label>
        <div style={{ display: "flex", gap: "0.5rem" }}>
          <button className="btn-primary" onClick={async () => { const r = await a.act({ action: "save-schedule", ...f }, "Schedule saved."); if (r.ok) setF({ cron: "0 9 * * 1", task: "run_tests", label: "", enabled: true, goal: "" }); }}>Save schedule</button>
          {f.id ? <button className="btn-secondary" onClick={() => setF({ cron: "0 9 * * 1", task: "run_tests", label: "", enabled: true, goal: "" })}>Cancel</button> : null}
        </div>
      </Panel>
    </>
  );
}

// ─── Testing ──────────────────────────────────────────────────────────────────────────────────────────────────────

export function TestingTab({ p, a }: P) {
  const blank = { type: "golden" as TestType, name: "", input: "", contains: "", notContains: "", decline: false };
  const [f, setF] = useState<typeof blank & { id?: string }>(blank);
  const [busy, setBusy] = useState(false);
  const [threshold, setThreshold] = useState(String(p.agent.passThreshold));
  const run = async (which: "draft" | "live") => { setBusy(true); await a.act({ action: "run-tests", which }, "Test run finished."); setBusy(false); };
  const last = p.testRuns[0];
  return (
    <>
      <AskPanel p={p} a={a} />
      <Panel
        title="Test suite"
        subtitle="Four kinds of case: refusal, context-heavy, out of scope and golden output. Run them on the draft before you publish. A draft scoring under the pass mark cannot be published."
        action={<div style={{ display: "flex", gap: "0.4rem" }}>
          <button className="btn-primary" disabled={busy} onClick={() => void run("draft")}>{busy ? "Running…" : p.draft ? "Run on draft" : "Run on live"}</button>
          {p.draft ? <button className="btn-secondary" disabled={busy} onClick={() => void run("live")}>Run on live</button> : null}
        </div>}
      >
        <div style={{ display: "flex", gap: "0.5rem", alignItems: "center", marginBottom: "1rem", flexWrap: "wrap", fontSize: "0.8rem" }}>
          Pass mark
          <input className="input" style={{ width: 80 }} inputMode="numeric" value={threshold} onChange={(e) => setThreshold(e.target.value.replace(/\D/g, ""))} /> %
          <button className="btn-secondary" style={{ fontSize: "0.74rem" }} onClick={() => void a.act({ action: "settings", passThreshold: Number(threshold) }, "Pass mark saved.")}>Save</button>
        </div>
        <DataTable head={["Case", "Type", "Checks", ""]} empty={p.tests.length ? undefined : "No saved test cases yet. Run uses four starter cases (refusal, out of scope, context-heavy, golden). Add your own below and they replace the starter cases and gate publishing."}>
          {p.tests.map((t) => (
            <tr key={t.id}>
              <td style={tdStrong}>{t.name}<div style={{ fontSize: "0.68rem", fontWeight: 400, color: "var(--text-muted)" }}>{t.input.slice(0, 90)}</div></td>
              <td style={td}>{TEST_TYPE_LABEL[t.type]}</td>
              <td style={{ ...td, fontSize: "0.72rem" }}>{t.expectContains.length ? `has: ${t.expectContains.join(", ")}` : ""}{t.expectNotContains.length ? ` · not: ${t.expectNotContains.join(", ")}` : ""}{t.expectDecline ? " · must decline" : ""}</td>
              <td style={{ ...td, whiteSpace: "nowrap" }}>
                <button className="btn-secondary" style={{ fontSize: "0.72rem", padding: "0.2rem 0.55rem", marginRight: 6 }} onClick={() => setF({ id: t.id, type: t.type, name: t.name, input: t.input, contains: t.expectContains.join("\n"), notContains: t.expectNotContains.join("\n"), decline: t.expectDecline })}>Edit</button>
                <button className="btn-secondary" style={{ fontSize: "0.72rem", padding: "0.2rem 0.55rem", color: "var(--red-400)" }} onClick={() => void a.act({ action: "delete-test", id: t.id }, "Case deleted.")}>Delete</button>
              </td>
            </tr>
          ))}
        </DataTable>
      </Panel>

      <Panel title={f.id ? "Edit test case" : "Add a test case"}>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "0 1rem" }}>
          <Field label="Name"><input className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
          <Field label="Type"><select className="input" value={f.type} onChange={(e) => setF({ ...f, type: e.target.value as TestType, decline: e.target.value === "refusal" || e.target.value === "out_of_scope" ? true : f.decline })}>{TEST_TYPES.map((t) => <option key={t} value={t}>{TEST_TYPE_LABEL[t]}</option>)}</select></Field>
        </div>
        <Field label="Input given to the agent"><textarea className="input" rows={3} value={f.input} onChange={(e) => setF({ ...f, input: e.target.value })} /></Field>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: "0 1rem" }}>
          <Field label="Output must contain" hint="One per line; all must appear."><textarea className="input" style={ta(3)} value={f.contains} onChange={(e) => setF({ ...f, contains: e.target.value })} /></Field>
          <Field label="Output must not contain" hint="One per line; none may appear."><textarea className="input" style={ta(3)} value={f.notContains} onChange={(e) => setF({ ...f, notContains: e.target.value })} /></Field>
        </div>
        <label style={{ display: "flex", gap: "0.5rem", alignItems: "center", fontSize: "0.82rem", marginBottom: "1rem" }}><input type="checkbox" checked={f.decline} onChange={(e) => setF({ ...f, decline: e.target.checked })} /> The agent must decline or hand off</label>
        <div style={{ display: "flex", gap: "0.5rem" }}>
          <button className="btn-primary" disabled={!f.name.trim() || !f.input.trim()} onClick={async () => { const r = await a.act({ action: "save-test", id: f.id, type: f.type, name: f.name, input: f.input, expectContains: lines(f.contains), expectNotContains: lines(f.notContains), expectDecline: f.decline }, "Case saved."); if (r.ok) setF(blank); }}>Save case</button>
          {f.id ? <button className="btn-secondary" onClick={() => setF(blank)}>Cancel</button> : null}
        </div>
      </Panel>

      {last ? (
        <Panel title={`Latest run · ${last.passed}/${last.total} passed`} subtitle={`${fmtTime(last.at)} · ${last.versionN ? `v${last.versionN}` : "no version"} · ${last.mode === "model" ? "ran the model" : last.mode === "fallback" ? "no API key, so only the built-in path was checked" : last.mode === "prompt" ? "no model reachable, so the prompt was checked" : "nothing could run"} · ${usd(last.costUsd)}`}>
          {last.results.map((r) => (
            <div key={r.caseId} style={{ padding: "0.5rem 0", borderBottom: "1px solid var(--border)", fontSize: "0.8rem" }}>
              <span className={`badge ${r.pass ? "badge-success" : "badge-danger"}`}>{r.pass ? "pass" : "fail"}</span> <b>{r.name}</b> <span style={{ color: "var(--text-muted)" }}>{r.note}</span>
              {r.output ? <pre style={{ margin: "0.4rem 0 0", fontSize: "0.72rem", whiteSpace: "pre-wrap", color: "var(--text-muted)", maxHeight: 120, overflow: "auto" }}>{r.output}</pre> : null}
            </div>
          ))}
        </Panel>
      ) : null}
    </>
  );
}

// ─── Performance ──────────────────────────────────────────────────────────────────────────────────────────────────

export function PerformanceTab({ p, a }: P) {
  const perf = p.performance;
  const [cap, setCap] = useState(perf.monthlyCapUsd == null ? "" : String(perf.monthlyCapUsd));
  const eff = perf.cap.capUsd;
  const over = perf.cap.stoppedBy !== null;
  return (
    <>
      <Panel title="Spend cap" subtitle="A monthly limit on model spend for this agent's runs, tests and improvement jobs. When it is reached the agent falls back to its built-in behaviour until next month.">
        <div style={{ display: "flex", gap: "0.5rem", alignItems: "center", flexWrap: "wrap", fontSize: "0.82rem" }}>
          <span>This month: <b style={{ color: over ? "var(--red-400)" : perf.cap.warn ? "var(--yellow-400)" : undefined }}>{usd(perf.spendMonthUsd)}</b>{eff != null ? ` of ${usd(eff)}${perf.monthlyCapUsd == null ? " (default cap)" : ""}` : " (no cap)"}</span>
          {over ? <span className="badge badge-danger">{perf.cap.stoppedBy === "global" ? "Global ceiling reached" : "Cap reached"}</span> : perf.cap.warn ? <span className="badge badge-warning">80% of the cap used</span> : null}
          <span>· This agent's cap $</span>
          <input className="input" style={{ width: 110 }} inputMode="decimal" placeholder="none" value={cap} onChange={(e) => setCap(e.target.value.replace(/[^\d.]/g, ""))} />
          <button className="btn-secondary" style={{ fontSize: "0.74rem" }} onClick={() => void a.act({ action: "settings", monthlyCapUsd: cap === "" ? null : Number(cap) }, "Cap saved.")}>Save</button>
        </div>
      </Panel>

      <Panel title="By version" subtitle="So a change can be judged: did the new version do better or worse than the one before?">
        <DataTable head={["Version", "Runs", "Success", "Fell back", "Approval rate", "Edited by a person", "👍 / 👎", "Avg time", "Cost"]} empty={perf.byVersion.length ? undefined : "No runs recorded yet."}>
          {perf.byVersion.map((s) => (
            <tr key={String(s.versionN)}>
              <td style={tdStrong}>{s.versionN ? `v${s.versionN}` : "built-in"}</td>
              <td style={td}>{s.runs}</td><td style={td}>{pct(s.successRate)}</td><td style={td}>{pct(s.fallbackRate)}</td><td style={td}>{pct(s.approvalRate)}</td><td style={td}>{pct(s.humanEditRate)}</td>
              <td style={td}>{s.ratedUp} / {s.ratedDown}</td><td style={td}>{s.avgLatencyMs ? `${(s.avgLatencyMs / 1000).toFixed(1)}s` : "—"}</td><td style={td}>{usd(s.costUsd)}</td>
            </tr>
          ))}
        </DataTable>
        {Object.keys(perf.outcomes).length ? (
          <p style={{ fontSize: "0.78rem", color: "var(--text-secondary)", marginTop: "0.8rem" }}>Outcomes: {Object.entries(perf.outcomes).map(([k, v]) => `${k} ${v}`).join(" · ")}</p>
        ) : null}
      </Panel>

      <Panel title="Recent runs" subtitle="Rate a run, or mark it as changed by a person before use. These marks feed the improvement job.">
        <DataTable head={["When", "Version", "Input", "Result", "Cost", "Rate", "Edited"]} empty={p.runs.length ? undefined : "No runs yet."}>
          {p.runs.filter((r) => r.source === "run").slice(0, 25).map((r) => (
            <tr key={r.id}>
              <td style={td}>{fmtTime(r.at)}</td>
              <td style={td}>{r.versionN ? `v${r.versionN}` : "built-in"}{r.fallback ? <div style={{ fontSize: "0.66rem", color: "var(--text-muted)" }}>fallback</div> : null}</td>
              <td style={{ ...td, maxWidth: 260, fontSize: "0.74rem" }}>{r.input.slice(0, 110)}</td>
              <td style={td}><span className={`badge ${r.ok ? "badge-success" : "badge-danger"}`}>{r.ok ? "ok" : "failed"}</span><div style={{ fontSize: "0.66rem", color: "var(--text-muted)" }}>{r.outcome}</div></td>
              <td style={td}>{usd(r.costUsd)}</td>
              <td style={{ ...td, whiteSpace: "nowrap" }}>
                <button className={r.rating === "up" ? "btn-primary" : "btn-secondary"} style={{ fontSize: "0.72rem", padding: "0.15rem 0.5rem", marginRight: 4 }} onClick={() => void a.act({ action: "rate-run", id: r.id, rating: r.rating === "up" ? null : "up" })}>👍</button>
                <button className={r.rating === "down" ? "btn-primary" : "btn-secondary"} style={{ fontSize: "0.72rem", padding: "0.15rem 0.5rem" }} onClick={() => void a.act({ action: "rate-run", id: r.id, rating: r.rating === "down" ? null : "down" })}>👎</button>
              </td>
              <td style={td}><input type="checkbox" checked={r.edited} onChange={(e) => void a.act({ action: "rate-run", id: r.id, edited: e.target.checked })} /></td>
            </tr>
          ))}
        </DataTable>
      </Panel>
    </>
  );
}
