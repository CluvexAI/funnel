"use client";

// The Decision model tab: what an agent does when its main model cannot answer (quota used up, a rate limit, a refused key, a timeout, a
// server error). The call moves to the next model in this chain by itself; the model that failed rests for a few minutes, then is used
// again. OmniRoute (Admin > OmniRoute) stays the last route after the chain. Nothing here needs anyone to switch a model by hand.

import { useState } from "react";
import { MAX_DECISION_STEPS, type AgentDecision, type DecisionStep } from "@/lib/agents/types";
import { Field, Panel, type ProfileApi } from "./shared";

type P = { p: NonNullable<ProfileApi["profile"]>; a: ProfileApi };
const PROVIDER_LABEL: Record<DecisionStep["provider"], string> = { claude: "Anthropic (Claude)", openai: "OpenAI", lmstudio: "LM Studio" };
const WHY: Record<string, string> = { "429": "out of quota or rate limited", "401": "key refused", "403": "key refused", "408": "timed out", timeout: "timed out", network: "could not be reached" };
const why = (r: string): string => WHY[r] ?? (/^5\d\d$/.test(r) ? "server error" : `error ${r}`);
const left = (until: number): string => { const m = Math.max(1, Math.ceil((until - Date.now()) / 60_000)); return `${m} min`; };

