"use client";

import { useState } from "react";
import { confirmDialog } from "@/components/ui/dialogs";
import { fmtTime } from "@/components/control/ui";
import { CONDITION_OPS, EVENT_FIELDS, MAX_CONDITIONS, type Condition, type ConditionOp } from "@/lib/agents/proactivity/types";
import { Field, Panel, ta, type ProfileApi } from "./shared";

type P = { p: NonNullable<ProfileApi["profile"]>; a: ProfileApi };
const note = { fontSize: "0.76rem", color: "var(--text-muted)", lineHeight: 1.55, margin: "0 0 0.7rem" } as const;
const DECISION: Record<string, string> = { "nothing-to-look-at": "Nothing to look at", "not-worth-it": "Not worth it", acted: "Acted: job queued", noted: "Told (rules agent)", skipped: "Skipped", failed: "Could not decide" };
const EVERY = [15, 30, 60, 120, 360, 720, 1440];

/** Proactivity: when this agent wakes up on its own (a schedule, a heartbeat, an event) and whether what it finds is worth its attention. */
/** A rules agent's standing orders for one event: fixed conditions on what the event carries. All of them must hold for the agent to act. */
function Conditions({ fields, value, onChange }: { fields: string[]; value: Condition[]; onChange: (c: Condition[]) => void }) {
  const set = (i: number, v: Partial<Condition>) => onChange(value.map((c, j) => (j === i ? { ...c, ...v } : c)));
  return (
    <div>
      <p style={note}>Standing conditions: it acts only when all of these hold. With none, it acts on every such event. There is no model, so nothing here is read in words.</p>
      {value.map((c, i) => (
        <div key={i} style={{ display: "flex", gap: "0.4rem", marginBottom: "0.4rem", flexWrap: "wrap" }}>
          <select className="input" value={c.field} onChange={(e) => set(i, { field: e.target.value })}>{fields.map((f) => <option key={f} value={f}>{f}</option>)}</select>
          <select className="input" value={c.op} onChange={(e) => set(i, { op: e.target.value as ConditionOp })}>{(Object.keys(CONDITION_OPS) as ConditionOp[]).map((o) => <option key={o} value={o}>{CONDITION_OPS[o]}</option>)}</select>
          <input className="input" style={{ width: "10rem" }} maxLength={80} value={c.value} placeholder="value" onChange={(e) => set(i, { value: e.target.value })} />
          <button className="btn-secondary" onClick={() => onChange(value.filter((_, j) => j !== i))}>Remove</button>
        </div>
      ))}
      {value.length < MAX_CONDITIONS ? <button className="btn-secondary" onClick={() => onChange([...value, { field: fields[0], op: "is", value: "" }])}>Add condition</button> : null}
    </div>
  );
}

