"use client";

import { useState } from "react";
import { toast } from "@/components/pipeline/ui";
import { confirmDialog } from "@/components/ui/dialogs";
import { Field, Panel, ta, type ProfileApi } from "./shared";

type P = { p: NonNullable<ProfileApi["profile"]>; a: ProfileApi };
interface Draft { name: string; description: string; instructions: string; files: { path: string; content: string }[]; isNew: boolean }
const blank = (): Draft => ({ name: "", description: "", instructions: "", files: [], isNew: true });
const PACKS = [
  { id: "last30days", label: "Last 30 days research", text: "How to research what people said about a topic in the last 30 days and report only dated, linked evidence. Adapted from last30days by Matt Van Horn. Meant for the Social Media agent." },
  { id: "paid-ads", label: "Paid Ads audit and review", text: "Source-grounded paid advertising audits across the main ad platforms (Claude Ads by Daniel Agrici). Meant for the AI Ads agents." },
] as const;
const note = { fontSize: "0.76rem", color: "var(--text-muted)", lineHeight: 1.55, margin: "0 0 0.7rem" } as const;

/** Skills: which library skills this agent may use, and the library every agent shares. */
export function SkillLibraryTab({ p, a }: P) {
  const [picked, setPicked] = useState<string[]>(p.agentSkills);
  const [draft, setDraft] = useState<Draft | null>(null);
  const toggle = (n: string) => setPicked((x) => (x.includes(n) ? x.filter((y) => y !== n) : [...x, n]));
  const edit = (s: (typeof p.skillLibrary)[number]) => setDraft({ name: s.name, description: s.description, instructions: s.instructions, files: s.files.map((f) => ({ ...f })), isNew: false });

  return (
    <>
      <Panel title="Skills for this agent" subtitle="A skill is a reusable set of instructions, with templates and reference notes, that teaches an agent how to do one kind of task. Tick the ones that fit this agent.">
        <p style={note}>Only each skill's name and one-line description go into the agent's prompt. When a task fits, the agent loads the full instructions and files itself (skill_read), so a long library costs a few lines. Scripts inside a skill are text the agent can read; nothing in a skill is ever run.</p>
        {p.skillLibrary.length === 0 ? <p style={note}>The library is empty. Add a skill below.</p> : (
          <div style={{ display: "grid", gap: "0.4rem", marginBottom: "0.9rem" }}>
            {p.skillLibrary.map((s) => (
              <label key={s.name} style={{ display: "flex", gap: "0.55rem", alignItems: "flex-start", fontSize: "0.82rem" }}>
                <input type="checkbox" checked={picked.includes(s.name)} onChange={() => toggle(s.name)} style={{ marginTop: "0.2rem" }} />
                <span><strong>{s.name}</strong><span style={{ display: "block", fontSize: "0.74rem", color: "var(--text-muted)" }}>{s.description}</span></span>
              </label>
            ))}
          </div>
        )}
        <button className="btn-primary" disabled={p.agent.cls === "C"} onClick={() => void a.act({ action: "set-agent-skills", skills: picked }, "Skills saved.")}>Save skills for this agent</button>
        {p.agent.cls === "C" ? <p style={{ ...note, marginTop: "0.6rem" }}>This agent runs on rules, not a model, so it cannot load skills.</p> : null}
      </Panel>

      <Panel title="Ready-made skill packs" subtitle="Skills written by others (MIT licence, credited inside each skill), added to the shared library with one press. They are text the agent reads: nothing in them is ever run, and nothing is installed on a computer.">
        {PACKS.map((k) => (
          <div key={k.id} style={{ display: "flex", justifyContent: "space-between", gap: "1rem", padding: "0.5rem 0", borderTop: "1px solid var(--border)", fontSize: "0.8rem" }}>
            <span><strong>{k.label}</strong><span style={{ display: "block", fontSize: "0.74rem", color: "var(--text-muted)" }}>{k.text}</span></span>
            <button className="btn-secondary" style={{ flexShrink: 0 }} disabled={p.agent.cls === "C"} onClick={async () => { if (await confirmDialog(`Add the ${k.label} skills to the library and turn them on for this agent? Skills it already has are kept.`)) void a.act({ action: "import-skill-pack", pack: k.id, enable: true }, "Skill pack added to the library and turned on for this agent."); }}>Add and use for this agent</button>
          </div>
        ))}
      </Panel>

      <Panel title="Skill library" subtitle="Shared by every agent. A skill you change here changes for all agents that have it enabled." action={<button className="btn-secondary" onClick={() => setDraft(blank())}>New skill</button>}>
        {p.skillLibrary.map((s) => (
          <div key={s.name} style={{ display: "flex", justifyContent: "space-between", gap: "1rem", padding: "0.5rem 0", borderTop: "1px solid var(--border)", fontSize: "0.8rem" }}>
            <span><strong>{s.name}</strong> <span style={{ color: "var(--text-muted)" }}>· {s.files.length} file{s.files.length === 1 ? "" : "s"} · {s.author || "—"}</span><span style={{ display: "block", fontSize: "0.74rem", color: "var(--text-muted)" }}>{s.description}</span></span>
            <span style={{ display: "flex", gap: "0.4rem", flexShrink: 0 }}>
              <button className="btn-secondary" onClick={() => edit(s)}>Edit</button>
              <button className="btn-secondary" onClick={async () => { if (await confirmDialog(`Delete the skill ${s.name}? It is removed from the library and from every agent that has it.`)) void a.act({ action: "delete-skill", name: s.name }, "Skill deleted."); }}>Delete</button>
            </span>
          </div>
        ))}
        {draft ? (
          <div style={{ marginTop: "1rem", paddingTop: "1rem", borderTop: "1px solid var(--border)" }}>
            <Field label="Name" hint="Lowercase letters, numbers and hyphens, for example write-clear-offers."><input className="input" value={draft.name} disabled={!draft.isNew} onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></Field>
            <Field label="When to use it" hint="One or two sentences. The agent decides whether to load the skill from this line alone, so say when it applies."><textarea className="input" style={ta(3)} value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} /></Field>
            <Field label="Instructions" hint="The steps to follow, in plain words. Refer to a supporting file by its path."><textarea className="input" style={ta(10)} value={draft.instructions} onChange={(e) => setDraft({ ...draft, instructions: e.target.value })} /></Field>
            <h4 style={{ fontSize: "0.78rem", margin: "0 0 0.4rem" }}>Supporting files (templates, reference notes, example scripts as text)</h4>
            {draft.files.map((f, i) => (
              <div key={i} style={{ marginBottom: "0.7rem" }}>
                <div style={{ display: "flex", gap: "0.5rem", marginBottom: "0.3rem" }}>
                  <input className="input" placeholder="reference/checklist.md" value={f.path} onChange={(e) => setDraft({ ...draft, files: draft.files.map((x, j) => (j === i ? { ...x, path: e.target.value } : x)) })} />
                  <button className="btn-secondary" onClick={() => setDraft({ ...draft, files: draft.files.filter((_, j) => j !== i) })}>Remove</button>
                </div>
                <textarea className="input" style={ta(6)} value={f.content} onChange={(e) => setDraft({ ...draft, files: draft.files.map((x, j) => (j === i ? { ...x, content: e.target.value } : x)) })} />
              </div>
            ))}
            <div style={{ display: "flex", gap: "0.5rem" }}>
              <button className="btn-secondary" onClick={() => setDraft({ ...draft, files: [...draft.files, { path: "", content: "" }] })}>Add a file</button>
              <button className="btn-primary" onClick={async () => { const r = await a.act({ action: "save-skill", name: draft.name, description: draft.description, instructions: draft.instructions, files: draft.files }, "Skill saved."); if (r.ok) setDraft(null); else toast(String(r.error ?? "Could not save."), "error"); }}>Save skill</button>
              <button className="btn-secondary" onClick={() => setDraft(null)}>Cancel</button>
            </div>
          </div>
        ) : null}
      </Panel>
    </>
  );
}
