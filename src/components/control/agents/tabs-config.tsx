"use client";

import { useState } from "react";
import { DataTable, fmtTime, td, tdStrong, useApi } from "@/components/control/ui";
import type { registrySummary } from "@/lib/agents/admin";
import { FILE_KIND_LABEL, MEMORY_PARTS, memoryPartIsEmpty, TIERS, TIER_HELP, TIER_LABEL, type AgentFile, type FileKind, type RoleSpec, type Tier } from "@/lib/agents/types";
import { Field, Panel, SideBySide, ta, type ProfileApi } from "./shared";
import { confirmDialog } from "@/components/ui/dialogs";

type P = { p: NonNullable<ProfileApi["profile"]>; a: ProfileApi };

const DRAFT_NOTE = "Saved to a draft. It goes live only when you publish it (Review tab), after the tests pass.";

// ─── Files (skills + workspace files share one editor) ───────────────────────────────────────────────────────────

function FileEditor({ p, a, kinds, title, subtitle, defaultPath }: P & { kinds: FileKind[]; title: string; subtitle: string; defaultPath: (k: FileKind) => string }) {
  const files = p.files.filter((f) => kinds.includes(f.kind));
  const [kind, setKind] = useState<FileKind>(kinds[0]);
  const [path, setPath] = useState(defaultPath(kinds[0]));
  const [content, setContent] = useState("");
  const [open, setOpen] = useState<AgentFile | null>(null);
  const [compare, setCompare] = useState<number | null>(null);
  const [from, setFrom] = useState("");
  const others = useApi<ReturnType<typeof registrySummary>>("/api/control/agents");

  const edit = (f: AgentFile) => { setKind(f.kind); setPath(f.path); setContent(f.content); setOpen(f); setCompare(null); };
  const save = async () => {
    const r = await a.act({ action: "save-file", kind, path, content }, "File saved.");
    if (r.ok) { setOpen(null); setContent(""); setPath(defaultPath(kind)); }
  };
  const upload = async (file: File | undefined) => {
    if (!file) return;
    setPath(file.name);
    setContent(await file.text());
    setOpen(null);
  };

  return (
    <>
      <Panel title={title} subtitle={subtitle}>
        <DataTable head={["Type", "Path", "Size", "Updated", ""]} empty={files.length ? undefined : "Nothing here yet."}>
          {files.map((f) => (
            <tr key={f.id}>
              <td style={td}>{FILE_KIND_LABEL[f.kind]}</td>
              <td style={tdStrong}><code>{f.path}</code></td>
              <td style={td}>{(f.size / 1024).toFixed(1)} KB</td>
              <td style={td}>{fmtTime(f.updatedAt)}<div style={{ fontSize: "0.66rem", color: "var(--text-muted)" }}>{f.author}</div></td>
              <td style={{ ...td, whiteSpace: "nowrap" }}>
                <button className="btn-secondary" style={{ fontSize: "0.72rem", padding: "0.2rem 0.55rem", marginRight: 6 }} onClick={() => edit(f)}>Open</button>
                <button className="btn-secondary" style={{ fontSize: "0.72rem", padding: "0.2rem 0.55rem", color: "var(--red-400)" }} onClick={async () => { if ((await confirmDialog(`Delete ${f.path}?`))) void a.act({ action: "delete-file", id: f.id }, "File deleted."); }}>Delete</button>
              </td>
            </tr>
          ))}
        </DataTable>
      </Panel>

      <Panel title={open ? `Editing ${open.path}` : "Add or replace a file"} subtitle="Files are text only (.md, .txt, .json, .csv, …), up to 64 KB, and are never executed. Saving a file that already exists keeps the old version in its history.">
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "0 1rem" }}>
          {kinds.length > 1 ? (
            <Field label="Type">
              <select className="input" value={kind} onChange={(e) => { const k = e.target.value as FileKind; setKind(k); setPath(defaultPath(k)); setOpen(null); }}>
                {kinds.map((k) => <option key={k} value={k}>{FILE_KIND_LABEL[k]}</option>)}
              </select>
            </Field>
          ) : null}
          <Field label="Path" hint={kind === "skill" ? "A skill folder has a SKILL.md that starts with a header: ---, name:, description:, ---." : undefined}><input className="input" value={path} onChange={(e) => setPath(e.target.value)} /></Field>
          <Field label="Upload a file"><input type="file" className="input" accept=".md,.txt,.json,.csv,.yaml,.yml,.html,.xml" onChange={(e) => void upload(e.target.files?.[0])} /></Field>
        </div>
        <Field label="Content"><textarea className="input" style={ta(14)} value={content} onChange={(e) => setContent(e.target.value)} spellCheck={false} /></Field>
        <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
          <button className="btn-primary" disabled={!path.trim() || !content.trim()} onClick={() => void save()}>Save file</button>
          {open ? <button className="btn-secondary" onClick={() => { setOpen(null); setContent(""); setPath(defaultPath(kind)); }}>New file</button> : null}
        </div>
      </Panel>

      {open && open.history.length ? (
        <Panel title={`History of ${open.path}`} subtitle="Compare an older version with the current one. Restoring puts the old text in the editor; save to keep it.">
          <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap", marginBottom: "0.75rem" }}>
            {open.history.map((h, i) => (
              <button key={h.hash + i} className={compare === i ? "btn-primary" : "btn-secondary"} style={{ fontSize: "0.72rem", padding: "0.25rem 0.6rem" }} onClick={() => setCompare(i)}>{fmtTime(h.at)} · {h.author}</button>
            ))}
          </div>
          {compare !== null && open.history[compare] ? (
            <>
              <SideBySide before={open.history[compare].content} after={open.content} beforeLabel="Older" afterLabel="Current" />
              <button className="btn-secondary" style={{ marginTop: "0.6rem" }} onClick={() => setContent(open.history[compare].content)}>Load the older text into the editor</button>
            </>
          ) : null}
        </Panel>
      ) : null}

      {kinds.includes("skill") ? (
        <Panel title="Copy from another agent" subtitle="Skills belong to one agent each. To reuse one, copy it. Files that already exist here are kept as they are.">
          <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
            <select className="input" style={{ maxWidth: 320 }} value={from} onChange={(e) => setFrom(e.target.value)}>
              <option value="">Choose an agent…</option>
              {(others.data?.agents ?? []).filter((x) => x.slug !== p.agent.slug).map((x) => <option key={x.slug} value={x.slug}>{x.name}</option>)}
            </select>
            <button className="btn-secondary" disabled={!from} onClick={() => void a.act({ action: "copy-files", from, kinds: ["skill"] }, "Skills copied.")}>Copy its skills</button>
          </div>
        </Panel>
      ) : null}
    </>
  );
}

