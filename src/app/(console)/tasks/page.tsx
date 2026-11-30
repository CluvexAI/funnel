"use client";

import Link from "next/link";
import { useMemo } from "react";
import { laneById, leadById, updateTask, useMyTasks } from "@/components/pipeline/store";
import { StageDot, timeAgo, toast } from "@/components/pipeline/ui";
import type { LeadTask } from "@/components/pipeline/types";

const DAY = 86_400_000;

function groupOf(task: LeadTask): "overdue" | "today" | "upcoming" {
  const now = Date.now();
  if (task.dueAt < now) return "overdue";
  const endOfToday = new Date();
  endOfToday.setHours(23, 59, 59, 999);
  if (task.dueAt <= endOfToday.getTime()) return "today";
  return "upcoming";
}

function isOverdue(task: LeadTask): boolean {
  return task.dueAt < Date.now();
}

export default function MyTasksPage() {
  const tasks = useMyTasks();

  const groups = useMemo(() => {
    const g: Record<"overdue" | "today" | "upcoming", LeadTask[]> = { overdue: [], today: [], upcoming: [] };
    for (const t of tasks) g[groupOf(t)].push(t);
    return g;
  }, [tasks]);

  const snooze = (id: string, ms: number) => {
    updateTask(id, { status: "snoozed", dueAt: Date.now() + ms });
    toast("Snoozed", "info");
  };

  const complete = (id: string) => {
    updateTask(id, { status: "done" });
    toast("Task done ✓", "success");
  };

  const renderTask = (t: LeadTask) => {
    const lead = leadById(t.leadId);
    const lane = lead ? laneById(lead.laneId) : undefined;
    const overdue = isOverdue(t);
    return (
      <div
        key={t.id}
        id={`task-${t.id}`}
        style={{
          display: "flex",
          alignItems: "flex-start",
          gap: "0.6rem",
          border: `1px solid ${overdue ? "color-mix(in srgb, var(--rose-500) 45%, transparent)" : "var(--border)"}`,
          background: overdue ? "color-mix(in srgb, var(--rose-500) 6%, transparent)" : "var(--bg-panel)",
          borderRadius: "var(--radius-md)",
          padding: "0.7rem 0.8rem",
          marginBottom: "0.5rem",
        }}
      >
        <input
          type="checkbox"
          aria-label={`Complete ${t.title}`}
          checked={false}
          onChange={() => complete(t.id)}
          style={{ marginTop: 3 }}
        />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: "0.84rem", fontWeight: 700, color: "var(--text-primary)" }}>{t.title}</div>
          <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", alignItems: "center", marginTop: "0.2rem" }}>
            <span style={{ fontSize: "0.68rem", color: overdue ? "var(--red-400)" : "var(--text-muted)" }}>
              {overdue ? `Overdue · due ${timeAgo(t.dueAt)}` : `Due ${timeAgo(t.dueAt)}`}
            </span>
            {lead ? (
              <Link
                href={`/pipeline/${lead.pipelineId}?lead=${lead.id}`}
                style={{ fontSize: "0.68rem", color: "var(--accent-light)", textDecoration: "none", display: "inline-flex", alignItems: "center", gap: "0.3rem" }}
              >
                <StageDot color={lane?.color ?? "var(--c-666666)"} size={6} />
                {lead.name || "Unnamed lead"} →
              </Link>
            ) : (
              <span style={{ fontSize: "0.68rem", color: "var(--text-muted)" }}>Lead removed</span>
            )}
            <span style={{ fontSize: "0.66rem", color: "var(--text-muted)" }}>
              {t.type.replace("_", " ")} · {t.assigneeName}
            </span>
          </div>
          {t.note ? <div style={{ fontSize: "0.72rem", color: "var(--text-secondary)", marginTop: "0.25rem" }}>{t.note}</div> : null}
        </div>
        <div style={{ display: "flex", gap: "0.25rem", flexShrink: 0 }}>
          <button type="button" className="btn-ghost" style={{ fontSize: "0.66rem", padding: "0.25rem 0.45rem" }} onClick={() => snooze(t.id, 15 * 60_000)}>
            15m
          </button>
          <button type="button" className="btn-ghost" style={{ fontSize: "0.66rem", padding: "0.25rem 0.45rem" }} onClick={() => snooze(t.id, 60 * 60_000)}>
            1h
          </button>
          <button
            type="button"
            className="btn-ghost"
            style={{ fontSize: "0.66rem", padding: "0.25rem 0.45rem" }}
            onClick={() => {
              const d = new Date();
              d.setDate(d.getDate() + 1);
              d.setHours(10, 0, 0, 0);
              snooze(t.id, d.getTime() - Date.now());
            }}
          >
            Tomorrow
          </button>
        </div>
      </div>
    );
  };

  return (
    <>
      <div className="page-header animate-fade-up" style={{ display: "flex", alignItems: "flex-start", gap: "0.75rem" }}>
        <Link
          href="/"
          aria-label="Back"
          style={{
            width: "34px",
            height: "34px",
            borderRadius: "50%",
            background: "var(--bg-elevated)",
            border: "1px solid var(--border)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            color: "var(--text-primary)",
            fontSize: "1rem",
            flexShrink: 0,
          }}
        >
          ←
        </Link>
        <div>
          <h1 className="page-title" style={{ margin: 0 }}>My Tasks</h1>
          <p className="page-subtitle" style={{ margin: "0.15rem 0 0" }}>
            Callbacks and follow-ups from your pipelines — agent-created tasks appear here too.
          </p>
        </div>
      </div>

      {tasks.length === 0 ? (
        <div
          style={{
            maxWidth: 420,
            margin: "8vh auto 0",
            textAlign: "center",
            border: "1px dashed var(--border)",
            borderRadius: "var(--radius-lg)",
            padding: "2rem",
          }}
        >
          <div style={{ fontSize: "1.8rem", marginBottom: "0.4rem" }}>🎯</div>
          <div style={{ fontWeight: 800, color: "var(--text-primary)", marginBottom: "0.3rem" }}>Inbox zero</div>
          <div style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>
            No open tasks. Tasks are created by dispositions, stage moves, or manually from a lead drawer.
          </div>
        </div>
      ) : (
        <div className="animate-fade-up" style={{ maxWidth: 720 }}>
          {groups.overdue.length > 0 ? (
            <section style={{ marginBottom: "1.25rem" }}>
              <div style={{ fontSize: "0.7rem", fontWeight: 800, color: "var(--red-400)", textTransform: "uppercase", letterSpacing: "0.08em", marginBottom: "0.5rem" }}>
                Overdue ({groups.overdue.length})
              </div>
              {groups.overdue.map(renderTask)}
            </section>
          ) : null}
          {groups.today.length > 0 ? (
            <section style={{ marginBottom: "1.25rem" }}>
              <div style={{ fontSize: "0.7rem", fontWeight: 800, color: "var(--accent-light)", textTransform: "uppercase", letterSpacing: "0.08em", marginBottom: "0.5rem" }}>
                Today ({groups.today.length})
              </div>
              {groups.today.map(renderTask)}
            </section>
          ) : null}
          {groups.upcoming.length > 0 ? (
            <section>
              <div style={{ fontSize: "0.7rem", fontWeight: 800, color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: "0.08em", marginBottom: "0.5rem" }}>
                Upcoming ({groups.upcoming.length})
              </div>
              {groups.upcoming.map(renderTask)}
            </section>
          ) : null}
        </div>
      )}
      <span hidden data-task-horizon={DAY} />
    </>
  );
}
