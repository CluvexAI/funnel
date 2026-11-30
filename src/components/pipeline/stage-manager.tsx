"use client";

// Stage manager: rename/recolor stages, required-field rules, WIP limits,
// on-enter actions, ordering, deletion (with lead relocation) and presets.

import { useMemo, useRef, useEffect, useState } from "react";
import { addLane, applyPreset, deleteLane, moveLaneRelative, updateLane, useCrm } from "./store";
import { STAGE_PRESETS, type Lane, type Pipeline, type PresetKey } from "./types";
import { Modal, confirmDialog, toast, Field } from "./ui";

const LANE_COLORS = ["#6366F1", "#0EA5E9", "#22C55E", "#F59E0B", "#F43F5E", "#8B5CF6", "#14B8A6", "#64748B", "#71717A", "#EAB308"];

const STAGE_KINDS: { key: Lane["stageKind"]; label: string }[] = [
  { key: "open", label: "Open (normal)" },
  { key: "scheduled", label: "Scheduled (needs date)" },
  { key: "won", label: "Won (terminal)" },
  { key: "lost", label: "Lost (terminal)" },
  { key: "parked", label: "Parked (agent stays out)" },
];

const ON_ENTER_ACTIONS: { key: Lane["onEnter"][number]["action"]; label: string }[] = [
  { key: "notify", label: "Notify the team" },
  { key: "create_task", label: "Create a follow-up task" },
  { key: "pause_agent", label: "Hold the AI agent" },
  { key: "stop_agent", label: "Stop the AI agent" },
  { key: "resume_agent", label: "Resume the AI agent" },
];