export function ProactivityTab({ p, a }: P) {
  const px = p.proactivity;
  const c = px.config;
  const rules = p.agent.cls === "C";
  const [standing, setStanding] = useState(c.standing);
  const [every, setEvery] = useState(c.heartbeat.everyMin);
  const [quiet, setQuiet] = useState<{ from: number; to: number } | null>(c.heartbeat.quiet);
  const [events, setEvents] = useState(c.events.map((e) => ({ type: e.type, enabled: e.enabled, instruction: e.instruction, cooldownMin: e.cooldownMin, conditions: e.conditions ?? [] })));
  const [job, setJob] = useState({ cron: "0 9 * * *", goal: "", label: "" });
  const [signals, setSignals] = useState<{ title: string; state: string; at: number | null }[] | null>(null);
  const jobs = p.schedules.filter((s) => s.task === "run_job");
  const save = (patch: object, msg = "Saved.") => a.act({ action: "save-proactivity", ...patch }, msg);
  const setEv = (i: number, v: Partial<(typeof events)[number]>) => setEvents(events.map((e, j) => (j === i ? { ...e, ...v } : e)));

  return (
    <>
      <Panel title="Proactivity" subtitle="Lets this agent wake up on its own instead of waiting to be asked, and decide whether anything is worth its attention. There are three reasons it can wake: a time you set, a regular check-in, or something happening in the application.">
        <label style={{ display: "flex", gap: "0.55rem", alignItems: "flex-start", fontSize: "0.82rem", marginBottom: "0.9rem" }}>
          <input type="checkbox" checked={c.enabled} onChange={(e) => void save({ enabled: e.target.checked }, e.target.checked ? "Proactivity is on." : "Proactivity is off.")} style={{ marginTop: "0.2rem" }} />
          <span><strong>Let this agent wake up on its own</strong><span style={{ display: "block", fontSize: "0.74rem", color: "var(--text-muted)" }}>Off by default. While it is off, none of the three below wakes the agent (a scheduled task still runs from the Scheduling tab). {px.modelWakesToday} of {px.modelWakesPerDay} judging wake-ups used today.</span></span>
        </label>
        {rules ? <p style={note}>This agent runs on rules and has no model, so it cannot judge what is worth its attention or do a heartbeat. An event below still wakes it: it is told what happened and that is written to the wake-up log (no job is started).</p> : null}
        <Field label="Standing instructions" hint="Your standing orders: what this agent should watch for, when to act, and when to leave things alone. The heartbeat and events need these, because they are how the agent decides. Example: 'Follow up any lead task that is overdue. Do not contact anyone marked do-not-contact. Ignore bookings that are already confirmed.'">
          <textarea className="input" style={ta(6)} value={standing} maxLength={4000} disabled={rules} onChange={(e) => setStanding(e.target.value)} />
        </Field>
        <button className="btn-primary" disabled={rules || standing === c.standing} onClick={() => void save({ standing }, "Standing instructions saved.")}>Save standing instructions</button>
      </Panel>

      <Panel title="Heartbeat" subtitle="Every so often the agent wakes, checks the calendar for what is due, and decides whether anything needs doing. Reading the calendar is free: the model is only used when there is something new to judge.">
        <label style={{ display: "flex", gap: "0.55rem", alignItems: "center", fontSize: "0.82rem", marginBottom: "0.8rem" }}>
          <input type="checkbox" checked={c.heartbeat.enabled} disabled={rules} onChange={(e) => void save({ heartbeat: { enabled: e.target.checked, everyMin: every, quiet } }, e.target.checked ? "Heartbeat is on." : "Heartbeat is off.")} /> Wake on a heartbeat
        </label>
        <div style={{ display: "flex", gap: "1rem", flexWrap: "wrap", alignItems: "flex-end", marginBottom: "0.8rem" }}>
          <label style={{ fontSize: "0.78rem" }}><span style={{ display: "block", fontWeight: 600, marginBottom: "0.3rem" }}>Every</span>
            <select className="input" value={every} disabled={rules} onChange={(e) => setEvery(Number(e.target.value))}>{EVERY.map((m) => <option key={m} value={m}>{m < 60 ? `${m} minutes` : m === 60 ? "1 hour" : m < 1440 ? `${m / 60} hours` : "day"}{m === 30 ? " (default)" : ""}</option>)}</select></label>
          <label style={{ fontSize: "0.78rem", display: "flex", gap: "0.4rem", alignItems: "center" }}><input type="checkbox" checked={quiet !== null} disabled={rules} onChange={(e) => setQuiet(e.target.checked ? { from: 22, to: 7 } : null)} /> Quiet hours (India time)</label>
          {quiet ? <span style={{ fontSize: "0.78rem" }}>
            from <input className="input" style={{ width: "4rem" }} type="number" min={0} max={23} value={quiet.from} onChange={(e) => setQuiet({ ...quiet, from: Number(e.target.value) })} /> to <input className="input" style={{ width: "4rem" }} type="number" min={0} max={23} value={quiet.to} onChange={(e) => setQuiet({ ...quiet, to: Number(e.target.value) })} />
          </span> : null}
          <button className="btn-secondary" disabled={rules} onClick={() => void save({ heartbeat: { everyMin: every, quiet } }, "Heartbeat saved.")}>Save</button>
        </div>
        <p style={note}>
          {c.heartbeat.enabled ? <>Last woke: {c.heartbeat.lastAt ? fmtTime(c.heartbeat.lastAt) : "not yet"} · next: {c.heartbeat.nextAt ? fmtTime(c.heartbeat.nextAt) : "—"}. </> : null}
          It looks at follow-up tasks in the Sales Pipeline, bookings and scheduled AI meetings in the next 24 hours, plus anything overdue.
        </p>
        <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
          <button className="btn-secondary" onClick={async () => { const r = await a.act({ action: "preview-signals" }); setSignals(r.ok ? ((r as { signals?: { title: string; state: string; at: number | null }[] }).signals ?? []) : null); }}>Preview what it would see</button>
          <button className="btn-secondary" disabled={rules || !c.standing} onClick={async () => { if (await confirmDialog("Wake this agent now? If there is something to judge, it uses its model once, which costs a little.")) void a.act({ action: "wake-now" }, "It woke up. See the log below."); }}>Wake now</button>
        </div>
        {signals ? (signals.length === 0 ? <p style={{ ...note, marginTop: "0.7rem" }}>Nothing is due or overdue, so a heartbeat now would go straight back to sleep without using the model.</p> : (
          <div style={{ marginTop: "0.7rem" }}>{signals.map((s, i) => <div key={i} style={{ fontSize: "0.76rem" }}>[{s.state}] {s.title}{s.at ? ` · ${fmtTime(s.at)}` : ""}</div>)}</div>
        )) : null}
      </Panel>

      <Panel title="Scheduled tasks" subtitle="A time you set (India time, five-field cron). The agent wakes then and does the task, no judging: the time is the reason. It goes into the agent's task queue as a job, saved step by step and resumed if interrupted.">
        {jobs.length === 0 ? <p style={note}>No scheduled tasks yet.</p> : jobs.map((s) => (
          <div key={s.id} style={{ display: "flex", justifyContent: "space-between", gap: "1rem", padding: "0.45rem 0", borderTop: "1px solid var(--border)", fontSize: "0.8rem" }}>
            <span><code>{s.cron}</code> · {s.label || (s.goal ?? "").slice(0, 60)}<span style={{ display: "block", fontSize: "0.72rem", color: "var(--text-muted)" }}>{s.enabled ? "On" : "Off"} · last: {s.lastRunAt ? `${fmtTime(s.lastRunAt)} — ${s.lastResult}` : "never"}{s.nextRunAt ? ` · next: ${fmtTime(s.nextRunAt)}` : ""}</span></span>
            <span style={{ display: "flex", gap: "0.4rem", flexShrink: 0 }}>
              <button className="btn-secondary" onClick={() => void a.act({ action: "save-schedule", id: s.id, cron: s.cron, task: "run_job", label: s.label, goal: s.goal, enabled: !s.enabled })}>{s.enabled ? "Turn off" : "Turn on"}</button>
              <button className="btn-secondary" onClick={async () => { if (await confirmDialog("Delete this scheduled task?")) void a.act({ action: "delete-schedule", id: s.id }, "Deleted."); }}>Delete</button>
            </span>
          </div>
        ))}
        {rules ? null : (
          <div style={{ marginTop: "0.9rem", paddingTop: "0.9rem", borderTop: "1px solid var(--border)" }}>
            <Field label="When (cron, India time)" hint="0 9 * * * is every day at 9:00; 0 9 * * 1 is Mondays at 9:00."><input className="input" value={job.cron} onChange={(e) => setJob({ ...job, cron: e.target.value })} /></Field>
            <Field label="Name (optional)"><input className="input" value={job.label} maxLength={120} onChange={(e) => setJob({ ...job, label: e.target.value })} /></Field>
            <Field label="What to do each time"><textarea className="input" style={ta(4)} value={job.goal} maxLength={4000} onChange={(e) => setJob({ ...job, goal: e.target.value })} /></Field>
            <button className="btn-primary" disabled={!job.goal.trim()} onClick={async () => { const r = await a.act({ action: "save-schedule", cron: job.cron, task: "run_job", label: job.label, goal: job.goal, enabled: true }, "Scheduled."); if (r.ok) setJob({ ...job, goal: "", label: "" }); }}>Add scheduled task</button>
          </div>
        )}
      </Panel>

      <Panel title="Events" subtitle="When one of these happens in the application, the agent is told and decides whether to act. Say what you want done for each in your own words; the standing instructions apply too.">
        {events.map((e, i) => {
          const cat = px.catalog[e.type as keyof typeof px.catalog];
          return (
            <div key={e.type} style={{ padding: "0.6rem 0", borderTop: "1px solid var(--border)" }}>
              <label style={{ display: "flex", gap: "0.55rem", alignItems: "flex-start", fontSize: "0.82rem" }}>
                <input type="checkbox" checked={e.enabled} onChange={(ev) => setEv(i, { enabled: ev.target.checked })} style={{ marginTop: "0.2rem" }} />
                <span><strong>{cat.label}</strong><span style={{ display: "block", fontSize: "0.72rem", color: "var(--text-muted)" }}>{cat.when} It sees: {cat.fields}.</span></span>
              </label>
              {e.enabled ? (
                <div style={{ margin: "0.5rem 0 0 1.6rem" }}>
                  {rules ? <Conditions fields={EVENT_FIELDS[e.type as keyof typeof EVENT_FIELDS]} value={e.conditions} onChange={(conditions) => setEv(i, { conditions })} /> : <textarea className="input" style={ta(2)} placeholder="What should the agent do when this happens?" value={e.instruction} maxLength={1000} onChange={(ev) => setEv(i, { instruction: ev.target.value })} />}
                  <label style={{ fontSize: "0.74rem" }}>Wake at most once every <input className="input" style={{ width: "5rem" }} type="number" min={1} max={1440} value={e.cooldownMin} onChange={(ev) => setEv(i, { cooldownMin: Number(ev.target.value) })} /> minutes</label>
                </div>
              ) : null}
            </div>
          );
        })}
        <div style={{ marginTop: "0.8rem" }}><button className="btn-primary" onClick={() => void save({ events }, "Events saved.")}>Save events</button>
          {px.pendingEvents ? <span style={{ ...note, marginLeft: "0.8rem" }}>{px.pendingEvents} waiting for the next check.</span> : null}</div>
      </Panel>

      <Panel title="Wake-up log" subtitle="Every time the agent woke up: what it saw, what it decided, and why. Heartbeats that find nothing are one line that moves forward.">
        {px.wakes.length === 0 ? <p style={note}>It has not woken up on its own yet.</p> : px.wakes.map((w) => (
          <div key={w.id} style={{ padding: "0.45rem 0", borderTop: "1px solid var(--border)", fontSize: "0.78rem" }}>
            <strong>{DECISION[w.decision] ?? w.decision}</strong> · {w.trigger}{w.detail ? ` (${w.detail})` : ""} · {fmtTime(w.at)}{w.signals ? ` · ${w.signals} item${w.signals === 1 ? "" : "s"}` : ""}{w.usedModel ? ` · $${w.costUsd.toFixed(4)}` : " · no model call"}
            <div style={{ color: "var(--text-muted)", fontSize: "0.74rem" }}>{w.reason}{w.jobId ? ` Job ${w.jobId}.` : ""}</div>
          </div>
        ))}
      </Panel>
    </>
  );
}