export function SkillsTab(props: P) {
  return <FileEditor {...props} kinds={["skill"]} title="Skill files" subtitle="Instruction packages the agent loads when it works: a SKILL.md plus any reference or template files. They are text the model reads, never code that runs." defaultPath={() => "SKILL.md"} />;
}

export function WorkspaceTab(props: P) {
  const dp = (k: FileKind) => (k === "claude_md" ? "CLAUDE.md" : k === "memory_md" ? "MEMORY.md" : k === "tasks_md" ? "TASKS.md" : k === "sop" ? "sop/procedure.md" : "context/notes.md");
  return <FileEditor {...props} kinds={["claude_md", "memory_md", "tasks_md", "sop", "project_context"]} title="Workspace files" subtitle="CLAUDE.md (standing rules), MEMORY.md (what it should remember), TASKS.md, SOPs and project context. The agent reads these with its instructions on every run." defaultPath={dp} />;
}

/** The designed memory: user profile, long-term memory and daily files. What each is for, how full it is, and the editor to change them. Saved for good with the agent. */
export function MemoryFilesTab(props: P) {
  const { p, a } = props;
  const isDaily = (path: string) => /^memory\/daily\//.test(path);
  const daily = p.files.filter((f) => f.kind === "memory_part" && isDaily(f.path)).sort((x, y) => y.path.localeCompare(x.path));
  const editable = { ...props, p: { ...p, files: p.files.filter((f) => !(f.kind === "memory_part" && isDaily(f.path))) } };
  const [openDay, setOpenDay] = useState<string | null>(null);
  const GROUP: Record<string, string> = { profile: "User profile", "long-term": "Long-term memory" };
  return (
    <>
      <Panel title="Memory design" subtitle="Every agent and employee keeps the same files, each with one job. They are saved permanently and read on every run after MEMORY.md; a file that is still blank is not sent to the model. The agent has memory tools to list, read, search, save to and update them itself, and is told what to save, what to update and what to look up first.">
        <DataTable head={["Group", "File", "What goes in it", "Size", "State"]}>
          {MEMORY_PARTS.map((part) => {
            const f = p.files.find((x) => x.kind === "memory_part" && x.path === part.path);
            return (
              <tr key={part.path}>
                <td style={td}>{GROUP[part.group]}</td>
                <td style={tdStrong}>{part.title}<div style={{ fontSize: "0.66rem", color: "var(--text-muted)" }}><code>{part.path}</code></div></td>
                <td style={td}>{part.purpose}</td>
                <td style={td}>{f ? `${(f.size / 1024).toFixed(1)} of ${part.maxKb} KB` : `0 of ${part.maxKb} KB`}</td>
                <td style={td}>{!f ? <span className="badge badge-warning">Missing</span> : memoryPartIsEmpty(f.content) ? <span className="badge">Blank</span> : <span className="badge badge-success">In use</span>}</td>
              </tr>
            );
          })}
          <tr>
            <td style={td}>Daily memory</td>
            <td style={tdStrong}>Daily files<div style={{ fontSize: "0.66rem", color: "var(--text-muted)" }}><code>memory/daily/YYYY-MM-DD.md</code></div></td>
            <td style={td}>Recent conversations and activity, one file per day, written by the platform. Detailed history: no day is loaded whole. Only the lines that match what is being asked are brought in, by words and by meaning (the search index). Cleared after the retention period.</td>
            <td style={td}>{daily.length} day{daily.length === 1 ? "" : "s"}</td>
            <td style={td}>{daily.length ? <span className="badge badge-success">In use</span> : <span className="badge">Blank</span>}</td>
          </tr>
        </DataTable>
      </Panel>
      <FileEditor {...editable} kinds={["memory_part"]} title="Profile, long-term and custom memory files" subtitle="Open one to write in it, or add your own at memory/<name>.md (up to 12). Short lines, one fact each. The agent adds dated lines itself; the learning job can also suggest lines for you to approve." defaultPath={() => "memory/long-term.md"} />
      <Panel title="Daily memory files" subtitle="What the agent did and was asked each day (newest first). Read-only here; the platform writes them.">
        <DataTable head={["Day", "Size", ""]} empty={daily.length ? undefined : "Nothing yet. Every conversation and run is written here."}>
          {daily.map((f) => (
            <tr key={f.id}>
              <td style={tdStrong}><code>{f.path.slice(13, -3)}</code></td>
              <td style={td}>{(f.size / 1024).toFixed(1)} KB</td>
              <td style={{ ...td, whiteSpace: "nowrap" }}>
                <button className="btn-secondary" style={{ fontSize: "0.72rem", padding: "0.2rem 0.55rem", marginRight: 6 }} onClick={() => setOpenDay(openDay === f.id ? null : f.id)}>{openDay === f.id ? "Hide" : "Read"}</button>
                <button className="btn-secondary" style={{ fontSize: "0.72rem", padding: "0.2rem 0.55rem", color: "var(--red-400)" }} onClick={async () => { if ((await confirmDialog(`Delete the daily memory of ${f.path.slice(13, -3)}?`))) void a.act({ action: "delete-file", id: f.id }, "Daily file deleted."); }}>Delete</button>
                {openDay === f.id ? <pre style={{ whiteSpace: "pre-wrap", fontSize: "0.72rem", margin: "0.5rem 0 0", maxWidth: 640 }}>{f.content}</pre> : null}
              </td>
            </tr>
          ))}
        </DataTable>
      </Panel>
    </>
  );
}

