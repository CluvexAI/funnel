"use client";

// Pipeline board: kanban columns (drag & drop), list view, filters, saved views,
// bulk actions, CSV import/export. Stage moves go through useMoveAction so lanes
// that require a reason / date / amount prompt for it.

import Link from "next/link";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  assignLead,
  createManualLead,
  currentUser,
  deleteLead,
  ensureLanes,
  filterLeads,
  laneById,
  leadsOf,
  moveLaneRelative,
  pendingApprovals,
  pipelineStats,
  saveView,
  setDoNotContact,
  toggleViewShared,
  useAgentConfig,
  useCrm,
} from "./store";
import { takeoverLead } from "./agent";
import { lifecycleOf } from "./readiness";
import { useMoveAction } from "./move-dialog";
import { LeadDrawer } from "./lead-drawer";
import { CallWorkspace } from "./call-workspace";
import { StageManager } from "./stage-manager";
import { AgentSettings } from "./agent-settings";
import { PublishDialog } from "./publish-dialog";
import { usePublished } from "./published";
import {
  Modal,
  StageDot,
  confirmDialog,
  fmtMoney,
  timeAgo,
  toast,
  Field,
} from "./ui";
import { LIFECYCLE_META } from "./types";
import type {
  CrmLead,
  Lane,
  LeadFilters,
  Pipeline,
  ReadinessCheck,
  VerificationStatus,
} from "./types";

// ─── helpers ─────────────────────────────────────────────────────────────────

const VERIFICATION_META: Record<VerificationStatus, { label: string; color: string; icon: string }> = {
  unverified: { label: "Unverified", color: "var(--slate-400)", icon: "?" },
  verified: { label: "Verified", color: "var(--green-500)", icon: "✓" },
  invalid: { label: "Invalid", color: "var(--rose-500)", icon: "✕" },
  wrong_person: { label: "Wrong person", color: "var(--amber-500)", icon: "!" },
};

function verificationBadge(v: VerificationStatus): ReactNode {
  const m = VERIFICATION_META[v];
  return (
    <span
      title={m.label}
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: "0.2rem",
        fontSize: "0.62rem",
        fontWeight: 800,
        color: m.color,
        border: `1px solid color-mix(in srgb, ${m.color} 26.6667%, transparent)`,
        background: `color-mix(in srgb, ${m.color} 7.8431%, transparent)`,
        borderRadius: "var(--radius-pill)",
        padding: "0.05rem 0.35rem",
        lineHeight: 1.4,
      }}
    >
      <span aria-hidden="true">{m.icon}</span>
      {m.label}
    </span>
  );
}

function agentBadge(lead: CrmLead): ReactNode {
  if (lead.doNotContact) {
    return (
      <span className="badge badge-danger" style={{ fontSize: "0.58rem" }}>
        DNC
      </span>
    );
  }
  if (lead.agentPaused) {
    return (
      <span className="badge badge-warning" style={{ fontSize: "0.58rem" }} title={lead.agentStoppedReason}>
        Held
      </span>
    );
  }
  if (lead.agentRunStatus === "scheduled" && lead.agentNextRunAt) {
    return (
      <span
        className="badge badge-accent"
        style={{ fontSize: "0.58rem" }}
        title={`Next agent step ${timeAgo(lead.agentNextRunAt)}`}
      >
        🤖 {timeAgo(lead.agentNextRunAt)}
      </span>
    );
  }
  if (lead.agentRunStatus === "awaiting_approval") {
    return (
      <span className="badge badge-warning" style={{ fontSize: "0.58rem" }}>
        Awaiting
      </span>
    );
  }
  if (lead.agentRunStatus === "stopped" || lead.agentRunStatus === "held") {
    return (
      <span className="badge badge-neutral" style={{ fontSize: "0.58rem" }} title={lead.agentStoppedReason}>
        Idle
      </span>
    );
  }
  return null;
}

function downloadCsv(filename: string, rows: (string | number)[][]): void {
  const csv = rows
    .map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(","))
    .join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

// ─── main board ──────────────────────────────────────────────────────────────

interface DragState {
  leadId: string;
  overLaneId: string | null;
  beforeId: string | null;
  afterId: string | null;
}

