"use client";

// Automation — visual drag-and-drop workflow builder (plan §4, §12).
// Three-region editor: node palette · transformed canvas · inspector, with the
// workflow list, guards bar, validation/coverage gate, dry-run simulator and
// the live run trace. All data comes from the store and the graph engine —
// nothing here fabricates runs or transcripts.

import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import type { ChangeEvent, CSSProperties, DragEvent, JSX, PointerEvent as ReactPointerEvent, ReactNode } from "react";

import {
  GROUP_CONNECTED,
  GROUP_NOT_CONNECTED,
  SENTIMENT_ICON,
  WF_COST_PER_TOUCH,
  WF_NODES,
  WF_VARIABLES,
  channelOf,
  groupHandleOf,
  groupLabelsOf,
  makeNode,
  mandatoryPorts,
  nodeDef,
  outcomeGroupOf,
  outputsOf,
  portTone,
  sentimentOf,
  stopHereSet,
  suggestedNextSteps,
  type WfFieldDef,
  type WfNodeDef,
  type WfPortDef,
  type WfPortTone,
} from "./catalog";
import {
  coverageReport,
  estimateWorkflow,
  flowLayout,
  handlerSuggestion,
  resolveOutcomeEdge,
  simulateWalk,
  validateGraph,
  WF_SCENARIO_PACKS,
  type WfIssue,
  type WfScenario,
  type WfScenarioChoice,
} from "./graph";
import {
  addNodeFromHandle,
  applyRecommendedHandler,
  attachString,
  collapsedBranchSize,
  coveredHandles,
  detachString,
  edgePolarityOf,
  groupRatio,
  handlerLabel,
  hiddenNodeKeys,
  insertOnString,
  linearOutline,
  markStopHere,
  migrateGraphV2,
  reclassifyOutcome,
  recommendedHandlerFor,
  renameGroupLabel,
  rerouteString,
  setOutcomeMode,
  stringCounts,
  toggleBranchCollapse,
  unmarkStopHere,
} from "./strings";
import { buildRecipeGraph, recipePreview, WF_RECIPES } from "./recipes";
import {
  classifyReply,
  createBlankWorkflow,
  duplicateWorkflow,
  enrollLead,
  exitRun,
  installRecipe,
  pauseRun,
  publishWorkflow,
  resolveTokenOutcome,
  resumeRun,
  runWorkflowTick,
  workflowEvent,
  workflowStats,
} from "./engine";
import {
  can,
  deleteWorkflow,
  getCrm,
  leadById,
  nodeExecutionsFor,
  nodeExecutionsOf,
  upsertWorkflow,
  useCrm,
  useLanes,
  usePipelines,
  workflowById,
  workflowRunById,
  workflowRunEvents,
  workflowRunsOf,
  workflowsOf,
} from "../pipeline/store";
import { confirmDialog, Modal, timeAgo, toast } from "../pipeline/ui";
import type { Lane, StageKind } from "../pipeline/types";
import type {
  WfCategory,
  WfCoverageGap,
  WfGuardRule,
  WfNode,
  WfNodeKind,
  WfRunStatus,
  WfSimulation,
  WfStatus,
  Workflow,
  WorkflowGraph,
  WorkflowRun,
} from "./types";

// ─── Constants & pure helpers ───────────────────────────────────────────────

const NODE_W = 232;
const CARD_H = 64;
const HEAD_H = 34;
const PORT_H = 22;
const GRID = 10;
const MIN_ZOOM = 0.35;
const MAX_ZOOM = 2;
/** §10 — in-flow rows between the header and the port column when live counts are on. */
const COUNTS_H = 15;
const RATIO_H = 18;
/** Builder canvas — row of branch pills under a branching card. */
const BRANCH_H = 34;
/** Builder canvas — the Triggers row sits at the top of the flow. */
const TRIGGER_ROW_Y = 28;
const TRIGGER_ROW_GAP = 64;

/** §4.1 polarity colours — always paired with line style + icon, never colour alone. */
const TONE_COLOR: Record<WfPortTone, string> = {
  positive: "var(--emerald-500)",
  negative: "var(--rose-500)",
  neutral: "var(--slate-400)",
  timeout: "var(--amber-500)",
  blocked: "var(--rose-400)",
  error: "var(--red-500)",
};

/** §4.1 non-colour cues: dash pattern and icon chip per polarity. */
const TONE_DASH: Record<WfPortTone, string> = {
  positive: "",
  negative: "10 6",
  neutral: "",
  timeout: "2 5",
  blocked: "2 5",
  error: "",
};

const TONE_ICON: Record<WfPortTone, string> = {
  positive: "✓",
  negative: "✗",
  neutral: "◇",
  timeout: "⏱",
  blocked: "⛔",
  error: "⚠",
};

const STATUS_META: Record<WfStatus, { label: string; cls: string }> = {
  draft: { label: "Draft", cls: "badge-neutral" },
  live: { label: "Live", cls: "badge-success" },
  paused: { label: "Paused", cls: "badge-warning" },
  archived: { label: "Archived", cls: "badge-neutral" },
};

const RUN_STATUS_META: Record<WfRunStatus, { label: string; cls: string }> = {
  active: { label: "Active", cls: "badge-accent" },
  waiting: { label: "Waiting", cls: "badge-accent" },
  paused: { label: "Paused", cls: "badge-warning" },
  completed: { label: "Completed", cls: "badge-success" },
  exited: { label: "Exited", cls: "badge-neutral" },
  failed: { label: "Failed", cls: "badge-danger" },
};

const GUARD_EVENT_LABEL: Record<WfGuardRule["event"], string> = {
  stop_dnd: "STOP / DND",
  consent_revoked: "Consent revoked",
  human_takeover: "Human takeover",
  stage_changed: "Stage changed",
  terminal_stage: "Won / Lost stage",
  goal_reached: "Goal reached",
  max_duration: "Max duration",
  budget_exhausted: "Budget exhausted",
};

const PALETTE_GROUPS: { key: WfNodeDef["category"]; label: string }[] = [
  { key: "trigger", label: "Triggers" },
  { key: "channel", label: "Channels" },
  { key: "wait", label: "Waits" },
  { key: "logic", label: "Logic" },
  { key: "crm", label: "CRM" },
  { key: "flow", label: "Flow" },
];

const CATEGORY_OPTIONS: { value: WfCategory; label: string }[] = [
  { value: "nurture", label: "Nurture" },
  { value: "callback", label: "Callback" },
  { value: "speed_to_lead", label: "Speed to lead" },
  { value: "reminder", label: "Reminder" },
  { value: "recovery", label: "Recovery" },
  { value: "custom", label: "Custom" },
];

const DURATION_PRESETS: { label: string; ms: number }[] = [
  { label: "15 m", ms: 15 * 60000 },
  { label: "30 m", ms: 30 * 60000 },
  { label: "1 h", ms: 3600000 },
  { label: "4 h", ms: 4 * 3600000 },
  { label: "1 d", ms: 24 * 3600000 },
  { label: "3 d", ms: 3 * 24 * 3600000 },
  { label: "7 d", ms: 7 * 24 * 3600000 },
];

const CALL_KINDS: WfNodeKind[] = ["channel_call_ai", "channel_call_task"];
const MESSAGE_KINDS: WfNodeKind[] = ["channel_sms", "channel_whatsapp", "channel_email"];

/** Stage names in recipes resolve to lane ids: exact name, then semantic stage kind (§5.1). */
const STAGE_SEMANTIC: Record<string, StageKind> = {
  hot: "open",
  cold: "open",
  contacted: "open",
  "call later": "scheduled",
  "not interested": "parked",
  won: "won",
  lost: "lost",
};

function stageResolver(pipelineId: string): (name: string) => string {
  const lanes: Lane[] = getCrm().lanes.filter((l) => l.pipelineId === pipelineId);
  return (name: string): string => {
    const exact = lanes.find((l) => l.name.toLowerCase() === name.toLowerCase());
    if (exact) return exact.id;
    const kind = STAGE_SEMANTIC[name.toLowerCase()];
    const byKind = kind ? lanes.find((l) => l.stageKind === kind) : undefined;
    return byKind ? byKind.id : "";
  };
}

const snap = (v: number): number => Math.round(v / GRID) * GRID;
const fmtCost = (n: number): string => `₹${n.toFixed(2)}`;

function fmtOffset(ms: number): string {
  const total = Math.round(ms / 60000);
  const d = Math.floor(total / 1440);
  const h = Math.floor((total % 1440) / 60);
  if (d > 0) return `+${d}d ${h}h`;
  if (h > 0) return `+${h}h ${total % 60}m`;
  return `+${total}m`;
}

/** §5.1 — handles shown on a node: Simple mode on channel nodes shows the two
 *  group handles + relevant system ports + detail handles that already carry a
 *  string; Detailed mode shows everything. Geometry always follows this list. */
function visiblePorts(node: WfNode, graph: WorkflowGraph, showSystem = false): WfPortDef[] {
  const outs = outputsOf(node);
  const channel = channelOf(node.kind);
  const mode = node.ui?.outcomeMode ?? "simple";
  if (!channel || mode === "detailed") return outs;
  const attached = new Set(graph.edges.filter((e) => e.from === node.key).map((e) => e.port));
  const systemIds = new Set(["do_not_contact", "blocked", "failed", "task_overdue", "task_skipped"]);
  return outs.filter(
    (p) =>
      p.kind === "group" ||
      p.kind === "otherwise" ||
      (systemIds.has(p.id) && (showSystem || attached.has(p.id) || stopHereSet(node).has(p.id))) ||
      (!systemIds.has(p.id) && p.kind === "detail" && (attached.has(p.id) || stopHereSet(node).has(p.id))),
  );
}

/** §10 — height taken by the live-counts row and the ✓/✗ ratio bar. */
function extraTop(node: WfNode, showCounts: boolean): number {
  return showCounts ? COUNTS_H + (channelOf(node.kind) ? RATIO_H : 0) : 0;
}

/** Top-down flow positions derived from graph topology: Triggers row, then the action chain. */
const flowPosCache = new WeakMap<WorkflowGraph, Map<string, { x: number; y: number }>>();
function flowPosOf(graph: WorkflowGraph): Map<string, { x: number; y: number }> {
  const cached = flowPosCache.get(graph);
  if (cached) return cached;
  const pos = flowLayout(graph, { cardW: NODE_W, cardH: CARD_H, vGap: 92, hGap: 56, branchH: BRANCH_H });
  flowPosCache.set(graph, pos);
  return pos;
}

function posOf(graph: WorkflowGraph, key: string): { x: number; y: number } {
  return flowPosOf(graph).get(key) ?? { x: 0, y: 0 };
}

function nodeHeight(node: WfNode, graph: WorkflowGraph, showSystem = false, showCounts = false): number {
  const outs = visiblePorts(node, graph, showSystem);
  return CARD_H + extraTop(node, showCounts) + (outs.length > 1 ? BRANCH_H : 0);
}

/** Where a string leaves a card: bottom-centre, or the bottom of its branch pill. */
function outPortPos(node: WfNode, portId: string, graph: WorkflowGraph, showSystem = false, showCounts = false): { x: number; y: number } {
  const p = posOf(graph, node.key);
  const outs = visiblePorts(node, graph, showSystem);
  const bodyH = CARD_H + extraTop(node, showCounts);
  if (outs.length <= 1) return { x: p.x + NODE_W / 2, y: p.y + bodyH };
  let idx = outs.findIndex((o) => o.id === portId);
  if (idx < 0) {
    // hidden detail handle: its string draws from the group handle position
    const group = outcomeGroupOf(node, portId);
    idx = group ? outs.findIndex((o) => o.id === groupHandleOf(group)) : -1;
    if (idx < 0) idx = outs.findIndex((o) => o.kind === "otherwise");
    if (idx < 0) idx = outs.length - 1;
  }
  return { x: p.x + portSpreadX(outs.length, Math.max(0, idx)), y: p.y + bodyH + PORT_H };
}

/** Where a string enters a card: top-centre. */
function inPortPos(node: WfNode, graph: WorkflowGraph): { x: number; y: number } {
  const p = posOf(graph, node.key);
  return { x: p.x + NODE_W / 2, y: p.y };
}

/** Horizontal spread of the branch pill row under a branching card (kept in sync with outPortPos). */
function portSpreadX(count: number, index: number): number {
  const spacing = count > 3 ? 70 : 84;
  return NODE_W / 2 + (index + 1 - (count + 1) / 2) * spacing;
}

/** Vertical connector between cards with a soft S-curve (the "+" gap sits on it). */
function edgePath(x1: number, y1: number, x2: number, y2: number): string {
  const dy = Math.max(26, Math.abs(y2 - y1) * 0.45);
  return `M ${x1} ${y1} C ${x1} ${y1 + dy}, ${x2} ${y2 - dy}, ${x2} ${y2}`;
}

/** Card rectangle hit test used while a string is being dragged. */
function nodeAtPt(graph: WorkflowGraph, pt: { x: number; y: number }, showSystem = false, showCounts = false): WfNode | undefined {
  return graph.nodes.find((n) => {
    const p = posOf(graph, n.key);
    return pt.x >= p.x && pt.x <= p.x + NODE_W && pt.y >= p.y && pt.y <= p.y + nodeHeight(n, graph, showSystem, showCounts);
  });
}

function graphSignature(graph: WorkflowGraph): string {
  return JSON.stringify({ nodes: graph.nodes, edges: graph.edges, guards: graph.guards });
}

function toCanvasPt(
  el: HTMLElement | null,
  vp: { x: number; y: number; zoom: number },
  clientX: number,
  clientY: number,
): { x: number; y: number } {
  const rect = el?.getBoundingClientRect();
  if (!rect) return { x: 0, y: 0 };
  return { x: (clientX - rect.left - vp.x) / vp.zoom, y: (clientY - rect.top - vp.y) / vp.zoom };
}

function guardText(g: WfGuardRule): string {
  const act = g.action === "exit" ? "exit" : g.action === "pause" ? "pause" : "skip channel";
  if (g.event === "max_duration") return `Max duration ${g.days ?? 30} d → ${act}`;
  return `${GUARD_EVENT_LABEL[g.event]} → ${act}`;
}

function portLabelOf(kind: WfNodeKind, portId: string): string {
  return nodeDef(kind).outputs.find((p) => p.id === portId)?.label ?? portId.replace(/_/g, " ");
}

// ─── Small presentational helpers (mirrors agent-voice.tsx) ─────────────────

const inputStyle: CSSProperties = {
  width: "100%",
  background: "var(--bg-input, var(--c-0d0d14))",
  border: "1px solid var(--border)",
  borderRadius: 8,
  color: "var(--text-primary)",
  padding: "0.4rem 0.55rem",
  fontSize: "0.76rem",
};

function SubHead({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", margin: "0.9rem 0 0.4rem" }}>
      <div style={{ fontSize: "0.72rem", fontWeight: 800, color: "var(--text-label)", textTransform: "uppercase", letterSpacing: 0.4 }}>{children}</div>
      <div style={{ flex: 1, height: 1, background: "var(--border)" }} />
      {right}
    </div>
  );
}

function Fld({ label, hint, htmlFor, children }: { label: string; hint?: string; htmlFor?: string; children: ReactNode }) {
  return (
    <div style={{ marginBottom: "0.65rem" }}>
      <label htmlFor={htmlFor} style={{ display: "block", fontSize: "0.72rem", fontWeight: 700, color: "var(--text-primary)", marginBottom: "0.2rem" }}>
        {label}
      </label>
      {children}
      {hint ? <div style={{ fontSize: "0.64rem", color: "var(--text-muted)", marginTop: "0.15rem", lineHeight: 1.45 }}>{hint}</div> : null}
    </div>
  );
}

function Note({ children, tone = "muted" }: { children: ReactNode; tone?: "muted" | "warn" | "ok" | "err" }) {
  const color = tone === "warn" ? "var(--amber-500)" : tone === "ok" ? "var(--emerald-500)" : tone === "err" ? "var(--rose-500)" : "var(--text-muted)";
  return <div style={{ fontSize: "0.66rem", color, lineHeight: 1.5 }}>{children}</div>;
}

function Toggle({ id, checked, onChange, label, disabled, title }: { id: string; checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean; title?: string }) {
  return (
    <button
      type="button"
      id={id}
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      title={title}
      onClick={() => onChange(!checked)}
      style={{
        display: "flex",
        alignItems: "center",
        gap: "0.5rem",
        background: "transparent",
        border: "none",
        padding: 0,
        cursor: disabled ? "not-allowed" : "pointer",
        opacity: disabled ? 0.55 : 1,
        fontSize: "0.74rem",
        color: "var(--text-primary)",
        fontWeight: 600,
      }}
    >
      <span
        aria-hidden="true"
        style={{ width: 34, height: 18, borderRadius: 999, background: checked ? "var(--indigo-500)" : "var(--c-33333f)", position: "relative", display: "inline-block", transition: "background .15s" }}
      >
        <span style={{ position: "absolute", top: 2, left: checked ? 18 : 2, width: 14, height: 14, borderRadius: 999, background: "var(--white)", transition: "left .15s" }} />
      </span>
      {label}
    </button>
  );
}

function Chip({ children, onRemove, title }: { children: ReactNode; onRemove?: () => void; title?: string }) {
  return (
    <span className="badge badge-neutral" title={title} style={{ fontSize: "0.62rem", display: "inline-flex", alignItems: "center", gap: "0.3rem" }}>
      {children}
      {onRemove ? (
        <button type="button" onClick={onRemove} aria-label="Remove" style={{ background: "none", border: "none", color: "inherit", cursor: "pointer", padding: 0, fontSize: "0.7rem", lineHeight: 1 }}>
          ×
        </button>
      ) : null}
    </span>
  );
}

function StatusBadge({ status }: { status: WfStatus }) {
  return (
    <span className={`badge ${STATUS_META[status].cls}`} style={{ fontSize: "0.58rem" }}>
      {STATUS_META[status].label}
    </span>
  );
}

function PortPill({ node, port, small }: { node: WfNode; port: WfPortDef; small?: boolean }) {
  const color = TONE_COLOR[port.tone];
  return (
    <span
      style={{
        fontSize: small ? "0.55rem" : "0.6rem",
        fontWeight: 700,
        color,
        borderWidth: 1,
        borderStyle: port.tone === "blocked" ? "dotted" : "solid",
        borderColor: color,
        borderRadius: 999,
        padding: small ? "0.02rem 0.32rem" : "0.06rem 0.42rem",
        whiteSpace: "nowrap",
      }}
      title={`${node.label} · ${port.label}`}
    >
      {port.label}
    </span>
  );
}

// ─── Workflow list view ─────────────────────────────────────────────────────

