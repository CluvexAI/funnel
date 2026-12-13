"use client";

import { useState } from "react";
import { fmtTime } from "@/components/control/ui";
import { MAX_DUTIES, MAX_SOPS, MAX_STEPS, MAX_TEXT } from "@/lib/agents/duties";
import { Panel, type ProfileApi } from "./shared";
import { confirmDialog } from "@/components/ui/dialogs";

type P = { p: NonNullable<ProfileApi["profile"]>; a: ProfileApi };

interface DutyDraft { title: string; detail: string }
interface SopDraft { id: string; name: string; trigger: string; steps: string; doneWhen: string; escalate: string }
interface Draft { enabled: boolean; responsibilities: DutyDraft[]; sops: SopDraft[] }

const small = { fontSize: "0.8rem", lineHeight: 1.5, width: "100%" } as const;
const label = { display: "block", fontSize: "0.72rem", fontWeight: 600, color: "var(--text-secondary)", margin: "0.5rem 0 0.2rem" } as const;

/** One agent's own specific responsibilities and standard operating procedures (SOPs). Saved text is added to this agent's prompt on its next run. */
export function DutiesTab({ p, a }: P) {
  const saved = p.duties;
  const fromSaved = (): Draft => ({
    enabled: saved.enabled,
    responsibilities: saved.responsibilities.map((x) => ({ ...x })),
    sops: saved.sops.map((x) => ({ id: x.id, name: x.name, trigger: x.trigger, steps: x.steps.join("\n"), doneWhen: x.doneWhen, escalate: x.escalate })),
  });
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const cur = draft ?? fromSaved();
  const change = (next: Draft) => setDraft(next);
  const setDuty = (i: number, patch: Partial<DutyDraft>) => change({ ...cur, responsibilities: cur.responsibilities.map((x, j) => (j === i ? { ...x, ...patch } : x)) });
  const setSop = (i: number, patch: Partial<SopDraft>) => change({ ...cur, sops: cur.sops.map((x, j) => (j === i ? { ...x, ...patch } : x)) });

  const send = async (body: object, ok: string) => {
    setBusy(true);
    const r = await a.act(body, ok);
    setBusy(false);
    if (r.ok) setDraft(null);
  };
  const save = () => void send({
    action: "save-duties",
    duties: { enabled: cur.enabled, responsibilities: cur.responsibilities, sops: cur.sops.map((s) => ({ ...s, steps: s.steps.split("\n") })) },
  }, "Saved. This agent follows them from its next run.");

  return (
    <>
      <Panel
        title={`Specific responsibilities of ${p.agent.name}`}
        subtitle={`What this agent is accountable for, in plain words. Added to its prompt on every run, after its rules. Version ${saved.version}${saved.updatedAt ? `, saved ${fmtTime(saved.updatedAt)} by ${saved.updatedBy}` : " (default written for this agent)"}.`}
      >
        <label style={{ display: "flex", gap: "0.5rem", alignItems: "center", fontSize: "0.8rem", marginBottom: "0.8rem" }}>
          <input type="checkbox" checked={cur.enabled} onChange={(e) => change({ ...cur, enabled: e.target.checked })} />
          Apply the responsibilities and SOPs to this agent{!cur.enabled ? <b style={{ color: "var(--red-400)" }}> — switched off: this agent runs without them</b> : null}
        </label>
        <div style={{ display: "grid", gap: "0.5rem" }}>
          {cur.responsibilities.map((d, i) => (
            <div key={i} style={{ border: "1px solid var(--border)", borderRadius: 8, background: "var(--bg-panel)", padding: "0.6rem 0.8rem" }}>
              <div style={{ display: "flex", gap: "0.5rem" }}>
                <input className="input" aria-label={`Responsibility ${i + 1} title`} value={d.title} maxLength={120} placeholder="Responsibility" onChange={(e) => setDuty(i, { title: e.target.value })} style={{ ...small, fontWeight: 600 }} />
                <button className="btn-secondary" aria-label={`Remove responsibility ${i + 1}`} onClick={() => change({ ...cur, responsibilities: cur.responsibilities.filter((_, j) => j !== i) })}>Remove</button>
              </div>
              <textarea className="input" aria-label={`Responsibility ${i + 1} detail`} rows={2} value={d.detail} maxLength={MAX_TEXT} placeholder="What exactly it covers" onChange={(e) => setDuty(i, { detail: e.target.value })} style={{ ...small, marginTop: "0.4rem" }} />
            </div>
          ))}
          {cur.responsibilities.length === 0 ? <div style={{ fontSize: "0.78rem", color: "var(--text-muted)" }}>No responsibilities yet.</div> : null}
        </div>
        <button className="btn-secondary" style={{ marginTop: "0.6rem" }} disabled={cur.responsibilities.length >= MAX_DUTIES} onClick={() => change({ ...cur, responsibilities: [...cur.responsibilities, { title: "", detail: "" }] })}>Add responsibility</button>
      </Panel>

      <Panel title="Standard operating procedures (SOPs)" subtitle="The step-by-step way this agent does each kind of job: when it applies, the steps in order, how it knows it is done, and who it hands over to when it cannot finish.">
        <div style={{ display: "grid", gap: "0.6rem" }}>
          {cur.sops.map((s, i) => {
            const steps = s.steps.split("\n").filter((l) => l.trim()).length;
            return (
              <div key={i} style={{ border: "1px solid var(--border)", borderRadius: 8, background: "var(--bg-panel)", padding: "0.7rem 0.8rem" }}>
                <div style={{ display: "flex", gap: "0.5rem" }}>
                  <input className="input" aria-label={`SOP ${i + 1} name`} value={s.name} maxLength={120} placeholder="SOP name" onChange={(e) => setSop(i, { name: e.target.value })} style={{ ...small, fontWeight: 600 }} />
                  <button className="btn-secondary" aria-label={`Remove SOP ${i + 1}`} onClick={async () => { if ((await confirmDialog(`Remove the SOP "${s.name || "untitled"}"?`))) change({ ...cur, sops: cur.sops.filter((_, j) => j !== i) }); }}>Remove</button>
                </div>
                <span style={label}>When it applies</span>
                <textarea className="input" aria-label={`SOP ${i + 1} trigger`} rows={2} value={s.trigger} maxLength={MAX_TEXT} onChange={(e) => setSop(i, { trigger: e.target.value })} style={small} />
                <span style={label}>Steps, one per line ({steps}/{MAX_STEPS})</span>
                <textarea className="input" aria-label={`SOP ${i + 1} steps`} rows={Math.min(12, Math.max(4, steps + 1))} value={s.steps} onChange={(e) => setSop(i, { steps: e.target.value })} style={small} />
                <span style={label}>Done when</span>
                <textarea className="input" aria-label={`SOP ${i + 1} done when`} rows={2} value={s.doneWhen} maxLength={MAX_TEXT} onChange={(e) => setSop(i, { doneWhen: e.target.value })} style={small} />
                <span style={label}>If it cannot finish</span>
                <textarea className="input" aria-label={`SOP ${i + 1} escalation`} rows={2} value={s.escalate} maxLength={MAX_TEXT} onChange={(e) => setSop(i, { escalate: e.target.value })} style={small} />
              </div>
            );
          })}
          {cur.sops.length === 0 ? <div style={{ fontSize: "0.78rem", color: "var(--text-muted)" }}>No SOPs yet.</div> : null}
        </div>
        <button className="btn-secondary" style={{ marginTop: "0.6rem" }} disabled={cur.sops.length >= MAX_SOPS} onClick={() => change({ ...cur, sops: [...cur.sops, { id: "", name: "", trigger: "", steps: "", doneWhen: "", escalate: "" }] })}>Add SOP</button>
        <div style={{ display: "flex", gap: "0.5rem", marginTop: "0.9rem", flexWrap: "wrap" }}>
          <button className="btn-primary" disabled={!draft || busy} onClick={save}>{busy ? "Saving…" : "Save responsibilities & SOPs"}</button>
          <button className="btn-secondary" disabled={!draft || busy} onClick={() => setDraft(null)}>Discard changes</button>
          <button className="btn-secondary" disabled={busy} onClick={async () => { if ((await confirmDialog("Replace this agent's responsibilities and SOPs with the default written for it?"))) void send({ action: "reset-duties" }, "Default responsibilities and SOPs restored."); }}>Restore defaults</button>
        </div>
      </Panel>
    </>
  );
}
