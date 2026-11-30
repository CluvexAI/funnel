// Content Studio — Publishing Queue (plan §3, §10). Scheduled / published / failed jobs
// with attempts, next retry time, classified errors and one-click retry or cancel.

"use client";

import { useState } from "react";
import { toast } from "@/components/pipeline/ui";
import type { StudioSnapshot } from "./types";
import { queueAction } from "./api";

function fmt(at: number, tz: string): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: tz, month: "short", day: "2-digit", hour: "2-digit", minute: "2-digit" }).format(new Date(at));
}

const STATE_BADGE: Record<string, string> = {
  scheduled: "badge-accent",
  running: "badge-accent",
  published: "badge-success",
  failed: "badge-danger",
  cancelled: "badge-neutral",
};

const ERROR_LABEL: Record<string, string> = {
  retryable: "retryable — auto-retrying with backoff",
  needs_attention: "needs attention — reconnect or fix media",
  fatal: "fatal — policy or hard failure",
};

export function QueueView({
  portalId,
  snapshot,
  refresh,
}: {
  portalId: string;
  snapshot: StudioSnapshot;
  refresh: () => Promise<void>;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const tz = snapshot.settings.timezone;

  async function act(jobId: string, action: "retry" | "cancel") {
    setBusy(jobId);
    try {
      await queueAction(portalId, jobId, action);
      toast(action === "retry" ? "Retry queued — the scheduler will pick it up." : "Job cancelled.", "success");
      await refresh();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Queue action failed.", "error");
    } finally {
      setBusy(null);
    }
  }

  const failed = snapshot.jobs.filter((j) => j.state === "failed");
  const pending = snapshot.jobs.filter((j) => j.state === "scheduled" || j.state === "running");
  const published = snapshot.jobs.filter((j) => j.state === "published");

  return (
    <div style={{ display: "grid", gap: "1rem" }}>
      {/* Alerts strip (plan §10 failure alerts) */}
      {snapshot.alerts.filter((a) => a.readAt == null).length > 0 && (
        <div className="card" style={{ padding: "0.75rem 0.9rem", display: "grid", gap: "0.35rem" }}>
          <strong style={{ fontSize: "0.82rem" }}>Alerts</strong>
          {snapshot.alerts
            .filter((a) => a.readAt == null)
            .slice(0, 5)
            .map((a) => (
              <div key={a.id} style={{ fontSize: "0.75rem", color: "var(--text-secondary)" }}>
                <span className={`badge ${a.kind.startsWith("publish_failed") ? "badge-danger" : "badge-warning"}`}>{a.kind}</span> {a.message}
              </div>
            ))}
        </div>
      )}

      <JobTable title={`Failed (${failed.length})`} jobs={failed} tz={tz} busy={busy} act={act} showRetry />
      <JobTable title={`Scheduled & running (${pending.length})`} jobs={pending} tz={tz} busy={busy} act={act} showCancel />
      <JobTable title={`Published (${published.length})`} jobs={published} tz={tz} busy={busy} act={act} />
    </div>
  );
}

function JobTable({
  title,
  jobs,
  tz,
  busy,
  act,
  showRetry,
  showCancel,
}: {
  title: string;
  jobs: StudioSnapshot["jobs"];
  tz: string;
  busy: string | null;
  act: (jobId: string, action: "retry" | "cancel") => void;
  showRetry?: boolean;
  showCancel?: boolean;
}) {
  return (
    <div>
      <h3 style={{ fontSize: "0.95rem", fontWeight: 700, marginBottom: "0.6rem" }}>{title}</h3>
      {jobs.length === 0 ? (
        <div className="card" style={{ padding: "1.2rem", textAlign: "center", color: "var(--text-muted)", fontSize: "0.82rem" }}>
          No jobs.
        </div>
      ) : (
        <div className="card" style={{ padding: "0.5rem", display: "grid", gap: "0.45rem" }}>
          {jobs.map((job) => (
            <div
              key={job.id}
              style={{
                display: "grid",
                gridTemplateColumns: "130px 90px 1fr 130px auto",
                gap: "0.7rem",
                alignItems: "center",
                border: "1px solid var(--border)",
                borderRadius: 8,
                padding: "0.55rem 0.8rem",
                fontSize: "0.78rem",
              }}
            >
              <span className={`badge ${STATE_BADGE[job.state] ?? "badge-neutral"}`}>{job.state}</span>
              <span className="badge badge-neutral">{job.platform}</span>
              <div>
                <div style={{ fontWeight: 600 }}>{job.title}</div>
                {job.error && (
                  <div style={{ color: job.state === "failed" ? "var(--red-400)" : "var(--text-muted)", fontSize: "0.72rem" }}>
                    {job.error}
                    {job.errorClass ? ` — ${ERROR_LABEL[job.errorClass] ?? job.errorClass}` : ""}
                  </div>
                )}
              </div>
              <div style={{ color: "var(--text-muted)", fontSize: "0.72rem" }}>
                attempts {job.attempts}/{job.maxAttempts}
                <br />
                {job.state === "scheduled" ? `next: ${fmt(job.nextAttemptAt, tz)}` : job.publishedAt ? fmt(job.publishedAt, tz) : ""}
              </div>
              <div style={{ display: "flex", gap: "0.35rem" }}>
                {showRetry && job.state === "failed" && (
                  <button className="btn-primary" style={{ padding: "0.3rem 0.7rem", fontSize: "0.72rem" }} onClick={() => act(job.id, "retry")} disabled={busy === job.id}>
                    Retry
                  </button>
                )}
                {showCancel && (job.state === "scheduled" || job.state === "failed") && (
                  <button className="btn-ghost" style={{ padding: "0.3rem 0.7rem", fontSize: "0.72rem" }} onClick={() => act(job.id, "cancel")} disabled={busy === job.id}>
                    Cancel
                  </button>
                )}
                {job.permalink && (
                  <a className="btn-ghost" style={{ padding: "0.3rem 0.7rem", fontSize: "0.72rem" }} href={job.permalink} target="_blank" rel="noreferrer">
                    ↗
                  </a>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
