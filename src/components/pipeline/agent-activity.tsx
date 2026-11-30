"use client";

// Activity & versions tab (§10 / CFG-2 / CFG-15) — immutable published
// snapshots, one-click rollback, the field-level diff viewer and the
// configuration audit trail.

import { useMemo, useState } from "react";
import {
  can,
  configAuditOf,
  configVersionsOf,
  diffConfigDetail,
  diffPlaybookDetail,
  discardDraft,
  draftChanges,
  rollbackConfig,
  useCrm,
} from "./store";
import type { AgentConfig } from "./types";
import { deniedReason, roleOf } from "./permissions";
import { confirmDialog, timeAgo, toast } from "./ui";

export function ActivityTab({ config, pipelineId }: { config: AgentConfig; pipelineId: string }) {
  const db = useCrm();
  const versions = useMemo(() => configVersionsOf(db, pipelineId), [db, pipelineId]);
  const audit = useMemo(() => configAuditOf(db, config.id), [db, config.id]);
  const changes = useMemo(() => draftChanges(pipelineId), [db, pipelineId]);
  const [openDiff, setOpenDiff] = useState<string | null>(null);
  const canPublish = can("agent.publish");
  const canConfigure = can("agent.configure");
  const role = roleOf(db);

  const diffOf = (versionId: string) => {
    const idx = versions.findIndex((v) => v.id === versionId);
    const current = versions[idx];
    const previous = idx >= 0 ? versions[idx + 1] : undefined;
    if (!current) return { fields: [], steps: [] as string[], prevVersion: undefined as number | undefined };
    return {
      fields: diffConfigDetail(previous?.snapshot.config ?? null, current.snapshot.config),
      steps: diffPlaybookDetail(previous?.snapshot.playbook ?? [], current.snapshot.playbook),
      prevVersion: previous?.version,
    };
  };

  return (
    <div>
      <div style={{ fontWeight: 800, color: "var(--text-primary)", marginBottom: "0.3rem" }}>Activity &amp; versions</div>
      <div style={{ fontSize: "0.76rem", color: "var(--text-muted)", marginBottom: "0.8rem" }}>
        {config.publishedVersion > 0 ? (
          <>
            Live version <strong style={{ color: "var(--text-primary)" }}>v{config.publishedVersion}</strong>
            {changes.length ? (
              <span className="badge badge-warning" style={{ fontSize: "0.58rem", marginLeft: "0.5rem" }}>
                {changes.length} draft change{changes.length === 1 ? "" : "s"} unpublished
              </span>
            ) : config.draftDirty ? (
              <span className="badge badge-warning" style={{ fontSize: "0.58rem", marginLeft: "0.5rem" }}>
                draft changes unpublished
              </span>
            ) : null}
          </>
        ) : (
          <>Never published yet — the first publish creates v1.</>
        )}
      </div>

      {changes.length > 0 ? (
        <div
          style={{
            display: "flex",
            gap: "0.5rem",
            alignItems: "center",
            flexWrap: "wrap",
            marginBottom: "1rem",
            border: "1px solid color-mix(in srgb, var(--indigo-500) 40%, transparent)",
            background: "color-mix(in srgb, var(--indigo-500) 8%, transparent)",
            borderRadius: "var(--radius-md)",
            padding: "0.5rem 0.6rem",
          }}
        >
          <span style={{ fontSize: "0.72rem", color: "var(--text-primary)", flex: 1, minWidth: 160 }}>
            Draft vs v{config.publishedVersion}: {changes.join(", ")}
          </span>
          <button
            type="button"
            className="btn-ghost"
            id="activity-discard-draft"
            disabled={!canConfigure}
            title={canConfigure ? "Restore the live version and drop these edits" : deniedReason("agent.configure", role)}
            style={{ fontSize: "0.68rem", padding: "0.25rem 0.55rem", opacity: canConfigure ? 1 : 0.5 }}
            onClick={async () => {
              const ok = await confirmDialog(
                `Discard ${changes.length} unpublished change${changes.length === 1 ? "" : "s"}? The draft returns to v${config.publishedVersion}.`,
                { title: "Discard draft changes", confirmLabel: "Discard", danger: true },
              );
              if (!ok) return;
              const res = discardDraft(pipelineId);
              toast(res.ok ? "Draft discarded" : res.error ?? "Nothing to discard", res.ok ? "success" : "warn");
            }}
          >
            Discard draft
          </button>
        </div>
      ) : null}

      {/* versions */}
      <div style={{ fontSize: "0.66rem", fontWeight: 800, color: "var(--text-label)", textTransform: "uppercase", marginBottom: "0.4rem" }}>Published versions</div>
      {versions.length === 0 ? (
        <div style={{ fontSize: "0.74rem", color: "var(--text-muted)", border: "1px dashed var(--border)", borderRadius: "var(--radius-md)", padding: "0.7rem", marginBottom: "1rem" }}>
          No versions yet. Publishing (Overview → Publish) snapshots config + playbook immutably.
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: "0.5rem", marginBottom: "1rem" }}>
          {versions.map((v) => {
            const isOpen = openDiff === v.id;
            const diff = isOpen ? diffOf(v.id) : null;
            return (
              <div
                key={v.id}
                id={`config-version-${v.version}`}
                style={{
                  border: `1px solid ${v.version === config.publishedVersion ? "color-mix(in srgb, var(--emerald-500) 40%, transparent)" : "var(--border)"}`,
                  background: v.version === config.publishedVersion ? "color-mix(in srgb, var(--emerald-500) 6%, transparent)" : "var(--bg-elevated)",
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
                  <button
                    type="button"
                    className="btn-ghost"
                    id={`config-diff-${v.version}`}
                    style={{ fontSize: "0.7rem", padding: "0.3rem 0.65rem" }}
                    aria-expanded={isOpen}
                    onClick={() => setOpenDiff(isOpen ? null : v.id)}
                  >
                    {isOpen ? "Hide diff" : "View diff"}
                  </button>
                  {v.version !== config.publishedVersion ? (
                    <button
                      type="button"
                      className="btn-secondary"
                      id={`config-rollback-${v.version}`}
                      disabled={!canPublish}
                      title={canPublish ? `Restore v${v.version} as the live version` : deniedReason("agent.publish", role)}
                      style={{ fontSize: "0.7rem", padding: "0.3rem 0.65rem", opacity: canPublish ? 1 : 0.5, cursor: canPublish ? "pointer" : "not-allowed" }}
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

                {diff ? (
                  <div id={`config-diff-panel-${v.version}`} style={{ marginTop: "0.55rem", borderTop: "1px dashed var(--border)", paddingTop: "0.5rem" }}>
                    <div style={{ fontSize: "0.64rem", fontWeight: 800, color: "var(--text-label)", textTransform: "uppercase", marginBottom: "0.3rem" }}>
                      {diff.prevVersion === undefined ? "Initial publish (no previous version)" : `Change vs v${diff.prevVersion}`}
                    </div>
                    {diff.prevVersion === undefined ? (
                      <div style={{ fontSize: "0.7rem", color: "var(--text-muted)" }}>
                        First version — {Object.keys(v.snapshot.config).length} config fields and {v.snapshot.playbook.length} playbook steps snapshotted.
                      </div>
                    ) : diff.fields.length === 0 && diff.steps.length === 0 ? (
                      <div style={{ fontSize: "0.7rem", color: "var(--text-muted)" }}>No field-level differences from the previous version.</div>
                    ) : (
                      <div style={{ display: "flex", flexDirection: "column", gap: "0.3rem" }}>
                        {diff.fields.map((f) => (
                          <div key={f.field} style={{ display: "flex", gap: "0.4rem", alignItems: "baseline", fontSize: "0.68rem", flexWrap: "wrap" }}>
                            <span style={{ fontWeight: 700, color: "var(--text-primary)", minWidth: 110 }}>{f.label}</span>
                            <span style={{ color: "var(--rose-500)", textDecoration: "line-through", wordBreak: "break-word" }}>{f.before}</span>
                            <span style={{ color: "var(--text-muted)" }}>→</span>
                            <span style={{ color: "var(--emerald-500)", wordBreak: "break-word" }}>{f.after}</span>
                          </div>
                        ))}
                        {diff.steps.map((s, i) => (
                          <div key={i} style={{ fontSize: "0.68rem", color: "var(--text-secondary)" }}>
                            🧩 {s}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ) : null}
              </div>
            );
          })}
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