export function DecisionTab({ p, a }: P) {
  const d = p.decision;
  const [cfg, setCfg] = useState<AgentDecision>(d.config);
  const [dirty, setDirty] = useState(false);
  const edit = (patch: Partial<AgentDecision>) => { setCfg((c) => ({ ...c, ...patch })); setDirty(true); };
  const setStep = (i: number, patch: Partial<DecisionStep>) => edit({ steps: cfg.steps.map((s, j) => (j === i ? { ...s, ...patch } : s)) });
  const move = (i: number, by: -1 | 1) => {
    const j = i + by;
    if (j < 0 || j >= cfg.steps.length) return;
    const steps = [...cfg.steps];
    [steps[i], steps[j]] = [steps[j], steps[i]];
    edit({ steps });
  };
  const save = async () => {
    const r = await a.act({ action: "set-decision", enabled: cfg.enabled, mode: cfg.mode, steps: cfg.steps, cooldownMin: cfg.cooldownMin }, "Decision model saved.");
    if (r.ok) setDirty(false);
  };
  const mainModel = p.live?.model && p.live.model !== "—" ? p.live.model : "its default model";

  return (
    <>
      <Panel
        title="Decision model"
        subtitle="If this agent's model cannot answer (quota used up, rate limit, key refused, timeout, server error) the call moves to the next model below by itself. A model that failed rests for a few minutes, then comes back on its own."
        action={<button className="btn-primary" disabled={!dirty} onClick={() => void save()}>Save</button>}
      >
        <label style={{ display: "flex", gap: "0.5rem", alignItems: "center", marginBottom: "0.9rem", fontSize: "0.85rem" }}>
          <input type="checkbox" checked={cfg.enabled} onChange={(e) => edit({ enabled: e.target.checked })} />
          <span><b>Switch models automatically</b> when {d.main.label} ({mainModel}) cannot answer</span>
        </label>

        {cfg.enabled ? (
          <>
            <Field label="Which models, in which order" hint="Automatic uses every other provider that has a key. Custom lets you choose the order and the model names (up to 4).">
              <select className="input" style={{ maxWidth: 320 }} value={cfg.mode} onChange={(e) => edit({ mode: e.target.value as AgentDecision["mode"], steps: e.target.value === "custom" && cfg.steps.length === 0 ? [{ provider: d.providers.find((x) => x.id !== d.main.provider)?.id ?? "claude", model: "" }] : cfg.steps })}>
                <option value="auto">Automatic</option>
                <option value="custom">Custom order</option>
              </select>
            </Field>

            {cfg.mode === "custom" ? (
              <div style={{ marginBottom: "0.9rem" }}>
                {cfg.steps.map((s, i) => (
                  <div key={i} style={{ display: "flex", gap: "0.5rem", alignItems: "center", marginBottom: "0.5rem", flexWrap: "wrap" }}>
                    <span style={{ width: 22, fontSize: "0.75rem", color: "var(--text-muted)" }}>{i + 1}.</span>
                    <select className="input" aria-label={`Provider for step ${i + 1}`} style={{ maxWidth: 200 }} value={s.provider} onChange={(e) => setStep(i, { provider: e.target.value as DecisionStep["provider"] })}>
                      {(Object.keys(PROVIDER_LABEL) as DecisionStep["provider"][]).map((id) => <option key={id} value={id}>{PROVIDER_LABEL[id]}</option>)}
                    </select>
                    <input className="input" aria-label={`Model for step ${i + 1}`} style={{ maxWidth: 240 }} value={s.model} placeholder={`Default: ${d.providers.find((x) => x.id === s.provider)?.defaultModel ?? ""}`} onChange={(e) => setStep(i, { model: e.target.value })} />
                    <button className="btn-secondary" aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)}>↑</button>
                    <button className="btn-secondary" aria-label="Move down" disabled={i === cfg.steps.length - 1} onClick={() => move(i, 1)}>↓</button>
                    <button className="btn-secondary" aria-label={`Remove step ${i + 1}`} onClick={() => edit({ steps: cfg.steps.filter((_, j) => j !== i) })}>Remove</button>
                  </div>
                ))}
                <button className="btn-secondary" disabled={cfg.steps.length >= MAX_DECISION_STEPS} onClick={() => edit({ steps: [...cfg.steps, { provider: "claude", model: "" }] })}>Add a model</button>
              </div>
            ) : null}

            <Field label="How long a failed model rests (minutes)" hint="After it runs out of quota or is rate limited, the agent skips it for this long. A refused key rests at least 30 minutes; a timeout or server error at most 2.">
              <input className="input" type="number" min={1} max={240} style={{ maxWidth: 120 }} value={cfg.cooldownMin} onChange={(e) => edit({ cooldownMin: Number(e.target.value) })} />
            </Field>
          </>
        ) : <p style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>Off: if the model cannot answer, only OmniRoute (Admin &gt; OmniRoute) is tried, as before.</p>}
      </Panel>

      <Panel title="Right now" subtitle="What this agent would do on its next call.">
        <p style={{ fontSize: "0.82rem", marginBottom: "0.6rem" }}>
          <b>1. {d.main.label}</b> ({mainModel})
          {d.effective.map((s, i) => <span key={`${s.provider}-${s.model}`}><br /><b>{i + 2}. {s.label}</b> ({s.model})</span>)}
          <br /><span style={{ color: "var(--text-muted)" }}>{d.effective.length ? "then OmniRoute, if it is set up." : "No other model is ready (switched off, no key for another provider, or resting). Only OmniRoute is tried."}</span>
        </p>
        <table className="data-table" style={{ width: "100%", fontSize: "0.78rem" }}>
          <thead><tr><th style={{ textAlign: "left" }}>Provider</th><th style={{ textAlign: "left" }}>Key</th><th style={{ textAlign: "left" }}>Default model</th></tr></thead>
          <tbody>
            {d.providers.map((x) => (
              <tr key={x.id}><td>{x.label}</td><td>{x.ready ? "Ready" : "No key"}</td><td>{x.defaultModel}</td></tr>
            ))}
          </tbody>
        </table>
      </Panel>

      <Panel
        title="Resting models"
        subtitle="Models that failed a moment ago. They come back by themselves; clear them if you have just fixed the key or added credit."
        action={d.cooling.length ? <button className="btn-secondary" onClick={() => void a.act({ action: "clear-cooldowns" }, "Cleared.")}>Clear all</button> : undefined}
      >
        {d.cooling.length === 0 ? <p style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>None. Every model is available.</p> : (
          <ul style={{ margin: 0, paddingLeft: "1.1rem", fontSize: "0.8rem" }}>
            {d.cooling.map((c) => <li key={`${c.provider}:${c.model}`}>{c.label}{c.model === "*" ? " (all models)" : ` (${c.model})`}: {why(c.why)}, back in about {left(c.untilMs)}</li>)}
          </ul>
        )}
        <p style={{ fontSize: "0.7rem", color: "var(--text-muted)", marginTop: "0.6rem" }}>Resting is remembered by the running server and shared by every agent that uses the same provider and model. Each answer that came from another model is marked in the agent's run log.</p>
      </Panel>
    </>
  );
}
