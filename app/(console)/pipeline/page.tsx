"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { createPipeline, deletePipeline, useCrm, usePipelines } from "@/components/pipeline/store";
import { lifecycleOf } from "@/components/pipeline/readiness";
import { LIFECYCLE_META, STAGE_PRESETS, type PresetKey } from "@/components/pipeline/types";
import { usePublished } from "@/components/pipeline/published";
import { confirmDialog, StageDot, toast } from "@/components/pipeline/ui";

export default function PipelinePage() {
  const pipelines = usePipelines();
  const { forms: pages } = usePublished();
  const db = useCrm();
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [showNew, setShowNew] = useState(false);
  const [newName, setNewName] = useState("");
  const [preset, setPreset] = useState<PresetKey>("standard");

  const visible = pipelines.filter((p) =>
    p.name.toLowerCase().includes(query.trim().toLowerCase()),
  );

  const lanesOf = (pipelineId: string) =>
    db.lanes.filter((l) => l.pipelineId === pipelineId).sort((a, b) => a.sortOrder - b.sortOrder);

  const countOf = (pipelineId: string, laneId: string) =>
    db.leads.filter((l) => l.pipelineId === pipelineId && l.laneId === laneId).length;

  const totalOf = (pipelineId: string) => db.leads.filter((l) => l.pipelineId === pipelineId).length;

  const handleCreate = () => {
    const name = newName.trim();
    if (!name) return;
    const p = createPipeline(name, preset);
    setNewName("");
    setShowNew(false);
    toast(`Pipeline “${p.name}” created`, "success");
  };

  const iconBtnStyle: React.CSSProperties = {
    width: "30px",
    height: "30px",
    borderRadius: "50%",
    border: "none",
    background: "color-mix(in srgb, var(--white) 20%, transparent)",
    color: "var(--white)",
    fontSize: "0.8rem",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    cursor: "pointer",
  };

  return (
    <>
      <div className="page-header animate-fade-up" style={{ display: "flex", alignItems: "flex-start", gap: "0.75rem" }}>
        <Link
          href="/apps"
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
        <div style={{ display: "flex", alignItems: "flex-start", gap: "0.6rem" }}>
          <div
            style={{
              width: "34px",
              height: "34px",
              borderRadius: "var(--radius-md)",
              background: "var(--violet-500)",
              color: "var(--white)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: "0.8rem",
              fontWeight: 800,
              flexShrink: 0,
            }}
          >
            Pi
          </div>
          <div>
            <h1 className="page-title" style={{ margin: 0 }}>Pipelines</h1>
            <p className="page-subtitle" style={{ margin: "0.15rem 0 0" }}>
              Kanban CRM with drag & drop, call workspace, and an AI sales agent governed by a real Policy Gate.
            </p>
          </div>
        </div>
      </div>

      <div style={{ display: "flex", gap: "0.75rem", marginBottom: "1.25rem", flexWrap: "wrap" }} className="animate-fade-up">
        <div style={{ position: "relative", flex: "1 1 260px" }}>
          <span
            aria-hidden="true"
            style={{
              position: "absolute",
              left: "0.75rem",
              top: "50%",
              transform: "translateY(-50%)",
              color: "var(--text-muted)",
              fontSize: "0.8rem",
              pointerEvents: "none",
            }}
          >
            🔍
          </span>
          <input
            className="input"
            placeholder="Search pipelines"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            id="pipeline-search"
            style={{ paddingLeft: "2.2rem" }}
          />
        </div>
        {showNew ? (
          <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", alignItems: "center" }}>
            <input
              className="input"
              placeholder="Pipeline name…"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") handleCreate();
              }}
              id="crm-new-pipeline-name"
              style={{ width: "200px" }}
              autoFocus
            />
            <div style={{ display: "flex", gap: "0.3rem" }}>
              {STAGE_PRESETS.map((p) => (
                <button
                  key={p.key}
                  type="button"
                  id={`crm-preset-${p.key}`}
                  title={p.desc}
                  onClick={() => setPreset(p.key)}
                  style={{
                    fontSize: "0.68rem",
                    fontWeight: 700,
                    padding: "0.35rem 0.55rem",
                    borderRadius: "var(--radius-pill)",
                    border: `1px solid ${preset === p.key ? "var(--accent)" : "var(--border)"}`,
                    background: preset === p.key ? "var(--accent-glow)" : "transparent",
                    color: preset === p.key ? "var(--accent-light)" : "var(--text-muted)",
                    cursor: "pointer",
                  }}
                >
                  {p.name}
                </button>
              ))}
            </div>
            <button
              className="btn-primary"
              style={{ background: "var(--indigo-500)", borderColor: "var(--indigo-500)" }}
              onClick={handleCreate}
              id="crm-create-pipeline-btn"
            >
              Add
            </button>
          </div>
        ) : (
          <button
            className="btn-primary"
            style={{ background: "var(--indigo-500)", borderColor: "var(--indigo-500)", whiteSpace: "nowrap" }}
            onClick={() => setShowNew(true)}
            id="crm-new-pipeline-btn"
          >
            + New Pipeline
          </button>
        )}
      </div>

      {visible.length === 0 ? (
        <p style={{ fontSize: "0.85rem", color: "var(--text-muted)" }}>
          {query ? <>No pipelines match &ldquo;{query}&rdquo;.</> : <>No pipelines yet — create one above.</>}
        </p>
      ) : (
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 300px), 1fr))",
            gap: "1.25rem",
          }}
        >
          {visible.map((p, i) => {
            const lanes = lanesOf(p.id);
            const config = db.agentConfigs.find((c) => c.pipelineId === p.id);
            const lifecycle = lifecycleOf(config ?? null);
            const lcMeta = LIFECYCLE_META[lifecycle];
            const approvals = db.approvals.filter(
              (a) => a.status === "pending" && db.leads.some((l) => l.id === a.leadId && l.pipelineId === p.id),
            ).length;
            return (
              <div
                key={p.id}
                className={`animate-fade-up animate-delay-${((i % 4) + 1) * 100}`}
                data-pipeline-id={p.id}
                style={{
                  background: "var(--bg-panel)",
                  border: "1px solid var(--border)",
                  borderRadius: "var(--radius-lg)",
                  overflow: "hidden",
                  boxShadow: "var(--shadow-card)",
                }}
              >
                <Link
                  href={`/pipeline/${p.id}`}
                  aria-label={`Open ${p.name}`}
                  style={{
                    display: "block",
                    position: "relative",
                    height: "115px",
                    background: `linear-gradient(160deg, ${p.color}, color-mix(in srgb, ${p.color} 45%, var(--black)))`,
                    textDecoration: "none",
                  }}
                >
                  <div style={{ position: "absolute", top: "0.7rem", right: "0.7rem", display: "flex", gap: "0.4rem", zIndex: 2 }}>
                    <button
                      type="button"
                      aria-label={`Share ${p.name}`}
                      id={`share-pipeline-${p.id}`}
                      style={iconBtnStyle}
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        const url = `${window.location.origin}/pipeline/${p.id}`;
                        navigator.clipboard?.writeText(url).then(
                          () => toast("Board link copied", "success"),
                          () => toast(url, "info"),
                        );
                      }}
                    >
                      ↗
                    </button>
                    <button
                      type="button"
                      aria-label={`${p.name} AI agent settings`}
                      id={`settings-pipeline-${p.id}`}
                      style={{ ...iconBtnStyle, textDecoration: "none", cursor: "pointer" }}
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        router.push(`/pipeline/${p.id}?panel=agent`);
                      }}
                    >
                      🤖
                    </button>
                    <button
                      type="button"
                      aria-label={`Delete ${p.name}`}
                      id={`delete-pipeline-${p.id}`}
                      style={{ ...iconBtnStyle, background: "color-mix(in srgb, var(--black) 35%, transparent)" }}
                      onClick={async (e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        const ok = await confirmDialog(`Delete pipeline “${p.name}” and its ${totalOf(p.id)} leads?`, {
                          title: "Delete pipeline",
                          confirmLabel: "Delete",
                          danger: true,
                        });
                        if (!ok) return;
                        const res = deletePipeline(p.id);
                        toast(res.ok ? "Pipeline deleted" : res.error ?? "Could not delete", res.ok ? "success" : "error");
                      }}
                    >
                      🗑
                    </button>
                  </div>
                </Link>

                <div style={{ padding: "0 1.25rem 1.25rem", position: "relative" }}>
                  <div
                    aria-hidden="true"
                    style={{
                      width: "46px",
                      height: "46px",
                      borderRadius: "50%",
                      background: "var(--bg-panel)",
                      border: `2px solid ${p.color}`,
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      fontSize: "1.1rem",
                      margin: "-23px auto 0",
                    }}
                  >
                    📊
                  </div>
                  <div
                    style={{
                      textAlign: "center",
                      fontSize: "1rem",
                      fontWeight: 700,
                      color: "var(--text-primary)",
                      marginTop: "0.6rem",
                    }}
                  >
                    <Link href={`/pipeline/${p.id}`} style={{ color: "inherit", textDecoration: "none" }}>
                      {p.name}
                    </Link>
                  </div>
                  <div style={{ display: "flex", justifyContent: "center", gap: "0.4rem", marginTop: "0.4rem", alignItems: "center" }}>
                    <span
                      className={`badge ${lcMeta.badge}`}
                      style={{ fontSize: "0.56rem" }}
                      title={lcMeta.hint}
                      data-lifecycle={lifecycle}
                    >
                      {lcMeta.label}
                    </span>
                    {pages[p.id] ? (
                      <span
                        className={`badge ${pages[p.id].published ? "badge-success" : "badge-neutral"}`}
                        style={{ fontSize: "0.56rem" }}
                        title={pages[p.id].published ? `Public sign-up page is live at /join/${pages[p.id].slug}` : "Public sign-up page is offline"}
                        data-testid="page-status"
                      >
                        {pages[p.id].published ? "🌐 Published" : "Page offline"}
                      </span>
                    ) : null}
                    {approvals > 0 ? (
                      <Link href={`/pipeline/${p.id}?panel=approvals`} className="badge badge-warning" style={{ fontSize: "0.56rem", textDecoration: "none" }}>
                        {approvals} approvals
                      </Link>
                    ) : null}
                  </div>

                  <div
                    style={{
                      border: "1px dashed var(--border)",
                      margin: "0.9rem 0",
                    }}
                  />

                  <div style={{ display: "grid", gridTemplateColumns: `repeat(${Math.min(3, Math.max(1, lanes.length))}, 1fr)`, textAlign: "center", gap: "0.25rem" }}>
                    {lanes.slice(0, 3).map((lane) => (
                      <div key={lane.id}>
                        <div
                          style={{
                            fontSize: "0.68rem",
                            color: "var(--text-muted)",
                            marginBottom: "0.3rem",
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center",
                            gap: "0.25rem",
                          }}
                        >
                          <StageDot color={lane.color} size={6} />
                          {lane.name}
                        </div>
                        <div style={{ fontSize: "1.15rem", fontWeight: 800, color: "var(--text-primary)" }}>
                          {countOf(p.id, lane.id)}
                        </div>
                      </div>
                    ))}
                  </div>
                  <div style={{ textAlign: "center", fontSize: "0.68rem", color: "var(--text-muted)", marginTop: "0.6rem" }}>
                    {totalOf(p.id)} lead{totalOf(p.id) === 1 ? "" : "s"} · {lanes.length} stages
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}
