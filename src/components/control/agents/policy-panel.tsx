"use client";

import { useState } from "react";
import { fmtTime } from "@/components/control/ui";
import { MAX_RULES_PER_SECTION, MAX_RULE_LENGTH, type AgentPolicy } from "@/lib/agents/policy";
import { Panel, type ProfileApi } from "./shared";
import { confirmDialog } from "@/components/ui/dialogs";

type P = { p: NonNullable<ProfileApi["profile"]>; a: ProfileApi };

interface EditorProps {
  policy: AgentPolicy;
  title: string;
  subtitle: string;
  enableLabel: string;
  offNote: string;
  saveLabel: string;
  resetConfirm: string;
  /** Start folded (the Global rules sit on the busy agent list). */
  collapsible?: boolean;
  /** Both return true when the change was made. */
  onSave: (policy: { enabled: boolean; sections: { key: string; rules: string[] }[] }) => Promise<boolean>;
  onReset: () => Promise<boolean>;
}

/** The editor for one rulebook: six sections (security, confidentiality, permissions, task integrity, communication, approval policies), one rule per line. */
export function RulesEditor(props: EditorProps) {
  const { policy } = props;
  const [draft, setDraft] = useState<{ enabled: boolean; text: Record<string, string> } | null>(null);
  const [open, setOpen] = useState<string | null>(props.collapsible ? null : "security");
  const [shown, setShown] = useState(!props.collapsible);
  const [busy, setBusy] = useState(false);
  const cur = draft ?? { enabled: policy.enabled, text: Object.fromEntries(policy.sections.map((s) => [s.key, s.rules.join("\n")])) };
  const set = (key: string, v: string) => setDraft({ ...cur, text: { ...cur.text, [key]: v } });

  const run = async (go: () => Promise<boolean>) => {
    setBusy(true);
    const ok = await go();
    setBusy(false);
    if (ok) setDraft(null);
  };

  return (
    <Panel
      title={props.title}
      subtitle={`${props.subtitle} Version ${policy.version}${policy.updatedAt ? `, saved ${fmtTime(policy.updatedAt)} by ${policy.updatedBy}` : " (default)"}.`}
      action={props.collapsible ? <button className="btn-secondary" aria-expanded={shown} onClick={() => setShown((x) => !x)}>{shown ? "Hide" : "Show / edit"}</button> : undefined}
    >
      {shown ? (
        <>
          <label style={{ display: "flex", gap: "0.5rem", alignItems: "center", fontSize: "0.8rem", marginBottom: "0.8rem" }}>
            <input type="checkbox" checked={cur.enabled} onChange={(e) => setDraft({ ...cur, enabled: e.target.checked })} />
            {props.enableLabel}{!cur.enabled ? <b style={{ color: "var(--red-400)" }}> — {props.offNote}</b> : null}
          </label>
          <div style={{ display: "grid", gap: "0.5rem" }}>
            {policy.sections.map((s) => {
              const lines = cur.text[s.key].split("\n").filter((l) => l.trim());
              const long = lines.some((l) => l.trim().length > MAX_RULE_LENGTH);
              return (
                <div key={s.key} style={{ border: "1px solid var(--border)", borderRadius: 8, background: "var(--bg-panel)" }}>
                  <button type="button" onClick={() => setOpen(open === s.key ? null : s.key)} aria-expanded={open === s.key}
                    style={{ width: "100%", textAlign: "left", background: "none", border: 0, padding: "0.65rem 0.8rem", cursor: "pointer", color: "var(--text-primary)", display: "flex", justifyContent: "space-between", gap: "0.75rem" }}>
                    <span><b style={{ fontSize: "0.85rem" }}>{s.title}</b><span style={{ display: "block", fontSize: "0.72rem", color: "var(--text-muted)", marginTop: 2 }}>{s.summary}</span></span>
                    <span style={{ fontSize: "0.72rem", color: "var(--text-muted)", whiteSpace: "nowrap" }}>{lines.length} rule{lines.length === 1 ? "" : "s"} {open === s.key ? "▲" : "▼"}</span>
                  </button>
                  {open === s.key ? (
                    <div style={{ padding: "0 0.8rem 0.8rem" }}>
                      <textarea className="input" rows={Math.min(14, Math.max(5, lines.length + 2))} value={cur.text[s.key]} onChange={(e) => set(s.key, e.target.value)} aria-label={`${s.title} rules, one per line`} style={{ width: "100%", fontSize: "0.8rem", lineHeight: 1.5 }} />
                      <div style={{ fontSize: "0.7rem", marginTop: "0.3rem", color: long || lines.length > MAX_RULES_PER_SECTION ? "var(--red-400)" : "var(--text-muted)" }}>
                        One rule per line, up to {MAX_RULES_PER_SECTION} rules of {MAX_RULE_LENGTH} characters{long ? " — a rule is too long and will be cut" : ""}.
                      </div>
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
          <div style={{ display: "flex", gap: "0.5rem", marginTop: "0.9rem", flexWrap: "wrap" }}>
            <button className="btn-primary" disabled={!draft || busy} onClick={() => void run(() => props.onSave({ enabled: cur.enabled, sections: policy.sections.map((s) => ({ key: s.key, rules: cur.text[s.key].split("\n") })) }))}>{busy ? "Saving…" : props.saveLabel}</button>
            <button className="btn-secondary" disabled={!draft || busy} onClick={() => setDraft(null)}>Discard changes</button>
            <button className="btn-secondary" disabled={busy} onClick={async () => { if ((await confirmDialog(props.resetConfirm))) void run(props.onReset); }}>Restore default rules</button>
          </div>
        </>
      ) : null}
    </Panel>
  );
}

/** One agent's own rules (Rules tab). Saved rules are added to this agent's prompt on its next run; nobody but an admin can change them. */
export function RulesTab({ p, a }: P) {
  const act = async (body: object, ok: string) => !!(await a.act(body, ok)).ok;
  return (
    <RulesEditor
      policy={p.policy}
      title={`Rules for ${p.agent.name}`}
      subtitle="This agent's own security, confidentiality, permissions, task integrity, communication and approval policies, on top of the Company's global rules. Added to its prompt on every run, right after its role and instructions; no reseller, client, lead or document can switch them off."
      enableLabel="Apply these rules to this agent"
      offNote="switched off: this agent runs without its own rules"
      saveLabel="Save rules"
      resetConfirm="Replace this agent's rules with the default written from its role and actions?"
      onSave={(policy) => act({ action: "save-rules", policy }, "Rules saved. This agent follows them from its next run.")}
      onReset={() => act({ action: "reset-rules" }, "Default rules restored.")}
    />
  );
}
