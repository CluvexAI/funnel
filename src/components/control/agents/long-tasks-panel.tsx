"use client";

import { useEffect, useState } from "react";
import { confirmDialog } from "@/components/ui/dialogs";
import { fmtTime } from "@/components/control/ui";
import { Field, Panel, ta, type ProfileApi } from "./shared";

type P = { p: NonNullable<ProfileApi["profile"]>; a: ProfileApi };
type Task = NonNullable<ProfileApi["profile"]>["longTasks"][number];
const note = { fontSize: "0.76rem", color: "var(--text-muted)", lineHeight: 1.55, margin: "0 0 0.7rem" } as const;

const LABEL: Record<Task["status"], string> = { queued: "Waiting for a worker", running: "Working", paused: "Paused", done: "Done", failed: "Failed", cancelled: "Cancelled" };
const COLOUR: Record<Task["status"], string> = { queued: "var(--text-muted)", running: "var(--accent)", paused: "var(--warning, #b7791f)", done: "var(--success, #2f855a)", failed: "var(--danger, #c53030)", cancelled: "var(--text-muted)" };

/** Long tasks: goals an agent works on over many steps, saved after every step and continued after an unexpected stop. */
export function LongTasksTab({ p, a }: P) {
  const [title, setTitle] = useState("");
  const [goal, setGoal] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [high, setHigh] = useState(false);
  const [hours, setHours] = useState("6");
  const [key, setKey] = useState("");
  const live = p.longTasks.some((t) => t.status === "queued" || t.status === "running");
  // While something is unfinished, refresh every few seconds so progress shows without pressing anything.
  useEffect(() => {
    if (!live) return;
    const id = setInterval(() => a.reload(), 5000);
    return () => clearInterval(id);
  }, [live, a]);

  const start = async () => {
    setBusy(true);
    const r = await a.act({ action: "start-long-task", title, goal, priority: high ? "high" : "normal", timeoutHours: Number(hours) || 6, idempotencyKey: key }, "Job put in the queue. A worker picks it up; progress is saved after every step.");
    setBusy(false);
    if (r.ok) { setTitle(""); setGoal(""); setKey(""); }
  };
  const control = async (t: Task, control: "pause" | "resume" | "cancel" | "retry") => {
    if (control === "cancel" && !(await confirmDialog(`Cancel "${t.title}"? The saved progress is deleted and it cannot be resumed.`))) return;
    void a.act({ action: "control-long-task", id: t.id, control }, { pause: "Paused.", resume: "Resumed.", cancel: "Cancelled.", retry: "Trying again from the last saved step." }[control]);
  };
  const ruleAgent = p.agent.cls === "C";

  return (
    <>
      <Panel title="Start a long task" subtitle="For work that takes many steps or a long time. The agent plans the steps, does them one by one with its tools, and writes the final answer. Progress is saved after every step, so if the server stops the task carries on from the last saved step.">
        {ruleAgent ? <p style={note}>This agent runs on rules, not a model, so it cannot work on a long task.</p> : (
          <>
            <Field label="Title (optional)"><input className="input" value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} /></Field>
            <Field label="Goal" hint="Say what the finished work should be. The agent uses its own tools, skills and memory, and any change that needs approval waits in the approvals queue."><textarea className="input" style={ta(5)} value={goal} maxLength={4000} onChange={(e) => setGoal(e.target.value)} /></Field>
            <div style={{ display: "flex", gap: "1rem", flexWrap: "wrap", alignItems: "flex-end", marginBottom: "0.9rem" }}>
              <label style={{ fontSize: "0.78rem" }}><span style={{ display: "block", fontWeight: 600, marginBottom: "0.3rem" }}>Time limit (hours)</span><input className="input" style={{ width: "6rem" }} type="number" min={1} max={24} value={hours} onChange={(e) => setHours(e.target.value)} /></label>
              <label style={{ fontSize: "0.78rem", display: "flex", gap: "0.4rem", alignItems: "center" }}><input type="checkbox" checked={high} onChange={(e) => setHigh(e.target.checked)} /> High priority (goes first in the queue)</label>
              <label style={{ fontSize: "0.78rem", flex: 1, minWidth: "12rem" }}><span style={{ display: "block", fontWeight: 600, marginBottom: "0.3rem" }}>Job key (optional)</span><input className="input" value={key} maxLength={120} placeholder="same key = same job, never twice" onChange={(e) => setKey(e.target.value)} /></label>
            </div>
            <button className="btn-primary" disabled={busy || !goal.trim()} onClick={() => void start()}>Put in the queue</button>
            <p style={{ ...note, marginTop: "0.7rem" }}>Each step is a model call and counts toward this agent&apos;s monthly spend cap. When the cap is reached the task pauses instead of failing.</p>
          </>
        )}
      </Panel>

      <Panel title="Queue and workers" subtitle="Jobs wait in a queue, highest priority first. Each agent does one job at a time; background workers take jobs from the queue. If a worker stops, another takes its job over from the last saved step.">
        <label style={{ display: "flex", gap: "0.55rem", alignItems: "flex-start", fontSize: "0.82rem", marginBottom: "0.8rem" }}>
          <input type="checkbox" checked={p.taskAccess} disabled={ruleAgent} onChange={(e) => void a.act({ action: "set-task-access", on: e.target.checked }, e.target.checked ? "This agent can now put long jobs in the queue itself." : "This agent can no longer queue jobs itself.")} style={{ marginTop: "0.2rem" }} />
          <span>Let this agent put jobs in the queue itself<span style={{ display: "block", fontSize: "0.74rem", color: "var(--text-muted)" }}>It gets two tools, task_enqueue and task_status. A job it queues is limited like any other (5 unfinished at a time, its spend cap) and a job cannot queue more jobs.</span></span>
        </label>
        {p.workers.length === 0 ? <p style={note}>No background workers are running on this server (AGENT_WORKERS=0). Jobs still move on the one-minute cron tick.</p> : p.workers.map((w) => (
          <div key={w.id} style={{ fontSize: "0.76rem", padding: "0.25rem 0", color: "var(--text-muted)" }}>
            <strong style={{ color: w.alive ? "var(--success, #2f855a)" : "var(--danger, #c53030)" }}>{w.alive ? "●" : "○"}</strong> {w.id} · {w.taskId ? `working on ${w.agent}` : "idle"} · {w.turns} turn{w.turns === 1 ? "" : "s"}{w.lastError ? ` · last error: ${w.lastError}` : ""}
          </div>
        ))}
      </Panel>

      <Panel title="Tasks" subtitle="Newest first. A task that was running when the server stopped is picked up again within about two minutes.">
        {p.longTasks.length === 0 ? <p style={note}>No long tasks yet.</p> : p.longTasks.map((t) => (
          <div key={t.id} style={{ padding: "0.7rem 0", borderTop: "1px solid var(--border)", fontSize: "0.8rem" }}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: "1rem", alignItems: "flex-start" }}>
              <span style={{ minWidth: 0 }}>
                <strong>{t.title}</strong>{" "}
                <span style={{ color: COLOUR[t.status], fontWeight: 600 }}>{LABEL[t.status]}</span>
                <span style={{ display: "block", fontSize: "0.72rem", color: "var(--text-muted)" }}>
                  {t.status === "queued" && t.queuePosition ? `Number ${t.queuePosition} in the queue · ` : ""}{t.source === "agent" ? "queued by the agent · " : t.source === "conversation" ? "from a conversation · " : ""}{t.status === "running" && t.workerId ? `worker ${t.workerId} · ` : ""}{t.plan.length ? `Step ${Math.min(t.done + (t.status === "done" ? 0 : 1), t.plan.length)} of ${t.plan.length} · ${t.done} done` : "Planning"} · started {fmtTime(t.createdAt)}{t.resumes ? ` · taken over after a stop ${t.resumes}×` : ""}{t.deadlineAt && t.status !== "done" ? ` · time limit ${fmtTime(t.deadlineAt)}` : ""} · ${t.costUsd.toFixed(4)}
                </span>
              </span>
              <span style={{ display: "flex", gap: "0.4rem", flexShrink: 0 }}>
                <button className="btn-secondary" onClick={() => setOpen(open === t.id ? null : t.id)}>{open === t.id ? "Hide" : "Details"}</button>
                {t.status === "queued" || t.status === "running" ? <button className="btn-secondary" onClick={() => void control(t, "pause")}>Pause</button> : null}
                {t.status === "paused" ? <button className="btn-secondary" onClick={() => void control(t, "resume")}>Resume</button> : null}
                {t.status === "failed" ? <button className="btn-secondary" onClick={() => void control(t, "retry")}>Retry</button> : null}
                {t.status === "queued" || t.status === "running" || t.status === "paused" || t.status === "failed" ? <button className="btn-secondary" onClick={() => void control(t, "cancel")}>Cancel</button> : null}
              </span>
            </div>
            {t.plan.length ? (
              <div style={{ height: 5, borderRadius: 3, background: "var(--bg-hover, #0001)", margin: "0.5rem 0 0", overflow: "hidden" }}>
                <div style={{ width: `${Math.round((t.done / t.plan.length) * 100)}%`, height: "100%", background: COLOUR[t.status] }} />
              </div>
            ) : null}
            {t.error && t.status !== "done" ? <p style={{ ...note, color: "var(--danger, #c53030)", margin: "0.5rem 0 0" }}>{t.error}</p> : null}
            {open === t.id ? (
              <div style={{ marginTop: "0.7rem" }}>
                <p style={{ ...note, fontFamily: "var(--font-mono, monospace)", wordBreak: "break-all" }}>
                  Job {t.id}{t.completion ? <><br />Completed {fmtTime(t.completion.at)} · completion id <strong>{t.completion.id}</strong> (attempt {t.completion.attemptId})</> : null}
                </p>
                <p style={{ ...note, whiteSpace: "pre-wrap" }}><strong>Goal.</strong> {t.goal}</p>
                {t.result ? <p style={{ ...note, whiteSpace: "pre-wrap", color: "var(--text-primary)" }}><strong>Result.</strong> {t.result}</p> : null}
                {t.plan.map((s, i) => (
                  <div key={i} style={{ marginBottom: "0.5rem" }}>
                    <strong>{s.doneAt ? "✓" : "○"} {i + 1}. {s.title}</strong>
                    {s.result ? <div style={{ ...note, whiteSpace: "pre-wrap", margin: "0.2rem 0 0" }}>{s.result}</div> : null}
                  </div>
                ))}
                <h4 style={{ fontSize: "0.74rem", margin: "0.7rem 0 0.3rem" }}>Attempts</h4>
                {[...t.attemptLog].reverse().map((x) => (
                  <div key={x.id} style={{ fontSize: "0.72rem", color: "var(--text-muted)", fontFamily: "var(--font-mono, monospace)" }}>
                    {x.id} · {x.worker} · {fmtTime(x.startedAt)} · {x.outcome || "working"} · steps {x.doneAtStart}→{x.doneAtEnd ?? "…"}
                  </div>
                ))}
                <h4 style={{ fontSize: "0.74rem", margin: "0.7rem 0 0.3rem" }}>What happened</h4>
                {[...t.events].reverse().slice(0, 25).map((e, i) => <div key={i} style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>{fmtTime(e.at)} · {e.text}</div>)}
              </div>
            ) : null}
          </div>
        ))}
      </Panel>
    </>
  );
}
