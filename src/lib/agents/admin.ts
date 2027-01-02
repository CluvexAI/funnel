// What the admin screens load: the registry rows and one agent's whole profile, built from the store. Secrets never appear here:
// a connector shows only whether its environment variable is set.

import { getAgentNotify, inboxOf } from "./notify/store";
import { listTasks, queuePosition } from "./long-tasks/store";
import { listWorkers } from "./long-tasks/workers";
import { getConfig as getProactiveConfig, listWakes, modelWakesToday, peekEvents } from "./proactivity/store";
import { EVENT_CATALOG, MAX_HEARTBEAT_MIN, MAX_MODEL_WAKES_PER_DAY, MIN_HEARTBEAT_MIN } from "./proactivity/types";
import { pluginManifests } from "./plugins";
import { listAudit } from "@/lib/admin/audit";
import { promptForVersion } from "./runtime";
import { indexStatus } from "./memory-index";
import { checkAgent } from "./conformance";
import { PARAM_SCHEMAS } from "./params";
import { wiringFor } from "./wiring";
import { decisionView } from "./decision";
import { keyStatus, PROVIDERS, providerFor } from "./keys";
import { listOutputs } from "./output-store";
import { isOverlayAgent } from "./use";
import { lastPassRate, outcomeCounts, statsByVersion, versionStats } from "./stats";
import {
  allRuns, getTaskAccess, draftVersion, getAgent, getAgentConnectors, getAgentSkills, listSkills, getGuardrails, getDuties, getOutputSpec, getGlobalPolicy, getMemory, getPolicy, getTiers, listAgents, listApprovals, listConnectors, listFiles, listReviews, listRuns,
  listSchedules, listSuggestions, listTestRuns, listTests, listVersions, liveVersion, masterPaused, spendThisMonth, capStatus, getSettings, allSchedules, spendThisMonthAll,
} from "./store";
import { CLASS_LABEL, type Agent, type Connector } from "./types";

const DAY = 86_400_000;

export interface RegistryRow {
  slug: string; name: string; cls: Agent["cls"]; classLabel: string; codePath: string; summary: string; status: Agent["status"]; liveVersion: number | null; hasDraft: boolean;
  owner: string; wired: boolean; builtin: boolean; lastRunAt: number | null; runs30d: number; pendingApprovals: number; pendingSuggestions: number; passRate: number | null;
  spendMonthUsd: number; monthlyCapUsd: number | null;
  /** The cap that applies (its own, or the default) and whether the agent is at 80 percent of it. */
  effectiveCapUsd: number | null; capWarn: boolean; capStoppedBy: "agent" | "global" | null;
  needsOwner: boolean; schedulesDisabled: number;
  /** Backend files found, and how many of them call into the center (checked against the source on the server). */
  filesFound: number; filesTotal: number; filesConnected: number;
  /** The conformance check: skill, memory, instructions, connectors, tiers. */
  conformance: "pass" | "warn" | "fail"; confFail: number; confWarn: number;
  /** Which provider and model the agent calls: Claude by default. A rules-based agent has no model. */
  provider: string; providerLabel: string; model: string;
}

export const connectorView = (c: Connector) => ({ id: c.id, type: c.type, name: c.name, secretRef: c.secretRef, notes: c.notes, configured: !!c.enc || (c.secretRef ? !!process.env[c.secretRef]?.trim() : false), hasKey: !!c.enc, last4: c.last4 ?? "", baseUrl: c.baseUrl ?? "", model: c.model ?? "", videoModel: c.videoModel ?? "", target: c.target ?? "", authHeader: c.authHeader ?? "", tools: c.tools ?? [], config: c.config ?? {} });

/** The model an agent calls: its live version, else its draft, else "" (no model). A rules-based agent and the ad drawer show no model. */
function modelOf(a: Agent): string {
  if (a.cls === "C") return "";
  const m = (liveVersion(a.slug)?.model ?? draftVersion(a.slug)?.model ?? "").trim();
  return m === "—" ? "" : m;
}