// ─── Role & Instructions (draft) ──────────────────────────────────────────────────────────────────────────────────

const ROLE_FIELDS: { key: keyof RoleSpec; label: string; hint: string }[] = [
  { key: "responsibilities", label: "Responsibilities", hint: "What this agent is for, in plain words." },
  { key: "inputs", label: "Inputs", hint: "What it receives and where from." },
  { key: "outputStandard", label: "Output standard", hint: "What a good result looks like." },
  { key: "stopRules", label: "Stop rules", hint: "When it must stop and not carry on." },
  { key: "handoffs", label: "Hand-offs", hint: "Who or what takes over when it stops." },
];

export function RoleTab({ p, a }: P) {
  const base = (p.draft ?? p.live)?.role;
  const [role, setRole] = useState<RoleSpec>(base ?? { responsibilities: "", inputs: "", outputStandard: "", stopRules: "", handoffs: "" });
  const [owner, setOwner] = useState(p.agent.owner);
  return (
    <>
      <Panel title="Role" subtitle={`The role is part of what the agent is told on every run. ${DRAFT_NOTE}`}>
        {ROLE_FIELDS.map((f) => (
          <Field key={f.key} label={f.label} hint={f.hint}><textarea className="input" rows={3} value={role[f.key]} onChange={(e) => setRole({ ...role, [f.key]: e.target.value })} /></Field>
        ))}
        <button className="btn-primary" onClick={() => void a.act({ action: "save-draft", role }, "Role saved to the draft.")}>Save to draft</button>
      </Panel>
      <Panel title="Owner" subtitle="One named person is accountable for each agent. Until an owner is named, the agent keeps running on its live version but no new version can be published.">
        <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
          <input className="input" style={{ maxWidth: 320 }} value={owner} onChange={(e) => setOwner(e.target.value)} placeholder="Name" />
          <button className="btn-secondary" onClick={() => void a.act({ action: "settings", owner }, "Owner saved.")}>Save owner</button>
        </div>
      </Panel>
    </>
  );
}