export function WorkflowBuilder(): JSX.Element {
  useCrm(); // re-render on every store change so runs advance live
  const pipelines = usePipelines();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [recipesOpen, setRecipesOpen] = useState(false);
  const [newName, setNewName] = useState("Untitled workflow");
  const [newPipelineId, setNewPipelineId] = useState("");

  // Real-time engine ticker — runs advance while the builder is open (§11.1).
  useEffect(() => {
    const timer = window.setInterval(() => runWorkflowTick(), 2000);
    return () => window.clearInterval(timer);
  }, []);

  const workflows = workflowsOf();
  const editing = editingId ? workflowById(editingId) : null;
  const pipelineName = (id: string): string => pipelines.find((p) => p.id === id)?.name ?? "unknown pipeline";

  const doCreate = () => {
    const pipelineId = newPipelineId || pipelines[0]?.id || "";
    if (!pipelineId) {
      toast("Create a pipeline first — a workflow targets Pipeline CRM.", "warn");
      return;
    }
    const wf = createBlankWorkflow(pipelineId, newName.trim() || "Untitled workflow");
    setCreateOpen(false);
    setEditingId(wf.id);
    toast(`Workflow “${wf.name}” created as a draft.`, "success");
  };

  const doDuplicate = (wf: Workflow) => {
    const res = duplicateWorkflow(wf.id);
    if (res.ok && res.workflowId) {
      toast("Workflow duplicated as a draft.", "success");
      setEditingId(res.workflowId);
    } else {
      toast(res.error ?? "Could not duplicate.", "error");
    }
  };

  const doDelete = async (wf: Workflow) => {
    const ok = await confirmDialog(`Delete “${wf.name}”? Its runs and traces are removed too. This cannot be undone.`, {
      title: "Delete workflow",
      confirmLabel: "Delete",
      danger: true,
    });
    if (!ok) return;
    deleteWorkflow(wf.id);
    toast("Workflow deleted.", "info");
  };

  const doInstallRecipe = (key: string, name: string) => {
    const pipelineId = newPipelineId || pipelines[0]?.id || "";
    if (!pipelineId) {
      toast("Create a pipeline first — a workflow targets Pipeline CRM.", "warn");
      return;
    }
    const res = installRecipe(pipelineId, key, name);
    if (res.ok && res.workflowId) {
      setRecipesOpen(false);
      setEditingId(res.workflowId);
      toast("Recipe installed as a draft — review, simulate, then publish.", "success");
    } else {
      toast(res.error ?? "Could not install recipe.", "error");
    }
  };

  if (editing) {
    return <Editor key={editing.id} wf={editing} onBack={() => setEditingId(null)} />;
  }

  return (
    <>
      <div className="card animate-fade-up" style={{ padding: "1.25rem" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.75rem", marginBottom: "1rem", flexWrap: "wrap" }}>
          <div>
            <h2 style={{ fontSize: "0.9375rem", fontWeight: 700, color: "var(--text-primary)" }}>Workflows</h2>
            <Note>
              Target · Pipeline CRM. Drags, branches and sends are simulated locally — nothing leaves this browser until a workflow is live.
            </Note>
          </div>
          <div style={{ display: "flex", gap: "0.5rem" }}>
            <button type="button" className="btn-secondary" id="wf-from-recipe" style={{ fontSize: "0.75rem" }} onClick={() => setRecipesOpen(true)}>
              From recipe
            </button>
            <button type="button" className="btn-primary" id="wf-new-workflow" style={{ fontSize: "0.75rem" }} onClick={() => setCreateOpen(true)}>
              + New workflow
            </button>
          </div>
        </div>

        {workflows.length === 0 ? (
          <div style={{ padding: "2.5rem 1rem", textAlign: "center", border: "1px dashed var(--border)", borderRadius: "var(--radius-md)" }}>
            <div style={{ fontSize: "0.82rem", color: "var(--text-secondary)", marginBottom: "0.75rem" }}>No workflows yet.</div>
            <button type="button" className="btn-primary" id="wf-empty-create" style={{ fontSize: "0.75rem" }} onClick={() => setCreateOpen(true)}>
              Create your first workflow
            </button>
          </div>
        ) : (
          <div style={{ display: "grid", gap: "0.6rem" }}>
            {workflows.map((wf) => {
              const stats = workflowStats(wf.id);
              const runs = workflowRunsOf({ workflowId: wf.id });
              const ended = runs.filter((r) => r.endedAt !== null);
              const goals = ended.filter((r) => r.goalReached).length;
              return (
                <div
                  key={wf.id}
                  id={`wf-card-${wf.id}`}
                  style={{ border: "1px solid var(--border)", borderRadius: "var(--radius-md)", padding: "0.85rem 1rem", display: "flex", alignItems: "center", gap: "1rem", flexWrap: "wrap" }}
                >
                  <div style={{ flex: 1, minWidth: 220 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
                      <span style={{ fontWeight: 700, fontSize: "0.85rem", color: "var(--text-primary)" }}>{wf.name}</span>
                      <StatusBadge status={wf.status} />
                      <span className="badge badge-neutral" style={{ fontSize: "0.55rem" }}>
                        {CATEGORY_OPTIONS.find((c) => c.value === wf.category)?.label ?? wf.category}
                      </span>
                      {wf.publishedGraph ? (
                        <span className="badge badge-neutral" style={{ fontSize: "0.55rem" }}>
                          v{wf.version}
                        </span>
                      ) : null}
                    </div>
                    <div style={{ fontSize: "0.66rem", color: "var(--text-muted)", marginTop: "0.25rem" }}>
                      <Chip title="Target: Pipeline CRM">Target · Pipeline CRM · {pipelineName(wf.pipelineId)}</Chip>
                    </div>
                    <div style={{ fontSize: "0.66rem", color: "var(--text-muted)", marginTop: "0.35rem" }} id={`wf-stats-${wf.id}`}>
                      {stats.activeRuns} active · goal rate {goals}/{ended.length} · {Object.keys(stats.nodeCounts).length} nodes in trace ·{" "}
                      {fmtCost(stats.costTotal)} spent · updated {timeAgo(wf.updatedAt)}
                    </div>
                  </div>
                  <div style={{ display: "flex", gap: "0.45rem" }}>
                    <button type="button" className="btn-primary" id={`wf-edit-${wf.id}`} style={{ fontSize: "0.7rem", padding: "0.35rem 0.8rem" }} onClick={() => setEditingId(wf.id)}>
                      Edit
                    </button>
                    <button type="button" className="btn-secondary" id={`wf-duplicate-${wf.id}`} style={{ fontSize: "0.7rem", padding: "0.35rem 0.7rem" }} onClick={() => doDuplicate(wf)}>
                      Duplicate
                    </button>
                    <button type="button" className="btn-danger" id={`wf-delete-${wf.id}`} style={{ fontSize: "0.7rem", padding: "0.35rem 0.7rem" }} onClick={() => void doDelete(wf)}>
                      Delete
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {createOpen ? (
        <Modal
          id="wf-create-modal"
          title="New workflow"
          subtitle="Blank workflow targeting Pipeline CRM"
          width={460}
          onClose={() => setCreateOpen(false)}
          footer={
            <>
              <button type="button" className="btn-secondary" id="wf-create-cancel" onClick={() => setCreateOpen(false)}>
                Cancel
              </button>
              <button type="button" className="btn-primary" id="wf-create-submit" onClick={doCreate}>
                Create draft
              </button>
            </>
          }
        >
          <Fld label="Name" htmlFor="wf-create-name">
            <input id="wf-create-name" style={inputStyle} value={newName} onChange={(e) => setNewName(e.target.value)} />
          </Fld>
          <Fld label="Target pipeline" hint="The workflow acts on leads in this pipeline (Target: Pipeline CRM)." htmlFor="wf-create-pipeline">
            <select id="wf-create-pipeline" style={inputStyle} value={newPipelineId || pipelines[0]?.id || ""} onChange={(e) => setNewPipelineId(e.target.value)}>
              {pipelines.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </Fld>
        </Modal>
      ) : null}

      {recipesOpen ? (
        <Modal id="wf-recipe-modal" title="Recipe gallery" subtitle="Ready-made workflows — every scenario wired, 100 % coverage" width={720} onClose={() => setRecipesOpen(false)}>
          <Fld label="Target pipeline" htmlFor="wf-recipe-pipeline">
            <select id="wf-recipe-pipeline" style={inputStyle} value={newPipelineId || pipelines[0]?.id || ""} onChange={(e) => setNewPipelineId(e.target.value)}>
              {pipelines.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </Fld>
          <div style={{ display: "grid", gap: "0.65rem", marginTop: "0.75rem" }}>
            {WF_RECIPES.map((recipe) => {
              const pid = newPipelineId || pipelines[0]?.id || "";
              const graph = pid ? buildRecipeGraph(recipe.key, stageResolver(pid)) : null;
              const preview = graph ? recipePreview(graph) : null;
              return (
                <div key={recipe.key} id={`wf-recipe-card-${recipe.key}`} style={{ border: "1px solid var(--border)", borderRadius: "var(--radius-md)", padding: "0.85rem 1rem" }}>
                  <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: "0.75rem" }}>
                    <div>
                      <div style={{ fontSize: "0.82rem", fontWeight: 800, color: "var(--text-primary)" }}>{recipe.name}</div>
                      <div style={{ fontSize: "0.68rem", color: "var(--text-secondary)", lineHeight: 1.5, marginTop: "0.2rem", maxWidth: 460 }}>{recipe.description}</div>
                      <div style={{ fontSize: "0.64rem", color: "var(--text-muted)", marginTop: "0.35rem" }} id={`wf-recipe-preview-${recipe.key}`}>
                        {preview ? `${preview.nodes} nodes · ${fmtCost(preview.costPerLead)} / lead` : "Select a pipeline to preview"}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="btn-primary"
                      id={`wf-recipe-${recipe.key}`}
                      style={{ fontSize: "0.7rem", padding: "0.35rem 0.8rem" }}
                      disabled={!pid}
                      onClick={() => doInstallRecipe(recipe.key, recipe.name)}
                    >
                      Install
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </Modal>
      ) : null}
    </>
  );
}

// ─── Canvas editor ──────────────────────────────────────────────────────────

type Sel = { t: "node"; key: string } | { t: "edge"; id: string } | null;
type DrawerTab = "validate" | "simulate" | "runs";

export function Editor({ wf, onBack }: { wf: Workflow; onBack: () => void }): JSX.Element {
  const db = useCrm();
  const lanes = useLanes(wf.pipelineId);
  const canvasRef = useRef<HTMLDivElement | null>(null);
  const graphRef = useRef<WorkflowGraph>(wf.graph);
  const vpRef = useRef({ x: 0, y: 0, zoom: 1 });
  const panRef = useRef<{ sx: number; sy: number; vx: number; vy: number } | null>(null);
  const dragRef = useRef<{ key: string; sx: number; sy: number; ox: number; oy: number } | null>(null);
  /** Where the current string drag started, and which handle began it (click vs drag). */
  const linkStartRef = useRef<{ x: number; y: number; origin: "plus" | "pill" } | null>(null);

  const [graph, setGraphState] = useState<WorkflowGraph>(() => JSON.parse(JSON.stringify(wf.graph)) as WorkflowGraph);
  const [meta, setMeta] = useState(() => ({
    name: wf.name,
    description: wf.description,
    category: wf.category,
    entry: { ...wf.entry, audienceTags: [...wf.entry.audienceTags] },
    settings: { ...wf.settings },
  }));
  const [dirty, setDirty] = useState(false);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [sel, setSel] = useState<Sel>(null);
  /** §5.2 — a string being pulled from a "+" / port handle (drag-to-connect). */
  const [linkSrc, setLinkSrc] = useState<{ from: string; port: string; origin: "plus" | "pill"; sx: number; sy: number } | null>(null);
  const [linkPos, setLinkPos] = useState<{ x: number; y: number } | null>(null);
  /** PS-4 — validity feedback while a string is being dragged. */
  const [linkHover, setLinkHover] = useState<{ ok: boolean; message: string } | null>(null);
  /** §5.2 — a string's end being dragged to another node (re-route / detach). */
  const [edgeDrag, setEdgeDrag] = useState<{ edgeId: string; sx: number; sy: number } | null>(null);
  const [edgeDragPos, setEdgeDragPos] = useState<{ x: number; y: number } | null>(null);
  /** §5.2 — right-click menu on a handle. */
  const [ctxMenu, setCtxMenu] = useState<{ nodeKey: string; portId: string; clientX: number; clientY: number } | null>(null);
  /** Builder canvas — per-card "…" step menu. */
  const [stepMenu, setStepMenu] = useState<{ nodeKey: string; clientX: number; clientY: number } | null>(null);
  /** Builder canvas — the Triggers row's "+ Add New Trigger" menu. */
  const [triggerMenu, setTriggerMenu] = useState<{ clientX: number; clientY: number } | null>(null);
  /** §14 — delete with attached strings: bridge / detach all / cancel. */
  const [pendingDelete, setPendingDelete] = useState<WfNode | null>(null);
  /** PS-16 — screen-reader announcements for branch state. */
  const [announce, setAnnounce] = useState("");
  const [lastFocus, setLastFocus] = useState<{ nodeKey: string; fieldKey: string } | null>(null);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [drawer, setDrawer] = useState<DrawerTab | null>(null);
  /** PS-3/§5.2 — the "+" quick-add menu: create a node and attach its string in one step.
   *  `edgeId` marks midpoint-insert (PS-5) instead of handle-attach. */
  const [quickAdd, setQuickAdd] = useState<{ nodeKey: string; portId: string; edgeId?: string; at?: { x: number; y: number }; clientX: number; clientY: number } | null>(null);
  /** PS-3 — quick-add menu search + keyboard cursor over the flat item list. */
  const [qaQuery, setQaQuery] = useState("");
  const [qaIdx, setQaIdx] = useState(0);
  /** §5.2/§5.3 — quick-add modes: pick a step, or attach the string to an existing node. */
  const [qaMode, setQaMode] = useState<"add" | "attach">("add");
  /** §5.4 — legend highlight-by-polarity. */
  const [highlightTone, setHighlightTone] = useState<WfPortTone | null>(null);
  /** §5.4 — faint positive / negative lane bands behind branches. */
  const [laneBands, setLaneBands] = useState(false);
  /** §5.1 — system ports (blocked / error / do-not-contact) stay hidden unless asked for. */
  const [showSystemPorts, setShowSystemPorts] = useState(false);
  /** PS-17 — undo/redo history (one entry per content mutation). */
  const [history, setHistory] = useState<{ undo: WorkflowGraph[]; redo: WorkflowGraph[] }>({ undo: [], redo: [] });
  const [showCounts, setShowCounts] = useState(false);
  const [linearView, setLinearView] = useState(false);
  const [publishAck, setPublishAck] = useState(false);
  // simulator
  const [simPackId, setSimPackId] = useState<string>(WF_SCENARIO_PACKS[0]?.id ?? "");
  const [simLeadId, setSimLeadId] = useState("");
  const [simManual, setSimManual] = useState<WfScenarioChoice[]>([]);
  const [simManualKind, setSimManualKind] = useState<WfNodeKind>("channel_sms");
  const [simManualPort, setSimManualPort] = useState("delivered");
  /** §9.4 — manual mode: pick ✓ / ✗ (or a detail outcome) per channel node. */
  const [simNodeChoices, setSimNodeChoices] = useState<Record<string, string>>({});
  const [simResult, setSimResult] = useState<WfSimulation | null>(null);
  // runs
  const [runFilter, setRunFilter] = useState<WfRunStatus | "all">("all");
  const [openRunId, setOpenRunId] = useState<string | null>(null);
  const [enrollLeadId, setEnrollLeadId] = useState("");
  const [pauseReason, setPauseReason] = useState("");
  const [exitReason, setExitReason] = useState("");
  const [outcomePort, setOutcomePort] = useState("");
  const [replyText, setReplyText] = useState("");
  // audience tags
  const [tagInput, setTagInput] = useState("");

  const vp = useMemo(() => graph.viewport ?? { x: 0, y: 0, zoom: 1 }, [graph.viewport]);
  // Refs mirror state for the imperative DOM handlers (wheel, pointer capture).
  useEffect(() => {
    graphRef.current = graph;
  }, [graph]);
  useEffect(() => {
    vpRef.current = vp;
  }, [vp]);

  /** PS-17 — every content mutation is one undo step (viewport/drag updates bypass this). */
  const applyGraph = (fn: (g: WorkflowGraph) => WorkflowGraph): void => {
    setHistory((h) => ({ undo: [...h.undo.slice(-49), graphRef.current], redo: [] }));
    setGraphState(fn);
    setDirty(true);
  };

  // §7 — run the v1 → v2 migration once on load; when it changed anything the
  // migrated graph is applied immediately so autosave persists it.
  useEffect(() => {
    const res = migrateGraphV2(graphRef.current);
    if (res.converted > 0 || res.collapsed > 0 || res.graph.schemaVersion !== graphRef.current.schemaVersion) {
      applyGraph(() => res.graph);
    }
  }, []);
  const undo = (): void => {
    if (!history.undo.length) return;
    const prev = history.undo[history.undo.length - 1];
    setHistory({ undo: history.undo.slice(0, -1), redo: [...history.redo, graph] });
    // keep the current camera — undo restores content, not the viewport
    setGraphState({ ...prev, viewport: graphRef.current.viewport });
    setDirty(true);
    toast("Undone", "info");
  };
  const redo = (): void => {
    if (!history.redo.length) return;
    const next = history.redo[history.redo.length - 1];
    setHistory({ undo: [...history.undo, graph], redo: history.redo.slice(0, -1) });
    setGraphState({ ...next, viewport: graphRef.current.viewport });
    setDirty(true);
    toast("Redone", "info");
  };
  const patchMeta = (patch: Partial<typeof meta>): void => {
    setMeta((m) => ({ ...m, ...patch }));
    setDirty(true);
  };

  // Debounced autosave (~800 ms) — the draft is the source of truth.
  useEffect(() => {
    if (!dirty) return;
    const timer = window.setTimeout(() => {
      const latest = workflowById(wf.id);
      if (!latest) return;
      upsertWorkflow({
        ...latest,
        name: meta.name,
        description: meta.description,
        category: meta.category,
        entry: meta.entry,
        settings: meta.settings,
        graph: graphRef.current,
      });
      setDirty(false);
      setSavedAt(Date.now());
    }, 800);
    return () => window.clearTimeout(timer);
  }, [dirty, meta, graph, wf.id]);

  const saveNow = (): Workflow | null => {
    const latest = workflowById(wf.id);
    if (!latest) return null;
    const next: Workflow = {
      ...latest,
      name: meta.name,
      description: meta.description,
      category: meta.category,
      entry: meta.entry,
      settings: meta.settings,
      graph: graphRef.current,
    };
    upsertWorkflow(next);
    setDirty(false);
    setSavedAt(Date.now());
    return next;
  };

  // ── derived data ──
  const nodesByKey = useMemo(() => new Map(graph.nodes.map((n) => [n.key, n])), [graph]);
  const issues = useMemo(() => validateGraph(graph), [graph]);
  const cov = useMemo(() => coverageReport(graph), [graph]);
  const est = useMemo(() => estimateWorkflow(graph), [graph]);
  const errorCount = issues.filter((i) => i.severity === "error").length;
  const selectedNode: WfNode | null = sel && sel.t === "node" ? nodesByKey.get(sel.key) ?? null : null;
  const selectedEdge = sel && sel.t === "edge" ? graph.edges.find((e) => e.id === sel.id) ?? null : null;
  const activeFocus = lastFocus && selectedNode && lastFocus.nodeKey === selectedNode.key ? lastFocus.fieldKey : null;
  const hasDraftChanges = wf.publishedGraph ? graphSignature(graph) !== graphSignature(wf.publishedGraph) : false;
  const pipelineLeads = db.leads.filter((l) => l.pipelineId === wf.pipelineId);
  const runs = workflowRunsOf({ workflowId: wf.id });
  const openRun = openRunId ? workflowRunById(openRunId) : null;

  // ── §10 overlay: per-string volumes and ✓/✗ ratios (recorded runs only) ──
  const execs = nodeExecutionsFor(wf.id);
  const strCounts = stringCounts(graph, execs);
  /** §9.4 — strings traversed by the last simulation, for the animated path. */
  const simEdgeIds = useMemo(() => {
    if (!simResult) return new Set<string>();
    if (simResult.edgeIds?.length) return new Set(simResult.edgeIds);
    const ids = new Set<string>();
    for (let i = 0; i < simResult.steps.length - 1; i++) {
      const a = simResult.steps[i];
      const b = simResult.steps[i + 1];
      const nodeA = nodesByKey.get(a.nodeKey);
      if (!nodeA || !a.port) continue;
      const res = resolveOutcomeEdge(graph, nodeA, a.port);
      if (res.edge && res.edge.to === b.nodeKey) ids.add(res.edge.id);
    }
    return ids;
  }, [simResult, graph, nodesByKey]);
  /** §9.4 — nodes on the simulated path (glow ring). */
  const simNodeIds = useMemo(() => (simResult ? new Set(simResult.steps.map((s) => s.nodeKey)) : new Set<string>()), [simResult]);
  /** §5.4 — nodes folded away behind collapsed strings. */
  const hidden = useMemo(() => hiddenNodeKeys(graph), [graph]);

  const labelOfKey = (key: string): string => {
    const d = nodesByKey.get(key);
    if (d) return d.label;
    const p = wf.publishedGraph?.nodes.find((n) => n.key === key);
    return p ? p.label : key;
  };

  // ── "+" quick-add & string actions (PS-3 / PS-5, §4.4, §19.6) ──
  /** PS-3 — quick-add menu model: search + "Suggested" + category sections (§5.3). */
  const qaModel = useMemo(() => {
    const q = qaQuery.trim().toLowerCase();
    const match = (k: WfNodeKind): boolean => {
      const d = nodeDef(k);
      return !q || d.label.toLowerCase().includes(q) || d.blurb.toLowerCase().includes(q);
    };
    const srcNode = quickAdd ? nodesByKey.get(quickAdd.nodeKey) : null;
    const suggested = quickAdd && srcNode && !quickAdd.edgeId ? suggestedNextSteps(srcNode, quickAdd.portId).filter(match) : [];
    const categories = PALETTE_GROUPS.filter((g) => g.key !== "trigger")
      .map((g) => ({
        title: g.label,
        items: (Object.keys(WF_NODES) as WfNodeKind[]).filter((k) => nodeDef(k).category === g.key && match(k)),
      }))
      .filter((g) => g.items.length > 0);
    const flat: { kind: WfNodeKind; id: string }[] = [
      ...suggested.map((kind) => ({ kind, id: `sug-${kind}` })),
      ...categories.flatMap((g) => g.items.map((kind) => ({ kind, id: kind }))),
    ];
    return { suggested, categories, flat };
  }, [qaQuery, quickAdd, nodesByKey]);

  /** §5.2/§5.3 — "Attach to existing…" candidates with inline validity (PS-19). */
  const qaAttachModel = useMemo(() => {
    const q = qaQuery.trim().toLowerCase();
    return graph.nodes
      .filter((n) => n.key !== quickAdd?.nodeKey && (!q || n.label.toLowerCase().includes(q) || nodeDef(n.kind).label.toLowerCase().includes(q)))
      .map((n) => {
        if (!quickAdd) return { key: n.key, label: n.label, ok: false, reason: "unavailable" };
        if (nodeDef(n.kind).category === "trigger") return { key: n.key, label: n.label, ok: false, reason: "triggers cannot be targets" };
        if (graph.edges.some((ed) => ed.from === quickAdd.nodeKey && ed.port === quickAdd.portId && ed.to === n.key)) {
          return { key: n.key, label: n.label, ok: false, reason: "already connected" };
        }
        return { key: n.key, label: n.label, ok: true, reason: undefined };
      });
  }, [qaQuery, quickAdd, graph.nodes, graph.edges]);

  const openQuickAdd = (node: WfNode, portId: string, at?: { x: number; y: number }, clientX?: number, clientY?: number, mode: "add" | "attach" = "add"): void => {
    const rect = canvasRef.current?.getBoundingClientRect();
    const v = vpRef.current;
    const nodePos = posOf(graphRef.current, node.key);
    const cx = clientX ?? (rect ? rect.left + v.x + (nodePos.x + NODE_W + 40) * v.zoom : nodePos.x + NODE_W + 40);
    const cy = clientY ?? (rect ? rect.top + v.y + (nodePos.y + 60) * v.zoom : nodePos.y + 60);
    setQaQuery("");
    setQaIdx(0);
    setQaMode(mode);
    setQuickAdd({ nodeKey: node.key, portId, at, clientX: cx, clientY: cy });
    const label = portLabelOf(node.kind, portId);
    const wired = graphRef.current.edges.some((ed) => ed.from === node.key && ed.port === portId);
    setAnnounce(`${label} branch — ${wired ? "string attached" : "no next step attached"}. Choose a next step.`);
  };

  const quickAddNode = (kind: WfNodeKind): void => {
    if (!quickAdd) return;
    const src = nodesByKey.get(quickAdd.nodeKey);
    // §5.3 — right of the source node (or exactly where the "+" was dropped)
    const at = quickAdd.at ?? { x: snap((src?.x ?? 0) + 260), y: snap((src?.y ?? 0) + 140) };
    // A handle that already carries a string inserts the step into it (PS-5) —
    // "Add step after X" on a wired handle means between X and its target.
    const existingEdge = quickAdd.edgeId ?? graph.edges.find((e) => e.from === quickAdd.nodeKey && e.port === quickAdd.portId)?.id;
    const res = existingEdge
      ? insertOnString(graph, existingEdge, kind, at)
      : addNodeFromHandle(graph, quickAdd.nodeKey, quickAdd.portId, kind, at);
    setQuickAdd(null);
    if (!res.ok || !res.graph) {
      toast(res.error ?? "Could not add the step.", "warn");
      return;
    }
    applyGraph(() => res.graph);
    const created = res.graph.nodes[res.graph.nodes.length - 1];
    setSel({ t: "node", key: created.key });
    toast("Step added and connected.", "success");
    setAnnounce(`Step added after ${portLabelOf(src?.kind ?? "merge", quickAdd.portId)} — string attached.`);
  };

  /** §5.2 — attach the handle's string to a node that already exists. */
  const quickAddAttach = (targetKey: string): void => {
    if (!quickAdd) return;
    const res = attachString(graph, quickAdd.nodeKey, quickAdd.portId, targetKey);
    const label = nodesByKey.get(targetKey)?.label ?? targetKey;
    setQuickAdd(null);
    if (!res.ok) {
      toast(res.error ?? "Cannot attach that string.", "warn");
      return;
    }
    applyGraph(() => res.graph);
    toast(`String attached to ${label}.`, "success");
    setAnnounce(`String attached to ${label}.`);
  };

  /** §5.3 — insert the scenario-catalog handler for a handle, wired end to end. */
  const insertRecommendedHandler = (nodeKey: string, portId: string, at?: { x: number; y: number }): void => {
    const src = nodesByKey.get(nodeKey);
    if (!src) return;
    const key = recommendedHandlerFor(src, portId);
    const res = applyRecommendedHandler(graph, nodeKey, portId, at);
    if (!res.ok) {
      toast(res.error ?? "Could not insert the handler.", "warn");
      return;
    }
    applyGraph(() => res.graph);
    toast(`“${handlerLabel(key)}” inserted and connected.`, "success");
    setAnnounce(`Recommended handler inserted after ${portLabelOf(src.kind, portId)} — every branch is attached.`);
  };

  /** §5.3 — quick-add menu entry point. */
  const quickAddRecommendedHandler = (): void => {
    if (!quickAdd) return;
    const { nodeKey, portId, at } = quickAdd;
    setQuickAdd(null);
    insertRecommendedHandler(nodeKey, portId, at);
  };

  const toggleStopHere = (nodeKey: string, portId: string): void => {
    const node = nodesByKey.get(nodeKey);
    if (!node) return;
    const on = stopHereSet(node).has(portId);
    applyGraph((g) => (on ? unmarkStopHere(g, nodeKey, portId) : markStopHere(g, nodeKey, portId)));
    toast(on ? "“Stop here” cleared — attach a string or handler." : `“${portId.replace(/_/g, " ")}” set to Stop here — counts as handled.`, "success");
  };

  const setMode = (nodeKey: string, mode: "simple" | "detailed"): void => {
    applyGraph((g) => setOutcomeMode(g, nodeKey, mode));
  };

  // ── keyboard ──
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      const typing = !!t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable);
      if (e.key === "Escape") {
        if (linkSrc || edgeDrag) {
          setLinkSrc(null);
          setLinkPos(null);
          setLinkHover(null);
          setEdgeDrag(null);
          setEdgeDragPos(null);
          toast("String drag cancelled.", "info");
          return;
        }
        setSel(null);
        return;
      }
      if (e.key === "Delete" || e.key === "Backspace") {
        if (typing || !sel) return;
        e.preventDefault();
        if (sel.t === "node") {
          const node = graphRef.current.nodes.find((n) => n.key === sel.key);
          if (node) requestRemoveNode(node);
        } else {
          applyGraph((g) => ({ ...g, edges: g.edges.filter((ed) => ed.id !== sel.id) }));
          toast("Connection removed — Ctrl+Z to undo.", "info");
          setAnnounce("String removed.");
        }
        setSel(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // ── zoom around the cursor (native listener: React wheel is passive) ──
  useEffect(() => {
    const el = canvasRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const v = vpRef.current;
      const factor = e.deltaY < 0 ? 1.1 : 1 / 1.1;
      const zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, v.zoom * factor));
      const cx = e.clientX - rect.left;
      const cy = e.clientY - rect.top;
      setGraphState((g) => ({
        ...g,
        viewport: { x: cx - ((cx - v.x) / v.zoom) * zoom, y: cy - ((cy - v.y) / v.zoom) * zoom, zoom },
      }));
      setDirty(true);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  // ── undo / redo + quick-add keyboard (PS-17, PS-16) ──
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable)) return;
      const mod = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();
      if (mod && k === "z" && !e.shiftKey) {
        e.preventDefault();
        undo();
      } else if (mod && (k === "y" || (k === "z" && e.shiftKey))) {
        e.preventDefault();
        redo();
      } else if (e.key === "Escape") {
        setQuickAdd(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // ── edge linking ──
  useEffect(() => {
    if (!linkSrc) return;
    const move = (e: PointerEvent) => {
      const pt = toCanvasPt(canvasRef.current, vpRef.current, e.clientX, e.clientY);
      setLinkPos(pt);
      // PS-4 — live validity feedback while the string is being pulled.
      const g = graphRef.current;
      const target = nodeAtPt(g, pt, showSystemPorts, showCounts);
      if (!target) {
        setLinkHover(null);
      } else if (target.key === linkSrc.from) {
        setLinkHover({ ok: false, message: "A node cannot connect to itself." });
      } else if (nodeDef(target.kind).category === "trigger") {
        setLinkHover({ ok: false, message: "Trigger nodes can only be starting points — pick a step node." });
      } else if (g.edges.some((ed) => ed.from === linkSrc.from && ed.port === linkSrc.port && ed.to === target.key)) {
        setLinkHover({ ok: false, message: "Already connected — that string exists." });
      } else {
        setLinkHover({ ok: true, message: `Attach to ${target.label}` });
      }
    };
    const up = (e: PointerEvent) => {
      setLinkSrc(null);
      setLinkPos(null);
      setLinkHover(null);
      const pt = toCanvasPt(canvasRef.current, vpRef.current, e.clientX, e.clientY);
      const g = graphRef.current;
      const target = nodeAtPt(g, pt, showSystemPorts, showCounts);
      const start = linkStartRef.current;
      const moved = start ? Math.hypot(e.clientX - start.x, e.clientY - start.y) : 99;
      if (moved < 6) {
        // click (no drag) on a handle or "+" → quick-add menu near the handle,
        // new node placed right/below the source (§5.3)
        setQaQuery("");
        setQaIdx(0);
        setQuickAdd({ nodeKey: linkSrc.from, portId: linkSrc.port, at: undefined, clientX: e.clientX, clientY: e.clientY });
        return;
      }
      if (!target) {
        // PS-4 — dragging the "+" to empty canvas opens the quick-add at the drop point
        setQaQuery("");
        setQaIdx(0);
        setQuickAdd({ nodeKey: linkSrc.from, portId: linkSrc.port, at: { x: snap(pt.x), y: snap(pt.y) }, clientX: e.clientX, clientY: e.clientY });
        return;
      }
      if (target.key === linkSrc.from) {
        toast("A node cannot connect to itself.", "warn");
        return;
      }
      const source = g.nodes.find((n) => n.key === linkSrc.from);
      if (!source || !outputsOf(source).some((p) => p.id === linkSrc.port)) {
        toast("That outcome port no longer exists.", "warn");
        return;
      }
      if (g.edges.some((ed) => ed.from === linkSrc.from && ed.port === linkSrc.port && ed.to === target.key)) {
        toast("Already connected — that edge exists.", "warn");
        return;
      }
      const attached = attachString(g, linkSrc.from, linkSrc.port, target.key);
      if (!attached.ok || !attached.edgeId) {
        toast(attached.error ?? "Cannot attach that string.", "warn");
        return;
      }
      applyGraph(() => attached.graph);
      setDirty(true);
      toast(`Connected ${source.label} · ${portLabelOf(source.kind, linkSrc.port)} → ${target.label}.`, "success");
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
  }, [linkSrc, showCounts, showSystemPorts]);

  // ── §5.2 — drag a string's end to re-route it; drop on empty canvas detaches ──
  useEffect(() => {
    if (!edgeDrag) return;
    const move = (e: PointerEvent) => {
      const pt = toCanvasPt(canvasRef.current, vpRef.current, e.clientX, e.clientY);
      setEdgeDragPos(pt);
      const g = graphRef.current;
      const target = nodeAtPt(g, pt, showSystemPorts, showCounts);
      const edge = g.edges.find((ed) => ed.id === edgeDrag.edgeId);
      if (!target || !edge) {
        setLinkHover(null);
      } else if (target.key === edge.from) {
        setLinkHover({ ok: false, message: "A string cannot loop a node into itself." });
      } else if (nodeDef(target.kind).category === "trigger") {
        setLinkHover({ ok: false, message: "Strings cannot point at trigger nodes." });
      } else if (target.key === edge.to) {
        setLinkHover({ ok: false, message: "Already attached to this node." });
      } else {
        setLinkHover({ ok: true, message: `Re-route to ${target.label}` });
      }
    };
    const up = (e: PointerEvent) => {
      const g = graphRef.current;
      const edge = g.edges.find((ed) => ed.id === edgeDrag.edgeId);
      const moved = Math.hypot(e.clientX - edgeDrag.sx, e.clientY - edgeDrag.sy);
      setEdgeDrag(null);
      setEdgeDragPos(null);
      setLinkHover(null);
      if (!edge || moved < 6) return;
      const pt = toCanvasPt(canvasRef.current, vpRef.current, e.clientX, e.clientY);
      const target = nodeAtPt(g, pt, showSystemPorts, showCounts);
      if (!target) {
        // dropping the end on empty canvas removes the string — undoable
        applyGraph((gr) => detachString(gr, edge.id));
        setSel(null);
        toast("String removed — Ctrl+Z to undo.", "info");
        setAnnounce("String removed. Undo available.");
        return;
      }
      const res = rerouteString(g, edge.id, target.key);
      if (!res.ok) {
        toast(res.error ?? "Cannot re-route that string.", "warn");
        return;
      }
      applyGraph(() => res.graph);
      toast(`String re-routed to ${target.label}.`, "success");
      setAnnounce(`String re-routed to ${target.label}.`);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [edgeDrag]);

  const startEdgeDrag = (e: ReactPointerEvent<SVGElement>, edgeId: string): void => {
    e.stopPropagation();
    e.preventDefault();
    setSel({ t: "edge", id: edgeId });
    setEdgeDrag({ edgeId, sx: e.clientX, sy: e.clientY });
    setEdgeDragPos(toCanvasPt(canvasRef.current, vpRef.current, e.clientX, e.clientY));
  };

  // ── canvas interactions ──
  const onCanvasPointerDown = (e: ReactPointerEvent<HTMLDivElement>): void => {
    if (e.button !== 0) return;
    const target = e.target as HTMLElement;
    if (target.closest("[data-wf-node]") || target.closest("[data-wf-port]") || target.closest("[data-wf-edge]")) return;
    setSel(null);
    panRef.current = { sx: e.clientX, sy: e.clientY, vx: vp.x, vy: vp.y };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onCanvasPointerMove = (e: ReactPointerEvent<HTMLDivElement>): void => {
    const p = panRef.current;
    if (!p) return;
    setGraphState((g) => ({ ...g, viewport: { x: p.vx + (e.clientX - p.sx), y: p.vy + (e.clientY - p.sy), zoom: vpRef.current.zoom } }));
    setDirty(true);
  };
  const onCanvasPointerUp = (e: ReactPointerEvent<HTMLDivElement>): void => {
    panRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
  };

  const onNodePointerDown = (e: ReactPointerEvent<HTMLDivElement>, node: WfNode): void => {
    if (e.button !== 0) return;
    if ((e.target as HTMLElement).closest("[data-wf-port]")) return;
    e.stopPropagation();
    // cards are auto-placed by the vertical flow layout — pointer selects, never drags
    setSel({ t: "node", key: node.key });
  };
  const onNodePointerMove = (e: ReactPointerEvent<HTMLDivElement>): void => {
    const d = dragRef.current;
    if (!d) return;
    const zoom = vpRef.current.zoom;
    const x = snap(d.ox + (e.clientX - d.sx) / zoom);
    const y = snap(d.oy + (e.clientY - d.sy) / zoom);
    setGraphState((g) => ({ ...g, nodes: g.nodes.map((n) => (n.key === d.key ? { ...n, x, y } : n)) }));
    setDirty(true);
  };
  const onNodePointerUp = (e: ReactPointerEvent<HTMLDivElement>): void => {
    dragRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
  };

  const onCanvasDragOver = (e: DragEvent<HTMLDivElement>): void => {
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
  };
  const onCanvasDrop = (e: DragEvent<HTMLDivElement>): void => {
    e.preventDefault();
    const kind = e.dataTransfer.getData("application/x-wf-kind") as WfNodeKind;
    if (!kind || !WF_NODES[kind]) {
      toast("Unknown node kind — drag from the palette.", "warn");
      return;
    }
    const pt = toCanvasPt(canvasRef.current, vpRef.current, e.clientX, e.clientY);
    const node = makeNode(kind, snap(pt.x - NODE_W / 2), snap(pt.y - HEAD_H / 2));
    applyGraph((g) => ({ ...g, nodes: [...g.nodes, node] }));
    setSel({ t: "node", key: node.key });
  };

  const startLink = (e: ReactPointerEvent<HTMLElement>, node: WfNode, port: WfPortDef, origin: "plus" | "pill" = "pill"): void => {
    e.stopPropagation();
    e.preventDefault();
    linkStartRef.current = { x: e.clientX, y: e.clientY, origin };
    setLinkSrc({ from: node.key, port: port.id, origin, sx: e.clientX, sy: e.clientY } as Parameters<typeof setLinkSrc>[0]);
    setLinkPos(toCanvasPt(canvasRef.current, vpRef.current, e.clientX, e.clientY));
  };

  // ── graph mutations ──
  /** §14 — remove a node; `bridge` keeps the flow alive by re-wiring its input to its first output. */
  function removeNodeByKey(key: string, mode: "detach" | "bridge" = "detach"): void {
    applyGraph((g) => {
      const node = g.nodes.find((n) => n.key === key);
      const incoming = g.edges.filter((ed) => ed.to === key);
      const outgoingEdges = g.edges.filter((ed) => ed.from === key);
      if (mode === "bridge" && node && incoming.length && outgoingEdges.length) {
        const primaryOut = outgoingEdges.find((ed) => ed.polarity === "positive") ?? outgoingEdges[0];
        return {
          ...g,
          nodes: g.nodes.filter((n) => n.key !== key),
          edges: g.edges
            .filter((ed) => ed.from !== key && ed.to !== key)
            .concat(incoming.map((ed) => ({ ...ed, to: primaryOut.to }))),
        };
      }
      return { ...g, nodes: g.nodes.filter((n) => n.key !== key), edges: g.edges.filter((ed) => ed.from !== key && ed.to !== key) };
    });
    toast(mode === "bridge" ? "Node removed — strings bridged." : "Node removed with its strings.", "info");
    setAnnounce("Node removed.");
  }

  /** §14 — deleting a node with strings attached asks how to handle the flow. */
  function requestRemoveNode(node: WfNode): void {
    const hasIn = graph.edges.some((ed) => ed.to === node.key);
    const hasOut = graph.edges.some((ed) => ed.from === node.key);
    if (hasIn && hasOut) {
      setPendingDelete(node);
      return;
    }
    removeNodeByKey(node.key);
    setSel(null);
  }
  const setNodeConfig = (key: string, fieldKey: string, value: unknown): void => {
    applyGraph((g) => ({ ...g, nodes: g.nodes.map((n) => (n.key === key ? { ...n, config: { ...n.config, [fieldKey]: value } } : n)) }));
  };
  const toggleGuard = (id: string): void => {
    applyGraph((g) => ({ ...g, guards: g.guards.map((r) => (r.id === id && !r.locked ? { ...r, enabled: !r.enabled } : r)) }));
  };
  const setGuardDays = (id: string, days: number): void => {
    applyGraph((g) => ({ ...g, guards: g.guards.map((r) => (r.id === id ? { ...r, days } : r)) }));
  };

  const addHandlerForGap = (gap: WfCoverageGap, index: number): void => {
    const anchor = gap.nodeKey ? nodesByKey.get(gap.nodeKey) : undefined;
    // PS-3/§5.3 — when the gap names a handle, insert the recommended handler and
    // attach its string in one step so no branch is left dangling.
    if (anchor && gap.port) {
      const key = recommendedHandlerFor(anchor, gap.port);
      const res = applyRecommendedHandler(graph, anchor.key, gap.port, { x: snap(anchor.x + 300), y: snap(anchor.y + (index % 4) * 130) });
      if (res.ok) {
        applyGraph(() => res.graph);
        toast(`“${handlerLabel(key)}” inserted on ${anchor.label} · ${gap.port.replace(/_/g, " ")} — wired end to end.`, "success");
        setAnnounce(`Handler inserted and connected on ${anchor.label}.`);
        return;
      }
    }
    const sug = handlerSuggestion(gap);
    const node = makeNode(sug.kind, snap((anchor?.x ?? 80) + 280), snap((anchor?.y ?? 160) + (index % 4) * 120));
    applyGraph((g) => ({ ...g, nodes: [...g.nodes, node] }));
    setSel({ t: "node", key: node.key });
    const from = anchor ? anchor.label : "the branch node";
    const port = gap.port ? ` its “${gap.port.replace(/_/g, " ")}” port to` : " it";
    toast(`Added “${sug.label}” — connect ${from}${port} the new node.`, "success");
  };

  // ── publish & status ──
  const doPublish = async (): Promise<void> => {
    saveNow();
    const current = workflowById(wf.id) ?? wf;
    const errs = validateGraph(current.graph).filter((i) => i.severity === "error");
    if (errs.length) {
      setDrawer("validate");
      toast(`${errs.length} validation error(s) — fix them before publishing.`, "error");
      return;
    }
    const coverage = coverageReport(current.graph);
    if (coverage.coveragePct < 100 && !publishAck) {
      setDrawer("validate");
      toast(`Coverage is ${coverage.coveragePct} % — acknowledge the unhandled scenarios first.`, "warn");
      return;
    }
    const estimate = estimateWorkflow(current.graph);
    const ok = await confirmDialog(
      `Publish “${current.name}” v${current.version + 1}? ` +
        `≈ ${estimate.messagesPerLead} message(s) and ${estimate.callsPerLead} call(s) per lead · ${fmtCost(estimate.costPerLead)} per lead · ` +
        `${fmtCost(estimate.costPer1000)} per 1000 leads · coverage ${coverage.coveragePct} %. New runs execute the published version.`,
      { title: "Publish workflow", confirmLabel: "Publish" },
    );
    if (!ok) return;
    const res = publishWorkflow(current.id);
    if (res.ok) toast(`Published v${(current.version ?? 0) + 1} — workflow is live.`, "success");
    else toast(res.error ?? "Publish failed.", "error");
  };

  const togglePause = (): void => {
    const latest = workflowById(wf.id);
    if (!latest) return;
    if (latest.status === "paused") {
      upsertWorkflow({ ...latest, status: latest.publishedGraph ? "live" : "draft" });
      toast("Workflow resumed.", "success");
    } else {
      upsertWorkflow({ ...latest, status: "paused" });
      toast("Workflow paused — no new touches.", "warn");
    }
  };

  // ── simulator ──
  const runSim = (): void => {
    const pack = WF_SCENARIO_PACKS.find((p) => p.id === simPackId) ?? null;
    const scenario: WfScenario = pack
      ? { ...pack, nodeChoices: Object.keys(simNodeChoices).length ? simNodeChoices : undefined }
      : { id: "manual", label: "Manual outcomes", description: "Outcomes picked per channel node.", choices: simManual, nodeChoices: simNodeChoices };
    setSimResult(simulateWalk(graphRef.current, scenario));
    setAnnounce("Simulation complete — the traversed strings are highlighted on the canvas.");
  };

  // ── run actions ──
  const doEnroll = (): void => {
    if (!enrollLeadId) {
      toast("Pick a lead to enroll.", "warn");
      return;
    }
    const res = enrollLead(wf.id, enrollLeadId, "manual");
    if (res.ok) toast(`Enrolled ${leadById(enrollLeadId)?.name ?? "lead"} — run started.`, "success");
    else toast(res.error ?? "Could not enroll.", "warn");
  };

  // ── node card ──
  const renderNode = (node: WfNode): ReactNode => {
    const def = nodeDef(node.kind);
    const channel = channelOf(node.kind);
    const mode = node.ui?.outcomeMode ?? "simple";
    const outs = visiblePorts(node, graph, showSystemPorts);
    const connected = new Set(graph.edges.filter((e) => e.from === node.key).map((e) => e.port));
    const mandatory = mandatoryPorts(node);
    const covered = coveredHandles(node, graph);
    const labels = groupLabelsOf(node);
    const isSel = sel?.t === "node" && sel.key === node.key;
    const counts = showCounts ? workflowStats(wf.id).nodeCounts[node.key] : undefined;
    const ratio = channel ? groupRatio(node, execs) : null;
    const ratioPct = ratio && ratio.total > 0 ? Math.round((ratio.connected / ratio.total) * 100) : null;
    const detailCount = outputsOf(node).filter((p) => p.kind === "detail").length;
    const p = posOf(graph, node.key);
    const bodyH = CARD_H + extraTop(node, showCounts);
    const branching = outs.length > 1;
    const subtitle = def.category === "trigger" ? "Trigger" : node.label !== def.label ? def.label : "";
    return (
      <div
        key={node.key}
        id={`wf-node-${node.key}`}
        data-wf-node={node.key}
        onPointerDown={(e) => onNodePointerDown(e, node)}
        onPointerMove={onNodePointerMove}
        onPointerUp={onNodePointerUp}
        onClick={() => {
          setSel({ t: "node", key: node.key });
          // PS-16 — announce unattached mandatory branches to screen readers.
          const open = mandatory.filter((p) => !covered.has(p)).map((p) => portLabelOf(node.kind, p));
          if (open.length) setAnnounce(`${node.label}: ${open.join(", ")} branch — no next step attached.`);
        }}
        style={{
          position: "absolute",
          left: p.x,
          top: p.y,
          width: NODE_W,
          height: nodeHeight(node, graph, showSystemPorts, showCounts),
          userSelect: "none",
          overflow: "visible",
        }}
      >
        {/* card body — icon tile, title, "…" step menu */}
        <div
          style={{
            height: bodyH,
            borderRadius: 12,
            borderWidth: isSel ? 2 : 1,
            borderStyle: "solid",
            borderColor: isSel ? "var(--indigo-500)" : "var(--border)",
            background: "var(--bg-elevated)",
            boxShadow: simNodeIds.has(node.key)
              ? "0 0 0 3px color-mix(in srgb, var(--indigo-500) 45%, transparent), 0 10px 26px color-mix(in srgb, var(--black) 35%, transparent)"
              : isSel
                ? "0 0 0 3px color-mix(in srgb, var(--indigo-500) 30%, transparent)"
                : "0 10px 26px color-mix(in srgb, var(--black) 35%, transparent)",
            display: "flex",
            alignItems: "center",
            gap: 10,
            padding: "0 12px",
            cursor: "pointer",
            position: "relative",
          }}
        >
          <div
            aria-hidden="true"
            style={{
              width: 34,
              height: 34,
              borderRadius: 9,
              flexShrink: 0,
              display: "grid",
              placeItems: "center",
              fontSize: "0.95rem",
              background: `color-mix(in srgb, ${def.accent} 13.3333%, transparent)`,
              borderWidth: 1,
              borderStyle: "solid",
              borderColor: `color-mix(in srgb, ${def.accent} 33.3333%, transparent)`,
            }}
          >
            {def.icon}
          </div>
          <div style={{ minWidth: 0, flex: 1 }}>
            <div
              style={{
                fontSize: "0.75rem",
                fontWeight: 800,
                color: "var(--text-primary)",
                lineHeight: 1.25,
                display: "-webkit-box",
                WebkitLineClamp: 2,
                WebkitBoxOrient: "vertical",
                overflow: "hidden",
              }}
            >
              {node.label}
            </div>
            {subtitle ? (
              <div style={{ fontSize: "0.62rem", color: "var(--text-muted)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{subtitle}</div>
            ) : null}
            {showCounts ? (
              <div style={{ fontSize: "0.55rem", color: "var(--text-muted)", whiteSpace: "nowrap" }} id={`wf-node-counts-${node.key}`}>
                {counts ? `${counts.entered} entered · ${counts.completed} completed · ${counts.blocked} blocked` : "no recorded activity yet"}
              </div>
            ) : null}
            {showCounts && channel ? (
              <div style={{ marginTop: 2 }} id={`wf-ratio-${node.key}`}>
                <div style={{ display: "flex", height: 4, borderRadius: 4, overflow: "hidden", background: "var(--c-171722)" }}>
                  <div style={{ width: `${ratioPct ?? 0}%`, background: "var(--emerald-500)" }} title={`✓ ${ratio?.connected ?? 0}`} />
                  <div style={{ width: `${100 - (ratioPct ?? 0)}%`, background: "var(--rose-500)" }} title={`✗ ${ratio?.notConnected ?? 0}`} />
                </div>
              </div>
            ) : null}
          </div>
          {channel && detailCount > 0 ? (
            <button
              type="button"
              id={`wf-expand-${node.key}`}
              title={mode === "detailed" ? "Collapse to the two headline branches" : `Show all ${detailCount} detailed outcomes`}
              onClick={(e) => {
                e.stopPropagation();
                setMode(node.key, mode === "detailed" ? "simple" : "detailed");
              }}
              style={{
                flexShrink: 0,
                borderRadius: 8,
                borderWidth: 1,
                borderStyle: "solid",
                borderColor: "var(--border)",
                background: "var(--bg-panel)",
                color: "var(--text-muted)",
                fontSize: "0.58rem",
                fontWeight: 700,
                padding: "0.18rem 0.42rem",
                cursor: "pointer",
                whiteSpace: "nowrap",
              }}
            >
              {mode === "detailed" ? "▴ simple" : `▾ ${detailCount}`}
            </button>
          ) : null}
          <button
            type="button"
            id={`wf-step-menu-${node.key}`}
            aria-label={`Actions for ${node.label}`}
            title="Step actions"
            onClick={(e) => {
              e.stopPropagation();
              setStepMenu({ nodeKey: node.key, clientX: e.clientX, clientY: e.clientY });
            }}
            style={{
              flexShrink: 0,
              width: 26,
              height: 26,
              borderRadius: 8,
              borderWidth: 1,
              borderStyle: "solid",
              borderColor: "var(--border)",
              background: "var(--bg-panel)",
              color: "var(--text-muted)",
              fontSize: "0.85rem",
              fontWeight: 800,
              cursor: "pointer",
              display: "grid",
              placeItems: "center",
              lineHeight: 1,
            }}
          >
            …
          </button>
        </div>

        {/* input anchor at the top-centre (hidden for triggers) */}
        {def.category !== "trigger" ? (
          <span
            data-wf-port="in"
            id={`wf-port-${node.key}-in`}
            title="Input"
            style={{
              position: "absolute",
              left: NODE_W / 2 - 7,
              top: -7,
              width: 14,
              height: 14,
              borderRadius: 999,
              background: "var(--c-0d0d14)",
              borderWidth: 2,
              borderStyle: "solid",
              borderColor: "var(--slate-400)",
            }}
          />
        ) : null}

        {/* branch pills under a branching card; every handle keeps its "+" (PS-2) */}
        {outs.map((port, i) => {
          const color = TONE_COLOR[port.tone];
          const wired = connected.has(port.id);
          const needs = mandatory.includes(port.id) && !covered.has(port.id);
          const sentiment = sentimentOf(node, port.id);
          const label = port.id === GROUP_CONNECTED ? labels.connected : port.id === GROUP_NOT_CONNECTED ? labels.not_connected : port.label;
          const anchorX = branching ? portSpreadX(outs.length, i) : NODE_W / 2;
          const anchorY = branching ? bodyH + PORT_H : bodyH;
          return (
            <Fragment key={port.id}>
              {branching ? (
                <button
                  type="button"
                  data-wf-port={port.id}
                  id={`wf-port-${node.key}-${port.id}`}
                  title={`${label}${needs ? " — no next step attached" : ""}${wired ? " — string attached" : ""}`}
                  aria-label={`${label} branch — ${wired ? "string attached" : "no next step attached"}`}
                  onPointerDown={(e) => startLink(e, node, port, "pill")}
                  onClick={(e) => {
                    if (e.detail === 0) openQuickAdd(node, port.id);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && e.shiftKey) {
                      e.preventDefault();
                      openQuickAdd(node, port.id, undefined, undefined, undefined, "attach");
                    }
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setCtxMenu({ nodeKey: node.key, portId: port.id, clientX: e.clientX, clientY: e.clientY });
                  }}
                  style={{
                    position: "absolute",
                    left: anchorX,
                    top: bodyH + 5,
                    transform: "translateX(-50%)",
                    height: PORT_H - 5,
                    display: "flex",
                    alignItems: "center",
                    gap: 4,
                    borderRadius: 999,
                    padding: "0 0.42rem",
                    background: "var(--bg-panel)",
                    borderWidth: 1,
                    borderStyle: port.tone === "blocked" || port.tone === "timeout" ? "dotted" : "solid",
                    borderColor: color,
                    color,
                    fontSize: "0.56rem",
                    fontWeight: 700,
                    cursor: "crosshair",
                    whiteSpace: "nowrap",
                  }}
                >
                  {needs ? <span style={{ color: "var(--rose-500)" }} title="Mandatory branch — no next step attached">!</span> : null}
                  {port.kind === "group" ? (
                    <span aria-hidden="true">{port.id === GROUP_CONNECTED ? TONE_ICON.positive : TONE_ICON.negative}</span>
                  ) : sentiment ? (
                    <span aria-hidden="true">{SENTIMENT_ICON[sentiment]}</span>
                  ) : (
                    <span aria-hidden="true">{TONE_ICON[port.tone]}</span>
                  )}
                  {label}
                </button>
              ) : null}
              {/* PS-2 — the "+" attach handle sits on the drop line below the card / pill */}
              {!wired ? (
                <button
                  type="button"
                  data-wf-plus="1"
                  id={`wf-plus-${node.key}-${port.id}`}
                  aria-label={`Add step after ${label}`}
                  title={needs ? "Not connected branch — no next step attached" : `Add step after ${label}`}
                  onPointerDown={(e) => startLink(e, node, port, "plus")}
                  onClick={(e) => {
                    if (e.detail === 0) openQuickAdd(node, port.id);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && e.shiftKey) {
                      e.preventDefault();
                      openQuickAdd(node, port.id, undefined, undefined, undefined, "attach");
                    }
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setCtxMenu({ nodeKey: node.key, portId: port.id, clientX: e.clientX, clientY: e.clientY });
                  }}
                  style={{
                    position: "absolute",
                    left: anchorX,
                    top: anchorY + 8,
                    transform: "translateX(-50%)",
                    width: PORT_H,
                    height: PORT_H,
                    borderRadius: 999,
                    padding: 0,
                    display: "grid",
                    placeItems: "center",
                    background: needs ? "color-mix(in srgb, var(--rose-500) 12%, transparent)" : "var(--bg-panel)",
                    color: needs ? "var(--rose-500)" : color,
                    borderWidth: 2,
                    borderStyle: needs ? "solid" : "dashed",
                    borderColor: needs ? "var(--rose-500)" : color,
                    fontSize: "0.95rem",
                    lineHeight: 1,
                    fontWeight: 800,
                    cursor: "pointer",
                    boxShadow: needs ? "0 0 0 3px color-mix(in srgb, var(--rose-500) 22%, transparent)" : "0 2px 6px color-mix(in srgb, var(--black) 35%, transparent)",
                  }}
                >
                  {/* PS-2 — a mandatory unattached branch adds a warning marker */}
                  {needs ? (
                    <span aria-hidden="true" style={{ position: "absolute", top: -8, right: -5, fontSize: "0.62rem", fontWeight: 900, color: "var(--rose-500)", lineHeight: 1 }}>
                      !
                    </span>
                  ) : null}
                  +
                </button>
              ) : null}
            </Fragment>
          );
        })}
      </div>
    );
  };

  // ── inspector: typed config fields ──
  const fieldOptions = (field: WfFieldDef): { value: string; label: string }[] => {
    if (field.optionsFrom === "lanes") return lanes.map((l) => ({ value: l.id, label: l.name }));
    if (field.optionsFrom === "users") {
      const base = db.users.map((u) => ({ value: u.id, label: u.name }));
      return field.key === "assignee" ? [{ value: "owner", label: "Lead owner" }, { value: "round_robin", label: "Round robin" }, ...base] : base;
    }
    return field.options ?? [];
  };

  const renderConfigField = (node: WfNode, field: WfFieldDef): ReactNode => {
    const id = `wf-field-${field.key}`;
    const value = node.config[field.key];
    switch (field.type) {
      case "textarea":
        return (
          <textarea
            id={id}
            style={{ ...inputStyle, minHeight: 84, resize: "vertical" }}
            value={String(value ?? "")}
            placeholder={field.placeholder}
            onFocus={() => setLastFocus({ nodeKey: node.key, fieldKey: field.key })}
            onChange={(e: ChangeEvent<HTMLTextAreaElement>) => setNodeConfig(node.key, field.key, e.target.value)}
          />
        );
      case "number":
        return (
          <input
            id={id}
            type="number"
            style={inputStyle}
            value={Number(value ?? 0)}
            onFocus={() => setLastFocus({ nodeKey: node.key, fieldKey: field.key })}
            onChange={(e: ChangeEvent<HTMLInputElement>) => setNodeConfig(node.key, field.key, Number(e.target.value))}
          />
        );
      case "percent":
        return (
          <div style={{ display: "flex", alignItems: "center", gap: "0.45rem" }}>
            <input
              id={id}
              type="number"
              min={0}
              max={100}
              style={{ ...inputStyle, width: 90 }}
              value={Number(value ?? 50)}
              onFocus={() => setLastFocus({ nodeKey: node.key, fieldKey: field.key })}
              onChange={(e: ChangeEvent<HTMLInputElement>) => setNodeConfig(node.key, field.key, Math.max(0, Math.min(100, Number(e.target.value))))}
            />
            <Note>
              {Number(value ?? 50)} % / {100 - Number(value ?? 50)} %
            </Note>
          </div>
        );
      case "select": {
        const options = fieldOptions(field);
        return (
          <select id={id} style={inputStyle} value={String(value ?? "")} onChange={(e: ChangeEvent<HTMLSelectElement>) => setNodeConfig(node.key, field.key, e.target.value)}>
            <option value="">— select —</option>
            {options.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        );
      }
      case "toggle":
        return <Toggle id={id} checked={Boolean(value)} onChange={(v) => setNodeConfig(node.key, field.key, v)} label={field.label} />;
      case "duration":
        return (
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: "0.45rem" }}>
              <input
                id={id}
                type="number"
                min={0}
                style={{ ...inputStyle, width: 130 }}
                value={Number(value ?? 0)}
                onFocus={() => setLastFocus({ nodeKey: node.key, fieldKey: field.key })}
                onChange={(e: ChangeEvent<HTMLInputElement>) => setNodeConfig(node.key, field.key, Number(e.target.value))}
              />
              <Note>ms · {fmtOffset(Number(value ?? 0))}</Note>
            </div>
            <div style={{ display: "flex", gap: "0.3rem", flexWrap: "wrap", marginTop: "0.35rem" }}>
              {DURATION_PRESETS.map((p) => (
                <button
                  key={p.label}
                  type="button"
                  id={`wf-duration-${field.key}-${p.label.replace(/\s/g, "")}`}
                  className="btn-ghost"
                  style={{ fontSize: "0.62rem", padding: "0.12rem 0.45rem" }}
                  onClick={() => setNodeConfig(node.key, field.key, p.ms)}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>
        );
      case "time":
        return (
          <input
            id={id}
            type="time"
            style={inputStyle}
            value={String(value ?? "10:00")}
            onFocus={() => setLastFocus({ nodeKey: node.key, fieldKey: field.key })}
            onChange={(e: ChangeEvent<HTMLInputElement>) => setNodeConfig(node.key, field.key, e.target.value)}
          />
        );
      case "variable":
      case "text":
      default:
        return (
          <input
            id={id}
            style={inputStyle}
            value={String(value ?? "")}
            placeholder={field.placeholder}
            onFocus={() => setLastFocus({ nodeKey: node.key, fieldKey: field.key })}
            onChange={(e: ChangeEvent<HTMLInputElement>) => setNodeConfig(node.key, field.key, e.target.value)}
          />
        );
    }
  };

  const insertVariable = (token: string): void => {
    if (!selectedNode) {
      toast("Select a node first.", "warn");
      return;
    }
    const def = nodeDef(selectedNode.kind);
    const targetKey = activeFocus ?? def.fields.find((f) => f.type === "textarea" || f.type === "text" || f.type === "variable")?.key;
    if (!targetKey) {
      toast("This node has no text field.", "warn");
      return;
    }
    const current = String(selectedNode.config[targetKey] ?? "");
    setNodeConfig(selectedNode.key, targetKey, `${current}${current ? " " : ""}${token}`);
    toast(`${token} appended to “${targetKey}”.`, "info");
  };

  // ── inspector: panels ──
  const renderNodeInspector = (node: WfNode): ReactNode => {
    const def = nodeDef(node.kind);
    const channel = channelOf(node.kind);
    const mode = node.ui?.outcomeMode ?? "simple";
    return (
      <div>
        <SubHead
          right={
            <button type="button" className="btn-danger" id="wf-node-delete" style={{ fontSize: "0.62rem", padding: "0.2rem 0.55rem" }} onClick={() => requestRemoveNode(node)}>
              Delete
            </button>
          }
        >
          {def.icon} {def.label}
        </SubHead>
        <Note>{def.blurb}</Note>
        <div style={{ height: "0.6rem" }} />
        <Fld label="Label" htmlFor="wf-node-label">
          <input id="wf-node-label" style={inputStyle} value={node.label} onChange={(e) => applyGraph((g) => ({ ...g, nodes: g.nodes.map((n) => (n.key === node.key ? { ...n, label: e.target.value } : n)) }))} />
        </Fld>
        {def.fields.map((field) => (
          <div key={field.key}>
            {field.type === "toggle" ? (
              <div style={{ marginBottom: "0.65rem" }}>
                <Toggle id={`wf-field-${field.key}`} checked={Boolean(node.config[field.key])} onChange={(v) => setNodeConfig(node.key, field.key, v)} label={field.label} />
                {field.help ? <Note>{field.help}</Note> : null}
              </div>
            ) : (
              <Fld label={field.label} hint={field.help} htmlFor={`wf-field-${field.key}`}>
                {renderConfigField(node, field)}
              </Fld>
            )}
          </div>
        ))}

        <SubHead>Variables</SubHead>
        <div style={{ display: "flex", flexWrap: "wrap", gap: "0.3rem" }}>
          {WF_VARIABLES.map((v) => (
            <button
              key={v}
              type="button"
              className="btn-ghost"
              id={`wf-var-${v.replace(/[{}]/g, "")}`}
              draggable
              onDragStart={(e) => {
                e.dataTransfer.setData("application/x-wf-var", v);
                e.dataTransfer.effectAllowed = "copy";
              }}
              title="Click to insert into the last focused text field"
              style={{ fontSize: "0.62rem", padding: "0.14rem 0.45rem" }}
              onClick={() => insertVariable(v)}
            >
              {v}
            </button>
          ))}
        </div>
        <Note>
          Click a chip to append it to the focused text field (default: the template). Inserted into: {activeFocus ?? "template"}. Substituted at send time.
        </Note>

        {channel ? (
          <>
            <SubHead>Outcome display (§5.1)</SubHead>
            <div style={{ display: "flex", gap: "0.4rem", alignItems: "center", marginBottom: "0.5rem" }}>
              <button
                type="button"
                className={mode === "simple" ? "btn-primary" : "btn-secondary"}
                id={`wf-mode-simple-${node.key}`}
                style={{ fontSize: "0.66rem", padding: "0.24rem 0.6rem" }}
                onClick={() => setMode(node.key, "simple")}
              >
                Simple (✓ / ✗)
              </button>
              <button
                type="button"
                className={mode === "detailed" ? "btn-primary" : "btn-secondary"}
                id={`wf-mode-detailed-${node.key}`}
                style={{ fontSize: "0.66rem", padding: "0.24rem 0.6rem" }}
                onClick={() => setMode(node.key, "detailed")}
              >
                Detailed
              </button>
            </div>
            <Note>Simple shows the two headline strings (group strings cover every outcome in their group). Detailed shows every outcome string.</Note>
            <div style={{ display: "flex", gap: "0.45rem", marginTop: "0.45rem" }}>
              <Fld label="✓ headline label" htmlFor={`wf-label-connected-${node.key}`}>
                <input
                  id={`wf-label-connected-${node.key}`}
                  style={inputStyle}
                  value={groupLabelsOf(node).connected}
                  placeholder="Connected"
                  onChange={(e) => applyGraph((g) => renameGroupLabel(g, node.key, "connected", e.target.value))}
                />
              </Fld>
              <Fld label="✗ headline label" htmlFor={`wf-label-not-connected-${node.key}`}>
                <input
                  id={`wf-label-not-connected-${node.key}`}
                  style={inputStyle}
                  value={groupLabelsOf(node).not_connected}
                  placeholder="Not connected"
                  onChange={(e) => applyGraph((g) => renameGroupLabel(g, node.key, "not_connected", e.target.value))}
                />
              </Fld>
            </div>
            <Note>Renaming changes the headline labels only — routing logic stays the same (§4.4).</Note>
          </>
        ) : null}

        <SubHead>Outcome mapping</SubHead>
        <div style={{ display: "grid", gap: "0.35rem" }}>
          {outputsOf(node).map((port) => {
            const edge = graph.edges.find((e) => e.from === node.key && e.port === port.id);
            const target = edge ? nodesByKey.get(edge.to) : undefined;
            const must = mandatoryPorts(node).includes(port.id);
            const isCovered = coveredHandles(node, graph).has(port.id);
            const stopped = stopHereSet(node).has(port.id);
            const override = node.portOverrides?.[port.id];
            return (
              <div key={port.id} style={{ display: "flex", alignItems: "center", gap: "0.45rem", fontSize: "0.66rem", flexWrap: "wrap" }} id={`wf-map-${node.key}-${port.id}`}>
                <PortPill node={node} port={port} small />
                {override ? (
                  <span className="badge badge-warning" style={{ fontSize: "0.5rem" }} title="Re-classified for this node (§4.4)">
                    ◆ override
                  </span>
                ) : null}
                <span style={{ color: "var(--text-muted)" }}>→</span>
                {target ? (
                  <span style={{ color: "var(--text-primary)", fontWeight: 600 }}>{target.label}</span>
                ) : stopped ? (
                  <span style={{ color: "var(--amber-500)" }}>⏹ Stop here</span>
                ) : must && !isCovered ? (
                  <span style={{ color: "var(--rose-500)" }}>⚠ not connected</span>
                ) : isCovered ? (
                  <span style={{ color: "var(--text-muted)" }}>covered by group/Otherwise</span>
                ) : (
                  <span style={{ color: "var(--text-muted)" }}>not connected</span>
                )}
                <button
                  type="button"
                  className="btn-ghost"
                  id={`wf-stop-${node.key}-${port.id}`}
                  style={{ fontSize: "0.55rem", padding: "0.1rem 0.35rem" }}
                  title={stopped ? "Clear “Stop here” and re-attach a string" : "Mark this outcome as intentionally unattached (counts as handled, §19.6)"}
                  onClick={() => toggleStopHere(node.key, port.id)}
                >
                  {stopped ? "Clear stop" : "Stop here"}
                </button>
                {port.kind === "detail" ? (
                  <select
                    id={`wf-reclass-${node.key}-${port.id}`}
                    value={override?.group ?? ""}
                    title="Re-classify this outcome's group for this node (§4.4)"
                    onChange={(e) => {
                      const val = e.target.value;
                      applyGraph((g) => reclassifyOutcome(g, node.key, port.id, { group: val === "" ? undefined : (val as "connected" | "not_connected") }));
                    }}
                    style={{ ...inputStyle, maxWidth: 110, fontSize: "0.55rem", padding: "0.1rem 0.25rem" }}
                  >
                    <option value="">group: default</option>
                    <option value="connected">group: ✓</option>
                    <option value="not_connected">group: ✗</option>
                  </select>
                ) : null}
              </div>
            );
          })}
        </div>

        {channel ? (
          <>
            <SubHead>Policy &amp; cost</SubHead>
            <Note>
              {fmtCost(WF_COST_PER_TOUCH[channel] ?? 0)} per touch · {channel}. Every send passes the Policy Gate (consent · DND · quiet hours · caps · budget). Blocked or
              deferred sends are recorded on the run trace with the reason.
            </Note>
          </>
        ) : null}
      </div>
    );
  };

  const renderEdgeInspector = (): ReactNode => {
    if (!selectedEdge) return null;
    const from = nodesByKey.get(selectedEdge.from);
    const to = nodesByKey.get(selectedEdge.to);
    const tone = from ? edgePolarityOf(from, selectedEdge) : "neutral";
    return (
      <div>
        <SubHead>String (§4.1 polarity)</SubHead>
        <div style={{ fontSize: "0.75rem", color: "var(--text-primary)", lineHeight: 1.6 }} id="wf-edge-detail">
          <div style={{ fontWeight: 800 }}>{from ? from.label : selectedEdge.from}</div>
          <PortPill node={from ?? { key: "", kind: "merge", label: "?", x: 0, y: 0, config: {} }} port={{ id: selectedEdge.port, label: portLabelOf(from?.kind ?? "merge", selectedEdge.port), tone }} />
          <div style={{ color: "var(--text-muted)", margin: "0.35rem 0" }}>↓</div>
          <div style={{ fontWeight: 800 }}>{to ? to.label : selectedEdge.to}</div>
        </div>
        <div style={{ height: "0.65rem" }} />
        <div style={{ display: "flex", alignItems: "center", gap: "0.45rem", fontSize: "0.68rem" }}>
          <span aria-hidden="true" style={{ color: TONE_COLOR[tone] }}>{TONE_ICON[tone]}</span>
          <span style={{ color: TONE_COLOR[tone], fontWeight: 700 }}>{tone}</span>
          <span style={{ color: "var(--text-muted)", fontSize: "0.58rem" }}>{TONE_DASH[tone] ? "dashed/dotted" : "solid"}</span>
        </div>
        <div style={{ height: "0.55rem" }} />
        <Fld label="String label" htmlFor="wf-edge-label">
          <input
            id="wf-edge-label"
            style={inputStyle}
            value={selectedEdge.label ?? ""}
            placeholder={portLabelOf(from?.kind ?? "merge", selectedEdge.port)}
            onChange={(e) => applyGraph((g) => ({ ...g, edges: g.edges.map((x) => (x.id === selectedEdge.id ? { ...x, label: e.target.value || undefined } : x)) }))}
          />
        </Fld>
        <Fld label="Polarity override (§4.4)" htmlFor="wf-edge-polarity" hint="Shown with the string's line style and icon — never colour alone.">
          <select
            id="wf-edge-polarity"
            style={inputStyle}
            value={selectedEdge.polarity ?? ""}
            onChange={(e) => {
              const val = e.target.value;
              applyGraph((g) => ({
                ...g,
                edges: g.edges.map((x) => (x.id === selectedEdge.id ? { ...x, polarity: val === "" ? undefined : (val as WfPortTone) } : x)),
              }));
            }}
          >
            <option value="">catalog default ({from ? portTone(from, selectedEdge.port) : "neutral"})</option>
            {(["positive", "negative", "neutral", "timeout", "blocked", "error"] as WfPortTone[]).map((t) => (
              <option key={t} value={t}>
                {TONE_ICON[t]} {t}
              </option>
            ))}
          </select>
        </Fld>
        <Fld label="Re-route to (§5.2)" htmlFor="wf-edge-target">
          <select
            id="wf-edge-target"
            style={inputStyle}
            value={selectedEdge.to}
            onChange={(e) => {
              const res = rerouteString(graph, selectedEdge.id, e.target.value);
              if (!res.ok) return toast(res.error ?? "Cannot re-route.", "warn");
              applyGraph(() => res.graph);
              toast("String re-routed.", "success");
            }}
          >
            {graph.nodes
              .filter((n) => nodeDef(n.kind).category !== "trigger")
              .map((n) => (
                <option key={n.key} value={n.key}>
                  {n.label}
                </option>
              ))}
          </select>
        </Fld>
        {from && channelOf(from.kind) ? (
          <div style={{ marginTop: "0.55rem" }}>
            <SubHead right={from.portOverrides?.[selectedEdge.port] ? <span className="badge badge-warning" style={{ fontSize: "0.5rem" }}>◆ override</span> : undefined}>
              Re-classify this outcome (§4.4)
            </SubHead>
            <div style={{ display: "flex", gap: "0.4rem" }}>
              <select
                id="wf-edge-reclass-group"
                style={{ ...inputStyle, fontSize: "0.62rem" }}
                value={from.portOverrides?.[selectedEdge.port]?.group ?? ""}
                title="Re-classify this outcome's group for this node (§4.4)"
                onChange={(e) => {
                  const val = e.target.value;
                  applyGraph((g) => reclassifyOutcome(g, from.key, selectedEdge.port, { group: val === "" ? undefined : (val as "connected" | "not_connected") }));
                }}
              >
                <option value="">group: default</option>
                <option value="connected">group: ✓ connected</option>
                <option value="not_connected">group: ✗ not connected</option>
              </select>
              <select
                id="wf-edge-reclass-polarity"
                style={{ ...inputStyle, fontSize: "0.62rem" }}
                value={from.portOverrides?.[selectedEdge.port]?.polarity ?? ""}
                title="Re-classify this outcome's polarity for this node (§4.4)"
                onChange={(e) => {
                  const val = e.target.value;
                  applyGraph((g) => reclassifyOutcome(g, from.key, selectedEdge.port, { polarity: val === "" ? undefined : (val as WfPortTone) }));
                }}
              >
                <option value="">polarity: default</option>
                {(["positive", "negative", "neutral", "timeout", "blocked", "error"] as WfPortTone[]).map((t) => (
                  <option key={t} value={t}>
                    {TONE_ICON[t]} {t}
                  </option>
                ))}
              </select>
            </div>
            {from.portOverrides?.[selectedEdge.port] ? (
              <Note tone="warn">◆ Re-classified for “{from.label}” — the override wins over the catalog for this node only (§4.4).</Note>
            ) : (
              <Note>Group and polarity overrides apply to this outcome on this node only.</Note>
            )}
          </div>
        ) : null}
        <div style={{ display: "flex", gap: "0.4rem", marginTop: "0.65rem", flexWrap: "wrap" }}>
          {from && mandatoryPorts(from).includes(selectedEdge.port) ? (
            <button type="button" className="btn-secondary" id="wf-edge-stop" style={{ fontSize: "0.7rem" }} onClick={() => { toggleStopHere(from.key, selectedEdge.port); setSel(null); }}>
              Detach + “Stop here”
            </button>
          ) : null}
          <button type="button" className="btn-danger" id="wf-edge-delete" style={{ fontSize: "0.7rem" }} onClick={() => { applyGraph((g) => detachString(g, selectedEdge.id)); setSel(null); }}>
            Delete connection
          </button>
        </div>
        <SubHead>Branch (§5.4)</SubHead>
        <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap" }}>
          <button
            type="button"
            className="btn-secondary"
            id="wf-edge-collapse"
            style={{ fontSize: "0.7rem" }}
            title="Fold everything downstream of this string into a “⋯ N steps” pill (still validated and simulated)"
            onClick={() => {
              applyGraph((g) => toggleBranchCollapse(g, selectedEdge.id));
              setAnnounce((graph.ui?.collapsedEdges ?? []).includes(selectedEdge.id) ? "Branch expanded." : "Branch collapsed.");
            }}
          >
            {(graph.ui?.collapsedEdges ?? []).includes(selectedEdge.id) ? "Expand branch" : "Collapse branch"}
          </button>
        </div>

        <SubHead>Leads on this string (§10)</SubHead>
        {can("agent.view") ? (
          (() => {
            const leadIds = [
              ...new Set(
                execs
                  .filter((ex) => {
                    const n = nodesByKey.get(ex.nodeKey);
                    return ex.nodeKey === selectedEdge.from && !!n && !!ex.outcomePort && resolveOutcomeEdge(graph, n!, ex.outcomePort!).edge?.id === selectedEdge.id;
                  })
                  .map((ex) => ex.leadId),
              ),
            ];
            return leadIds.length === 0 ? (
              <Note>No lead has taken this string yet.</Note>
            ) : (
              <div style={{ display: "grid", gap: "0.25rem", maxHeight: 130, overflow: "auto" }} id="wf-edge-leads">
                {leadIds.map((lid) => {
                  const lead = leadById(lid);
                  const lane = lanes.find((l) => l.id === lead?.laneId);
                  return (
                    <div key={lid} style={{ display: "flex", alignItems: "center", gap: "0.4rem", fontSize: "0.66rem" }}>
                      <span style={{ color: "var(--text-primary)", fontWeight: 700 }}>{lead?.name ?? "Unknown lead"}</span>
                      <span className="badge badge-neutral" style={{ fontSize: "0.5rem" }}>
                        {lane?.name ?? "no stage"}
                      </span>
                    </div>
                  );
                })}
              </div>
            );
          })()
        ) : (
          <Note tone="warn">You need the agent view permission to see which leads took this string.</Note>
        )}
        <Note>Tip: hover the string for a midpoint “＋” to insert a step in between (PS-5) · drag its end to re-route (§5.2).</Note>
      </div>
    );
  };

  const renderWorkflowSettings = (): ReactNode => (
    <div>
      <SubHead>Workflow</SubHead>
      <Fld label="Name" htmlFor="wf-settings-name">
        <input id="wf-settings-name" style={inputStyle} value={meta.name} onChange={(e) => patchMeta({ name: e.target.value })} />
      </Fld>
      <Fld label="Description" htmlFor="wf-settings-description">
        <textarea id="wf-settings-description" style={{ ...inputStyle, minHeight: 64 }} value={meta.description} onChange={(e) => patchMeta({ description: e.target.value })} />
      </Fld>
      <Fld label="Category" htmlFor="wf-settings-category">
        <select id="wf-settings-category" style={inputStyle} value={meta.category} onChange={(e) => patchMeta({ category: e.target.value as WfCategory })}>
          {CATEGORY_OPTIONS.map((c) => (
            <option key={c.value} value={c.value}>
              {c.label}
            </option>
          ))}
        </select>
      </Fld>
      <Note>
        <Chip title="Target: Pipeline CRM">Target · Pipeline CRM · {getCrm().pipelines.find((p) => p.id === wf.pipelineId)?.name ?? wf.pipelineId}</Chip>
      </Note>

      <SubHead>Entry conditions</SubHead>
      <div style={{ marginBottom: "0.55rem" }}>
        <Toggle id="wf-entry-consent" checked={meta.entry.requireConsent} onChange={(v) => patchMeta({ entry: { ...meta.entry, requireConsent: v } })} label="Require channel consent" />
      </div>
      <Fld label="Re-entry cooldown (days)" htmlFor="wf-entry-cooldown">
        <input
          id="wf-entry-cooldown"
          type="number"
          min={0}
          style={{ ...inputStyle, width: 110 }}
          value={meta.entry.cooldownDays}
          onChange={(e) => patchMeta({ entry: { ...meta.entry, cooldownDays: Number(e.target.value) } })}
        />
      </Fld>
      <Fld label="Audience tags" hint="Empty = every lead in the target pipeline. Otherwise the lead must carry one of these flags." htmlFor="wf-entry-tag-input">
        <div style={{ display: "flex", gap: "0.35rem", flexWrap: "wrap", marginBottom: "0.35rem" }}>
          {meta.entry.audienceTags.map((t) => (
            <Chip key={t} onRemove={() => patchMeta({ entry: { ...meta.entry, audienceTags: meta.entry.audienceTags.filter((x) => x !== t) } })}>
              {t}
            </Chip>
          ))}
        </div>
        <div style={{ display: "flex", gap: "0.35rem" }}>
          <input id="wf-entry-tag-input" style={inputStyle} value={tagInput} placeholder="nurture_list" onChange={(e) => setTagInput(e.target.value)} />
          <button
            type="button"
            className="btn-secondary"
            id="wf-entry-tag-add"
            style={{ fontSize: "0.68rem" }}
            onClick={() => {
              const t = tagInput.trim();
              if (!t || meta.entry.audienceTags.includes(t)) return;
              patchMeta({ entry: { ...meta.entry, audienceTags: [...meta.entry.audienceTags, t] } });
              setTagInput("");
            }}
          >
            Add
          </button>
        </div>
      </Fld>

      <SubHead>Frequency caps (§11.1)</SubHead>
      <div style={{ display: "flex", gap: "0.6rem" }}>
        <Fld label="Messages / lead / day" htmlFor="wf-cap-daily">
          <input
            id="wf-cap-daily"
            type="number"
            min={0}
            style={{ ...inputStyle, width: 90 }}
            value={meta.settings.dailyMessageCap}
            onChange={(e) => patchMeta({ settings: { ...meta.settings, dailyMessageCap: Number(e.target.value) } })}
          />
        </Fld>
        <Fld label="Messages / lead / week" htmlFor="wf-cap-weekly">
          <input
            id="wf-cap-weekly"
            type="number"
            min={0}
            style={{ ...inputStyle, width: 90 }}
            value={meta.settings.weeklyMessageCap}
            onChange={(e) => patchMeta({ settings: { ...meta.settings, weeklyMessageCap: Number(e.target.value) } })}
          />
        </Fld>
      </div>

      <SubHead>Estimate (§12.4)</SubHead>
      <div id="wf-estimate" style={{ border: "1px solid var(--border)", borderRadius: 10, padding: "0.65rem 0.75rem", display: "grid", gap: "0.3rem" }}>
        {est.touchesPerLead.map((t) => (
          <div key={t.channel} style={{ display: "flex", justifyContent: "space-between", fontSize: "0.68rem", color: "var(--text-secondary)" }}>
            <span>
              {t.channel} × {t.count}
            </span>
            <span>{fmtCost((WF_COST_PER_TOUCH[t.channel] ?? 0) * t.count)}</span>
          </div>
        ))}
        <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.72rem", fontWeight: 800, color: "var(--text-primary)" }}>
          <span>Per lead</span>
          <span>{fmtCost(est.costPerLead)}</span>
        </div>
        <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.68rem", color: "var(--text-secondary)" }}>
          <span>Per 1000 leads</span>
          <span>{fmtCost(est.costPer1000)}</span>
        </div>
        <Note>
          {est.messagesPerLead} message(s) · {est.callsPerLead} call(s) per lead.
        </Note>
      </div>

      <SubHead>Coverage (§9.3)</SubHead>
      <div id="wf-coverage-card" style={{ border: "1px solid var(--border)", borderRadius: 10, padding: "0.65rem 0.75rem" }}>
        <div style={{ fontSize: "1.3rem", fontWeight: 800, color: cov.reliable ? (cov.coveragePct >= 100 ? "var(--emerald-500)" : cov.coveragePct >= 70 ? "var(--amber-500)" : "var(--rose-500)") : "var(--rose-500)" }} id="wf-coverage-pct">
          {cov.reliable ? `${cov.coveragePct} %` : "not reliable"}
        </div>
        <Note>
          {cov.gaps.length} unhandled scenario(s) · {cov.errors} error(s) · Positive {cov.breakdown.positiveHandled}/{cov.breakdown.positiveTotal} ·
          Negative {cov.breakdown.negativeHandled}/{cov.breakdown.negativeTotal}. Open the Validate drawer for the full gap list and one-click handlers.
        </Note>
      </div>
    </div>
  );

  // ── drawers ──
  const renderValidate = (): ReactNode => {
    const warnCount = issues.filter((i) => i.severity === "warning").length;
    const uncoveredHandleOf = (nodeKey: string | null): string | null => {
      if (!nodeKey) return null;
      const node = nodesByKey.get(nodeKey);
      if (!node) return null;
      return mandatoryPorts(node).find((p) => !coveredHandles(node, graph).has(p)) ?? null;
    };
    return (
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "1rem" }}>
        <div>
          <SubHead
            right={
              <span className={`badge ${errorCount ? "badge-danger" : "badge-success"}`} style={{ fontSize: "0.58rem" }} id="wf-validate-count">
                Errors ({errorCount}) · Warnings ({warnCount}) · Coverage ({cov.reliable ? `${cov.coveragePct} %` : `not reliable — fix ${cov.errors} error(s)`})
              </span>
            }
          >
            Lint (§9.1)
          </SubHead>
          <div style={{ display: "grid", gap: "0.35rem", maxHeight: 210, overflow: "auto" }}>
            {issues.length === 0 ? <Note tone="ok">No issues — the graph is clean.</Note> : null}
            {issues.map((issue: WfIssue, i) => {
              const handle = uncoveredHandleOf(issue.nodeKey);
              return (
                <div
                  key={`${issue.nodeKey ?? "g"}-${i}`}
                  id={`wf-issue-${i}`}
                  style={{
                    borderLeft: `3px solid ${issue.severity === "error" ? "var(--rose-500)" : issue.severity === "warning" ? "var(--amber-500)" : "var(--slate-500)"}`,
                    padding: "0.25rem 0.55rem",
                    display: "flex",
                    alignItems: "center",
                    gap: "0.45rem",
                  }}
                >
                  <button
                    type="button"
                    onClick={() => issue.nodeKey && setSel({ t: "node", key: issue.nodeKey })}
                    style={{
                      textAlign: "left",
                      flex: 1,
                      background: "transparent",
                      border: "none",
                      padding: 0,
                      cursor: issue.nodeKey ? "pointer" : "default",
                      fontSize: "0.68rem",
                      color: issue.severity === "error" ? "var(--rose-500)" : issue.severity === "warning" ? "var(--amber-500)" : "var(--text-muted)",
                    }}
                  >
                    {issue.severity === "error" ? "✕ " : issue.severity === "warning" ? "▲ " : "ℹ "}
                    {issue.message}
                  </button>
                  {issue.severity === "error" && issue.nodeKey && handle ? (
                    <>
                      <button
                        type="button"
                        className="btn-secondary"
                        id={`wf-fix-attach-${i}`}
                        style={{ fontSize: "0.58rem", padding: "0.12rem 0.42rem" }}
                        onClick={() => {
                          const node = nodesByKey.get(issue.nodeKey!);
                          if (node) openQuickAdd(node, handle);
                        }}
                      >
                        Attach step…
                      </button>
                      <button
                        type="button"
                        className="btn-secondary"
                        id={`wf-fix-connect-${i}`}
                        style={{ fontSize: "0.58rem", padding: "0.12rem 0.42rem" }}
                        title="Attach this branch to a node that already exists (§9.2)"
                        onClick={() => {
                          const node = nodesByKey.get(issue.nodeKey!);
                          if (node) openQuickAdd(node, handle, undefined, undefined, undefined, "attach");
                        }}
                      >
                        Connect to…
                      </button>
                      <button
                        type="button"
                        className="btn-secondary"
                        id={`wf-fix-handler-${i}`}
                        style={{ fontSize: "0.58rem", padding: "0.12rem 0.42rem" }}
                        title="Insert the scenario-catalog handler, wired end to end (§5.3)"
                        onClick={() => insertRecommendedHandler(issue.nodeKey!, handle)}
                      >
                        Add handler
                      </button>
                      <button
                        type="button"
                        className="btn-ghost"
                        id={`wf-fix-stop-${i}`}
                        style={{ fontSize: "0.58rem", padding: "0.12rem 0.42rem" }}
                        onClick={() => toggleStopHere(issue.nodeKey!, handle)}
                      >
                        Stop here
                      </button>
                    </>
                  ) : null}
                </div>
              );
            })}
          </div>
        </div>
        <div>
          <SubHead
            right={
              <span style={{ fontSize: "0.85rem", fontWeight: 800, color: cov.reliable ? (cov.coveragePct >= 100 ? "var(--emerald-500)" : "var(--amber-500)") : "var(--rose-500)" }} id="wf-coverage-big">
                {cov.reliable ? `${cov.coveragePct} %` : "not reliable"}
              </span>
            }
          >
            360° coverage (§9.3)
          </SubHead>
          {!cov.reliable ? (
            <Note tone="warn">Coverage: not reliable — fix {cov.errors} error(s) before this number can be trusted.</Note>
          ) : null}
          <div style={{ fontSize: "0.64rem", color: "var(--text-muted)", margin: "0.35rem 0" }} id="wf-coverage-breakdown">
            <span style={{ color: "var(--emerald-500)" }}>✓ Positive {cov.breakdown.positiveHandled}/{cov.breakdown.positiveTotal}</span>
            {" · "}
            <span style={{ color: "var(--rose-500)" }}>✗ Negative {cov.breakdown.negativeHandled}/{cov.breakdown.negativeTotal}</span>
            {" · "}
            <span style={{ color: "var(--amber-500)" }}>⛔⏱⚠ System {cov.breakdown.systemHandled}/{cov.breakdown.systemTotal}</span>
          </div>
          <div style={{ display: "grid", gap: "0.35rem", maxHeight: 175, overflow: "auto" }}>
            {cov.gaps.length === 0 ? <Note tone="ok">Every scenario has a handler.</Note> : null}
            {cov.gaps.map((gap, i) => (
              <div key={`${gap.scenario}-${i}`} style={{ display: "flex", alignItems: "center", gap: "0.5rem", fontSize: "0.66rem" }} id={`wf-gap-${i}`}>
                <span style={{ color: "var(--text-secondary)", flex: 1 }}>
                  <b style={{ color: "var(--text-primary)" }}>{gap.group}</b> · {gap.message}
                </span>
                <button type="button" className="btn-secondary" id={`wf-gap-handler-${i}`} style={{ fontSize: "0.6rem", padding: "0.15rem 0.5rem" }} onClick={() => addHandlerForGap(gap, i)}>
                  Add handler
                </button>
              </div>
            ))}
          </div>
          <div style={{ marginTop: "0.65rem" }}>
            <label style={{ display: "flex", alignItems: "center", gap: "0.45rem", fontSize: "0.7rem", color: "var(--text-primary)", cursor: "pointer" }}>
              <input id="wf-publish-ack" type="checkbox" checked={publishAck} onChange={(e) => setPublishAck(e.target.checked)} />
              Publish with unhandled scenarios ({cov.gaps.length})
            </label>
          </div>
        </div>
      </div>
    );
  };

  const renderSimulator = (): ReactNode => (
    <div>
      <div style={{ display: "flex", alignItems: "center", gap: "0.6rem", flexWrap: "wrap" }}>
        <span className="badge badge-warning" style={{ fontSize: "0.6rem" }} id="wf-sim-dryrun">
          Dry run — nothing is sent
        </span>
        <select id="wf-sim-lead" style={{ ...inputStyle, width: 190 }} value={simLeadId} onChange={(e) => setSimLeadId(e.target.value)}>
          <option value="">Sample lead</option>
          {pipelineLeads.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
        </select>
        <select id="wf-sim-pack" style={{ ...inputStyle, width: 220 }} value={simPackId} onChange={(e) => setSimPackId(e.target.value)}>
          {WF_SCENARIO_PACKS.map((p) => (
            <option key={p.id} value={p.id}>
              {p.label}
            </option>
          ))}
          <option value="__manual">Manual outcomes (below)</option>
        </select>
        <button type="button" className="btn-primary" id="wf-simulate-run" style={{ fontSize: "0.72rem", padding: "0.4rem 1rem" }} onClick={runSim}>
          Run
        </button>
      </div>
      <Note>{WF_SCENARIO_PACKS.find((p) => p.id === simPackId)?.description ?? "Pick the outcomes by hand, in the order the run hits the channel nodes, then run."}</Note>

      {simPackId === "__manual" ? (
        <div style={{ marginTop: "0.6rem", border: "1px solid var(--border)", borderRadius: 10, padding: "0.6rem 0.75rem" }}>
          <SubHead>Manual outcomes</SubHead>
          <div style={{ display: "flex", gap: "0.4rem", alignItems: "center", flexWrap: "wrap" }}>
            <select id="wf-sim-manual-kind" style={{ ...inputStyle, width: 170 }} value={simManualKind} onChange={(e) => { const k = e.target.value as WfNodeKind; setSimManualKind(k); setSimManualPort(nodeDef(k).outputs[0]?.id ?? "otherwise"); }}>
              {Object.values(WF_NODES)
                .filter((d) => d.category === "channel")
                .map((d) => (
                  <option key={d.kind} value={d.kind}>
                    {d.label}
                  </option>
                ))}
            </select>
            <select id="wf-sim-manual-port" style={{ ...inputStyle, width: 190 }} value={simManualPort} onChange={(e) => setSimManualPort(e.target.value)}>
              {nodeDef(simManualKind).outputs.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.id === GROUP_CONNECTED ? "✓ " : p.id === GROUP_NOT_CONNECTED ? "✗ " : ""}
                  {p.id === GROUP_CONNECTED ? "group: " : p.id === GROUP_NOT_CONNECTED ? "group: " : ""}
                  {p.label}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="btn-secondary"
              id="wf-sim-manual-add"
              style={{ fontSize: "0.68rem" }}
              onClick={() => setSimManual((m) => [...m, { kind: simManualKind, port: simManualPort }])}
            >
              Add outcome
            </button>
          </div>
          <div style={{ display: "flex", gap: "0.35rem", flexWrap: "wrap", marginTop: "0.45rem" }}>
            {simManual.map((c, i) => (
              <Chip key={`${c.kind}-${c.port}-${i}`} title={`Choice ${i + 1}`} onRemove={() => setSimManual((m) => m.filter((_, j) => j !== i))}>
                {i + 1}. {nodeDef(c.kind).label} → {portLabelOf(c.kind, c.port)}
              </Chip>
            ))}
            {simManual.length === 0 ? <Note>No manual outcomes yet — channel nodes fall back to their first port.</Note> : null}
          </div>
          {/* §9.4 / PS-15 — pick ✓ / ✗ (or a detail outcome) at each channel node */}
          <SubHead>Outcome per channel node</SubHead>
          <div style={{ display: "grid", gap: "0.3rem" }}>
            {graph.nodes.filter((n) => channelOf(n.kind)).length === 0 ? <Note>No channel node in this workflow yet.</Note> : null}
            {graph.nodes
              .filter((n) => channelOf(n.kind))
              .map((n) => (
                <div key={n.key} style={{ display: "flex", alignItems: "center", gap: "0.45rem", fontSize: "0.66rem" }}>
                  <span style={{ minWidth: 130, color: "var(--text-primary)", fontWeight: 700 }}>{n.label}</span>
                  <select id={`wf-sim-node-${n.key}`} style={{ ...inputStyle, width: 230 }} value={simNodeChoices[n.key] ?? ""} onChange={(e) => setSimNodeChoices((m) => ({ ...m, [n.key]: e.target.value }))}>
                    <option value="">default (first outcome)</option>
                    {outputsOf(n).map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.id === GROUP_CONNECTED ? "✓ " : p.id === GROUP_NOT_CONNECTED ? "✗ " : ""}
                        {p.label}
                      </option>
                    ))}
                  </select>
                </div>
              ))}
          </div>
        </div>
      ) : null}

      {simResult ? (
        <div style={{ marginTop: "0.75rem" }}>
          <SubHead right={<span className="badge badge-neutral" style={{ fontSize: "0.58rem" }}>{simLeadId ? leadById(simLeadId)?.name ?? "lead" : "sample lead"}</span>}>
            Time-lapse
          </SubHead>
          <div style={{ display: "grid", gap: "0.3rem", maxHeight: 180, overflow: "auto" }} id="wf-sim-timeline">
            {simResult.steps.map((step, i) => {
              const node = nodesByKey.get(step.nodeKey);
              const port = node && step.port ? outputsOf(node).find((p) => p.id === step.port) : undefined;
              return (
                <div key={`${step.nodeKey}-${i}`} id={`wf-sim-step-${i}`} style={{ display: "flex", alignItems: "baseline", gap: "0.55rem", fontSize: "0.68rem", borderLeft: "2px solid var(--border)", paddingLeft: "0.55rem" }}>
                  <span style={{ color: "var(--indigo-500)", fontWeight: 800, minWidth: 54 }}>{fmtOffset(step.atMs)}</span>
                  <span style={{ color: "var(--text-primary)", fontWeight: 700, minWidth: 130 }}>{step.nodeLabel}</span>
                  {port ? <PortPill node={node ?? { key: "", kind: step.kind, label: step.nodeLabel, x: 0, y: 0, config: {} }} port={port} small /> : null}
                  <span style={{ color: "var(--text-secondary)", flex: 1 }}>
                    {step.detail}
                    {step.effects.map((eff, j) => (
                      <span key={j} style={{ display: "block", color: "var(--emerald-500)", fontSize: "0.62rem" }}>
                        ↳ {eff}
                      </span>
                    ))}
                  </span>
                </div>
              );
            })}
          </div>
          <div style={{ display: "flex", gap: "1.25rem", marginTop: "0.55rem", fontSize: "0.68rem", color: "var(--text-secondary)" }} id="wf-sim-footer">
            <span>
              <b style={{ color: "var(--text-primary)" }}>Exit:</b> {simResult.exited ? simResult.exitReason ?? "run ended" : "still open"}
            </span>
            <span>
              <b style={{ color: "var(--text-primary)" }}>Cost:</b> {fmtCost(simResult.estimatedCost)}
            </span>
            <span>
              <b style={{ color: "var(--text-primary)" }}>Touches:</b>{" "}
              {simResult.touches.length ? simResult.touches.map((t) => `${t.channel} × ${t.count}`).join(" · ") : "none"}
            </span>
          </div>
        </div>
      ) : null}
    </div>
  );

  const renderRunDetail = (run: WorkflowRun): ReactNode => {
    const trace = nodeExecutionsOf(run.id);
    const events = workflowRunEvents(run.id);
    const lead = leadById(run.leadId);
    const callTokens = run.tokens.filter((t) => CALL_KINDS.includes((nodesByKey.get(t.nodeKey)?.kind ?? wf.publishedGraph?.nodes.find((n) => n.key === t.nodeKey)?.kind ?? "stop") as WfNodeKind));
    const messageTokens = run.tokens.filter((t) => MESSAGE_KINDS.includes((nodesByKey.get(t.nodeKey)?.kind ?? wf.publishedGraph?.nodes.find((n) => n.key === t.nodeKey)?.kind ?? "stop") as WfNodeKind));
    return (
      <div>
        <button type="button" className="btn-ghost" id="wf-run-back" style={{ fontSize: "0.68rem", marginBottom: "0.5rem" }} onClick={() => setOpenRunId(null)}>
          ← All runs
        </button>
        <SubHead right={<span className={`badge ${RUN_STATUS_META[run.status].cls}`} style={{ fontSize: "0.58rem" }}>{RUN_STATUS_META[run.status].label}</span>}>
          Run · {lead?.name ?? run.leadId}
        </SubHead>
        <div style={{ fontSize: "0.66rem", color: "var(--text-muted)", lineHeight: 1.6 }} id="wf-run-meta">
          <div>
            version {run.workflowVersion} · enrolled by {run.enrolledBy.replace("_", " ")} · started {timeAgo(run.startedAt)}
          </div>
          <div>
            current: {run.tokens.map((t) => `${labelOfKey(t.nodeKey)}${t.dueAt ? ` (due ${timeAgo(t.dueAt)})` : ""}`).join(" · ") || "—"}
          </div>
          {run.pauseReason ? <div>paused: {run.pauseReason}</div> : null}
          {run.exitReason ? <div>exit: {run.exitReason}</div> : null}
          <div style={{ display: "flex", gap: "0.3rem", flexWrap: "wrap", marginTop: "0.3rem" }}>
            {Object.entries(run.variables).map(([k, v]) => (
              <Chip key={k} title="Run variable">
                {k} = {String(v)}
              </Chip>
            ))}
          </div>
        </div>

        <SubHead>Why did it do that? (trace)</SubHead>
        <div style={{ display: "grid", gap: "0.35rem", maxHeight: 190, overflow: "auto" }}>
          {trace.length === 0 ? <Note>No node has executed yet — the first tick will schedule it.</Note> : null}
          {trace.map((ex) => {
            const node = nodesByKey.get(ex.nodeKey) ?? wf.publishedGraph?.nodes.find((n) => n.key === ex.nodeKey);
            const port = node && ex.outcomePort ? outputsOf(node).find((p) => p.id === ex.outcomePort) : undefined;
            return (
              <div key={ex.id} id={`wf-trace-${ex.id}`} style={{ borderLeft: "2px solid var(--border)", paddingLeft: "0.55rem", fontSize: "0.66rem" }}>
                <div style={{ display: "flex", alignItems: "center", gap: "0.4rem", flexWrap: "wrap" }}>
                  <b style={{ color: "var(--text-primary)" }}>{node?.label ?? ex.nodeKey}</b>
                  <span className="badge badge-neutral" style={{ fontSize: "0.52rem" }}>
                    attempt {ex.attempt}
                  </span>
                  <span className={`badge ${ex.status === "blocked" ? "badge-danger" : ex.status === "completed" ? "badge-success" : ex.status === "waiting" ? "badge-warning" : "badge-neutral"}`} style={{ fontSize: "0.52rem" }}>
                    {ex.status}
                  </span>
                  {port ? <PortPill node={node ?? { key: "", kind: "merge", label: "", x: 0, y: 0, config: {} }} port={port} small /> : null}
                  {ex.policyDecision ? (
                    <span className={`badge ${ex.policyDecision === "allowed" ? "badge-success" : ex.policyDecision === "blocked" ? "badge-danger" : "badge-warning"}`} style={{ fontSize: "0.52rem" }}>
                      policy: {ex.policyDecision.replace("_", " ")}
                    </span>
                  ) : null}
                  {ex.cost ? <span style={{ color: "var(--text-muted)" }}>{fmtCost(ex.cost)}</span> : null}
                </div>
                <div style={{ color: "var(--text-secondary)" }}>{ex.detail}</div>
                <div style={{ color: "var(--text-muted)", fontSize: "0.58rem" }}>
                  {timeAgo(ex.startedAt)}
                  {ex.finishedAt ? ` → ${timeAgo(ex.finishedAt)}` : ""}
                  {ex.scheduledFor ? ` · scheduled ${timeAgo(ex.scheduledFor)}` : ""}
                </div>
              </div>
            );
          })}
        </div>

        <SubHead>Events</SubHead>
        <div style={{ display: "grid", gap: "0.25rem", maxHeight: 120, overflow: "auto" }}>
          {events.length === 0 ? <Note>No events recorded.</Note> : null}
          {events.map((ev) => (
            <div key={ev.id} id={`wf-event-${ev.id}`} style={{ fontSize: "0.63rem", color: "var(--text-secondary)" }}>
              <span className="badge badge-neutral" style={{ fontSize: "0.5rem", marginRight: "0.4rem" }}>
                {ev.type.replace(/_/g, " ")}
              </span>
              {ev.message} · <span style={{ color: "var(--text-muted)" }}>{timeAgo(ev.at)}</span>
            </div>
          ))}
        </div>

        <SubHead>Actions</SubHead>
        <div style={{ display: "grid", gap: "0.5rem" }}>
          <div style={{ display: "flex", gap: "0.35rem", flexWrap: "wrap" }}>
            <input id="wf-run-pause-reason" style={{ ...inputStyle, width: 170 }} placeholder="Pause reason" value={pauseReason} onChange={(e) => setPauseReason(e.target.value)} />
            <button type="button" className="btn-secondary" id="wf-run-pause" style={{ fontSize: "0.68rem" }} onClick={() => { pauseRun(run.id, pauseReason.trim() || "Paused from builder"); toast("Run paused.", "info"); }}>
              Pause
            </button>
            <button type="button" className="btn-secondary" id="wf-run-resume" style={{ fontSize: "0.68rem" }} onClick={() => { resumeRun(run.id); toast("Run resumed.", "info"); }}>
              Resume
            </button>
            <input id="wf-run-exit-reason" style={{ ...inputStyle, width: 170 }} placeholder="Exit reason" value={exitReason} onChange={(e) => setExitReason(e.target.value)} />
            <button type="button" className="btn-danger" id="wf-run-exit" style={{ fontSize: "0.68rem" }} onClick={() => { exitRun(run.id, exitReason.trim() || "Exited from builder"); toast("Run exited.", "info"); }}>
              Exit
            </button>
          </div>
          {callTokens.map((t) => {
            const node = nodesByKey.get(t.nodeKey) ?? wf.publishedGraph?.nodes.find((n) => n.key === t.nodeKey);
            if (!node) return null;
            return (
              <div key={t.nodeKey} style={{ display: "flex", gap: "0.35rem", alignItems: "center", flexWrap: "wrap" }}>
                <span style={{ fontSize: "0.64rem", color: "var(--text-muted)" }}>Log call outcome · {node.label}</span>
                <select id="wf-run-outcome-port" style={{ ...inputStyle, width: 190 }} value={outcomePort} onChange={(e) => setOutcomePort(e.target.value)}>
                  <option value="">— outcome —</option>
                  {outputsOf(node).map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="btn-primary"
                  id="wf-run-log-outcome"
                  style={{ fontSize: "0.68rem" }}
                  onClick={() => {
                    if (!outcomePort) {
                      toast("Pick the call outcome port.", "warn");
                      return;
                    }
                    resolveTokenOutcome(run.id, t.nodeKey, outcomePort, "Logged from builder");
                    toast("Call outcome logged — the run advances on the next tick.", "success");
                  }}
                >
                  Log outcome
                </button>
              </div>
            );
          })}
          {messageTokens.map((t) => {
            const node = nodesByKey.get(t.nodeKey) ?? wf.publishedGraph?.nodes.find((n) => n.key === t.nodeKey);
            if (!node) return null;
            return (
              <div key={t.nodeKey} style={{ display: "flex", gap: "0.35rem", alignItems: "center", flexWrap: "wrap" }}>
                <span style={{ fontSize: "0.64rem", color: "var(--text-muted)" }}>Log reply · {node.label}</span>
                <input id="wf-run-reply-text" style={{ ...inputStyle, width: 210 }} placeholder="Reply text" value={replyText} onChange={(e) => setReplyText(e.target.value)} />
                <span className="badge badge-neutral" style={{ fontSize: "0.55rem" }} id="wf-run-reply-intent">
                  intent: {replyText ? classifyReply(replyText) : "—"}
                </span>
                <button
                  type="button"
                  className="btn-primary"
                  id="wf-run-log-reply"
                  style={{ fontSize: "0.68rem" }}
                  onClick={() => {
                    const intent = classifyReply(replyText);
                    workflowEvent({ type: "message.replied", leadId: run.leadId, payload: { intent, text: replyText } });
                    setReplyText("");
                    toast(`Reply logged as “${intent}”.`, "success");
                  }}
                >
                  Log reply
                </button>
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  const renderRuns = (): ReactNode => {
    const filtered = runFilter === "all" ? runs : runs.filter((r) => r.status === runFilter);
    if (openRun) return renderRunDetail(openRun);
    return (
      <div>
        <div style={{ display: "flex", gap: "0.5rem", alignItems: "center", flexWrap: "wrap" }}>
          <select id="wf-run-filter" style={{ ...inputStyle, width: 150 }} value={runFilter} onChange={(e) => setRunFilter(e.target.value as WfRunStatus | "all")}>
            <option value="all">All statuses</option>
            {(["active", "waiting", "paused", "completed", "exited", "failed"] as WfRunStatus[]).map((s) => (
              <option key={s} value={s}>
                {RUN_STATUS_META[s].label}
              </option>
            ))}
          </select>
          <select id="wf-run-enroll-lead" style={{ ...inputStyle, width: 190 }} value={enrollLeadId} onChange={(e) => setEnrollLeadId(e.target.value)}>
            <option value="">— pick a lead —</option>
            {pipelineLeads.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>
          <button type="button" className="btn-primary" id="wf-run-enroll" style={{ fontSize: "0.7rem" }} onClick={doEnroll}>
            Enroll test lead
          </button>
          <span className="badge badge-neutral" style={{ fontSize: "0.58rem" }} id="wf-run-count">
            {filtered.length} run(s)
          </span>
        </div>
        <div style={{ display: "grid", gap: "0.3rem", maxHeight: 200, overflow: "auto", marginTop: "0.55rem" }}>
          {filtered.length === 0 ? <Note>No runs yet — enroll a test lead or wait for the live triggers.</Note> : null}
          {filtered.map((run) => {
            const lead = leadById(run.leadId);
            const due = run.tokens.map((t) => t.dueAt).filter((d): d is number => typeof d === "number");
            const nextDue = due.length ? Math.min(...due) : null;
            return (
              <button
                key={run.id}
                type="button"
                id={`wf-run-${run.id}`}
                onClick={() => setOpenRunId(run.id)}
                style={{
                  textAlign: "left",
                  background: "transparent",
                  border: "1px solid var(--border)",
                  borderRadius: 8,
                  padding: "0.45rem 0.65rem",
                  cursor: "pointer",
                  display: "flex",
                  alignItems: "center",
                  gap: "0.6rem",
                  flexWrap: "wrap",
                }}
              >
                <span style={{ fontWeight: 700, fontSize: "0.72rem", color: "var(--text-primary)", minWidth: 110 }}>{lead?.name ?? "Unknown lead"}</span>
                <span className={`badge ${RUN_STATUS_META[run.status].cls}`} style={{ fontSize: "0.55rem" }}>
                  {RUN_STATUS_META[run.status].label}
                </span>
                <span style={{ fontSize: "0.64rem", color: "var(--text-secondary)", flex: 1 }}>
                  {run.tokens.map((t) => labelOfKey(t.nodeKey)).join(" · ") || "finished"}
                </span>
                <span style={{ fontSize: "0.6rem", color: "var(--text-muted)" }}>{nextDue ? `next ${timeAgo(nextDue)}` : ""}</span>
                <span style={{ fontSize: "0.6rem", color: "var(--text-muted)" }}>started {timeAgo(run.startedAt)}</span>
              </button>
            );
          })}
        </div>
      </div>
    );
  };

  // ── linear view (§5.5 — accessible outline with the same string actions) ──
  const renderLinear = (): ReactNode => {
    const outline = linearOutline(graph);
    return (
      <div style={{ padding: "1rem", overflow: "auto", height: "100%" }} id="wf-linear-view">
        <SubHead>Linear view — outline with string actions</SubHead>
        <ol style={{ listStyle: "none", margin: 0, padding: 0 }}>
          {outline.map(({ node, via, depth }, i) => {
            const from = graph.edges.find((e) => e.to === node.key && (e.label ?? e.port) === via);
            const src = from ? nodesByKey.get(from.from) : undefined;
            const tone: WfPortTone = from && src ? edgePolarityOf(src, from) : "neutral";
            return (
              <li key={`${node.key}-${i}`} id={`wf-linear-${node.key}`} style={{ margin: "0.35rem 0", paddingLeft: depth * 18, fontSize: "0.72rem", color: "var(--text-primary)" }}>
                <div onClick={() => setSel({ t: "node", key: node.key })} style={{ cursor: "pointer" }}>
                  {depth > 0 ? (
                    <span style={{ color: TONE_COLOR[tone], fontWeight: 700, marginRight: 6 }} title={`${tone} string`}>
                      {TONE_ICON[tone]} {via}
                    </span>
                  ) : (
                    <span style={{ color: "var(--emerald-500)", fontWeight: 700, marginRight: 6 }}>◉ start</span>
                  )}
                  <b>{nodeDef(node.kind).icon}</b> {node.label}
                  <span style={{ color: "var(--text-muted)", fontSize: "0.62rem" }}> · {nodeDef(node.kind).label}</span>
                  {stopHereSet(node).size ? (
                    <span style={{ color: "var(--amber-500)", fontSize: "0.6rem" }}> · ⏹ {stopHereSet(node).size} “Stop here”</span>
                  ) : null}
                </div>
                {/* §5.5 — attach / detach strings right from the outline */}
                <div style={{ display: "flex", flexWrap: "wrap", gap: "0.3rem", margin: "0.2rem 0 0.35rem", paddingLeft: 14 }}>
                  {visiblePorts(node, graph, showSystemPorts).map((p) => {
                    const edge = graph.edges.find((ed) => ed.from === node.key && ed.port === p.id);
                    const target = edge ? nodesByKey.get(edge.to) : undefined;
                    const tone2 = portTone(node, p.id);
                    return (
                      <span
                        key={p.id}
                        id={`wf-linear-handle-${node.key}-${p.id}`}
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 4,
                          fontSize: "0.6rem",
                          borderWidth: 1,
                          borderStyle: tone2 === "timeout" || tone2 === "blocked" ? "dotted" : "solid",
                          borderColor: TONE_COLOR[tone2],
                          borderRadius: 999,
                          padding: "0.08rem 0.45rem",
                          color: TONE_COLOR[tone2],
                        }}
                      >
                        {TONE_ICON[tone2]} {p.id === GROUP_CONNECTED ? groupLabelsOf(node).connected : p.id === GROUP_NOT_CONNECTED ? groupLabelsOf(node).not_connected : p.label}
                        {edge ? (
                          <>
                            <span style={{ color: "var(--text-muted)" }}>→ {target?.label ?? edge.to}</span>
                            <button
                              type="button"
                              className="btn-ghost"
                              style={{ fontSize: "0.55rem", padding: "0 0.25rem" }}
                              title="Detach this string"
                              onClick={() => {
                                applyGraph((g) => detachString(g, edge.id));
                                setAnnounce(`${p.label} branch detached.`);
                              }}
                            >
                              ✕
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            className="btn-ghost"
                            style={{ fontSize: "0.55rem", padding: "0 0.25rem" }}
                            title={`Add a step under ${p.label}`}
                            onClick={(ev) => openQuickAdd(node, p.id, undefined, ev.clientX, ev.clientY)}
                          >
                            ＋ add step under {p.label}
                          </button>
                        )}
                      </span>
                    );
                  })}
                </div>
              </li>
            );
          })}
        </ol>
        {graph.nodes.length - outline.length > 0 ? (
          <Note tone="warn">{graph.nodes.length - outline.length} node(s) not reachable from any trigger.</Note>
        ) : null}
      </div>
    );
  };

  const drawerTabBtn = (tab: DrawerTab, label: string, id: string): ReactNode => (
    <button
      type="button"
      id={id}
      className={drawer === tab ? "btn-primary" : "btn-ghost"}
      style={{ fontSize: "0.68rem", padding: "0.28rem 0.7rem" }}
      onClick={() => setDrawer((d) => (d === tab ? null : tab))}
    >
      {label}
    </button>
  );

  return (
    <div className="card animate-fade-up" style={{ padding: "1rem", marginTop: "1rem" }}>
      {/* header */}
      <div style={{ display: "flex", alignItems: "center", gap: "0.55rem", flexWrap: "wrap", marginBottom: "0.75rem" }}>
        <button type="button" className="btn-ghost" id="wf-back" style={{ fontSize: "0.72rem" }} onClick={onBack}>
          ← Workflows
        </button>
        <input id="wf-name" style={{ ...inputStyle, width: 240, fontWeight: 800 }} value={meta.name} onChange={(e) => patchMeta({ name: e.target.value })} />
        <StatusBadge status={wf.status} />
        <Chip title="Target: Pipeline CRM">Target · Pipeline CRM · {getCrm().pipelines.find((p) => p.id === wf.pipelineId)?.name ?? wf.pipelineId}</Chip>
        {dirty ? (
          <span style={{ fontSize: "0.66rem", color: "var(--amber-500)" }}>Unsaved…</span>
        ) : savedAt ? (
          <span style={{ fontSize: "0.66rem", color: "var(--emerald-500)" }} id="wf-saved">
            Saved
          </span>
        ) : null}
        {hasDraftChanges ? (
          <span className="badge badge-warning" style={{ fontSize: "0.55rem" }} id="wf-draft-indicator">
            Unpublished draft changes
          </span>
        ) : null}
        <div style={{ flex: 1 }} />
        <button type="button" className="btn-secondary" id="wf-pause" style={{ fontSize: "0.72rem" }} onClick={togglePause}>
          {wf.status === "paused" ? "Resume" : "Pause"}
        </button>
        <button type="button" className="btn-primary" id="wf-publish" style={{ fontSize: "0.72rem" }} onClick={() => void doPublish()}>
          Publish
        </button>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "232px minmax(0, 1fr) 320px", gap: "0.75rem", height: "calc(100vh - 220px)", minHeight: 620 }}>
        {/* palette */}
        <div style={{ border: "1px solid var(--border)", borderRadius: 12, overflow: "auto", padding: "0.55rem" }} id="wf-palette">
          <SubHead>Node palette</SubHead>
          <Note>Drag onto the canvas.</Note>
          <div style={{ display: "grid", gap: "0.55rem", marginTop: "0.55rem" }}>
            {PALETTE_GROUPS.map((group) => (
              <div key={group.key}>
                <button
                  type="button"
                  id={`wf-palette-group-${group.key}`}
                  onClick={() => setCollapsed((c) => ({ ...c, [group.key]: !c[group.key] }))}
                  style={{
                    width: "100%",
                    textAlign: "left",
                    background: "transparent",
                    border: "none",
                    color: "var(--text-label)",
                    fontSize: "0.66rem",
                    fontWeight: 800,
                    textTransform: "uppercase",
                    letterSpacing: 0.4,
                    cursor: "pointer",
                    padding: "0.25rem 0.15rem",
                  }}
                >
                  {collapsed[group.key] ? "▸" : "▾"} {group.label}
                </button>
                {!collapsed[group.key] ? (
                  <div style={{ display: "grid", gap: "0.35rem" }}>
                    {Object.values(WF_NODES)
                      .filter((def) => def.category === group.key)
                      .map((def) => (
                        <button
                          key={def.kind}
                          type="button"
                          id={`wf-palette-${def.kind}`}
                          draggable
                          title={def.blurb}
                          onDragStart={(e: DragEvent<HTMLButtonElement>) => {
                            e.dataTransfer.setData("application/x-wf-kind", def.kind);
                            e.dataTransfer.effectAllowed = "copy";
                          }}
                          style={{
                            display: "flex",
                            alignItems: "center",
                            gap: "0.45rem",
                            textAlign: "left",
                            background: "var(--bg-elevated)",
                            border: `1px solid var(--border)`,
                            borderLeft: `3px solid ${def.accent}`,
                            borderRadius: 8,
                            padding: "0.35rem 0.5rem",
                            cursor: "grab",
                            color: "var(--text-primary)",
                          }}
                        >
                          <span aria-hidden="true" style={{ fontSize: "0.85rem" }}>
                            {def.icon}
                          </span>
                          <span style={{ minWidth: 0 }}>
                            <span style={{ display: "block", fontSize: "0.68rem", fontWeight: 700 }}>{def.label}</span>
                            <span style={{ display: "block", fontSize: "0.56rem", color: "var(--text-muted)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{def.blurb}</span>
                          </span>
                        </button>
                      ))}
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        </div>

        {/* center */}
        <div style={{ display: "flex", flexDirection: "column", gap: "0.55rem", minWidth: 0 }}>
          {/* guards bar */}
          <div id="wf-guards" style={{ border: "1px solid var(--border)", borderRadius: 12, padding: "0.45rem 0.65rem", display: "flex", gap: "0.4rem", flexWrap: "wrap", alignItems: "center" }}>
            <span style={{ fontSize: "0.6rem", fontWeight: 800, color: "var(--text-label)", textTransform: "uppercase", letterSpacing: 0.4 }}>Global guards</span>
            {graph.guards.map((g) => (
              <span
                key={g.id}
                id={`wf-guard-${g.id}`}
                title={g.locked ? "Safety-critical — cannot be disabled" : `${GUARD_EVENT_LABEL[g.event]} guard`}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "0.35rem",
                  fontSize: "0.62rem",
                  fontWeight: 700,
                  color: g.enabled || g.locked ? "var(--text-primary)" : "var(--text-muted)",
                  border: `1px solid ${g.enabled || g.locked ? "var(--indigo-500)" : "var(--border)"}`,
                  background: g.enabled || g.locked ? "color-mix(in srgb, var(--indigo-500) 12%, transparent)" : "transparent",
                  borderRadius: 999,
                  padding: "0.18rem 0.55rem",
                  opacity: g.locked ? 1 : 1,
                }}
              >
                <button
                  type="button"
                  id={`wf-guard-toggle-${g.id}`}
                  disabled={g.locked}
                  title={g.locked ? "Safety-critical — cannot be disabled" : "Toggle guard"}
                  onClick={() => toggleGuard(g.id)}
                  style={{
                    background: "none",
                    border: "none",
                    color: "inherit",
                    cursor: g.locked ? "not-allowed" : "pointer",
                    padding: 0,
                    fontSize: "0.62rem",
                    fontWeight: 800,
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "0.25rem",
                  }}
                >
                  {g.locked ? "🔒" : g.enabled ? "◉" : "○"}
                </button>
                {guardText(g)}
                {g.event === "max_duration" ? (
                  <input
                    id={`wf-guard-days-${g.id}`}
                    type="number"
                    min={1}
                    value={g.days ?? 30}
                    onChange={(e) => setGuardDays(g.id, Math.max(1, Number(e.target.value)))}
                    style={{ width: 44, background: "var(--bg-input, var(--c-0d0d14))", border: "1px solid var(--border)", borderRadius: 6, color: "var(--text-primary)", fontSize: "0.62rem", padding: "0.05rem 0.25rem" }}
                  />
                ) : null}
              </span>
            ))}
          </div>

          {/* toolbar */}
          <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap", alignItems: "center" }}>
            <button type="button" className="btn-ghost" id="wf-zoom-out" style={{ fontSize: "0.7rem", padding: "0.24rem 0.55rem" }} onClick={() => { setGraphState((g) => ({ ...g, viewport: { ...vp, zoom: Math.max(MIN_ZOOM, vp.zoom - 0.15) } })); setDirty(true); }}>
              −
            </button>
            <span style={{ fontSize: "0.68rem", color: "var(--text-secondary)", minWidth: 42, textAlign: "center" }} id="wf-zoom-pct">
              {Math.round(vp.zoom * 100)} %
            </span>
            <button type="button" className="btn-ghost" id="wf-zoom-in" style={{ fontSize: "0.7rem", padding: "0.24rem 0.55rem" }} onClick={() => { setGraphState((g) => ({ ...g, viewport: { ...vp, zoom: Math.min(MAX_ZOOM, vp.zoom + 0.15) } })); setDirty(true); }}>
              +
            </button>
            <button type="button" className="btn-ghost" id="wf-zoom-reset" style={{ fontSize: "0.68rem", padding: "0.24rem 0.55rem" }} onClick={() => { setGraphState((g) => ({ ...g, viewport: { x: 0, y: 0, zoom: 1 } })); setDirty(true); }}>
              Reset
            </button>
            <button type="button" className="btn-secondary" id="wf-auto-layout" style={{ fontSize: "0.68rem", padding: "0.24rem 0.65rem" }} title="The canvas is always laid out vertically: Triggers on top, actions below" onClick={() => setAnnounce("The canvas is auto-laid-out: triggers on top, actions stacked below.")}>
              Tidy flow
            </button>
            <button
              type="button"
              id="wf-toggle-lane-bands"
              className={laneBands ? "btn-primary" : "btn-ghost"}
              style={{ fontSize: "0.68rem", padding: "0.24rem 0.6rem" }}
              aria-pressed={laneBands}
              title="Faint green / rose bands behind the positive and negative branches (§5.4)"
              onClick={() => setLaneBands((v) => !v)}
            >
              Lane bands
            </button>
            <button type="button" className="btn-ghost" id="wf-undo" style={{ fontSize: "0.68rem", padding: "0.24rem 0.55rem" }} title="Undo (Ctrl+Z)" onClick={undo}>
              ↶ Undo
            </button>
            <button type="button" className="btn-ghost" id="wf-redo" style={{ fontSize: "0.68rem", padding: "0.24rem 0.55rem" }} title="Redo (Ctrl+Shift+Z)" onClick={redo}>
              ↷ Redo
            </button>
            <button
              type="button"
              id="wf-toggle-system-ports"
              className={showSystemPorts ? "btn-primary" : "btn-ghost"}
              style={{ fontSize: "0.68rem", padding: "0.24rem 0.6rem" }}
              title="Show blocked / error / do-not-contact handles (§5.1)"
              onClick={() => setShowSystemPorts((v) => !v)}
            >
              System ports
            </button>
            <div style={{ width: 1, height: 18, background: "var(--border)" }} />
            {drawerTabBtn("validate", errorCount ? `Validate (${errorCount})` : "Validate", "wf-toggle-validate")}
            {drawerTabBtn("simulate", "Simulate", "wf-toggle-simulate")}
            {drawerTabBtn("runs", `Runs (${runs.length})`, "wf-toggle-runs")}
            <button
              type="button"
              id="wf-toggle-counts"
              className={showCounts ? "btn-primary" : "btn-ghost"}
              style={{ fontSize: "0.68rem", padding: "0.24rem 0.6rem" }}
              onClick={() => setShowCounts((v) => !v)}
            >
              Live counts
            </button>
            <button
              type="button"
              id="wf-toggle-linear"
              className={linearView ? "btn-primary" : "btn-ghost"}
              style={{ fontSize: "0.68rem", padding: "0.24rem 0.6rem" }}
              onClick={() => setLinearView((v) => !v)}
            >
              Linear view
            </button>
          </div>

          {/* canvas / linear */}
          {linearView ? (
            <div style={{ flex: 1, border: "1px solid var(--border)", borderRadius: 12, overflow: "auto", minHeight: 0 }}>{renderLinear()}</div>
          ) : (
            <div
              id="wf-canvas"
              ref={canvasRef}
              onDragOver={onCanvasDragOver}
              onDrop={onCanvasDrop}
              onPointerDown={onCanvasPointerDown}
              onPointerMove={onCanvasPointerMove}
              onPointerUp={onCanvasPointerUp}
              style={{
                flex: 1,
                position: "relative",
                overflow: "hidden",
                borderRadius: 12,
                border: "1px solid var(--border)",
                background: "var(--bg-panel)",
                cursor: "grab",
                minHeight: 0,
                touchAction: "none",
              }}
            >
              <div
                aria-hidden="true"
                style={{
                  position: "absolute",
                  inset: 0,
                  backgroundImage: "radial-gradient(circle, color-mix(in srgb, var(--slate-400) 22%, transparent) 1.2px, transparent 1.2px)",
                  backgroundSize: `${24 * vp.zoom}px ${24 * vp.zoom}px`,
                  backgroundPosition: `${vp.x}px ${vp.y}px`,
                }}
              />
              <div style={{ position: "absolute", inset: 0, transform: `translate(${vp.x}px, ${vp.y}px) scale(${vp.zoom})`, transformOrigin: "0 0" }}>
                <svg style={{ position: "absolute", left: 0, top: 0, width: 1, height: 1, overflow: "visible", pointerEvents: "none" }}>
                  {graph.edges.map((e) => {
                    const from = nodesByKey.get(e.from);
                    const to = nodesByKey.get(e.to);
                    if (!from || !to) return null;
                    // §5.4 — skip strings whose endpoints are folded away behind a collapse
                    if (hidden.has(e.from) || (hidden.has(e.to) && !(graph.ui?.collapsedEdges ?? []).includes(e.id))) return null;
                    const p1 = outPortPos(from, e.port, graph, showSystemPorts, showCounts);
                    const p2 = inPortPos(to, graph);
                    const d = edgePath(p1.x, p1.y, p2.x, p2.y);
                    const tone = edgePolarityOf(from, e);
                    const isSelEdge = sel?.t === "edge" && sel.id === e.id;
                    const onSimPath = simEdgeIds.has(e.id);
                    const dimmed = highlightTone !== null && tone !== highlightTone;
                    const volume = strCounts.get(e.id) ?? 0;
                    const label = e.label ?? outputsOf(from).find((p) => p.id === e.port)?.label ?? e.port;
                    const isCollapsed = (graph.ui?.collapsedEdges ?? []).includes(e.id);
                    const mid = isCollapsed
                      ? { x: p1.x + (p2.x - p1.x) * 0.42, y: p1.y + (p2.y - p1.y) * 0.42 }
                      : { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
                    const dDraw = isCollapsed ? edgePath(p1.x, p1.y, mid.x, mid.y) : d;
                    return (
                      <g key={e.id} opacity={dimmed ? 0.15 : 1}>
                        <path
                          id={`wf-edge-${e.id}`}
                          data-wf-edge={e.id}
                          d={dDraw}
                          stroke={TONE_COLOR[tone]}
                          strokeWidth={isSelEdge ? 4 : tone === "error" ? 3 : 2 + Math.min(2, volume / 5)}
                          strokeDasharray={TONE_DASH[tone] || undefined}
                          fill="none"
                          pointerEvents="stroke"
                          className={onSimPath ? "wf-sim-path" : undefined}
                          style={{ cursor: "pointer" }}
                        />
                        <path
                          data-wf-edge={e.id}
                          d={dDraw}
                          stroke="transparent"
                          strokeWidth={12}
                          fill="none"
                          pointerEvents="stroke"
                          style={{ cursor: "pointer" }}
                          onClick={() => setSel({ t: "edge", id: e.id })}
                        />
                        {/* §4.1 — label chip on branch strings (chain lines stay clean); below 60 % zoom only the icon stays */}
                        {e.label || (e.kind ?? "primary") !== "primary" ? (
                          vp.zoom >= 0.6 ? (
                            <text
                              x={mid.x}
                              y={mid.y - 7}
                              textAnchor="middle"
                              style={{ fontSize: 9, fontWeight: 700, pointerEvents: "none" }}
                              fill={TONE_COLOR[tone]}
                              stroke="var(--bg-base)"
                              strokeWidth={3}
                              paintOrder="stroke"
                            >
                              {TONE_ICON[tone]} {label}
                            </text>
                          ) : (
                            <text
                              x={mid.x}
                              y={mid.y - 7}
                              textAnchor="middle"
                              style={{ fontSize: 10, fontWeight: 700, pointerEvents: "none" }}
                              fill={TONE_COLOR[tone]}
                              stroke="var(--bg-base)"
                              strokeWidth={3}
                              paintOrder="stroke"
                            >
                              {TONE_ICON[tone]}
                            </text>
                          )
                        ) : null}
                        {/* §10 — live volume badge on the string */}
                        {volume > 0 ? (
                          <text x={mid.x} y={mid.y + 22} textAnchor="middle" style={{ fontSize: 8, fontWeight: 700, pointerEvents: "none" }} fill="var(--slate-400)" stroke="var(--bg-base)" strokeWidth={3} paintOrder="stroke">
                            {volume} lead{volume === 1 ? "" : "s"}
                          </text>
                        ) : null}
                        {/* §5.4 — collapsed branch folds into a "⋯ N steps" pill */}
                        {isCollapsed ? (
                          <g
                            style={{ cursor: "pointer" }}
                            onClick={(ev) => {
                              ev.stopPropagation();
                              applyGraph((gr) => toggleBranchCollapse(gr, e.id));
                            }}
                          >
                            <rect x={mid.x - 36} y={mid.y - 2} width={72} height={16} rx={8} fill="var(--c-0d0d14)" stroke={TONE_COLOR[tone]} strokeWidth={1.2} />
                            <text x={mid.x} y={mid.y + 9.5} textAnchor="middle" style={{ fontSize: 9, fontWeight: 700, pointerEvents: "none" }} fill={TONE_COLOR[tone]}>
                              ⋯ {collapsedBranchSize(graph, e.id)} steps
                            </text>
                          </g>
                        ) : (
                          <>
                            {/* PS-5 — midpoint "+" inserts a step between the two nodes */}
                            <g
                              id={`wf-edgeplus-${e.id}`}
                              data-wf-plus="1"
                              role="button"
                              aria-label={`Insert a step between ${from.label} and ${to.label}`}
                              style={{ cursor: "pointer", opacity: isSelEdge || onSimPath ? 1 : 0.85 }}
                              onClick={(ev) => {
                                ev.stopPropagation();
                                setSel({ t: "edge", id: e.id });
                                setQaMode("add");
                                setQuickAdd({
                                  nodeKey: e.from,
                                  portId: e.port,
                                  edgeId: e.id,
                                  at: { x: snap(mid.x - 90), y: snap(mid.y + 30) },
                                  clientX: ev.clientX,
                                  clientY: ev.clientY,
                                });
                              }}
                            >
                              <circle cx={mid.x} cy={mid.y + 6} r={7} fill="var(--c-0d0d14)" stroke={TONE_COLOR[tone]} strokeWidth={1.2} />
                              <text x={mid.x} y={mid.y + 9.5} textAnchor="middle" style={{ fontSize: 10, fontWeight: 800, pointerEvents: "none" }} fill={TONE_COLOR[tone]}>
                                ＋
                              </text>
                            </g>
                            {/* §5.4 — collapse everything downstream into a pill (shown once the string is selected) */}
                            {isSelEdge ? (
                              <g
                                style={{ cursor: "pointer" }}
                                onClick={(ev) => {
                                  ev.stopPropagation();
                                  setSel({ t: "edge", id: e.id });
                                  applyGraph((gr) => toggleBranchCollapse(gr, e.id));
                                  setAnnounce("Branch collapsed.");
                                }}
                              >
                                <circle cx={mid.x + 17} cy={mid.y + 6} r={6} fill="var(--c-0d0d14)" stroke={TONE_COLOR[tone]} strokeWidth={1} />
                                <text x={mid.x + 17} y={mid.y + 9.5} textAnchor="middle" style={{ fontSize: 8, fontWeight: 800, pointerEvents: "none" }} fill={TONE_COLOR[tone]}>
                                  ⌄
                                </text>
                              </g>
                            ) : null}
                            {/* §5.2 — the string's end: drag to re-route, drop on empty to detach (selected strings) */}
                            {isSelEdge ? (
                              <circle
                                cx={p2.x}
                                cy={p2.y}
                                r={5}
                                fill="var(--c-0d0d14)"
                                stroke={TONE_COLOR[tone]}
                                strokeWidth={1.4}
                                pointerEvents="all"
                                style={{ cursor: "grab" }}
                                onPointerDown={(ev) => startEdgeDrag(ev, e.id)}
                              />
                            ) : null}
                          </>
                        )}
                      </g>
                    );
                  })}
                  {linkSrc && linkPos
                    ? (() => {
                        const src = nodesByKey.get(linkSrc.from);
                        if (!src) return null;
                        const p1 = outPortPos(src, linkSrc.port, graph, showSystemPorts, showCounts);
                        return <path d={edgePath(p1.x, p1.y, linkPos.x, linkPos.y)} stroke="var(--indigo-500)" strokeWidth={2} strokeDasharray="6 4" fill="none" pointerEvents="none" />;
                      })()
                    : null}
                  {edgeDrag && edgeDragPos
                    ? (() => {
                        const edge = graph.edges.find((ed) => ed.id === edgeDrag.edgeId);
                        const src = edge ? nodesByKey.get(edge.from) : undefined;
                        if (!edge || !src) return null;
                        const p1 = outPortPos(src, edge.port, graph, showSystemPorts, showCounts);
                        return <path d={edgePath(p1.x, p1.y, edgeDragPos.x, edgeDragPos.y)} stroke="var(--indigo-500)" strokeWidth={2} strokeDasharray="6 4" fill="none" pointerEvents="none" />;
                      })()
                    : null}
                </svg>
                {/* §5.4 — faint positive / negative lane bands behind branches */}
                {laneBands && graph.nodes.length > 2
                  ? (() => {
                      const laneOf = new Map<string, "up" | "down">();
                      for (const n of graph.nodes) {
                        const incoming = graph.edges.find((ed) => ed.to === n.key);
                        const src = incoming ? nodesByKey.get(incoming.from) : undefined;
                        const tone = incoming && src ? edgePolarityOf(src, incoming) : "positive";
                        laneOf.set(n.key, tone === "negative" || tone === "timeout" || tone === "blocked" || tone === "error" ? "down" : "up");
                      }
                      const box = (lane: "up" | "down"): { x: number; y: number; w: number; h: number } | null => {
                        const ns = graph.nodes.filter((n) => !hidden.has(n.key) && laneOf.get(n.key) === lane);
                        if (!ns.length) return null;
                        const ps = ns.map((n) => posOf(graph, n.key));
                        const x1 = Math.min(...ps.map((p) => p.x)) - 48;
                        const y1 = Math.min(...ps.map((p) => p.y)) - 34;
                        const x2 = Math.max(...ns.map((n, i) => ps[i].x + NODE_W)) + 72;
                        const y2 = Math.max(...ns.map((n, i) => ps[i].y + nodeHeight(n, graph, showSystemPorts, showCounts))) + 34;
                        return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
                      };
                      return (
                        <>
                          {(["up", "down"] as const).map((lane) => {
                            const b = box(lane);
                            if (!b) return null;
                            const positive = lane === "up";
                            return (
                              <div
                                key={lane}
                                aria-hidden="true"
                                id={`wf-lane-${lane}`}
                                style={{
                                  position: "absolute",
                                  left: b.x,
                                  top: b.y,
                                  width: b.w,
                                  height: b.h,
                                  borderRadius: 18,
                                  background: positive ? "color-mix(in srgb, var(--emerald-500) 6%, transparent)" : "color-mix(in srgb, var(--rose-500) 6%, transparent)",
                                  border: `1px dashed ${positive ? "color-mix(in srgb, var(--emerald-500) 35%, transparent)" : "color-mix(in srgb, var(--rose-500) 35%, transparent)"}`,
                                  pointerEvents: "none",
                                }}
                              >
                                <span style={{ position: "absolute", top: 6, left: 12, fontSize: 10, fontWeight: 800, color: positive ? "var(--emerald-500)" : "var(--rose-500)", opacity: 0.8 }}>
                                  {positive ? "✓ positive paths" : "✗ negative paths"}
                                </span>
                              </div>
                            );
                          })}
                        </>
                      );
                    })()
                  : null}
                {/* Triggers row — trigger cards at the top, "+ Add New Trigger" beside them */}
                {(() => {
                  const triggers = graph.nodes.filter((n) => !hidden.has(n.key) && nodeDef(n.kind).category === "trigger");
                  const lastPos = triggers.length ? posOf(graph, triggers[triggers.length - 1].key) : { x: 48, y: TRIGGER_ROW_Y };
                  const addX = lastPos.x + NODE_W + TRIGGER_ROW_GAP;
                  return (
                    <>
                      <div
                        aria-hidden="true"
                        id="wf-trigger-row"
                        style={{
                          position: "absolute",
                          left: 20,
                          top: TRIGGER_ROW_Y - 18,
                          width: addX + 214 - 20,
                          height: CARD_H + 36,
                          borderRadius: 16,
                          border: "1px dashed color-mix(in srgb, var(--violet-500) 40%, transparent)",
                          background: "color-mix(in srgb, var(--violet-500) 5%, transparent)",
                          pointerEvents: "none",
                        }}
                      >
                        <span style={{ position: "absolute", top: -9, left: 16, fontSize: "0.62rem", fontWeight: 800, letterSpacing: 0.6, color: "var(--violet-400)", background: "var(--bg-panel)", padding: "0 0.5rem", borderRadius: 999 }}>
                          TRIGGERS
                        </span>
                      </div>
                      <button
                        type="button"
                        id="wf-add-trigger"
                        onClick={(e) => {
                          e.stopPropagation();
                          setTriggerMenu({ clientX: e.clientX, clientY: e.clientY });
                        }}
                        style={{
                          position: "absolute",
                          left: addX,
                          top: TRIGGER_ROW_Y,
                          width: 200,
                          height: CARD_H,
                          borderRadius: 12,
                          border: "1.5px dashed var(--violet-500)",
                          background: "color-mix(in srgb, var(--violet-500) 8%, transparent)",
                          color: "var(--violet-400)",
                          fontSize: "0.78rem",
                          fontWeight: 800,
                          cursor: "pointer",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                          gap: 8,
                        }}
                      >
                        <span aria-hidden="true" style={{ fontSize: "1.15rem", lineHeight: 1 }}>
                          +
                        </span>
                        Add New Trigger
                      </button>
                    </>
                  );
                })()}
                {graph.nodes.filter((n) => !hidden.has(n.key)).map((n) => renderNode(n))}
              </div>
              {graph.nodes.length === 0 ? (
                <div style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", pointerEvents: "none" }}>
                  <Note>Drag a node from the palette to start.</Note>
                </div>
              ) : null}
              {/* PS-2 — make the string affordance obvious: nodes exist but nothing is attached yet */}
              {graph.nodes.length > 0 && graph.edges.length === 0 ? (
                <div style={{ position: "absolute", top: 12, left: "50%", transform: "translateX(-50%)", pointerEvents: "none", zIndex: 5 }} id="wf-no-strings-hint">
                  <span
                    className="badge badge-warning"
                    style={{ fontSize: "0.7rem", padding: "0.35rem 0.85rem", display: "inline-flex", alignItems: "center", gap: 6 }}
                  >
                    <span aria-hidden="true" style={{ fontSize: "0.95rem", fontWeight: 900 }}>+</span>
                    No strings yet — click a + handle to attach the next step
                  </span>
                </div>
              ) : null}
            </div>
          )}

          {/* drawer */}
          {drawer ? (
            <div style={{ border: "1px solid var(--border)", borderRadius: 12, padding: "0.65rem 0.85rem", height: 320, overflow: "auto", flexShrink: 0 }} id="wf-drawer">
              {drawer === "validate" ? renderValidate() : null}
              {drawer === "simulate" ? renderSimulator() : null}
              {drawer === "runs" ? renderRuns() : null}
            </div>
          ) : null}
        </div>

        {/* inspector */}
        <div style={{ border: "1px solid var(--border)", borderRadius: 12, overflow: "auto", padding: "0.75rem" }} id="wf-inspector">
          {selectedNode ? renderNodeInspector(selectedNode) : selectedEdge ? renderEdgeInspector() : renderWorkflowSettings()}
        </div>
      </div>

      {/* §5.4 — polarity legend; click an item to highlight those strings */}
      <div id="wf-legend" style={{ position: "fixed", left: 18, bottom: 18, display: "flex", gap: "0.3rem", padding: "0.35rem 0.55rem", borderRadius: 10, background: "color-mix(in srgb, var(--c-111118) 92%, transparent)", border: "1px solid var(--border)", zIndex: 40 }} aria-label="String legend">
        {(["positive", "negative", "neutral", "timeout", "blocked", "error"] as WfPortTone[]).map((t) => (
          <button
            key={t}
            type="button"
            id={`wf-legend-${t}`}
            aria-pressed={highlightTone === t}
            title={`Highlight ${t} strings`}
            onClick={() => setHighlightTone((cur) => (cur === t ? null : t))}
            style={{
              display: "flex",
              alignItems: "center",
              gap: 4,
              fontSize: "0.58rem",
              fontWeight: 700,
              cursor: "pointer",
              background: highlightTone === t ? "color-mix(in srgb, var(--indigo-500) 28%, transparent)" : "transparent",
              border: "none",
              borderRadius: 6,
              padding: "0.12rem 0.35rem",
              color: TONE_COLOR[t],
            }}
          >
            <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: 999, background: TONE_COLOR[t], display: "inline-block" }} />
            <span aria-hidden="true">{TONE_ICON[t]}</span> {t}
          </button>
        ))}
      </div>

      {/* PS-3 — the "+" quick-add menu: one click creates the step and attaches its string */}
      {quickAdd ? (
        <>
          <div style={{ position: "fixed", inset: 0, zIndex: 45 }} onClick={() => setQuickAdd(null)} aria-hidden="true" />
          <div
            id="wf-quickadd"
            role="dialog"
            aria-label="Add next step"
            style={{
              position: "fixed",
              left: Math.max(12, Math.min(quickAdd.clientX, (typeof window !== "undefined" ? window.innerWidth : 1200) - 264)),
              top: Math.max(12, Math.min(quickAdd.clientY, (typeof window !== "undefined" ? window.innerHeight : 800) - 340)),
              width: 248,
              maxHeight: 320,
              overflow: "auto",
              zIndex: 46,
              background: "var(--bg-panel, var(--c-111118))",
              border: "1px solid var(--border)",
              borderRadius: 12,
              padding: "0.5rem",
              boxShadow: "0 18px 40px color-mix(in srgb, var(--black) 50%, transparent)",
            }}
          >
            <div style={{ fontSize: "0.62rem", fontWeight: 800, color: "var(--text-label)", textTransform: "uppercase", letterSpacing: 0.4, margin: "0.15rem 0 0.35rem" }}>
              {qaMode === "attach"
                ? "Attach to an existing step"
                : quickAdd.edgeId
                  ? "Insert step in between"
                  : `Add after “${portLabelOf(nodesByKey.get(quickAdd.nodeKey)?.kind ?? "merge", quickAdd.portId)}”`}
            </div>
            <input
              id="wf-quickadd-search"
              autoFocus
              style={inputStyle}
              placeholder="Search steps…"
              value={qaQuery}
              onChange={(e) => {
                setQaQuery(e.target.value);
                setQaIdx(0);
              }}
              onKeyDown={(e) => {
                const list = qaMode === "attach" ? qaAttachModel.map((c) => c.key) : qaModel.flat.map((f) => f.id);
                if (e.key === "ArrowDown") {
                  e.preventDefault();
                  setQaIdx((i) => Math.min(list.length - 1, i + 1));
                } else if (e.key === "ArrowUp") {
                  e.preventDefault();
                  setQaIdx((i) => Math.max(0, i - 1));
                } else if (e.key === "Enter") {
                  e.preventDefault();
                  if (qaMode === "attach") {
                    const cand = qaAttachModel[qaIdx];
                    if (cand?.ok) quickAddAttach(cand.key);
                  } else {
                    const item = qaModel.flat[qaIdx];
                    if (item) quickAddNode(item.kind);
                  }
                } else if (e.key === "Escape") {
                  e.preventDefault();
                  setQuickAdd(null);
                }
              }}
            />
            {(() => {
              const qaItem = (kind: WfNodeKind, key: string) => {
                const d = nodeDef(kind);
                const active = qaModel.flat[qaIdx]?.id === key;
                return (
                  <button
                    key={key}
                    type="button"
                    id={`wf-quickadd-${key}`}
                    onMouseEnter={() => {
                      const at = qaModel.flat.findIndex((f) => f.id === key);
                      if (at >= 0) setQaIdx(at);
                    }}
                    onClick={() => quickAddNode(kind)}
                    style={{
                      display: "block",
                      width: "100%",
                      textAlign: "left",
                      background: active ? "color-mix(in srgb, var(--indigo-500) 22%, transparent)" : "transparent",
                      border: "none",
                      borderRadius: 8,
                      padding: "0.28rem 0.45rem",
                      cursor: "pointer",
                      color: "var(--text-primary)",
                    }}
                  >
                    <span style={{ fontSize: "0.72rem", fontWeight: 700 }}>
                      <span aria-hidden="true" style={{ marginRight: 6 }}>{d.icon}</span>
                      {d.label}
                    </span>
                    <div style={{ fontSize: "0.55rem", color: "var(--text-muted)", lineHeight: 1.35 }}>{d.blurb}</div>
                  </button>
                );
              };
              if (qaMode === "attach") {
                return (
                  <>
                    {qaAttachModel.length === 0 ? <Note>No step matches “{qaQuery}”.</Note> : null}
                    {qaAttachModel.map((c, idx) => (
                      <button
                        key={c.key}
                        type="button"
                        id={`wf-quickadd-attach-${c.key}`}
                        disabled={!c.ok}
                        onMouseEnter={() => setQaIdx(idx)}
                        onClick={() => {
                          if (c.ok) quickAddAttach(c.key);
                          else toast(c.reason ?? "Not allowed.", "warn");
                        }}
                        style={{
                          display: "block",
                          width: "100%",
                          textAlign: "left",
                          background: qaIdx === idx && c.ok ? "color-mix(in srgb, var(--indigo-500) 22%, transparent)" : "transparent",
                          border: "none",
                          borderRadius: 8,
                          padding: "0.28rem 0.45rem",
                          cursor: c.ok ? "pointer" : "not-allowed",
                          color: c.ok ? "var(--text-primary)" : "var(--text-muted)",
                        }}
                      >
                        <span style={{ fontSize: "0.72rem", fontWeight: 700 }}>{nodesByKey.get(c.key)?.label ?? c.label}</span>
                        <span style={{ fontSize: "0.55rem", color: c.ok ? "var(--text-muted)" : "var(--rose-500)" }}> · {nodeDef(nodesByKey.get(c.key)?.kind ?? "stop").label}</span>
                        {!c.ok ? <span style={{ fontSize: "0.55rem", color: "var(--rose-500)" }}> — {c.reason}</span> : null}
                      </button>
                    ))}
                    <div style={{ display: "flex", gap: "0.35rem", marginTop: "0.55rem" }}>
                      <button type="button" className="btn-ghost" id="wf-quickadd-back" style={{ fontSize: "0.62rem", padding: "0.2rem 0.5rem" }} onClick={() => { setQaMode("add"); setQaIdx(0); }}>
                        ← Add a new step
                      </button>
                    </div>
                  </>
                );
              }
              return (
                <>
                  {qaModel.flat.length === 0 ? <Note>No step matches “{qaQuery}”.</Note> : null}
                  {qaModel.suggested.length ? (
                    <>
                      <div style={{ fontSize: "0.58rem", color: "var(--text-muted)", margin: "0.35rem 0 0.15rem", fontWeight: 700 }}>Suggested</div>
                      {qaModel.suggested.map((kind) => qaItem(kind, `sug-${kind}`))}
                    </>
                  ) : null}
                  {qaModel.categories.map((group) => (
                    <Fragment key={group.title}>
                      <div style={{ fontSize: "0.58rem", color: "var(--text-muted)", margin: "0.4rem 0 0.15rem", fontWeight: 700 }}>{group.title}</div>
                      {group.items.map((kind) => qaItem(kind, kind))}
                    </Fragment>
                  ))}
                  {/* §5.2/§5.3 — attach the string elsewhere, or drop in the catalog handler */}
                  {!quickAdd.edgeId ? (
                    <div style={{ display: "flex", gap: "0.35rem", marginTop: "0.55rem", flexWrap: "wrap" }}>
                      <button
                        type="button"
                        className="btn-ghost"
                        id="wf-quickadd-attach-mode"
                        style={{ fontSize: "0.62rem", padding: "0.2rem 0.5rem" }}
                        onClick={() => {
                          setQaMode("attach");
                          setQaIdx(0);
                        }}
                      >
                        Attach to existing…
                      </button>
                      <button
                        type="button"
                        className="btn-ghost"
                        id="wf-quickadd-handler"
                        style={{ fontSize: "0.62rem", padding: "0.2rem 0.5rem" }}
                        title="Insert the scenario-catalog handler for this branch, wired end to end (§5.3)"
                        onClick={quickAddRecommendedHandler}
                      >
                        Add recommended handler
                      </button>
                    </div>
                  ) : null}
                </>
              );
            })()}
          </div>
        </>
      ) : null}

      {/* PS-4 — validity feedback while a string is being pulled */}
      {linkHover ? (
        <div
          id="wf-link-hint"
          role="status"
          style={{
            position: "fixed",
            left: "50%",
            transform: "translateX(-50%)",
            top: 12,
            zIndex: 60,
            padding: "0.35rem 0.85rem",
            borderRadius: 999,
            fontSize: "0.72rem",
            fontWeight: 700,
            color: linkHover.ok ? "var(--emerald-500)" : "var(--rose-500)",
            background: "color-mix(in srgb, var(--c-111118) 95%, transparent)",
            border: `1px solid ${linkHover.ok ? "var(--emerald-500)" : "var(--rose-500)"}`,
            boxShadow: "0 12px 30px color-mix(in srgb, var(--black) 45%, transparent)",
          }}
        >
          {linkHover.ok ? "✓ " : "✕ "}
          {linkHover.message}
        </div>
      ) : null}

      {/* §5.2 — right-click menu on a handle */}
      {ctxMenu ? (
        <>
          <div style={{ position: "fixed", inset: 0, zIndex: 55 }} onClick={() => setCtxMenu(null)} aria-hidden="true" />
          <div
            id="wf-ctx-menu"
            role="menu"
            aria-label="Branch actions"
            style={{
              position: "fixed",
              left: Math.min(ctxMenu.clientX, (typeof window !== "undefined" ? window.innerWidth : 1200) - 240),
              top: Math.min(ctxMenu.clientY, (typeof window !== "undefined" ? window.innerHeight : 800) - 250),
              width: 224,
              zIndex: 56,
              background: "var(--bg-panel, var(--c-111118))",
              border: "1px solid var(--border)",
              borderRadius: 10,
              padding: "0.35rem",
              boxShadow: "0 18px 40px color-mix(in srgb, var(--black) 50%, transparent)",
            }}
          >
            {(() => {
              const node = nodesByKey.get(ctxMenu.nodeKey);
              if (!node) return null;
              const stopped = stopHereSet(node).has(ctxMenu.portId);
              const isGroup = ctxMenu.portId === GROUP_CONNECTED || ctxMenu.portId === GROUP_NOT_CONNECTED;
              const item = (label: string, id: string, onClick: () => void, disabled = false): ReactNode => (
                <button
                  key={id}
                  type="button"
                  role="menuitem"
                  id={id}
                  disabled={disabled}
                  onClick={() => {
                    setCtxMenu(null);
                    onClick();
                  }}
                  style={{
                    display: "block",
                    width: "100%",
                    textAlign: "left",
                    background: "transparent",
                    border: "none",
                    borderRadius: 8,
                    padding: "0.32rem 0.5rem",
                    cursor: disabled ? "not-allowed" : "pointer",
                    color: disabled ? "var(--text-muted)" : "var(--text-primary)",
                    fontSize: "0.72rem",
                  }}
                >
                  {label}
                </button>
              );
              return (
                <>
                  {item("Add step…", "wf-ctx-add", () => openQuickAdd(node, ctxMenu.portId, undefined, ctxMenu.clientX, ctxMenu.clientY))}
                  {item("Attach to existing…", "wf-ctx-attach", () => openQuickAdd(node, ctxMenu.portId, undefined, ctxMenu.clientX, ctxMenu.clientY, "attach"))}
                  {item("Add recommended handler", "wf-ctx-handler", () => insertRecommendedHandler(ctxMenu.nodeKey, ctxMenu.portId))}
                  {item(stopped ? "Clear “Stop here”" : "Mark as “Stop here”", "wf-ctx-stop", () => toggleStopHere(ctxMenu.nodeKey, ctxMenu.portId))}
                  {item(isGroup ? "Rename label…" : "Rename label… (groups only)", "wf-ctx-rename", () => setSel({ t: "node", key: ctxMenu.nodeKey }), !isGroup)}
                </>
              );
            })()}
          </div>
        </>
      ) : null}

      {/* Builder canvas — the Triggers row's "+ Add New Trigger" menu */}
      {triggerMenu ? (
        <>
          <div style={{ position: "fixed", inset: 0, zIndex: 55 }} onClick={() => setTriggerMenu(null)} aria-hidden="true" />
          <div
            id="wf-trigger-menu"
            role="menu"
            aria-label="Add trigger"
            style={{
              position: "fixed",
              left: Math.min(triggerMenu.clientX, (typeof window !== "undefined" ? window.innerWidth : 1200) - 250),
              top: Math.min(triggerMenu.clientY, (typeof window !== "undefined" ? window.innerHeight : 800) - 300),
              width: 234,
              zIndex: 56,
              background: "var(--bg-panel, var(--c-111118))",
              border: "1px solid var(--border)",
              borderRadius: 10,
              padding: "0.35rem",
              boxShadow: "0 18px 40px color-mix(in srgb, var(--black) 50%, transparent)",
            }}
          >
            <div style={{ fontSize: "0.58rem", color: "var(--text-muted)", fontWeight: 700, margin: "0.15rem 0 0.25rem" }}>What should start this workflow?</div>
            {(Object.keys(WF_NODES) as WfNodeKind[])
              .filter((k) => nodeDef(k).category === "trigger")
              .map((k) => {
                const d = nodeDef(k);
                return (
                  <button
                    key={k}
                    type="button"
                    role="menuitem"
                    id={`wf-trigger-menu-${k}`}
                    onClick={() => {
                      const node = makeNode(k, 0, 0);
                      applyGraph((g) => ({ ...g, nodes: [...g.nodes, node] }));
                      setTriggerMenu(null);
                      setSel({ t: "node", key: node.key });
                      toast(`${d.label} trigger added — attach its “Start” string to the first action.`, "success");
                      setAnnounce(`${d.label} trigger added. Attach its start string to the first action.`);
                    }}
                    style={{ display: "flex", alignItems: "center", gap: 8, width: "100%", textAlign: "left", background: "transparent", border: "none", borderRadius: 8, padding: "0.35rem 0.5rem", cursor: "pointer", color: "var(--text-primary)" }}
                  >
                    <span aria-hidden="true" style={{ fontSize: "0.95rem" }}>{d.icon}</span>
                    <span style={{ minWidth: 0 }}>
                      <span style={{ display: "block", fontSize: "0.72rem", fontWeight: 700 }}>{d.label}</span>
                      <span style={{ display: "block", fontSize: "0.55rem", color: "var(--text-muted)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{d.blurb}</span>
                    </span>
                  </button>
                );
              })}
          </div>
        </>
      ) : null}

      {/* Builder canvas — per-card "…" step menu */}
      {stepMenu
        ? (() => {
            const node = nodesByKey.get(stepMenu.nodeKey);
            if (!node) return null;
            const firstPort = visiblePorts(node, graph, showSystemPorts)[0];
            const item = (label: string, id: string, onClick: () => void): ReactNode => (
              <button
                key={id}
                type="button"
                role="menuitem"
                id={id}
                onClick={() => {
                  setStepMenu(null);
                  onClick();
                }}
                style={{ display: "block", width: "100%", textAlign: "left", background: "transparent", border: "none", borderRadius: 8, padding: "0.34rem 0.5rem", cursor: "pointer", color: "var(--text-primary)", fontSize: "0.72rem" }}
              >
                {label}
              </button>
            );
            return (
              <>
                <div style={{ position: "fixed", inset: 0, zIndex: 55 }} onClick={() => setStepMenu(null)} aria-hidden="true" />
                <div
                  id="wf-step-menu"
                  role="menu"
                  aria-label={`Actions for ${node.label}`}
                  style={{
                    position: "fixed",
                    left: Math.min(stepMenu.clientX, (typeof window !== "undefined" ? window.innerWidth : 1200) - 230),
                    top: Math.min(stepMenu.clientY, (typeof window !== "undefined" ? window.innerHeight : 800) - 220),
                    width: 214,
                    zIndex: 56,
                    background: "var(--bg-panel, var(--c-111118))",
                    border: "1px solid var(--border)",
                    borderRadius: 10,
                    padding: "0.35rem",
                    boxShadow: "0 18px 40px color-mix(in srgb, var(--black) 50%, transparent)",
                  }}
                >
                  {item("Edit step…", "wf-step-edit", () => setSel({ t: "node", key: node.key }))}
                  {firstPort ? item(`Add step after ${portLabelOf(node.kind, firstPort.id)}…`, "wf-step-add", () => openQuickAdd(node, firstPort.id)) : null}
                  {item("Rename…", "wf-step-rename", () => setSel({ t: "node", key: node.key }))}
                  {item("Delete step", "wf-step-delete", () => requestRemoveNode(node))}
                </div>
              </>
            );
          })()
        : null}

      {/* §14 — deleting a node with attached strings: bridge / detach all / cancel */}
      {pendingDelete ? (
        <Modal
          id="wf-delete-modal"
          title="Delete node"
          subtitle={`“${pendingDelete.label}” has strings attached`}
          width={430}
          onClose={() => setPendingDelete(null)}
          footer={
            <>
              <button type="button" className="btn-secondary" id="wf-delete-cancel" onClick={() => setPendingDelete(null)}>
                Cancel
              </button>
              <button
                type="button"
                className="btn-secondary"
                id="wf-delete-bridge"
                onClick={() => {
                  removeNodeByKey(pendingDelete.key, "bridge");
                  setPendingDelete(null);
                  setSel(null);
                }}
              >
                Bridge
              </button>
              <button
                type="button"
                className="btn-danger"
                id="wf-delete-detach"
                onClick={() => {
                  removeNodeByKey(pendingDelete.key, "detach");
                  setPendingDelete(null);
                  setSel(null);
                }}
              >
                Detach all
              </button>
            </>
          }
        >
          <Note>
            <b>Bridge</b> connects the incoming strings to this node’s first output so the flow keeps going. <b>Detach all</b> removes the node and every string touching it.
            Both are undoable (Ctrl+Z).
          </Note>
        </Modal>
      ) : null}

      {/* PS-16 — screen-reader announcements */}
      <div aria-live="polite" role="status" style={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0 0 0 0)", whiteSpace: "nowrap" }}>
        {announce}
      </div>
    </div>
  );
}