export function PipelineBoard({
  pipeline,
  initialView = "board",
  initialLeadId = null,
  initialPanel = null,
}: {
  pipeline: Pipeline;
  initialView?: "board" | "list";
  initialLeadId?: string | null;
  initialPanel?: "agent" | "approvals" | "insights" | null;
}) {
  const db = useCrm();
  const me = currentUser(db);
  const { move, dialog: moveDialog } = useMoveAction();

  useEffect(() => {
    ensureLanes(pipeline.id);
  }, [pipeline.id]);

  const lanes = useMemo(
    () => db.lanes.filter((l) => l.pipelineId === pipeline.id).sort((a, b) => a.sortOrder - b.sortOrder),
    [db.lanes, pipeline.id],
  );
  const allLeads = useMemo(() => leadsOf(db, pipeline.id), [db, pipeline.id]);
  const config = useAgentConfig(pipeline.id);
  const lifecycle = lifecycleOf(config);
  const lcMeta = LIFECYCLE_META[lifecycle];
  const approvals = useMemo(() => pendingApprovals(pipeline.id), [db, pipeline.id]);
  const stats = useMemo(() => pipelineStats(pipeline.id), [db, pipeline.id]);

  const [filters, setFilters] = useState<LeadFilters>({});
  const [view, setView] = useState<"board" | "list">(initialView);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [openLeadId, setOpenLeadId] = useState<string | null>(initialLeadId);
  const [workspaceLeadIds, setWorkspaceLeadIds] = useState<string[] | null>(null);
  const [stageMgr, setStageMgr] = useState<{ focusLaneId: string | null } | null>(null);
  const [agentPanel, setAgentPanel] = useState<"agent" | "approvals" | "insights" | null>(initialPanel);
  // §9.3 — stop-reason chips deep-link into the settings tab that fixes them.
  const [agentTab, setAgentTab] = useState<NonNullable<ReadinessCheck["fix"]> | undefined>(undefined);
  const [addLeadLaneId, setAddLeadLaneId] = useState<string | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [publishOpen, setPublishOpen] = useState(false);
  const { forms: pages, refresh: refreshPages } = usePublished();
  const page = pages[pipeline.id];
  const [saveViewOpen, setSaveViewOpen] = useState(false);
  const [drag, setDrag] = useState<DragState | null>(null);
  const [menuLaneId, setMenuLaneId] = useState<string | null>(null);

  const filtered = useMemo(() => filterLeads(allLeads, filters, db), [allLeads, filters, db]);
  const byLane = useMemo(() => {
    const map = new Map<string, CrmLead[]>();
    for (const l of lanes) map.set(l.id, []);
    for (const lead of filtered) {
      const arr = map.get(lead.laneId);
      if (arr) arr.push(lead);
    }
    for (const arr of map.values()) arr.sort((a, b) => a.position - b.position);
    return map;
  }, [filtered, lanes]);

  const savedViews = useMemo(() => db.savedViews.filter((v) => v.pipelineId === pipeline.id), [db, pipeline.id]);

  const toggleSelect = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectAllFiltered = () => setSelected(new Set(filtered.map((l) => l.id)));
  const clearSelection = () => setSelected(new Set());

  const startWorkspace = (ids: string[]) => {
    const withPhone = ids.filter((id) => db.leads.find((l) => l.id === id)?.phone);
    if (withPhone.length === 0) {
      toast("No leads with a phone number in this view.", "warn");
      return;
    }
    setWorkspaceLeadIds(withPhone);
  };

  // ── drop handler ──────────────────────────────────────────────────────────
  const onDrop = (laneId: string) => {
    if (!drag) return;
    const { leadId, beforeId, afterId } = drag;
    setDrag(null);
    if (beforeId === leadId || afterId === leadId) return;
    move({
      leadIds: [leadId],
      toLaneId: laneId,
      beforeLeadId: beforeId,
      afterLeadId: afterId,
    });
  };

  // ── render ────────────────────────────────────────────────────────────────
  return (
    <div style={{ display: "flex", flexDirection: "column", minHeight: 0, height: "100%" }}>
      {/* header */}
      <div style={{ padding: "0.9rem 1.1rem 0.5rem", borderBottom: "1px solid var(--border)" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "0.7rem", flexWrap: "wrap" }}>
          <Link
            href={pipeline.system === "funnel" ? "/apps" : "/pipeline"}
            className="btn-ghost"
            style={{ fontSize: "0.78rem", padding: "0.35rem 0.6rem", textDecoration: "none" }}
          >
            {pipeline.system === "funnel" ? "← Apps" : "← Pipelines"}
          </Link>
          <StageDot color={pipeline.color} size={10} />
          <h1 style={{ fontSize: "1.05rem", fontWeight: 800, color: "var(--text-primary)" }}>{pipeline.name}</h1>
          <span
            id="agent-status-badge"
            className={`badge ${lcMeta.badge}`}
            style={{ cursor: "pointer" }}
            data-lifecycle={lifecycle}
            onClick={() => setAgentPanel("agent")}
            title={lcMeta.hint}
          >
            {lcMeta.label}
          </span>
          {page ? (
            <button
              type="button"
              className={`badge ${page.published ? "badge-success" : "badge-neutral"}`}
              id="page-status-badge"
              style={{ cursor: "pointer", border: "none" }}
              onClick={() => setPublishOpen(true)}
              title={page.published ? `Public sign-up page is live at /join/${page.slug}` : "Public sign-up page is offline"}
            >
              {page.published ? "🌐 Published" : "Page offline"}
            </button>
          ) : null}
          {approvals.length > 0 ? (
            <button
              type="button"
              className="badge badge-warning"
              id="approvals-chip"
              style={{ cursor: "pointer", border: "none" }}
              onClick={() => setAgentPanel("approvals")}
            >
              {approvals.length} approval{approvals.length === 1 ? "" : "s"} waiting
            </button>
          ) : null}
          <div style={{ flex: 1 }} />
          <span style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>
            {stats.total} leads · {stats.won} won · {fmtMoney(stats.wonAmount)} · {stats.pendingApprovals} approvals
          </span>
          <button
            type="button"
            className="btn-secondary"
            id="start-calling-btn"
            style={{ fontSize: "0.78rem", padding: "0.45rem 0.8rem" }}
            onClick={() => startWorkspace(filtered.map((l) => l.id))}
            title="Open the call workspace for the current view"
          >
            📞 Start calling
          </button>
          <button
            type="button"
            className="btn-secondary"
            id="publish-pipeline-btn"
            style={{ fontSize: "0.78rem", padding: "0.45rem 0.8rem" }}
            onClick={() => setPublishOpen(true)}
            title="Publish a public sign-up page for this pipeline"
          >
            🌐 Publish
          </button>
          <button
            type="button"
            className="btn-ghost"
            id="stage-manager-btn"
            style={{ fontSize: "0.85rem", padding: "0.45rem 0.6rem" }}
            onClick={() => setStageMgr({ focusLaneId: null })}
            title="Stage manager"
          >
            ⚙️
          </button>
          <button
            type="button"
            className="btn-ghost"
            id="agent-settings-btn"
            style={{ fontSize: "0.85rem", padding: "0.45rem 0.6rem" }}
            onClick={() => setAgentPanel("agent")}
            title="AI agent settings"
          >
            🤖
          </button>
        </div>

        {/* toolbar row 2 */}
        <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", flexWrap: "wrap", marginTop: "0.6rem" }}>
          <input
            id="board-search"
            className="input"
            placeholder="Search name, email, phone…"
            value={filters.query ?? ""}
            onChange={(e) => setFilters((f) => ({ ...f, query: e.target.value }))}
            style={{ width: 200, padding: "0.4rem 0.6rem", fontSize: "0.78rem" }}
          />
          <select
            id="board-stage-filter"
            className="input"
            value={filters.laneId ?? ""}
            onChange={(e) => setFilters((f) => ({ ...f, laneId: e.target.value || undefined }))}
            style={{ width: 140, padding: "0.4rem 0.5rem", fontSize: "0.75rem" }}
          >
            <option value="">All stages</option>
            {lanes.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>
          <select
            id="board-verification-filter"
            className="input"
            value={filters.verification ?? "any"}
            onChange={(e) =>
              setFilters((f) => ({ ...f, verification: (e.target.value || "any") as LeadFilters["verification"] }))
            }
            style={{ width: 130, padding: "0.4rem 0.5rem", fontSize: "0.75rem" }}
          >
            <option value="any">Any verify</option>
            <option value="unverified">Unverified</option>
            <option value="verified">Verified</option>
            <option value="invalid">Invalid</option>
            <option value="wrong_person">Wrong person</option>
          </select>
          <select
            id="board-agent-filter"
            className="input"
            value={filters.agentState ?? "any"}
            onChange={(e) =>
              setFilters((f) => ({
                ...f,
                agentState: (e.target.value || "any") as LeadFilters["agentState"],
              }))
            }
            style={{ width: 120, padding: "0.4rem 0.5rem", fontSize: "0.75rem" }}
          >
            <option value="any">Any agent</option>
            <option value="active">Agent active</option>
            <option value="paused">Held by human</option>
            <option value="stopped">Stopped</option>
          </select>
          <select
            id="board-owner-filter"
            className="input"
            value={filters.ownerId ?? ""}
            onChange={(e) => setFilters((f) => ({ ...f, ownerId: e.target.value || undefined }))}
            style={{ width: 110, padding: "0.4rem 0.5rem", fontSize: "0.75rem" }}
          >
            <option value="">Any owner</option>
            {db.users.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
              </option>
            ))}
          </select>
          <label style={{ display: "inline-flex", alignItems: "center", gap: "0.3rem", fontSize: "0.72rem", color: "var(--text-secondary)", cursor: "pointer" }}>
            <input
              id="board-dnd-filter"
              type="checkbox"
              checked={!!filters.dnd}
              onChange={(e) => setFilters((f) => ({ ...f, dnd: e.target.checked || undefined }))}
            />
            DNC only
          </label>
          <label style={{ display: "inline-flex", alignItems: "center", gap: "0.3rem", fontSize: "0.72rem", color: "var(--text-secondary)", cursor: "pointer" }}>
            <input
              id="board-task-filter"
              type="checkbox"
              checked={!!filters.hasTaskDue}
              onChange={(e) => setFilters((f) => ({ ...f, hasTaskDue: e.target.checked || undefined }))}
            />
            Task due 24h
          </label>
          {savedViews.length > 0 ? (
            <select
              id="board-saved-views"
              className="input"
              defaultValue=""
              onChange={(e) => {
                const v = savedViews.find((x) => x.id === e.target.value);
                if (v) {
                  setFilters(v.filters);
                  toast(`View “${v.name}” applied`);
                }
                e.target.value = "";
              }}
              style={{ width: 130, padding: "0.4rem 0.5rem", fontSize: "0.75rem" }}
            >
              <option value="">Saved views…</option>
              {savedViews.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}
                </option>
              ))}
            </select>
          ) : null}
          <button
            type="button"
            className="btn-ghost"
            id="save-view-btn"
            style={{ fontSize: "0.72rem", padding: "0.35rem 0.5rem" }}
            onClick={() => setSaveViewOpen(true)}
          >
            + Save view
          </button>
          <div style={{ flex: 1 }} />
          <div style={{ display: "inline-flex", border: "1px solid var(--border)", borderRadius: "var(--radius-md)", overflow: "hidden" }}>
            <button
              type="button"
              id="view-board-btn"
              onClick={() => setView("board")}
              style={{
                padding: "0.35rem 0.8rem",
                fontSize: "0.74rem",
                fontWeight: 700,
                background: view === "board" ? "var(--accent)" : "transparent",
                color: view === "board" ? "var(--white)" : "var(--text-secondary)",
                border: "none",
                cursor: "pointer",
              }}
            >
              Board
            </button>
            <button
              type="button"
              id="view-list-btn"
              onClick={() => setView("list")}
              style={{
                padding: "0.35rem 0.8rem",
                fontSize: "0.74rem",
                fontWeight: 700,
                background: view === "list" ? "var(--accent)" : "transparent",
                color: view === "list" ? "var(--white)" : "var(--text-secondary)",
                border: "none",
                cursor: "pointer",
              }}
            >
              List
            </button>
          </div>
          <button
            type="button"
            className="btn-ghost"
            id="import-leads-btn"
            style={{ fontSize: "0.74rem", padding: "0.35rem 0.55rem" }}
            onClick={() => setImportOpen(true)}
          >
            Import
          </button>
          <button
            type="button"
            className="btn-ghost"
            id="export-leads-btn"
            style={{ fontSize: "0.74rem", padding: "0.35rem 0.55rem" }}
            onClick={() => {
              const rows: (string | number)[][] = [
                ["id", "name", "email", "phone", "stage", "verification", "agent_status", "owner", "created_at", "source"],
                ...filtered.map((l) => [
                  l.id,
                  l.name,
                  l.email,
                  l.phone,
                  laneById(l.laneId)?.name ?? "",
                  l.verificationStatus,
                  l.doNotContact ? "dnc" : l.agentPaused ? "held" : l.agentRunStatus,
                  db.users.find((u) => u.id === l.ownerId)?.name ?? "",
                  new Date(l.createdAt).toISOString(),
                  l.sourceMeta?.pageTitle ?? (l.sourcePageId ? l.sourcePageId : "manual"),
                ]),
              ];
              downloadCsv(`${pipeline.name.replace(/\s+/g, "-").toLowerCase()}-leads.csv`, rows);
              toast(`Exported ${filtered.length} lead${filtered.length === 1 ? "" : "s"}`, "success");
            }}
          >
            Export
          </button>
          <button
            type="button"
            className="btn-primary"
            id="add-lead-btn"
            style={{ fontSize: "0.78rem", padding: "0.45rem 0.9rem" }}
            onClick={() => setAddLeadLaneId(lanes[0]?.id ?? "")}
          >
            + Add lead
          </button>
        </div>
      </div>

      {/* bulk action bar */}
      {selected.size > 0 ? (
        <div
          id="bulk-bar"
          className="animate-fade-up"
          style={{
            display: "flex",
            alignItems: "center",
            gap: "0.6rem",
            flexWrap: "wrap",
            padding: "0.5rem 1.1rem",
            background: "var(--accent-glow)",
            borderBottom: "1px solid var(--border-accent)",
          }}
        >
          <span style={{ fontSize: "0.76rem", fontWeight: 700, color: "var(--text-primary)" }}>
            {selected.size} selected
          </span>
          <button type="button" className="btn-ghost" style={{ fontSize: "0.72rem" }} onClick={selectAllFiltered}>
            Select all {filtered.length}
          </button>
          <select
            className="input"
            id="bulk-move-select"
            defaultValue=""
            onChange={(e) => {
              const laneId = e.target.value;
              e.target.value = "";
              if (!laneId) return;
              move({ leadIds: [...selected], toLaneId: laneId });
              clearSelection();
            }}
            style={{ width: 150, padding: "0.35rem 0.5rem", fontSize: "0.74rem" }}
          >
            <option value="">Move to…</option>
            {lanes.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>
          <select
            className="input"
            id="bulk-assign-select"
            defaultValue=""
            onChange={(e) => {
              const ownerId = e.target.value;
              e.target.value = "";
              if (!ownerId) return;
              for (const id of selected) assignLead(id, ownerId);
              toast(`Assigned ${selected.size} lead${selected.size === 1 ? "" : "s"}`, "success");
              clearSelection();
            }}
            style={{ width: 130, padding: "0.35rem 0.5rem", fontSize: "0.74rem" }}
          >
            <option value="">Assign to…</option>
            {db.users.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="btn-ghost"
            style={{ fontSize: "0.72rem" }}
            id="bulk-takeover-btn"
            onClick={() => {
              for (const id of selected) takeoverLead(id);
              toast(`Agent paused on ${selected.size} lead${selected.size === 1 ? "" : "s"}`, "success");
              clearSelection();
            }}
          >
            Take over (hold agent)
          </button>
          <button
            type="button"
            className="btn-ghost"
            style={{ fontSize: "0.72rem" }}
            id="bulk-dnc-btn"
            onClick={async () => {
              const ok = await confirmDialog(
                `Mark ${selected.size} lead(s) do-not-contact? The agent will never contact them again.`,
                { title: "Mark do-not-contact", confirmLabel: "Mark DNC" },
              );
              if (!ok) return;
              for (const id of selected) setDoNotContact(id, true, "call");
              toast("Marked do-not-contact", "success");
              clearSelection();
            }}
          >
            Mark DNC
          </button>
          <button
            type="button"
            className="btn-ghost"
            style={{ fontSize: "0.72rem", color: "var(--rose-500)" }}
            id="bulk-delete-btn"
            onClick={async () => {
              const ok = await confirmDialog(`Delete ${selected.size} lead(s)? This cannot be undone.`, {
                title: "Delete leads",
                confirmLabel: "Delete",
                danger: true,
              });
              if (!ok) return;
              for (const id of selected) deleteLead(id);
              toast("Leads deleted", "success");
              clearSelection();
            }}
          >
            Delete
          </button>
          <div style={{ flex: 1 }} />
          <button type="button" className="btn-ghost" style={{ fontSize: "0.72rem" }} onClick={clearSelection}>
            ✕ Clear
          </button>
        </div>
      ) : null}

      {/* body */}
      <div
        style={{ flex: 1, minHeight: 0, overflow: "auto", padding: "0.9rem 1.1rem 1.4rem" }}
        onDragOver={(e) => {
          if (!drag) return;
          const r = e.currentTarget.getBoundingClientRect();
          if (e.clientX < r.left + 70) e.currentTarget.scrollLeft -= 18;
          else if (e.clientX > r.right - 70) e.currentTarget.scrollLeft += 18;
        }}
      >
        {lanes.length === 0 ? (
          <EmptyStates title="No stages yet" body="This pipeline has no stages. Open the stage manager to add some." />
        ) : view === "board" ? (
          <div style={{ display: "flex", gap: "0.8rem", alignItems: "stretch", minHeight: "60vh" }}>
            {lanes.map((lane, i) => (
              <LaneColumn
                key={lane.id}
                lane={lane}
                leads={byLane.get(lane.id) ?? []}
                laneIndex={i}
                totalLanes={lanes.length}
                selected={selected}
                onToggleSelect={toggleSelect}
                onOpenLead={setOpenLeadId}
                onAddLead={() => setAddLeadLaneId(lane.id)}
                drag={drag}
                setDrag={setDrag}
                onDrop={onDrop}
                menuOpen={menuLaneId === lane.id}
                setMenuLaneId={setMenuLaneId}
                onStageMgr={(laneId) => {
                  setMenuLaneId(null);
                  setStageMgr({ focusLaneId: laneId });
                }}
              />
            ))}
            <button
              type="button"
              id="add-stage-col-btn"
              className="btn-ghost"
              onClick={() => setStageMgr({ focusLaneId: null })}
              style={{
                minWidth: 200,
                minHeight: 120,
                border: "1px dashed var(--border)",
                borderRadius: "var(--radius-card)",
                fontSize: "0.78rem",
                color: "var(--text-muted)",
                flexDirection: "column",
                gap: "0.3rem",
              }}
            >
              <span style={{ fontSize: "1.2rem" }}>＋</span>
              Add stage
            </button>
          </div>
        ) : (
          <ListView
            leads={filtered}
            lanes={lanes}
            users={db.users}
            selected={selected}
            onToggleSelect={toggleSelect}
            onOpenLead={setOpenLeadId}
            onClearFilters={() => setFilters({})}
            hasFilters={Object.keys(filters).length > 0}
          />
        )}
        {filtered.length === 0 && allLeads.length > 0 ? (
          <div style={{ textAlign: "center", padding: "2rem", color: "var(--text-muted)", fontSize: "0.8rem" }}>
            No leads match the current filters.{" "}
            <button type="button" className="btn-ghost" style={{ fontSize: "0.78rem" }} onClick={() => setFilters({})}>
              Clear filters
            </button>
          </div>
        ) : null}
        {allLeads.length === 0 ? (
          <EmptyStates
            title="No leads yet"
            body="Leads appear here when someone submits a connected lead magnet, is imported, or is added manually. Connect a funnel page to a pipeline from the page editor, or add your first lead."
          />
        ) : null}
      </div>

      {/* panels & dialogs */}
      {moveDialog}
      {publishOpen ? <PublishDialog pipelineId={pipeline.id} pipelineName={pipeline.name} firstStage={lanes[0]?.name ?? ""} onClose={() => setPublishOpen(false)} onChange={() => void refreshPages()} /> : null}
      {openLeadId ? (
        <LeadDrawer
          leadId={openLeadId}
          pipeline={pipeline}
          onClose={() => setOpenLeadId(null)}
          onOpenWorkspace={(id: string) => setWorkspaceLeadIds([id])}
          onConfigureAgent={(tab) => {
            setAgentTab(tab);
            setAgentPanel("agent");
          }}
        />
      ) : null}
      {workspaceLeadIds ? (
        <CallWorkspace
          pipeline={pipeline}
          leadIds={workspaceLeadIds}
          onClose={() => setWorkspaceLeadIds(null)}
          onOpenLead={(id) => {
            setWorkspaceLeadIds(null);
            setOpenLeadId(id);
          }}
        />
      ) : null}
      {stageMgr ? (
        <StageManager pipeline={pipeline} focusLaneId={stageMgr.focusLaneId} onClose={() => setStageMgr(null)} />
      ) : null}
      {agentPanel ? (
        <AgentSettings
          key={`${agentPanel}:${agentTab ?? ""}`}
          pipeline={pipeline}
          initialTab={agentPanel === "agent" ? (agentTab ?? "setup") : agentPanel}
          onClose={() => {
            setAgentPanel(null);
            setAgentTab(undefined);
          }}
        />
      ) : null}
      {addLeadLaneId !== null ? (
        <AddLeadModal
          pipeline={pipeline}
          lanes={lanes}
          defaultLaneId={addLeadLaneId}
          onClose={() => setAddLeadLaneId(null)}
        />
      ) : null}
      {importOpen ? (
        <ImportModal
          pipeline={pipeline}
          lanes={lanes}
          onClose={() => setImportOpen(false)}
        />
      ) : null}
      {saveViewOpen ? (
        <SaveViewModal
          pipelineId={pipeline.id}
          filters={filters}
          onClose={() => setSaveViewOpen(false)}
        />
      ) : null}
      <span hidden data-board-stats={JSON.stringify({ total: stats.total, filtered: filtered.length, me: me.name })} />
    </div>
  );
}