export function InstructionsTab({ p, a }: P) {
  const v = p.draft ?? p.live;
  const [text, setText] = useState(v?.instructions ?? "");
  const [model, setModel] = useState(v?.model ?? "");
  const [maxTokens, setMaxTokens] = useState(String(v?.maxTokens ?? 0));
  const [params, setParams] = useState<Record<string, string>>(v?.params ?? {});
  const [showPrompt, setShowPrompt] = useState(false);
  // No prompt to edit: a rules-based agent, or one with no model (the ad image is drawn, not written).
  const rules = p.agent.cls === "C" || (v?.model ?? "") === "—";
  const schema = p.paramSchema;
  const schemaKeys = new Set(schema.map((d) => d.key));
  const keys = Object.keys(params).filter((k) => !schemaKeys.has(k));
  return (
    <>
      <Panel title="Instructions" subtitle={`${rules ? "This agent runs on rules, not a prompt, so it has settings instead of instructions." : "The system prompt the agent runs with."} ${DRAFT_NOTE}`}>
        {p.agent.overlay ? (
          <p style={{ fontSize: "0.76rem", color: "var(--text-muted)", margin: "0 0 0.8rem", lineHeight: 1.55 }}>
            This agent&apos;s built-in prompt is built from live data and sets its output format, so it always stays. What you write here is <b>added after it</b> as extra instructions. Leave it empty to run exactly as before.
          </p>
        ) : null}
        {rules ? null : <Field label="Instructions"><textarea className="input" style={ta(18)} value={text} onChange={(e) => setText(e.target.value)} spellCheck={false} /></Field>}
        {rules ? null : (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "0 1rem" }}>
            <Field label="Model" hint={p.apiKey.provider === "openai" ? "An OpenAI model, for example gpt-4o-mini. A Claude name here is ignored: the connector's default model is used." : p.apiKey.provider === "lmstudio" ? "The model name in LM Studio. A Claude name here is ignored." : "For example claude-sonnet-5-5."}><input className="input" value={model} onChange={(e) => setModel(e.target.value)} /></Field>
            <Field label="Token limit" hint="The most the model may write per run."><input className="input" inputMode="numeric" value={maxTokens} onChange={(e) => setMaxTokens(e.target.value.replace(/\D/g, ""))} /></Field>
          </div>
        )}
        {schema.length ? (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: "0 1rem" }}>
            {schema.map((d) => {
              const value = params[d.key] ?? String(d.default);
              const set = (v: string) => setParams({ ...params, [d.key]: v });
              const kind = d.kind ?? "number";
              const range = kind === "number" ? `Allowed ${d.min} to ${d.max}.` : kind === "text" ? `Up to ${d.max} characters.` : "";
              return (
                <div key={d.key} style={{ display: "contents" }}>
                  {d.group ? <h3 style={{ gridColumn: "1 / -1", fontSize: "0.8rem", margin: "0.6rem 0 0.4rem", color: "var(--text-secondary)" }}>{d.group}</h3> : null}
                  <Field label={d.label} hint={`${d.hint} Default ${String(d.default).replace(/\n/g, " / ")}. ${range}`.trim()}>
                    {kind === "color" ? (
                      <span style={{ display: "flex", gap: "0.5rem", alignItems: "center" }}>
                        <input type="color" aria-label={d.label} value={/^#[0-9a-fA-F]{6}$/.test(value) ? value : String(d.default)} onChange={(e) => set(e.target.value.toUpperCase())} style={{ width: 44, height: 34, padding: 0, border: "1px solid var(--border)", borderRadius: 6, background: "none" }} />
                        <input className="input" value={value} onChange={(e) => set(e.target.value)} spellCheck={false} />
                      </span>
                    ) : kind === "time" ? (
                      <input className="input" type="time" value={value} onChange={(e) => set(e.target.value)} />
                    ) : kind === "text" ? (
                      <textarea className="input" rows={(d.max ?? 60) > 100 ? 3 : 1} value={value} onChange={(e) => set(e.target.value)} />
                    ) : (
                      <input className="input" inputMode="decimal" value={value} onChange={(e) => set(e.target.value)} />
                    )}
                  </Field>
                </div>
              );
            })}
          </div>
        ) : null}
        {keys.length ? (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "0 1rem" }}>
            {keys.map((k) => <Field key={k} label={k} hint="Note only: the app does not read this value."><input className="input" value={params[k]} onChange={(e) => setParams({ ...params, [k]: e.target.value })} /></Field>)}
          </div>
        ) : null}
        <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
          <button className="btn-primary" onClick={() => void a.act({ action: "save-draft", instructions: rules ? undefined : text, model: rules ? undefined : model, maxTokens: rules ? undefined : Number(maxTokens) || 0, params: keys.length || schema.length ? params : undefined }, "Saved to the draft.")}>Save to draft</button>
          <button className="btn-secondary" onClick={() => setShowPrompt((s) => !s)}>{showPrompt ? "Hide" : "Preview"} the assembled prompt</button>
          {p.draft ? <button className="btn-secondary" style={{ color: "var(--red-400)" }} onClick={async () => { if ((await confirmDialog("Throw away the draft?"))) void a.act({ action: "discard-draft" }, "Draft discarded."); }}>Discard draft</button> : null}
        </div>
      </Panel>
      {showPrompt ? (
        <Panel title="What the agent is actually told" subtitle="The live prompt on the left, the draft on the right (skill names, guardrails and the role are folded in). This is the real text.">
          <SideBySide before={p.prompt.live} after={p.prompt.draft || p.prompt.live} beforeLabel="Live" afterLabel={p.draft ? `Draft v${p.draft.n}` : "Live (no draft)"} />
        </Panel>
      ) : null}
    </>
  );
}