export function StageManager({
  pipeline,
  focusLaneId,
  onClose,
}: {
  pipeline: Pipeline;
  focusLaneId: string | null;
  onClose: () => void;
}) {
  const db = useCrm();
  const lanes = useMemo(
    () => db.lanes.filter((l) => l.pipelineId === pipeline.id).sort((a, b) => a.sortOrder - b.sortOrder),
    [db, pipeline.id],
  );
  const focusRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (focusLaneId) focusRef.current?.scrollIntoView({ block: "center" });
  }, [focusLaneId]);

  const [newName, setNewName] = useState("");
  const [newColor, setNewColor] = useState(LANE_COLORS[1]);
  const [deleteTarget, setDeleteTarget] = useState<Lane | null>(null);
  const [deleteMoveTo, setDeleteMoveTo] = useState("");

  const counts = useMemo(() => {
    const map: Record<string, number> = {};
    for (const l of db.leads) {
      if (l.pipelineId === pipeline.id) map[l.laneId] = (map[l.laneId] ?? 0) + 1;
    }
    return map;
  }, [db.leads, pipeline.id]);

  const addStage = () => {
    const name = newName.trim();
    if (!name) {
      toast("Give the stage a name.", "warn");
      return;
    }
    const lane = addLane(pipeline.id, name, "open");
    updateLane(lane.id, { color: newColor });
    setNewName("");
    toast(`Stage “${name}” added`, "success");
  };

  const doDelete = (lane: Lane) => {
    const occupants = counts[lane.id] ?? 0;
    if (occupants > 0 && !deleteMoveTo) {
      toast("Pick a stage to move the leads into.", "warn");
      return;
    }
    const res = deleteLane(lane.id, occupants > 0 ? deleteMoveTo : undefined);
    if (!res.ok) {
      toast(res.error === "move_required" ? "Pick where the leads should go." : res.error ?? "Could not delete", "error");
      return;
    }
    toast(`Stage “${lane.name}” deleted`, "success");
    setDeleteTarget(null);
    setDeleteMoveTo("");
  };

  return (
    <>
      <div onClick={onClose} style={{ position: "fixed", inset: 0, zIndex: 850, background: "color-mix(in srgb, var(--black) 60%, transparent)", backdropFilter: "blur(4px)" }} />
      <div
        id="stage-manager"
        className="animate-fade-up"
        role="dialog"
        aria-label="Stage manager"
        style={{
          position: "fixed",
          top: 0,
          right: 0,
          bottom: 0,
          width: "min(100%, 560px)",
          zIndex: 860,
          background: "var(--bg-panel)",
          borderLeft: "1px solid var(--border)",
          boxShadow: "-20px 0 60px color-mix(in srgb, var(--black) 50%, transparent)",
          display: "flex",
          flexDirection: "column",
        }}
      >
        <div style={{ padding: "0.9rem 1.1rem", borderBottom: "1px solid var(--border)", display: "flex", alignItems: "center", gap: "0.6rem" }}>
          <div>
            <div style={{ fontWeight: 800, fontSize: "0.95rem", color: "var(--text-primary)" }}>Stage manager</div>
            <div style={{ fontSize: "0.68rem", color: "var(--text-muted)" }}>{pipeline.name} · drag order matters on the board</div>
          </div>
          <div style={{ flex: 1 }} />
          <button type="button" className="btn-ghost" id="stage-manager-close" onClick={onClose} aria-label="Close stage manager">
            ✕
          </button>
        </div>

        <div style={{ flex: 1, overflowY: "auto", padding: "1rem 1.1rem 2rem" }}>
          {/* presets */}
          <div style={{ marginBottom: "1.1rem" }}>
            <div style={{ fontSize: "0.64rem", fontWeight: 800, color: "var(--text-label)", textTransform: "uppercase", marginBottom: "0.4rem" }}>
              Templates
            </div>
            <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap" }}>
              {STAGE_PRESETS.map((p) => (
                <button
                  key={p.key}
                  type="button"
                  id={`preset-${p.key}`}
                  className="btn-secondary"
                  style={{
                    fontSize: "0.7rem",
                    padding: "0.35rem 0.6rem",
                    borderColor: pipeline.preset === p.key ? "var(--accent)" : undefined,
                    color: pipeline.preset === p.key ? "var(--accent-light)" : undefined,
                  }}
                  title={p.desc}
                  onClick={async () => {
                    const ok = await confirmDialog(
                      `Replace all stages with the “${p.name}” template? Leads in matching stages stay; others move to “${p.stages[0].name}”.`,
                      { title: "Apply stage template", confirmLabel: "Apply template" },
                    );
                    if (!ok) return;
                    applyPreset(pipeline.id, p.key as PresetKey);
                    toast(`Applied “${p.name}” template`, "success");
                  }}
                >
                  {p.name}
                </button>
              ))}
            </div>
            <div style={{ fontSize: "0.66rem", color: "var(--text-muted)", marginTop: "0.35rem" }}>
              Templates replace the stage list. Won/Lost terminals are added automatically when the AI agent is enabled.
            </div>
          </div>

          {/* stage list */}
          <div style={{ display: "flex", flexDirection: "column", gap: "0.55rem" }}>
            {lanes.map((lane, i) => (
              <div
                key={lane.id}
                id={`stage-row-${lane.id}`}
                ref={lane.id === focusLaneId ? focusRef : undefined}
                style={{
                  border: `1px solid ${lane.id === focusLaneId ? "var(--accent)" : "var(--border)"}`,
                  borderRadius: "var(--radius-md)",
                  padding: "0.65rem 0.7rem",
                  background: "var(--bg-elevated)",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
                  <input
                    aria-label={`Name of ${lane.name}`}
                    className="input"
                    defaultValue={lane.name}
                    key={`n-${lane.id}-${lane.name}`}
                    onBlur={(e) => {
                      const v = e.target.value.trim();
                      if (v && v !== lane.name) updateLane(lane.id, { name: v });
                    }}
                    style={{ width: 150, padding: "0.35rem 0.5rem", fontSize: "0.8rem", fontWeight: 700 }}
                  />
                  <select
                    aria-label={`Type of ${lane.name}`}
                    className="input"
                    value={lane.stageKind}
                    onChange={(e) => updateLane(lane.id, { stageKind: e.target.value as Lane["stageKind"] })}
                    style={{ width: 150, padding: "0.35rem 0.45rem", fontSize: "0.72rem" }}
                  >
                    {STAGE_KINDS.map((k) => (
                      <option key={k.key} value={k.key}>
                        {k.label}
                      </option>
                    ))}
                  </select>
                  <div style={{ display: "flex", gap: "0.25rem" }}>
                    {LANE_COLORS.map((c) => (
                      <button
                        key={c}
                        type="button"
                        aria-label={`Set color ${c}`}
                        onClick={() => updateLane(lane.id, { color: c })}
                        style={{
                          width: 16,
                          height: 16,
                          borderRadius: "50%",
                          background: c,
                          border: lane.color === c ? "2px solid var(--white)" : "2px solid transparent",
                          cursor: "pointer",
                          padding: 0,
                        }}
                      />
                    ))}
                  </div>
                  <div style={{ flex: 1 }} />
                  <span className="badge badge-neutral" style={{ fontSize: "0.6rem" }}>
                    {counts[lane.id] ?? 0} leads
                  </span>
                  <button
                    type="button"
                    className="btn-ghost"
                    aria-label="Move stage left"
                    disabled={i === 0}
                    style={{ padding: "0.2rem 0.4rem", fontSize: "0.8rem", opacity: i === 0 ? 0.35 : 1 }}
                    onClick={() => moveLaneRelative(lane.id, -1)}
                  >
                    ←
                  </button>
                  <button
                    type="button"
                    className="btn-ghost"
                    aria-label="Move stage right"
                    disabled={i === lanes.length - 1}
                    style={{ padding: "0.2rem 0.4rem", fontSize: "0.8rem", opacity: i === lanes.length - 1 ? 0.35 : 1 }}
                    onClick={() => moveLaneRelative(lane.id, 1)}
                  >
                    →
                  </button>
                  <button
                    type="button"
                    className="btn-ghost"
                    aria-label={`Delete ${lane.name}`}
                    style={{ padding: "0.2rem 0.4rem", fontSize: "0.8rem", color: "var(--rose-500)" }}
                    onClick={() => {
                      setDeleteTarget(lane);
                      setDeleteMoveTo("");
                    }}
                  >
                    🗑
                  </button>
                </div>

                {/* rules */}
                <div style={{ display: "flex", gap: "0.7rem", flexWrap: "wrap", marginTop: "0.5rem" }}>
                  {(
                    [
                      ["requireReason", "Requires reason"],
                      ["requireDatetime", "Requires date/time"],
                      ["requireAmount", "Requires amount"],
                    ] as const
                  ).map(([key, label]) => (
                    <label key={key} style={{ display: "inline-flex", alignItems: "center", gap: "0.3rem", fontSize: "0.7rem", color: "var(--text-secondary)", cursor: "pointer" }}>
                      <input
                        type="checkbox"
                        checked={lane[key]}
                        onChange={(e) => updateLane(lane.id, { [key]: e.target.checked })}
                      />
                      {label}
                    </label>
                  ))}
                  <label style={{ display: "inline-flex", alignItems: "center", gap: "0.3rem", fontSize: "0.7rem", color: "var(--text-secondary)" }}>
                    WIP limit
                    <input
                      className="input"
                      type="number"
                      min={0}
                      placeholder="off"
                      value={lane.wipLimit ?? ""}
                      onChange={(e) => updateLane(lane.id, { wipLimit: e.target.value === "" ? null : Number(e.target.value) })}
                      style={{ width: 64, padding: "0.25rem 0.4rem", fontSize: "0.7rem" }}
                    />
                  </label>
                </div>

                {/* on-enter actions */}
                <div style={{ display: "flex", gap: "0.7rem", flexWrap: "wrap", marginTop: "0.45rem" }}>
                  <span style={{ fontSize: "0.64rem", color: "var(--text-label)", fontWeight: 700, width: "100%" }}>On enter:</span>
                  {ON_ENTER_ACTIONS.map((a) => {
                    const on = lane.onEnter.some((x) => x.action === a.key);
                    return (
                      <label key={a.key} style={{ display: "inline-flex", alignItems: "center", gap: "0.3rem", fontSize: "0.68rem", color: "var(--text-secondary)", cursor: "pointer" }}>
                        <input
                          type="checkbox"
                          checked={on}
                          onChange={(e) => {
                            const next = e.target.checked
                              ? [...lane.onEnter, { action: a.key }]
                              : lane.onEnter.filter((x) => x.action !== a.key);
                            updateLane(lane.id, { onEnter: next });
                          }}
                        />
                        {a.label}
                      </label>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>

          {/* add stage */}
          <div style={{ marginTop: "1rem", border: "1px dashed var(--border)", borderRadius: "var(--radius-md)", padding: "0.7rem" }}>
            <div style={{ fontSize: "0.64rem", fontWeight: 800, color: "var(--text-label)", textTransform: "uppercase", marginBottom: "0.45rem" }}>
              Add stage
            </div>
            <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", alignItems: "center" }}>
              <input
                id="new-stage-name"
                className="input"
                placeholder="e.g. Negotiation"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && addStage()}
                style={{ flex: 1, minWidth: 160, fontSize: "0.78rem" }}
              />
              <div style={{ display: "flex", gap: "0.25rem" }}>
                {LANE_COLORS.slice(0, 5).map((c) => (
                  <button
                    key={c}
                    type="button"
                    aria-label={`New stage color ${c}`}
                    onClick={() => setNewColor(c)}
                    style={{
                      width: 18,
                      height: 18,
                      borderRadius: "50%",
                      background: c,
                      border: newColor === c ? "2px solid var(--white)" : "2px solid transparent",
                      cursor: "pointer",
                      padding: 0,
                    }}
                  />
                ))}
              </div>
              <button type="button" className="btn-primary" id="new-stage-submit" style={{ fontSize: "0.75rem" }} onClick={addStage}>
                Add stage
              </button>
            </div>
          </div>
        </div>
      </div>

      {deleteTarget ? (
        <Modal
          title={`Delete “${deleteTarget.name}”?`}
          subtitle={`${counts[deleteTarget.id] ?? 0} leads currently sit here`}
          onClose={() => setDeleteTarget(null)}
          width={430}
          id="delete-stage-dialog"
          footer={
            <>
              <button type="button" className="btn-secondary" onClick={() => setDeleteTarget(null)}>
                Cancel
              </button>
              <button type="button" className="btn-danger" id="delete-stage-confirm" onClick={() => doDelete(deleteTarget)}>
                Delete stage
              </button>
            </>
          }
        >
          {(counts[deleteTarget.id] ?? 0) > 0 ? (
            <Field label="Move these leads to" htmlFor="delete-stage-move-to">
              <select id="delete-stage-move-to" className="input" value={deleteMoveTo} onChange={(e) => setDeleteMoveTo(e.target.value)}>
                <option value="">— pick a stage —</option>
                {lanes
                  .filter((l) => l.id !== deleteTarget.id)
                  .map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name}
                    </option>
                  ))}
              </select>
            </Field>
          ) : (
            <div style={{ fontSize: "0.78rem", color: "var(--text-secondary)" }}>This stage is empty — safe to delete.</div>
          )}
        </Modal>
      ) : null}
    </>
  );
}