function EmptyStates({ title, body }: { title: string; body: string }) {
  return (
    <div
      style={{
        maxWidth: 420,
        margin: "12vh auto 0",
        textAlign: "center",
        padding: "1.5rem",
        border: "1px dashed var(--border)",
        borderRadius: "var(--radius-lg)",
      }}
    >
      <div style={{ fontSize: "1.6rem", marginBottom: "0.5rem" }}>📭</div>
      <div style={{ fontWeight: 800, color: "var(--text-primary)", marginBottom: "0.4rem" }}>{title}</div>
      <div style={{ fontSize: "0.8rem", color: "var(--text-muted)", lineHeight: 1.6 }}>{body}</div>
    </div>
  );
}

// ─── lane column ─────────────────────────────────────────────────────────────

function LaneColumn({
  lane,
  leads,
  laneIndex,
  totalLanes,
  selected,
  onToggleSelect,
  onOpenLead,
  onAddLead,
  drag,
  setDrag,
  onDrop,
  menuOpen,
  setMenuLaneId,
  onStageMgr,
}: {
  lane: Lane;
  leads: CrmLead[];
  laneIndex: number;
  totalLanes: number;
  selected: Set<string>;
  onToggleSelect: (id: string) => void;
  onOpenLead: (id: string) => void;
  onAddLead: () => void;
  drag: DragState | null;
  setDrag: (d: DragState | null) => void;
  onDrop: (laneId: string) => void;
  menuOpen: boolean;
  setMenuLaneId: (id: string | null) => void;
  onStageMgr: (laneId: string) => void;
}) {
  const over = drag?.overLaneId === lane.id;
  return (
    <div
      id={`lane-${lane.id}`}
      className="lane-column"
      data-lane-name={lane.name}
      onDragOver={(e) => {
        e.preventDefault();
        if (!drag) return;
        // Where the card would land: before the first card whose middle is below the pointer, otherwise at the end. Worked out here, from the pointer, so it never depends on a stale copy of the drag state.
        const cards = Array.from(e.currentTarget.querySelectorAll<HTMLElement>("[data-lead-id]")).filter((c) => c.dataset.leadId !== drag.leadId);
        let beforeId: string | null = null;
        for (const c of cards) {
          const r = c.getBoundingClientRect();
          if (e.clientY < r.top + r.height / 2) { beforeId = c.dataset.leadId ?? null; break; }
        }
        const afterId = beforeId === null && cards.length ? cards[cards.length - 1].dataset.leadId ?? null : null;
        if (drag.overLaneId !== lane.id || drag.beforeId !== beforeId || drag.afterId !== afterId) setDrag({ ...drag, overLaneId: lane.id, beforeId, afterId });
      }}
      onDrop={(e) => {
        e.preventDefault();
        onDrop(lane.id);
      }}
      style={{
        flex: "0 0 252px",
        minWidth: 252,
        maxHeight: "calc(100vh - 240px)",
        display: "flex",
        flexDirection: "column",
        background: "var(--bg-panel)",
        border: `1px solid ${over ? "var(--accent)" : "var(--border)"}`,
        borderRadius: "var(--radius-card)",
        boxShadow: over ? "0 0 0 1px var(--accent)" : "none",
        transition: "border-color var(--transition)",
      }}
    >
      {/* header */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: "0.4rem",
          padding: "0.6rem 0.7rem",
          borderBottom: "1px solid var(--border)",
          position: "relative",
        }}
      >
        <StageDot color={lane.color} />
        <span style={{ fontSize: "0.8rem", fontWeight: 800, color: "var(--text-primary)" }}>{lane.name}</span>
        <span className="badge badge-neutral" style={{ fontSize: "0.62rem" }}>
          {leads.length}
        </span>
        {lane.wipLimit !== null ? (
          <span
            className="badge"
            style={{
              fontSize: "0.6rem",
              background: leads.length > lane.wipLimit ? "color-mix(in srgb, var(--red-500) 15%, transparent)" : "color-mix(in srgb, var(--white) 5%, transparent)",
              color: leads.length > lane.wipLimit ? "var(--red-400)" : "var(--text-muted)",
              border: "1px solid var(--border)",
            }}
            title="Work-in-progress limit"
          >
            WIP {leads.length}/{lane.wipLimit}
          </span>
        ) : null}
        {lane.stageKind !== "open" ? (
          <span style={{ fontSize: "0.58rem", color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: "0.06em" }}>
            {lane.stageKind}
          </span>
        ) : null}
        <div style={{ flex: 1 }} />
        <button
          type="button"
          aria-label={`Stage options for ${lane.name}`}
          className="btn-ghost"
          style={{ padding: "0.2rem 0.4rem", fontSize: "0.8rem" }}
          onClick={() => setMenuLaneId(menuOpen ? null : lane.id)}
        >
          ⋮
        </button>
        {menuOpen ? (
          <>
            <div style={{ position: "fixed", inset: 0, zIndex: 40 }} onClick={() => setMenuLaneId(null)} />
            <div
              style={{
                position: "absolute",
                top: "100%",
                right: 4,
                zIndex: 50,
                background: "var(--bg-elevated)",
                border: "1px solid var(--border)",
                borderRadius: "var(--radius-md)",
                boxShadow: "0 12px 30px color-mix(in srgb, var(--black) 50%, transparent)",
                minWidth: 170,
                padding: "0.3rem",
              }}
            >
              <button
                type="button"
                className="btn-ghost"
                style={{ width: "100%", justifyContent: "flex-start", fontSize: "0.74rem" }}
                onClick={() => onStageMgr(lane.id)}
              >
                Stage settings…
              </button>
              <button
                type="button"
                className="btn-ghost"
                disabled={laneIndex === 0}
                style={{ width: "100%", justifyContent: "flex-start", fontSize: "0.74rem", opacity: laneIndex === 0 ? 0.4 : 1 }}
                onClick={() => {
                  moveLaneRelative(lane.id, -1);
                  setMenuLaneId(null);
                }}
              >
                ← Move left
              </button>
              <button
                type="button"
                className="btn-ghost"
                disabled={laneIndex === totalLanes - 1}
                style={{ width: "100%", justifyContent: "flex-start", fontSize: "0.74rem", opacity: laneIndex === totalLanes - 1 ? 0.4 : 1 }}
                onClick={() => {
                  moveLaneRelative(lane.id, 1);
                  setMenuLaneId(null);
                }}
              >
                Move right →
              </button>
            </div>
          </>
        ) : null}
      </div>

      {/* cards */}
      <div
        style={{
          flex: 1,
          overflowY: "auto",
          padding: "0.5rem",
          display: "flex",
          flexDirection: "column",
          gap: "0.45rem",
          minHeight: 80,
        }}
      >
        {leads.map((lead) => (
          <LeadCard
            key={lead.id}
            lead={lead}
            selected={selected.has(lead.id)}
            onToggleSelect={onToggleSelect}
            onOpenLead={onOpenLead}
            drag={drag}
            setDrag={setDrag}
          />
        ))}
        <button
          type="button"
          className="btn-ghost"
          onClick={onAddLead}
          style={{ fontSize: "0.72rem", padding: "0.4rem", color: "var(--text-muted)", justifyContent: "flex-start" }}
        >
          ＋ Add lead
        </button>
      </div>
    </div>
  );
}