// ─── Guardrails · tiers ───────────────────────────────────────────────────────────────────────────────────────────

const lines = (s: string): string[] => s.split("\n").map((x) => x.trim()).filter(Boolean);

export function GuardrailsTab({ p, a }: P) {
  const g = p.guardrails;
  const [voice, setVoice] = useState(g.brandVoice);
  const [banned, setBanned] = useState(g.bannedTerms.join("\n"));
  const [never, setNever] = useState(g.neverDo.join("\n"));
  const [confirm, setConfirm] = useState(g.confirmBeforeDelete);
  return (
    <Panel title="Guardrails" subtitle="Limits the agent works inside. They are added to its prompt on every run. Only an admin can change them; the agent's own improvement job can never touch this tab.">
      <Field label="Brand voice" hint="How it should sound."><textarea className="input" rows={3} value={voice} onChange={(e) => setVoice(e.target.value)} /></Field>
      <Field label="Banned terms" hint="One per line. The agent must not use these words or claims."><textarea className="input" rows={4} value={banned} onChange={(e) => setBanned(e.target.value)} /></Field>
      <Field label="Never do" hint="One rule per line, for example: Never promise guaranteed results."><textarea className="input" rows={4} value={never} onChange={(e) => setNever(e.target.value)} /></Field>
      <label style={{ display: "flex", gap: "0.5rem", alignItems: "center", fontSize: "0.82rem", marginBottom: "1rem" }}>
        <input type="checkbox" checked={confirm} onChange={(e) => setConfirm(e.target.checked)} /> Confirm before deleting anything
      </label>
      <button className="btn-primary" onClick={() => void a.act({ action: "save-guardrails", brandVoice: voice, bannedTerms: lines(banned), neverDo: lines(never), confirmBeforeDelete: confirm }, "Guardrails saved.")}>Save guardrails</button>
    </Panel>
  );
}

