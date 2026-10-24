"use client";

// Activity & versions tab (§10 / CFG-2 / CFG-15) — immutable published
// snapshots, one-click rollback, and the configuration audit trail.

import { useMemo } from "react";
import { configAuditOf, configVersionsOf, rollbackConfig, useCrm } from "./store";
import type { AgentConfig } from "./types";
import { confirmDialog, timeAgo, toast } from "./ui";

export function ActivityTab({ config, pipelineId }: { config: AgentConfig; pipelineId: string }) {
  const db = useCrm();
  const versions = useMemo(() => configVersionsOf(db, pipelineId), [db, pipelineId]);
  const audit = useMemo(() => configAuditOf(db, config.id), [db, config.id]);

  return (
    <div>
      <div style={{ fontWeight: 800, color: "var(--text-primary)", marginBottom: "0.3rem" }}>Activity & versions</div>
      <div style={{ fontSize: "0.76rem", color: "var(--text-muted)", marginBottom: "0.8rem" }}>
        {config.publishedVersion > 0 ? (
          <>
            Live version <strong style={{ color: "var(--text-primary)" }}>v{config.publishedVersion}</strong>
            {config.draftDirty ? <span className="badge badge-warning" style={{ fontSize: "0.58rem", marginLeft: "0.5rem" }}>draft changes unpublished</span> : null}
          </>
        ) : (
          <>Never published yet — the first publish creates v1.</>
        )}
      </div>

      {/* versions */}
      <div style={{ fontSize: "0.66rem", fontWeight: 800, color: "var(--text-label)", textTransform: "uppercase", marginBottom: "0.4rem" }}>Published versions</div>
      {versions.length === 0 ? (
        <div style={{ fontSize: "0.74rem", color: "var(--text-muted)", border: "1px dashed var(--border)", borderRadius: "var(--radius-md)", padding: "0.7rem", marginBottom: "1rem" }}>
          No versions yet. Publishing (Overview → Publish) snapshots config + playbook immutably.
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: "0.5rem", marginBottom: "1rem" }}>
          {versions.map((v) => (
            <div
              key={v.id}
              id={`config-version-${v.version}`}
              style={{
                border: `1px solid ${v.version === config.publishedVersion ? "rgba(16,185,129,0.4)" : "var(--border)"}`,
                background: v.version === config.publishedVersion ? "rgba(16,185,129,0.06)" : "var(--bg-elevated)",
                borderRadius: "var(--radius-md)",
                padding: "0.6rem 0.7rem",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: "0.45rem", flexWrap: "wrap" }}>
                <span className={`badge ${v.version === config.publishedVersion ? "badge-success" : "badge-neutral"}`} style={{ fontSize: "0.6rem" }}>
                  v{v.version}
                </span>
                <span style={{ fontSize: "0.76rem", fontWeight: 700, color: "var(--text-primary)" }}>{v.summary}</span>
                <div style={{ flex: 1 }} />
                <span style={{ fontSize: "0.64rem", color: "var(--text-muted)" }}>
                  {v.createdBy} · {timeAgo(v.createdAt)}
                </span>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", marginTop: "0.4rem", flexWrap: "wrap" }}>
                <span style={{ fontSize: "0.66rem", color: "var(--text-muted)" }}>
                  {v.snapshot.playbook.length} playbook steps snapshotted
                </span>
                <div style={{ flex: 1 }} />
                {v.version !== config.publishedVersion ? (
                  <button
                    type="button"
                    className="btn-secondary"
                    id={`config-rollback-${v.version}`}
                    style={{ fontSize: "0.7rem", padding: "0.3rem 0.65rem" }}
                    onClick={async () => {
                      const ok = await confirmDialog(
                        `Restore v${v.version}? The current draft is replaced with this snapshot (config + playbook) and published as the live version. The agent's on/paused state is untouched.`,
                        { title: `Roll back to v${v.version}`, confirmLabel: "Restore & publish" },
                      );
                      if (!ok) return;
                      const res = rollbackConfig(pipelineId, v.id);
                      toast(res.ok ? `Rolled back to v${v.version}` : res.error ?? "Rollback failed", res.ok ? "success" : "error");
                    }}
                  >
                    ↩ Roll back to v{v.version}
                  </button>
                ) : null}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* audit */}
      <div style={{ fontSize: "0.66rem", fontWeight: 800, color: "var(--text-label)", textTransform: "uppercase", marginBottom: "0.4rem" }}>Audit trail (CFG-15)</div>
      {audit.length === 0 ? (
        <div style={{ fontSize: "0.74rem", color: "var(--text-muted)" }}>No configuration events yet.</div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: "0.35rem" }}>
          {audit.map((a) => (
            <div key={a.id} id={`audit-${a.id}`} style={{ display: "flex", gap: "0.5rem", alignItems: "baseline", fontSize: "0.72rem", borderBottom: "1px dashed var(--border)", paddingBottom: "0.3rem", flexWrap: "wrap" }}>
              <span
                className={`badge ${a.action === "publish" ? "badge-success" : a.action === "rollback" ? "badge-warning" : a.action === "pause" || a.action === "disable" ? "badge-danger" : "badge-neutral"}`}
                style={{ fontSize: "0.56rem" }}
              >
                {a.action}
              </span>
              <span style={{ color: "var(--text-primary)", fontWeight: 700 }}>{a.userName}</span>
              <span style={{ color: "var(--text-muted)" }}>
                {a.changes.length ? a.changes.join(" · ") : "no field changes"}
                {a.version ? ` · v${a.version}` : ""}
              </span>
              <div style={{ flex: 1 }} />
              <span style={{ color: "var(--text-muted)", fontSize: "0.64rem" }}>{timeAgo(a.at)}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