// ─── lead card ───────────────────────────────────────────────────────────────

function taskDueSoonOf(lead: CrmLead): boolean {
  return Boolean(lead.nextTaskDueAt && lead.nextTaskDueAt <= Date.now() + 86_400_000);
}

function LeadCard({
  lead,
  selected,
  onToggleSelect,
  onOpenLead,
  drag,
  setDrag,
}: {
  lead: CrmLead;
  selected: boolean;
  onToggleSelect: (id: string) => void;
  onOpenLead: (id: string) => void;
  drag: DragState | null;
  setDrag: (d: DragState | null) => void;
}) {
  const taskDueSoon = taskDueSoonOf(lead);
  return (
    <div
      id={`lead-card-${lead.id}`}
      role="button"
      tabIndex={0}
      draggable
      data-lead-id={lead.id}
      aria-label={`Open lead ${lead.name}`}
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", lead.id);
        setDrag({ leadId: lead.id, overLaneId: null, beforeId: null, afterId: null });
      }}
      onDragEnd={() => setDrag(null)}
      onClick={() => onOpenLead(lead.id)}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onOpenLead(lead.id);
        }
      }}
      style={{
        background: selected ? "var(--accent-glow)" : "var(--bg-elevated)",
        border: `1px solid ${selected ? "var(--accent)" : "var(--border)"}`,
        borderRadius: "var(--radius-md)",
        padding: "0.55rem 0.6rem",
        cursor: "grab",
        opacity: drag?.leadId === lead.id ? 0.45 : 1,
        transition: "background var(--transition), border-color var(--transition)",
      }}
    >
      <div style={{ display: "flex", alignItems: "flex-start", gap: "0.4rem" }}>
        <input
          type="checkbox"
          aria-label={`Select ${lead.name}`}
          checked={selected}
          onClick={(e) => e.stopPropagation()}
          onChange={() => onToggleSelect(lead.id)}
          style={{ marginTop: 2, flexShrink: 0 }}
        />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: "flex", alignItems: "center", gap: "0.35rem" }}>
            <span
              style={{
                fontSize: "0.8rem",
                fontWeight: 700,
                color: "var(--text-primary)",
                whiteSpace: "nowrap",
                overflow: "hidden",
                textOverflow: "ellipsis",
              }}
            >
              {lead.name || "Unnamed lead"}
            </span>
            {agentBadge(lead)}
          </div>
          <div style={{ fontSize: "0.68rem", color: "var(--text-muted)", marginTop: 0.15 }}>
            {lead.email || lead.phone || "no contact"}
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: "0.3rem", flexWrap: "wrap", marginTop: "0.3rem" }}>
            {verificationBadge(lead.verificationStatus)}
            {taskDueSoon ? (
              <span className="badge badge-warning" style={{ fontSize: "0.56rem" }}>
                ⏰ {timeAgo(lead.nextTaskDueAt!)}
              </span>
            ) : null}
            {lead.callAttempts > 0 ? (
              <span style={{ fontSize: "0.6rem", color: "var(--text-muted)" }}>{lead.callAttempts} calls</span>
            ) : null}
            {lead.lastContactedAt ? (
              <span style={{ fontSize: "0.6rem", color: "var(--text-muted)" }}>{timeAgo(lead.lastContactedAt)}</span>
            ) : (
              <span style={{ fontSize: "0.6rem", color: "var(--text-muted)" }}>new {timeAgo(lead.createdAt)}</span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

// ─── list view ───────────────────────────────────────────────────────────────

type ListSortKey = "name" | "createdAt" | "updatedAt" | "nextTaskDueAt" | "wonAmount";

function ListView({
  leads,
  lanes,
  users,
  selected,
  onToggleSelect,
  onOpenLead,
  onClearFilters,
  hasFilters,
}: {
  leads: CrmLead[];
  lanes: Lane[];
  users: { id: string; name: string }[];
  selected: Set<string>;
  onToggleSelect: (id: string) => void;
  onOpenLead: (id: string) => void;
  onClearFilters: () => void;
  hasFilters: boolean;
}) {
  const [sort, setSort] = useState<{ key: ListSortKey; dir: 1 | -1 }>({ key: "updatedAt", dir: -1 });
  const sorted = useMemo(() => {
    const arr = [...leads];
    arr.sort((a, b) => {
      const av = a[sort.key] ?? 0;
      const bv = b[sort.key] ?? 0;
      if (typeof av === "string" || typeof bv === "string") {
        return String(av).localeCompare(String(bv)) * sort.dir;
      }
      return ((av as number) - (bv as number)) * sort.dir;
    });
    return arr;
  }, [leads, sort]);

  if (leads.length === 0) {
    return (
      <div style={{ textAlign: "center", padding: "2.5rem", color: "var(--text-muted)", fontSize: "0.8rem" }}>
        {hasFilters ? (
          <>
            No leads match the filters.{" "}
            <button type="button" className="btn-ghost" style={{ fontSize: "0.78rem" }} onClick={onClearFilters}>
              Clear filters
            </button>
          </>
        ) : (
          "No leads yet."
        )}
      </div>
    );
  }

  const th = (key: ListSortKey, label: string) => (
    <th
      style={{ textAlign: "left", padding: "0.5rem 0.6rem", fontSize: "0.66rem", color: "var(--text-muted)", cursor: "pointer", whiteSpace: "nowrap" }}
      onClick={() => setSort((s) => ({ key, dir: s.key === key && s.dir === 1 ? -1 : 1 }))}
    >
      {label} {sort.key === key ? (sort.dir === 1 ? "↑" : "↓") : ""}
    </th>
  );

  return (
    <div style={{ overflowX: "auto", border: "1px solid var(--border)", borderRadius: "var(--radius-card)" }}>
      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.76rem" }}>
        <thead style={{ background: "var(--bg-panel)" }}>
          <tr>
            <th style={{ padding: "0.5rem 0.6rem" }}>
              <input
                type="checkbox"
                aria-label="Select all"
                checked={selected.size > 0 && selected.size === leads.length}
                onChange={(e) => {
                  if (e.target.checked) leads.forEach((l) => !selected.has(l.id) && onToggleSelect(l.id));
                  else leads.forEach((l) => selected.has(l.id) && onToggleSelect(l.id));
                }}
              />
            </th>
            {th("name", "Name")}
            <th style={{ textAlign: "left", padding: "0.5rem 0.6rem", fontSize: "0.66rem", color: "var(--text-muted)" }}>Stage</th>
            <th style={{ textAlign: "left", padding: "0.5rem 0.6rem", fontSize: "0.66rem", color: "var(--text-muted)" }}>Verification</th>
            <th style={{ textAlign: "left", padding: "0.5rem 0.6rem", fontSize: "0.66rem", color: "var(--text-muted)" }}>Agent</th>
            <th style={{ textAlign: "left", padding: "0.5rem 0.6rem", fontSize: "0.66rem", color: "var(--text-muted)" }}>Owner</th>
            {th("nextTaskDueAt", "Next task")}
            <th style={{ textAlign: "left", padding: "0.5rem 0.6rem", fontSize: "0.66rem", color: "var(--text-muted)" }}>Phone</th>
            {th("wonAmount", "Won")}
            {th("createdAt", "Created")}
          </tr>
        </thead>
        <tbody>
          {sorted.map((lead) => {
            const lane = lanes.find((l) => l.id === lead.laneId);
            return (
              <tr
                key={lead.id}
                id={`list-row-${lead.id}`}
                onClick={() => onOpenLead(lead.id)}
                style={{ borderTop: "1px solid var(--border)", cursor: "pointer" }}
                onMouseEnter={(e) => (e.currentTarget.style.background = "var(--bg-hover)")}
                onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}
              >
                <td style={{ padding: "0.5rem 0.6rem" }} onClick={(e) => e.stopPropagation()}>
                  <input
                    type="checkbox"
                    aria-label={`Select ${lead.name}`}
                    checked={selected.has(lead.id)}
                    onChange={() => onToggleSelect(lead.id)}
                  />
                </td>
                <td style={{ padding: "0.5rem 0.6rem", fontWeight: 700, color: "var(--text-primary)", whiteSpace: "nowrap" }}>
                  {lead.name || "Unnamed"}
                  {lead.doNotContact ? (
                    <span className="badge badge-danger" style={{ fontSize: "0.55rem", marginLeft: 6 }}>
                      DNC
                    </span>
                  ) : null}
                </td>
                <td style={{ padding: "0.5rem 0.6rem" }}>
                  <span style={{ display: "inline-flex", alignItems: "center", gap: "0.3rem", color: "var(--text-secondary)" }}>
                    <StageDot color={lane?.color ?? "var(--c-666666)"} size={7} />
                    {lane?.name ?? "—"}
                  </span>
                </td>
                <td style={{ padding: "0.5rem 0.6rem" }}>{verificationBadge(lead.verificationStatus)}</td>
                <td style={{ padding: "0.5rem 0.6rem" }}>{agentBadge(lead) ?? <span style={{ color: "var(--text-muted)" }}>—</span>}</td>
                <td style={{ padding: "0.5rem 0.6rem", color: "var(--text-secondary)" }}>
                  {users.find((u) => u.id === lead.ownerId)?.name ?? "—"}
                </td>
                <td style={{ padding: "0.5rem 0.6rem", color: "var(--text-secondary)", whiteSpace: "nowrap" }}>
                  {lead.nextTaskDueAt ? timeAgo(lead.nextTaskDueAt) : "—"}
                </td>
                <td style={{ padding: "0.5rem 0.6rem", color: "var(--text-secondary)", fontFamily: "var(--font-mono)", fontSize: "0.7rem" }}>
                  {lead.phone || "—"}
                </td>
                <td style={{ padding: "0.5rem 0.6rem", color: lead.wonAmount ? "var(--green-400)" : "var(--text-muted)" }}>
                  {lead.wonAmount ? fmtMoney(lead.wonAmount) : "—"}
                </td>
                <td style={{ padding: "0.5rem 0.6rem", color: "var(--text-muted)", whiteSpace: "nowrap" }}>{timeAgo(lead.createdAt)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

// ─── add lead / import / save view modals ────────────────────────────────────

function AddLeadModal({
  pipeline,
  lanes,
  defaultLaneId,
  onClose,
}: {
  pipeline: Pipeline;
  lanes: Lane[];
  defaultLaneId: string;
  onClose: () => void;
}) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [laneId, setLaneId] = useState(defaultLaneId);
  const [consent, setConsent] = useState(false);
  const [error, setError] = useState("");

  const submit = () => {
    if (!name.trim()) {
      setError("Name is required.");
      return;
    }
    if (!email.trim() && !phone.trim()) {
      setError("Provide at least an email or a phone number.");
      return;
    }
    const lead = createManualLead({
      pipelineId: pipeline.id,
      name: name.trim(),
      email: email.trim(),
      phone: phone.trim(),
      consentSource: "manual",
      consentGranted: consent,
      laneId,
    });
    if (!lead) {
      setError("Could not create the lead (possible duplicate).");
      return;
    }
    toast(`Lead “${lead.name}” added${consent ? " with consent" : " (no consent — agent will not contact)"}`, "success");
    onClose();
  };

  return (
    <Modal title="Add lead" subtitle="Manual entry — consent is recorded honestly, never assumed" onClose={onClose} id="add-lead-modal">
      <Field label="Name" htmlFor="add-lead-name">
        <input id="add-lead-name" className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Full name" autoFocus />
      </Field>
      <Field label="Email" htmlFor="add-lead-email">
        <input id="add-lead-email" className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@example.com" />
      </Field>
      <Field label="Phone" htmlFor="add-lead-phone">
        <input id="add-lead-phone" className="input" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+91…" />
      </Field>
      <Field label="Stage" htmlFor="add-lead-lane">
        <select id="add-lead-lane" className="input" value={laneId} onChange={(e) => setLaneId(e.target.value)}>
          {lanes.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
        </select>
      </Field>
      <label style={{ display: "flex", alignItems: "flex-start", gap: "0.5rem", fontSize: "0.76rem", color: "var(--text-secondary)", cursor: "pointer" }}>
        <input id="add-lead-consent" type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} style={{ marginTop: 2 }} />
        <span>
          This person agreed to be contacted by SMS / call / email. Without consent the agent stays silent — the lead sits in
          the pipeline for manual work only.
        </span>
      </label>
      {error ? <div style={{ color: "var(--rose-500)", fontSize: "0.74rem", marginTop: "0.6rem" }}>{error}</div> : null}
      <div style={{ display: "flex", justifyContent: "flex-end", gap: "0.6rem", marginTop: "1.1rem" }}>
        <button type="button" className="btn-secondary" onClick={onClose}>
          Cancel
        </button>
        <button type="button" className="btn-primary" id="add-lead-submit" onClick={submit}>
          Add lead
        </button>
      </div>
    </Modal>
  );
}

function ImportModal({ pipeline, lanes, onClose }: { pipeline: Pipeline; lanes: Lane[]; onClose: () => void }) {
  const [text, setText] = useState("");
  const [laneId, setLaneId] = useState(lanes[0]?.id ?? "");
  const [consent, setConsent] = useState(false);

  const run = () => {
    const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (lines.length === 0) {
      toast("Paste at least one row (name,email,phone).", "warn");
      return;
    }
    let created = 0;
    let skipped = 0;
    for (const line of lines) {
      if (line.toLowerCase().startsWith("name")) continue; // header row
      const [n, e, p] = line.split(",").map((s) => (s ?? "").trim());
      if (!n && !e && !p) {
        skipped++;
        continue;
      }
      const lead = createManualLead({
        pipelineId: pipeline.id,
        name: n ?? "",
        email: e ?? "",
        phone: p ?? "",
        consentSource: "import",
        consentGranted: consent,
        laneId,
      });
      if (lead) created++;
      else skipped++;
    }
    toast(`Imported ${created} lead${created === 1 ? "" : "s"}${skipped ? `, skipped ${skipped}` : ""}`, created ? "success" : "warn");
    onClose();
  };

  return (
    <Modal title="Import leads" subtitle="One per line: name, email, phone — CSV style" onClose={onClose} width={520} id="import-leads-modal">
      <textarea
        id="import-leads-text"
        className="input"
        rows={8}
        placeholder={"Asha Verma, asha@example.com, +911234567890\nRavi Kumar, ravi@example.com, +919876543210"}
        value={text}
        onChange={(e) => setText(e.target.value)}
        style={{ fontFamily: "var(--font-mono)", fontSize: "0.74rem" }}
      />
      <Field label="Import into stage" htmlFor="import-leads-lane">
        <select id="import-leads-lane" className="input" value={laneId} onChange={(e) => setLaneId(e.target.value)}>
          {lanes.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
        </select>
      </Field>
      <label style={{ display: "flex", alignItems: "flex-start", gap: "0.5rem", fontSize: "0.76rem", color: "var(--text-secondary)", cursor: "pointer" }}>
        <input id="import-consent" type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} style={{ marginTop: 2 }} />
        <span>
          I confirm these people gave contact consent (e.g. ticked a checkbox on your form). Imported leads without consent
          are never contacted by the agent.
        </span>
      </label>
      <div style={{ display: "flex", justifyContent: "flex-end", gap: "0.6rem", marginTop: "1.1rem" }}>
        <button type="button" className="btn-secondary" onClick={onClose}>
          Cancel
        </button>
        <button type="button" className="btn-primary" id="import-leads-run" onClick={run}>
          Import
        </button>
      </div>
    </Modal>
  );
}

function SaveViewModal({
  pipelineId,
  filters,
  onClose,
}: {
  pipelineId: string;
  filters: LeadFilters;
  onClose: () => void;
}) {
  const [name, setName] = useState("");
  const [shared, setShared] = useState(false);
  return (
    <Modal
      title="Save this view"
      subtitle="Stores the current filters for quick access"
      onClose={onClose}
      width={400}
      id="save-view-modal"
    >
      <Field label="View name" htmlFor="save-view-name">
        <input id="save-view-name" className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Hot unverified" autoFocus />
      </Field>
      <label style={{ display: "flex", alignItems: "center", gap: "0.5rem", fontSize: "0.76rem", color: "var(--text-secondary)", cursor: "pointer" }}>
        <input id="save-view-shared" type="checkbox" checked={shared} onChange={(e) => setShared(e.target.checked)} />
        Shared with the team
      </label>
      <div style={{ display: "flex", justifyContent: "flex-end", gap: "0.6rem", marginTop: "1.1rem" }}>
        <button type="button" className="btn-secondary" onClick={onClose}>
          Cancel
        </button>
        <button
          type="button"
          className="btn-primary"
          id="save-view-submit"
          onClick={() => {
            if (!name.trim()) {
              toast("Give the view a name.", "warn");
              return;
            }
            const v = saveView({ pipelineId, name: name.trim(), filters, shared });
            if (shared) toggleViewShared(v.id);
            toast(`View “${v.name}” saved`, "success");
            onClose();
          }}
        >
          Save view
        </button>
      </div>
    </Modal>
  );
}