export function TiersTab({ p, a }: P) {
  const [tiers, setTiers] = useState(p.tiers);
  const actions = p.agent.actions;
  return (
    <Panel title="Approval tiers" subtitle="What happens when the agent wants to do something. Automate runs at once. Human approval waits in the queue (Review tab) for an admin. Never autonomous means the agent can only draft; it can never do it itself. The agent cannot change these.">
      {actions.length === 0 ? <p style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>This agent has no actions to gate.</p> : null}
      {actions.map((act) => {
        const cur = tiers[act.key] ?? { tier: act.defaultTier, limit: "" };
        return (
          <div key={act.key} style={{ display: "grid", gridTemplateColumns: "minmax(160px, 1.2fr) minmax(180px, 1fr) minmax(160px, 1fr)", gap: "0.75rem", alignItems: "start", padding: "0.7rem 0", borderBottom: "1px solid var(--border)" }}>
            <div style={{ fontSize: "0.84rem", fontWeight: 600 }}>{act.label}<div style={{ fontSize: "0.68rem", fontWeight: 400, color: "var(--text-muted)" }}>{act.key}</div></div>
            <div>
              <select className="input" value={cur.tier} onChange={(e) => setTiers({ ...tiers, [act.key]: { ...cur, tier: e.target.value as Tier } })}>
                {TIERS.map((t) => <option key={t} value={t}>{TIER_LABEL[t]}</option>)}
              </select>
              <div style={{ fontSize: "0.68rem", color: "var(--text-muted)", marginTop: 4 }}>{TIER_HELP[cur.tier]}</div>
            </div>
            <input className="input" placeholder="Limit, e.g. $50/day" value={cur.limit} onChange={(e) => setTiers({ ...tiers, [act.key]: { ...cur, limit: e.target.value } })} />
          </div>
        );
      })}
      <button className="btn-primary" style={{ marginTop: "1rem" }} onClick={() => void a.act({ action: "save-tiers", tiers }, "Tiers saved.")}>Save tiers</button>
    </Panel>
  );
}