export function registrySummary(now = Date.now()) {
  const runs = allRuns();
  const schedules = allSchedules();
  const rows: RegistryRow[] = listAgents().map((a) => {
    const mine = runs.filter((r) => r.agent === a.slug && r.source === "run");
    // Each of these reads files or walks the store, so do it once per agent, not once per field.
    const wiring = wiringFor(a.slug, a.codePath);
    const cap = capStatus(a.slug, now);
    const conf = checkAgent(a.slug);
    return {
      slug: a.slug, name: a.name, cls: a.cls, classLabel: CLASS_LABEL[a.cls], codePath: a.codePath, summary: a.summary, status: a.status, liveVersion: a.liveVersion, hasDraft: !!draftVersion(a.slug),
      owner: a.owner, wired: a.wired, builtin: a.builtin, lastRunAt: mine.length ? Math.max(...mine.map((r) => r.at)) : null, runs30d: mine.filter((r) => now - r.at < 30 * DAY).length,
      pendingApprovals: listApprovals(a.slug, "pending").length, pendingSuggestions: listSuggestions(a.slug, "pending").length, passRate: lastPassRate(listTestRuns(a.slug, 20)),
      spendMonthUsd: spendThisMonth(a.slug, now), monthlyCapUsd: a.monthlyCapUsd,
      effectiveCapUsd: cap.capUsd, capWarn: cap.warn, capStoppedBy: cap.stoppedBy,
      filesFound: wiring.files.filter((f) => f.exists).length, filesTotal: wiring.files.length, filesConnected: wiring.connectedFiles,
      conformance: conf?.status ?? "fail", confFail: conf?.fail ?? 0, confWarn: conf?.warn ?? 0,
      provider: providerFor(a.slug), providerLabel: PROVIDERS[providerFor(a.slug)].label, model: modelOf(a),
      needsOwner: !a.owner.trim(), schedulesDisabled: schedules.filter((s) => s.agent === a.slug && s.status === "disabled").length,
    };
  });
  // Agents with no owner come first: nobody can publish a change to them until someone is named.
  rows.sort((x, y) => Number(y.needsOwner) - Number(x.needsOwner));
  return { masterPause: masterPaused(), settings: getSettings(), globalSpendUsd: spendThisMonthAll(now), globalPolicy: getGlobalPolicy(), agents: rows, connectors: listConnectors().map(connectorView), pendingApprovals: rows.reduce((n, r) => n + r.pendingApprovals, 0) };
}

export function profilePayload(slug: string, now = Date.now()) {
  const agent = getAgent(slug);
  if (!agent) return null;
  const live = liveVersion(slug);
  const draft = draftVersion(slug);
  const runs = listRuns(slug, 500);
  const approvals = listApprovals(slug);
  const library = listConnectors();
  return {
    agent: { ...agent, classLabel: CLASS_LABEL[agent.cls], overlay: isOverlayAgent(slug) },
    paramSchema: PARAM_SCHEMAS[slug] ?? [],
    apiKey: keyStatus(slug),
    decision: decisionView(slug, now),
    wiring: wiringFor(slug, agent.codePath),
    conformance: checkAgent(slug),
    live, draft, versions: listVersions(slug),
    files: listFiles(slug),
    guardrails: getGuardrails(slug),
    policy: getPolicy(slug),
    duties: getDuties(slug),
    output: getOutputSpec(slug),
    outputs: listOutputs(slug),
    tiers: getTiers(slug),
    connectorLibrary: library.map(connectorView),
    plugins: pluginManifests(),
    otherAgents: listAgents().filter((x) => x.slug !== slug).map((x) => ({ slug: x.slug, name: x.name, cls: x.cls })),
    agentConnectors: getAgentConnectors(slug),
    memory: getMemory(slug),
    memoryIndex: indexStatus(slug),
    longTasks: listTasks(slug).map((t) => ({ ...t, queuePosition: t.status === "queued" ? queuePosition(t.id, Date.now()) : 0 })),
    taskAccess: getTaskAccess(slug),
    notify: { config: getAgentNotify(slug), inbox: inboxOf(slug, 30) },
    proactivity: { config: getProactiveConfig(slug), wakes: listWakes(slug).slice(0, 30), pendingEvents: peekEvents(slug).length, catalog: EVENT_CATALOG, minutes: { min: MIN_HEARTBEAT_MIN, max: MAX_HEARTBEAT_MIN }, modelWakesToday: modelWakesToday(slug, Date.now()), modelWakesPerDay: MAX_MODEL_WAKES_PER_DAY },
    workers: listWorkers(),
    skillLibrary: listSkills(),
    agentSkills: getAgentSkills(slug).map((s) => s.name),
    schedules: listSchedules(slug),
    tests: listTests(slug),
    testRuns: listTestRuns(slug, 10),
    runs: runs.slice(0, 40),
    performance: {
      overall: versionStats(runs, approvals),
      byVersion: statsByVersion(runs, approvals),
      outcomes: outcomeCounts(runs),
      spendMonthUsd: spendThisMonth(slug, now),
      monthlyCapUsd: agent.monthlyCapUsd,
      cap: capStatus(slug, now),
      passRate: lastPassRate(listTestRuns(slug, 20)),
    },
    suggestions: listSuggestions(slug),
    approvals: approvals.slice(0, 50),
    reviews: listReviews(slug, 40),
    activity: listAudit({ target: slug, limit: 30 }),
    /** The prompt the live version would run with — and the draft's, so the admin can see what a change does. */
    prompt: { live: live ? promptForVersion(slug, live) : "", draft: draft ? promptForVersion(slug, draft) : "" },
  };
}
