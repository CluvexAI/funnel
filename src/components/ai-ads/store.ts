// AI Ads Portal — persisted state + mutation layer (plan §11 data model, §12 API surface,
// §8.2 guardrails / audit). Everything here is simulated against local fixtures — no platform
// calls, no secrets — but every mutation is guardrail-checked, idempotent and logged with an
// inverse payload so it can be undone.

import { remoteKey } from "@/lib/sync/remote-key";
import { useSyncExternalStore } from "react";
import { chainEntry, verifyChain } from "./audit";
import { STAGE_EVENT_DEFAULTS } from "./catalog";
import {
  generateInsights,
  googleImportFixture,
  googleInsightSpecs,
  makeSeedState,
  GOOGLE_CANDIDATES,
  prng,
  daysAgoKey,
} from "./seed";
import type {
  ActionLogEntry,
  Ad,
  AdAccount,
  AdsState,
  Campaign,
  CampaignDraft,
  CampaignTemplate,
  DatasetGoal,
  EmployeeGoal,
  Guardrail,
  Platform,
  Recommendation,
  RiskTier,
} from "./types";

const STORAGE_KEY = "cluvex:ai-ads-v1";
const LOCAL_UPDATE_EVENT = "cluvex:ai-ads-updated";

// Stored in InsForge (see lib/sync/remote-key.ts); the old localStorage key is read once to migrate it up.
const adsKey = remoteKey("ai-ads", STORAGE_KEY);

const EMPTY: AdsState = {
  version: 1,
  connections: [],
  accounts: [],
  assets: [],
  drafts: [],
  campaigns: [],
  adGroups: [],
  ads: [],
  keywords: [],
  insights: [],
  recommendations: [],
  rules: [],
  guardrails: [],
  actionLog: [],
  syncRuns: [],
  conversionMapping: { ...STAGE_EVENT_DEFAULTS },
  killSwitch: false,
  selectedAccountId: null,
  templates: [],
  datasetGoals: {},
};

let cacheRaw: string | null = null;
let cacheState: AdsState = EMPTY;
let cacheReady = false;

function parseState(raw: string | null): AdsState {
  if (!raw) return makeSeedState();
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return makeSeedState();
    const s = parsed as Partial<AdsState>;
    if (s.version !== 1) return makeSeedState();
    return { ...EMPTY, ...s, version: 1 };
  } catch {
    return makeSeedState();
  }
}

function getState(): AdsState {
  if (typeof window === "undefined") return EMPTY;
  const raw = adsKey.get();
  if (!cacheReady || raw !== cacheRaw) {
    cacheReady = true;
    cacheRaw = raw;
    cacheState = parseState(raw);
  }
  return cacheState;
}

function commit(next: AdsState): void {
  if (typeof window === "undefined") return;
  try {
    const raw = JSON.stringify(next);
    adsKey.set(raw);
    cacheRaw = raw;
    cacheState = next;
    cacheReady = true;
    window.dispatchEvent(new Event(LOCAL_UPDATE_EVENT));
  } catch {
    return;
  }
}

function subscribe(onStoreChange: () => void): () => void {
  const handleStorage = (event: StorageEvent) => {
    if (event.key === STORAGE_KEY || event.key === null) onStoreChange();
  };
  const handleLocal = () => onStoreChange();
  window.addEventListener("storage", handleStorage);
  window.addEventListener(LOCAL_UPDATE_EVENT, handleLocal);
  const offRemote = adsKey.subscribe(onStoreChange);
  return () => {
    window.removeEventListener("storage", handleStorage);
    window.removeEventListener(LOCAL_UPDATE_EVENT, handleLocal);
    offRemote();
  };
}

export function useAdsState(): AdsState {
  return useSyncExternalStore(subscribe, getState, () => EMPTY);
}

/** Imperative read for tests and non-React callers. */
export function getAdsState(): AdsState {
  return getState();
}

// ─── helpers ──────────────────────────────────────────────────────────────────

export function uid(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function orgGuardrail(state: AdsState): Guardrail {
  return (
    state.guardrails.find((g) => g.scope === "org") ?? {
      id: "guardrail-org",
      scope: "org",
      accountId: null,
      dailyCap: 5000,
      monthlyCap: 120000,
      maxBudgetChangePct: 20,
      autoApplyLowRisk: false,
    }
  );
}

function logEntry(
  state: AdsState,
  entry: Omit<ActionLogEntry, "id" | "hash" | "prevHash" | "createdAt" | "undone"> & { riskTier: RiskTier },
): ActionLogEntry {
  const prev = state.actionLog[state.actionLog.length - 1] ?? null;
  return chainEntry(prev, { ...entry, id: uid("log"), createdAt: Date.now(), undone: false });
}

function pushLog(
  state: AdsState,
  entry: Omit<ActionLogEntry, "id" | "hash" | "prevHash" | "createdAt" | "undone"> & { riskTier: RiskTier },
): void {
  state.actionLog.push(logEntry(state, entry));
}

/** Idempotency gate (plan §5.3 LC-3): a key is executed at most once. */
function alreadyRan(state: AdsState, key: string): boolean {
  return state.actionLog.some((e) => e.idempotencyKey === key || e.idempotencyKey.startsWith(`${key}-`));
}

function clone<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

function patchEntity(state: AdsState, entityRef: string, patch: Record<string, unknown>): void {
  if (entityRef.startsWith("camp-")) {
    const c = state.campaigns.find((x) => x.id === entityRef);
    if (c) Object.assign(c, patch, { updatedAt: Date.now() });
    return;
  }
  if (entityRef.startsWith("ad-")) {
    const a = state.ads.find((x) => x.id === entityRef);
    if (a) Object.assign(a, patch);
    return;
  }
  if (entityRef.startsWith("conn-")) {
    const c = state.connections.find((x) => x.id === entityRef);
    if (c) Object.assign(c, patch);
    return;
  }
}

// ─── connections (plan §4) ────────────────────────────────────────────────────

export interface ConnectOptions {
  platform: Platform;
  authType: "user_oauth" | "system_user" | "mcc_link";
  readOnly: boolean;
  displayName: string;
  selected: { externalId: string; name: string; currency: string; manager?: string }[];
  /** Real Facebook Page chosen in the connect panel (from /me/accounts). */
  page?: { externalId: string; name: string };
  /** Real campaigns chosen in the "which campaigns to sync" picker (read-only import). */
  syncCampaigns?: SyncCampaignOption[];
}

export interface SyncCampaignOption {
  externalId: string;
  name: string;
  /** Meta status (ACTIVE / PAUSED / ARCHIVED / DELETED). */
  status: string;
  effectiveStatus?: string;
  /** Already mapped to a Goal value (see metaObjectiveToGoal). */
  objective: string;
  dailyBudget?: number | null;
  /** Meta created_time / updated_time, epoch ms (optional). */
  createdAt?: number | null;
  updatedAt?: number | null;
}

/** Meta campaign status → console CampaignStatus (safe default: paused). */
function mapMetaStatus(status: string): Campaign["status"] {
  const s = status.toUpperCase();
  if (s === "ACTIVE") return "active";
  if (s === "ARCHIVED" || s === "DELETED") return "archived";
  return "paused";
}

/** Real Meta campaigns carry numeric Graph ids; portal-local rows don't. */
function isMetaExternalId(externalId: string): boolean {
  return /^\d+$/.test(externalId);
}

function sameBudget(a: number | undefined, b: number | undefined): boolean {
  return Math.abs((a ?? 0) - (b ?? 0)) < 0.005;
}

export interface MetaSyncSummary {
  added: number;
  updated: number;
  removed: number;
}

/**
 * Reconcile real Meta campaigns for one store account against what Meta returns NOW —
 * the Campaigns tab must show what Ad Manager shows (changes made in Ads Manager flow
 * back into the portal):
 *  • campaigns new on Meta are added;
 *  • changed campaigns are updated in place (name / objective / status / delivery /
 *    budget / Meta updated_time) while portal-owned fields (labels, AI management,
 *    drafts, templates) are preserved;
 *  • campaigns deleted on Meta are removed — ONLY for an authoritative full listing
 *    (`removeMissing: false` for partial imports such as the connect picker's subset).
 * Portal-local rows (no numeric Graph id) and other accounts are never touched.
 */
function applySyncedCampaigns(
  state: AdsState,
  accountId: string,
  campaigns: SyncCampaignOption[],
  removeMissing: boolean,
): MetaSyncSummary {
  const now = Date.now();
  const summary: MetaSyncSummary = { added: 0, updated: 0, removed: 0 };
  const incoming = new Set<string>();

  for (const c of campaigns) {
    if (!c.externalId) continue;
    incoming.add(c.externalId);
    // Match by Graph id across accounts — a reconnect may re-point the row's account.
    const existing = state.campaigns.find((x) => x.platform === "meta" && x.externalId === c.externalId);
    const next = {
      name: c.name,
      objective: (c.objective as Campaign["objective"]) ?? "traffic",
      status: mapMetaStatus(c.status),
      deliveryStatus: (c.effectiveStatus ?? c.status ?? "").toLowerCase(),
      dailyBudget: c.dailyBudget ?? 0,
    };
    if (!existing) {
      state.campaigns.push({
        id: uid("cmp"),
        accountId,
        externalId: c.externalId,
        platform: "meta",
        ...next,
        healthIssues: [],
        startAt: c.createdAt ?? now,
        createdAt: c.createdAt ?? now,
        labels: ["synced"],
        managedByAi: false,
        imported: true,
        updatedAt: c.updatedAt ?? now,
      });
      summary.added++;
      continue;
    }
    const fieldsChanged =
      existing.accountId !== accountId ||
      existing.name !== next.name ||
      existing.objective !== next.objective ||
      existing.status !== next.status ||
      existing.deliveryStatus !== next.deliveryStatus ||
      !sameBudget(existing.dailyBudget, next.dailyBudget);
    // Meta's updated_time moves (second precision) even for changes we don't track.
    // Only a NEWER Meta timestamp (>5s) counts: the sub-second gap around our own
    // Meta-first writes is just the local echo, and a local-only write (adopt, template
    // upload) must never be "corrected" backwards by Meta's older timestamp.
    const metaMoved = c.updatedAt != null && c.updatedAt - (existing.updatedAt ?? 0) > 5000;
    if (!fieldsChanged && !metaMoved) continue;
    Object.assign(existing, next, { accountId });
    existing.updatedAt = Math.max(existing.updatedAt ?? 0, c.updatedAt ?? 0) || now;
    summary.updated++;
  }

  if (removeMissing) {
    const before = state.campaigns.length;
    state.campaigns = state.campaigns.filter(
      (x) =>
        !(
          x.accountId === accountId &&
          x.platform === "meta" &&
          isMetaExternalId(x.externalId) &&
          !incoming.has(x.externalId)
        ),
    );
    summary.removed = before - state.campaigns.length;
  }
  return summary;
}

/**
 * Public sync entry: reconcile one store account's campaigns against the Marketing API
 * listing (authoritative — Meta-side deletions are removed). Safe to re-run at any
 * cadence ("connect once to fetch all details", background refresh, re-auth).
 */
export function reconcileMetaCampaigns(
  accountId: string,
  campaigns: SyncCampaignOption[],
  opts: { removeMissing?: boolean } = {},
): MetaSyncSummary {
  const state = clone(getState());
  const summary = applySyncedCampaigns(state, accountId, campaigns, opts.removeMissing !== false);
  if (summary.added || summary.updated || summary.removed) commit(state);
  return summary;
}

/** One platform account row (shared by the create and heal paths). */
function accountRow(
  id: string,
  connectionId: string,
  platform: Platform,
  sel: ConnectOptions["selected"][number],
  now: number,
): AdAccount {
  return {
    id,
    connectionId,
    platform,
    externalId: sel.externalId,
    name: sel.name,
    currency: sel.currency,
    timezone: "Asia/Kolkata",
    status: "active",
    billingOk: true,
    spendCap: 50000,
    managerExternalId: sel.manager,
    capabilities:
      platform === "meta"
        ? ["instant_forms", "placements", "audiences", "lead_webhooks", "conversions_api"]
        : ["keywords", "negative_keywords", "search_terms", "responsive_search_ads", "offline_conversions"],
    lastSyncAt: now,
  };
}

export function connectPlatform(opts: ConnectOptions): string[] {
  const state = clone(getState());
  const key = `connect-${opts.platform}-${opts.selected.map((s) => s.externalId).join(",")}${opts.page ? `-page-${opts.page.externalId}` : ""}`;
  const existing = state.accounts
    .filter((a) => a.platform === opts.platform && opts.selected.some((s) => s.externalId === a.externalId))
    .map((a) => a.id);
  const activeConn = state.connections.find(
    (c) => c.platform === opts.platform && c.status !== "disconnected",
  );
  if (alreadyRan(state, key) && activeConn) {
    // Idempotent re-run: never lose an existing-campaigns sync just because the
    // connection step itself is a no-op. The picker's list is a SUBSET — upsert only.
    if (existing.length && opts.syncCampaigns?.length) {
      const diff = applySyncedCampaigns(state, existing[0], opts.syncCampaigns, false);
      if (diff.added || diff.updated) commit(state);
    }
    return existing;
  }

  // Heal path: this selection was committed before, but the connection was
  // since disconnected (or its account rows dropped by a sync cleanup) — a
  // successful (re)connect must always end up showing connected. Revive the
  // connection and re-link the account rows without touching campaigns.
  if (alreadyRan(state, key)) {
    const now = Date.now();
    let conn = state.connections.find((c) => c.platform === opts.platform);
    if (conn) {
      conn.status = opts.readOnly ? "limited" : "connected";
      conn.statusDetail = opts.readOnly ? "Read-only access — launching is disabled" : undefined;
      conn.tokenExpiresAt = now + 55 * 86_400_000;
      conn.lastHealthCheckAt = now;
    } else {
      conn = {
        id: uid(`conn-${opts.platform}`),
        platform: opts.platform,
        authType: opts.authType,
        displayName: opts.displayName,
        externalUserId: `${opts.platform}-user-${Math.floor(Math.random() * 1e9)}`,
        scopes: opts.platform === "meta" ? ["ads_management", "ads_read"] : ["adwords"],
        readOnly: opts.readOnly,
        status: opts.readOnly ? "limited" : "connected",
        statusDetail: opts.readOnly ? "Read-only access — launching is disabled" : undefined,
        tokenExpiresAt: now + 55 * 86_400_000,
        lastHealthCheckAt: now,
        createdAt: now,
      };
      state.connections.push(conn);
    }
    const healedIds: string[] = [];
    for (const sel of opts.selected) {
      let acc = state.accounts.find((a) => a.platform === opts.platform && a.externalId === sel.externalId);
      if (!acc) {
        acc = accountRow(uid("acc"), conn.id, opts.platform, sel, now);
        state.accounts.push(acc);
      } else if (acc.connectionId !== conn.id) {
        acc.connectionId = conn.id; // re-link rows orphaned by an earlier disconnect
      }
      healedIds.push(acc.id);
    }
    commit(state);
    return healedIds;
  }

  const connId = uid(`conn-${opts.platform}`);
  const now = Date.now();
  const createdAccountIds: string[] = [];
  state.connections = state.connections.filter((c) => c.platform !== opts.platform);
  state.accounts = state.accounts.filter((a) => a.platform !== opts.platform);
  state.connections.push({
    id: connId,
    platform: opts.platform,
    authType: opts.authType,
    displayName: opts.displayName,
    externalUserId: `${opts.platform}-user-${Math.floor(Math.random() * 1e9)}`,
    scopes: opts.platform === "meta"
      ? opts.readOnly
        ? ["ads_read"]
        : ["ads_management", "ads_read", "business_management", "pages_show_list", "leads_retrieval"]
      : ["adwords"],
    readOnly: opts.readOnly,
    status: opts.readOnly ? "limited" : "connected",
    statusDetail: opts.readOnly ? "Read-only access — launching is disabled" : undefined,
    tokenExpiresAt: now + 55 * 86_400_000,
    lastHealthCheckAt: now,
    createdAt: now,
  });

  opts.selected.forEach((sel, idx) => {
    const accountId = uid("acc");
    createdAccountIds.push(accountId);
    state.accounts.push(accountRow(accountId, connId, opts.platform, sel, now));

    if (opts.platform === "meta") {
      // The Page asset is the real Page chosen in the connect panel (never generated).
      state.assets.push(
        {
          id: uid("asset"),
          accountId,
          type: "page",
          externalId: opts.page?.externalId ?? `pg_${idx}5566`,
          name: opts.page?.name ?? `${opts.displayName} Page`,
          status: "active",
        },
        { id: uid("asset"), accountId, type: "pixel", externalId: `px_${idx}7788`, name: `${opts.displayName} Pixel`, status: "active" },
        { id: uid("asset"), accountId, type: "lead_form", externalId: `lf_${idx}9900`, name: "Default lead form", status: "active" },
      );
      // Campaigns chosen in the "which campaigns to sync" picker — real external IDs,
      // imported read-only until adopted (plan §6.3). A SUBSET of the account's
      // campaigns — upsert only, never removal.
      applySyncedCampaigns(state, accountId, opts.syncCampaigns ?? [], false);
    } else {
      // Initial import: existing campaigns arrive read-only until adopted (plan §6.3).
      const fixture = googleImportFixture(accountId, idx);
      state.campaigns.push(...fixture.campaigns);
      state.adGroups.push(...fixture.adGroups);
      state.ads.push(...fixture.ads);
      state.keywords.push(...fixture.keywords);
      state.assets.push(...fixture.assets);
      state.insights.push(...generateInsights(googleInsightSpecs(accountId, idx), 30));
    }
  });

  if (!state.selectedAccountId && state.accounts.length) {
    state.selectedAccountId = state.accounts[state.accounts.length - 1].id;
  }

  // The platform rebuild above removes that platform's previous accounts — which may
  // include the currently selected one. Keep the account switcher valid so the Campaigns
  // tab shows the connected account's campaigns instead of filtering everything out.
  if (createdAccountIds.length && !state.accounts.some((a) => a.id === state.selectedAccountId)) {
    state.selectedAccountId = createdAccountIds[0];
  }

  pushLog(state, {
    accountId: null,
    actorType: "user",
    actorId: "u_admin",
    actionType: "connection.connect",
    entityRef: connId,
    before: null,
    after: { platform: opts.platform, authType: opts.authType, readOnly: opts.readOnly, accounts: opts.selected.length },
    inverse: { disconnect: connId },
    riskTier: "R2",
    idempotencyKey: key,
  });
  commit(state);
  return createdAccountIds;
}

export function disconnectConnection(connectionId: string): void {
  const state = clone(getState());
  const conn = state.connections.find((c) => c.id === connectionId);
  if (!conn) return;  conn.status = "disconnected";
  conn.tokenExpiresAt = null;
  conn.statusDetail = "Token revoked at provider and deleted from the vault (simulated)";
  pushLog(state, {
    accountId: null,
    actorType: "user",
    actorId: "u_admin",
    actionType: "connection.disconnect",
    entityRef: connectionId,
    before: { status: "connected" },
    after: { status: "disconnected" },
    inverse: null,
    riskTier: "R2",
    idempotencyKey: uid("idem"),
  });
  commit(state);
}

/** Drop a platform's local account rows — used when the server-side grant is gone. */
export function removePlatformAccounts(platform: Platform): void {
  const state = clone(getState());
  const before = state.accounts.length;
  state.accounts = state.accounts.filter((a) => a.platform !== platform);
  if (state.accounts.length !== before) commit(state);
}

export function healthCheck(connectionId: string): void {
  const state = clone(getState());
  const conn = state.connections.find((c) => c.id === connectionId);
  if (!conn || conn.status === "disconnected") return;
  conn.lastHealthCheckAt = Date.now();
  if (conn.status === "needs_reauth") conn.status = "connected";
  commit(state);
}

// ─── drafts & launch (plan §5) ────────────────────────────────────────────────

export function saveDraft(draft: CampaignDraft): void {
  const state = clone(getState());
  const i = state.drafts.findIndex((d) => d.id === draft.id);
  const next = { ...draft, updatedAt: Date.now() };
  if (i >= 0) state.drafts[i] = next;
  else state.drafts.unshift(next);
  commit(state);
}

export function deleteDraft(id: string): void {
  const state = clone(getState());
  state.drafts = state.drafts.filter((d) => d.id !== id);
  commit(state);
}

export interface LaunchResult {
  ok: boolean;
  error?: string;
  campaignIds: string[];
}

/** Idempotent, resumable creation (plan §5.3 LC-3) — never leaves orphan spending objects. */
export function launchDraft(draftId: string, opts: { mode: "draft" | "paused" | "active"; approvedBy: string }): LaunchResult {
  const state = clone(getState());
  const draft = state.drafts.find((d) => d.id === draftId);
  if (!draft) return { ok: false, error: "Draft not found", campaignIds: [] };

  const key = `launch-${draftId}`;
  if (alreadyRan(state, key)) {
    return { ok: true, campaignIds: state.campaigns.filter((c) => c.draftId === draftId).map((c) => c.id) };
  }

  const guard = orgGuardrail(state);
  if (draft.plan.budget.daily > guard.dailyCap) {
    draft.status = "rejected";
    draft.error = "Daily budget exceeds the guardrail cap.";
    commit(state);
    return { ok: false, error: draft.error, campaignIds: [] };
  }

  const now = Date.now();
  const campaignIds: string[] = [];
  const status: Campaign["status"] = opts.mode === "active" ? "active" : "paused";

  for (const accountId of draft.plan.accountIds) {
    const account = state.accounts.find((a) => a.id === accountId);
    if (!account) continue;
    const campaignId = uid("camp");
    campaignIds.push(campaignId);
    state.campaigns.push({
      id: campaignId,
      accountId,
      externalId: `${draft.plan.platforms.includes("google") ? "gcmp" : "cmp"}_${Math.floor(Math.random() * 1e12)}`,
      platform: account.platform,
      name: draft.name,
      objective: draft.plan.goal,
      status,
      deliveryStatus: opts.mode === "active" ? "pending_review" : "paused",
      healthIssues: opts.mode === "draft" ? ["imported"] : [],
      dailyBudget: draft.plan.budget.daily,
      startAt: draft.plan.budget.startAt,
      endAt: draft.plan.budget.endAt,
      labels: ["launched-from-wizard"],
      managedByAi: false,
      imported: false,
      draftId: draft.id,
      updatedAt: now,
    });
    const agId = uid("ag");
    state.adGroups.push({
      id: agId,
      campaignId,
      name: `${draft.plan.targeting.locations[0] ?? "broad"} · ${draft.plan.goal}`,
      kind: account.platform === "meta" ? "ad_set" : "ad_group",
      status,
      dailyBudget: draft.plan.budget.daily,
      optimization: account.platform === "meta" ? draft.plan.goal : "Maximize conversions",
      targetingSummary: draft.plan.targeting.locations.join(", "),
    });
    draft.plan.creative.headlines
      .filter((h) => h.trim())
      .forEach((headline, i) => {
        state.ads.push({
          id: uid("ad"),
          adGroupId: agId,
          name: `${headline.slice(0, 24)}${i ? ` v${i + 1}` : ""}`,
          status,
          reviewStatus: opts.mode === "draft" ? "pending" : "pending",
          headline,
          primaryText: draft.plan.creative.primaryText,
          destinationUrl: draft.plan.destination.url ?? "https://cluvex.com/strategy-call",
        });
      });
    if (account.platform === "google") {
      draft.plan.targeting.keywords
        .filter((k) => k.text.trim())
        .forEach((k) => {
          state.keywords.push({
            id: uid("kw"),
            adGroupId: agId,
            text: k.text,
            matchType: k.matchType,
            status: "active",
            bid: 45,
          });
        });
    }
    pushLog(state, {
      accountId,
      actorType: "user",
      actorId: "u_admin",
      actionType: "campaign.launch",
      entityRef: campaignId,
      before: null,
      after: { name: draft.name, status, dailyBudget: draft.plan.budget.daily, mode: opts.mode, approvedBy: opts.approvedBy },
      inverse: { archive: true },
      riskTier: "R3",
      idempotencyKey: `${key}-${accountId}`,
    });
  }

  draft.status = "launched";
  draft.launchedAt = now;
  draft.approvedBy = opts.approvedBy;
  draft.approvedAt = now;
  commit(state);
  return { ok: true, campaignIds };
}

// ─── campaign management (plan §6) ────────────────────────────────────────────

export function setCampaignStatus(ids: string[], status: Campaign["status"], actor: { type: ActionLogEntry["actorType"]; id: string } = { type: "user", id: "u_admin" }): void {
  const state = clone(getState());
  for (const id of ids) {
    const c = state.campaigns.find((x) => x.id === id);
    if (!c || c.status === status) continue;
    pushLog(state, {
      accountId: c.accountId,
      actorType: actor.type,
      actorId: actor.id,
      actionType: "campaign.status",
      entityRef: id,
      before: { status: c.status },
      after: { status },
      inverse: { status: c.status },
      riskTier: actor.type === "user" ? "R1" : "R1",
      idempotencyKey: uid("idem"),
    });
    c.status = status;
    c.updatedAt = Date.now();
  }
  commit(state);
}

export class GuardrailError extends Error {}

/** Guardrail pre-check (no commit) — run BEFORE sending a budget change to Meta. */
export function assertBudgetWithinGuardrails(id: string, dailyBudget: number): void {
  const state = getState();
  const c = state.campaigns.find((x) => x.id === id);
  if (!c) throw new GuardrailError("Campaign not found.");
  const guard = orgGuardrail(state);
  if (dailyBudget > guard.dailyCap) {
    throw new GuardrailError(`Blocked: ₹${dailyBudget.toLocaleString("en-IN")}/day exceeds the guardrail cap of ₹${guard.dailyCap.toLocaleString("en-IN")}.`);
  }
  const changePct = Math.abs(dailyBudget - c.dailyBudget) / Math.max(c.dailyBudget, 1) * 100;
  if (changePct > guard.maxBudgetChangePct) {
    throw new GuardrailError(`Blocked: ${changePct.toFixed(0)}% budget change exceeds the ${guard.maxBudgetChangePct}% guardrail. Adjust the guardrail first or change gradually.`);
  }
}

/** Inline budget edit with guardrails (plan §6.2): max change per day, never above cap. */
export function setCampaignBudget(id: string, dailyBudget: number): void {
  assertBudgetWithinGuardrails(id, dailyBudget);
  const state = clone(getState());
  const c = state.campaigns.find((x) => x.id === id)!;
  pushLog(state, {
    accountId: c.accountId,
    actorType: "user",
    actorId: "u_admin",
    actionType: "campaign.budget",
    entityRef: id,
    before: { dailyBudget: c.dailyBudget },
    after: { dailyBudget },
    inverse: { dailyBudget: c.dailyBudget },
    riskTier: "R2",
    idempotencyKey: uid("idem"),
  });
  c.dailyBudget = dailyBudget;
  c.updatedAt = Date.now();
  commit(state);
}

/**
 * Edit a campaign's name and objective (Ad Manager "Edit"). Name-only changes are the
 * common case; objective changes are allowed but logged at R2 like budget edits.
 */
export function updateCampaign(
  id: string,
  patch: { name?: string; objective?: Campaign["objective"] },
): { ok: boolean; error?: string } {
  const state = clone(getState());
  const c = state.campaigns.find((x) => x.id === id);
  if (!c) return { ok: false, error: "Campaign not found." };
  const name = patch.name?.trim();
  if (name !== undefined && !name) return { ok: false, error: "Campaign name cannot be empty." };
  const before: Record<string, unknown> = {};
  const after: Record<string, unknown> = {};
  if (name !== undefined && name !== c.name) {
    before.name = c.name;
    after.name = name;
  }
  if (patch.objective && patch.objective !== c.objective) {
    before.objective = c.objective;
    after.objective = patch.objective;
  }
  if (!Object.keys(after).length) return { ok: true };
  pushLog(state, {
    accountId: c.accountId,
    actorType: "user",
    actorId: "u_admin",
    actionType: "campaign.edit",
    entityRef: id,
    before,
    after,
    inverse: before,
    riskTier: "R2",
    idempotencyKey: uid("idem"),
  });
  Object.assign(c, after);
  c.updatedAt = Date.now();
  commit(state);
  return { ok: true };
}

/**
 * The FULL campaign edit ("Edit paid campaign"): name, objective, status, daily budget,
 * schedule (start/end dates) and the ad creative (headline / primary text / destination
 * URL) of the campaign's ads. One audit-logged commit; budget changes go through the
 * same guardrails as inline budget edits, and a blocked change throws before any commit.
 */
export function saveCampaignEdits(
  id: string,
  patch: {
    name?: string;
    objective?: Campaign["objective"];
    status?: Campaign["status"];
    dailyBudget?: number;
    startAt?: number;
    /** null clears the end date ("run until paused"). */
    endAt?: number | null;
    creative?: { headline?: string; primaryText?: string; destinationUrl?: string };
  },
): { ok: boolean; error?: string } {
  const state = clone(getState());
  const c = state.campaigns.find((x) => x.id === id);
  if (!c) return { ok: false, error: "Campaign not found." };

  const name = patch.name?.trim();
  if (name !== undefined && !name) return { ok: false, error: "Campaign name cannot be empty." };
  if (patch.dailyBudget !== undefined && patch.dailyBudget !== c.dailyBudget) {
    // Guardrail pre-check (R2): throws — and aborts the whole edit — when blocked.
    assertBudgetWithinGuardrails(id, patch.dailyBudget);
  }

  const before: Record<string, unknown> = {};
  const after: Record<string, unknown> = {};

  const apply = (key: string, currentValue: unknown, newValue: unknown): boolean => {
    if (newValue === undefined || newValue === currentValue) return false;
    before[key] = currentValue;
    after[key] = newValue;
    return true;
  };

  apply("name", c.name, name);
  apply("objective", c.objective, patch.objective);
  apply("status", c.status, patch.status);
  apply("dailyBudget", c.dailyBudget, patch.dailyBudget);
  apply("startAt", c.startAt, patch.startAt);
  if (patch.endAt !== undefined) {
    const nextEnd = patch.endAt ?? undefined;
    if (nextEnd !== c.endAt) {
      before.endAt = c.endAt;
      after.endAt = nextEnd;
    }
  }

  // Creative changes apply to EVERY ad under the campaign's ad sets / ad groups.
  const creativeTouched =
    patch.creative &&
    Object.entries(patch.creative).some(([k, v]) => v !== undefined && v !== "");
  if (patch.creative && creativeTouched) {
    const groupIds = state.adGroups.filter((g) => g.campaignId === id).map((g) => g.id);
    for (const ad of state.ads) {
      if (!groupIds.includes(ad.adGroupId)) continue;
      const cast = patch.creative as { [K in keyof Ad]?: Ad[K] };
      for (const key of ["headline", "primaryText", "destinationUrl"] as const) {
        const value = cast[key];
        if (value === undefined || value === "" || ad[key] === value) continue;
        before[`ad.${key}`] = ad[key];
        after[`ad.${key}`] = value;
        ad[key] = value;
      }
    }
  }

  if (!Object.keys(after).length) return { ok: true };

  pushLog(state, {
    accountId: c.accountId,
    actorType: "user",
    actorId: "u_admin",
    actionType: "campaign.edit",
    entityRef: id,
    before,
    after,
    inverse: before,
    riskTier: "R2",
    idempotencyKey: uid("idem"),
  });

  c.name = name !== undefined ? name : c.name;
  if (after.objective !== undefined) c.objective = after.objective as Campaign["objective"];
  if (after.status !== undefined) c.status = after.status as Campaign["status"];
  if (after.dailyBudget !== undefined) c.dailyBudget = after.dailyBudget as number;
  if (after.startAt !== undefined) c.startAt = after.startAt as number;
  if (after.endAt !== undefined || "endAt" in after) c.endAt = after.endAt as number | undefined;
  c.updatedAt = Date.now();
  commit(state);
  return { ok: true };
}

/**
 * Clone a campaign ("Clone") — copies the campaign plus its ad sets / ads / keywords
 * under new ids as a paused draft-quality copy the user can then edit and launch.
 * `realExternalId` links the copy to a campaign already created on Meta.
 */
export function cloneCampaign(id: string, realExternalId?: string): { ok: boolean; error?: string; newId?: string } {
  const state = clone(getState());
  const src = state.campaigns.find((x) => x.id === id);
  if (!src) return { ok: false, error: "Campaign not found." };
  const now = Date.now();
  const campaignId = uid("cmp");
  state.campaigns.push({
    ...src,
    id: campaignId,
    externalId: realExternalId ?? `local-${campaignId}`,
    name: `${src.name} (copy)`,
    status: "paused",
    managedByAi: false,
    imported: false,
    healthIssues: [],
    labels: [...src.labels.filter((l) => l !== "synced"), "cloned"],
    createdAt: now,
    startAt: now,
    endAt: undefined,
    updatedAt: now,
    draftId: undefined,
  });
  for (const g of state.adGroups.filter((x) => x.campaignId === id)) {
    const groupId = uid("ag");
    state.adGroups.push({ ...g, id: groupId, campaignId, status: "paused" });
    for (const a of state.ads.filter((x) => x.adGroupId === g.id)) {
      state.ads.push({ ...a, id: uid("ad"), adGroupId: groupId, status: "paused" });
    }
    for (const k of state.keywords.filter((x) => x.adGroupId === g.id)) {
      state.keywords.push({ ...k, id: uid("kw"), adGroupId: groupId });
    }
  }
  pushLog(state, {
    accountId: src.accountId,
    actorType: "user",
    actorId: "u_admin",
    actionType: "campaign.clone",
    entityRef: campaignId,
    before: null,
    after: { name: `${src.name} (copy)`, clonedFrom: id },
    inverse: { removeCampaign: campaignId },
    riskTier: "R1",
    idempotencyKey: uid("idem"),
  });
  commit(state);
  return { ok: true, newId: campaignId };
}

/**
 * Delete a campaign ("Delete") — removes the campaign and its ad sets / ads / keywords.
 * Permanent (no inverse): the audit log keeps a full snapshot for forensics.
 */
export function deleteCampaign(id: string): { ok: boolean; error?: string } {
  const state = clone(getState());
  const c = state.campaigns.find((x) => x.id === id);
  if (!c) return { ok: false, error: "Campaign not found." };
  const groupIds = state.adGroups.filter((g) => g.campaignId === id).map((g) => g.id);
  state.campaigns = state.campaigns.filter((x) => x.id !== id);
  state.adGroups = state.adGroups.filter((g) => g.campaignId !== id);
  state.ads = state.ads.filter((a) => !groupIds.includes(a.adGroupId));
  state.keywords = state.keywords.filter((k) => !groupIds.includes(k.adGroupId));
  pushLog(state, {
    accountId: c.accountId,
    actorType: "user",
    actorId: "u_admin",
    actionType: "campaign.delete",
    entityRef: id,
    before: { name: c.name, externalId: c.externalId, status: c.status, dailyBudget: c.dailyBudget },
    after: null,
    inverse: null, // permanent — snapshot above is kept for forensics
    riskTier: "R3",
    idempotencyKey: uid("idem"),
  });
  commit(state);
  return { ok: true };
}

/**
 * "Upload to template library" — snapshots the campaign as a reusable template
 * (objective, budget, source). Idempotent per campaign external id: uploading the same
 * campaign again refreshes the template instead of duplicating it.
 */
export function uploadCampaignTemplate(id: string): { ok: boolean; error?: string; templateId?: string } {
  const state = clone(getState());
  const c = state.campaigns.find((x) => x.id === id);
  if (!c) return { ok: false, error: "Campaign not found." };
  const now = Date.now();
  const existing = state.templates.find((t) => t.sourceExternalId === c.externalId);
  const templateId = existing?.id ?? uid("tpl");
  const template: CampaignTemplate = {
    id: templateId,
    name: existing ? existing.name : c.name,
    platform: c.platform,
    objective: c.objective,
    dailyBudget: c.dailyBudget,
    sourceExternalId: c.externalId,
    createdAt: existing?.createdAt ?? now,
  };
  if (existing) state.templates = state.templates.map((t) => (t.id === templateId ? template : t));
  else state.templates.push(template);
  pushLog(state, {
    accountId: c.accountId,
    actorType: "user",
    actorId: "u_admin",
    actionType: "campaign.template_upload",
    entityRef: id,
    before: null,
    after: { templateId, name: template.name },
    inverse: { removeTemplate: templateId },
    riskTier: "R1",
    idempotencyKey: uid("idem"),
  });
  commit(state);
  return { ok: true, templateId };
}

/** Remove a template from the library (mirrors "Delete" in the library UI). */
export function deleteCampaignTemplate(templateId: string): void {
  const state = clone(getState());
  const t = state.templates.find((x) => x.id === templateId);
  if (!t) return;
  state.templates = state.templates.filter((x) => x.id !== templateId);
  pushLog(state, {
    accountId: null,
    actorType: "user",
    actorId: "u_admin",
    actionType: "campaign.template_delete",
    entityRef: templateId,
    before: { name: t.name },
    after: null,
    inverse: null,
    riskTier: "R1",
    idempotencyKey: uid("idem"),
  });
  commit(state);
}

/** Adopt an imported campaign for AI management (plan §6.3). */
export function adoptCampaign(id: string): void {
  const state = clone(getState());
  const c = state.campaigns.find((x) => x.id === id);
  if (!c || !c.imported) return;
  c.managedByAi = true;
  c.imported = false;
  c.healthIssues = c.healthIssues.filter((h) => h !== "imported");
  c.updatedAt = Date.now();
  pushLog(state, {
    accountId: c.accountId,
    actorType: "user",
    actorId: "u_admin",
    actionType: "campaign.adopt",
    entityRef: id,
    before: { managedByAi: false },
    after: { managedByAi: true },
    inverse: { managedByAi: false },
    riskTier: "R1",
    idempotencyKey: uid("idem"),
  });
  commit(state);
}

// ─── AI recommendations & kill switch (plan §8) ───────────────────────────────

export function applyRecommendation(id: string): { ok: boolean; error?: string } {
  const state = clone(getState());
  if (state.killSwitch) return { ok: false, error: "Kill switch is on — AI actions are paused for the whole org." };
  const rec = state.recommendations.find((r) => r.id === id);
  if (!rec || rec.status !== "pending") return { ok: false, error: "Recommendation is not pending." };
  const guard = orgGuardrail(state);
  if (rec.riskTier === "R1" && !guard.autoApplyLowRisk && rec.action?.kind === "add_negative_keyword") {
    // still allowed after explicit human approval — that is this call
  }

  if (rec.action && rec.action.kind !== "creative_refresh") {
    const { kind, targetId, after, before, inverse } = rec.action;
    if (kind === "set_budget") {
      const value = Number(after.dailyBudget);
      const c = state.campaigns.find((x) => x.id === targetId);
      if (c) {
        const changePct = Math.abs(value - c.dailyBudget) / Math.max(c.dailyBudget, 1) * 100;
        if (changePct > guard.maxBudgetChangePct) {
          rec.status = "blocked";
          commit(state);
          return { ok: false, error: `Blocked by guardrail: ${changePct.toFixed(0)}% change exceeds ${guard.maxBudgetChangePct}%.` };
        }
      }
    }
    pushLog(state, {
      accountId: rec.accountId,
      actorType: "ai_agent",
      actorId: "optimizer",
      actionType: `ai.${kind}`,
      entityRef: targetId,
      before,
      after,
      inverse,
      riskTier: rec.riskTier,
      idempotencyKey: uid("idem"),
    });
    patchEntity(state, targetId, after);
  }

  rec.status = "applied";
  rec.decidedBy = "u_admin";
  rec.decidedAt = Date.now();
  commit(state);
  return { ok: true };
}

/** Save the AI Employee's goal (target ROAS + monthly budget). */
export function setEmployeeGoal(patch: Partial<EmployeeGoal>): void {
  const state = clone(getState());
  const cur: EmployeeGoal = { goal: "sales", targetRoas: 3, monthlyBudget: 50_000, ...(state.employee ?? {}) };
  state.employee = {
    ...cur,
    ...patch,
    targetRoas: Math.min(50, Math.max(0.5, Number(patch.targetRoas ?? cur.targetRoas) || cur.targetRoas)),
    monthlyBudget: Math.max(0, Number(patch.monthlyBudget ?? cur.monthlyBudget) || 0),
  };
  commit(state);
}

/** Add recommendations from the AI Employee. A campaign + action that already has a pending card is not repeated. */
export function addRecommendations(recs: Recommendation[]): number {
  const state = clone(getState());
  let added = 0;
  for (const r of recs) {
    const dup = state.recommendations.some((x) => x.status === "pending" && x.campaignId === r.campaignId && x.type === r.type);
    if (dup) continue;
    // The same id may exist from an earlier, already-decided run: give a new card its own id.
    const id = state.recommendations.some((x) => x.id === r.id) ? `${r.id}-${Date.now().toString(36)}` : r.id;
    state.recommendations.push({ ...r, id });
    added += 1;
  }
  if (added) commit(state);
  return added;
}

export function dismissRecommendation(id: string): void {
  const state = clone(getState());
  const rec = state.recommendations.find((r) => r.id === id);
  if (!rec) return;
  rec.status = "dismissed";
  rec.decidedBy = "u_admin";
  rec.decidedAt = Date.now();
  commit(state);
}

export function setKillSwitch(on: boolean): void {
  const state = clone(getState());
  if (state.killSwitch === on) return;
  state.killSwitch = on;
  pushLog(state, {
    accountId: null,
    actorType: "user",
    actorId: "u_admin",
    actionType: on ? "kill_switch.on" : "kill_switch.off",
    entityRef: "org",
    before: { killSwitch: !on },
    after: { killSwitch: on },
    inverse: { killSwitch: !on },
    riskTier: "R2",
    idempotencyKey: uid("idem"),
  });
  commit(state);
}

// ─── undo (plan §6.2 "Undo where reversible", §8.2 inverse operations) ────────

export function undoAction(logId: string): { ok: boolean; error?: string } {
  const state = clone(getState());
  const entry = state.actionLog.find((e) => e.id === logId);
  if (!entry) return { ok: false, error: "Log entry not found." };
  if (entry.undone) return { ok: false, error: "Already undone." };
  if (!entry.inverse) return { ok: false, error: "This action has no inverse — not reversible." };
  if (state.killSwitch && entry.actorType === "ai_agent") {
    return { ok: false, error: "Kill switch is on — AI actions (including undo) are paused." };
  }
  patchEntity(state, entry.entityRef, entry.inverse);
  entry.undone = true;
  pushLog(state, {
    accountId: entry.accountId,
    actorType: "user",
    actorId: "u_admin",
    actionType: "action.undo",
    entityRef: entry.entityRef,
    before: entry.after,
    after: entry.inverse,
    inverse: null,
    riskTier: "R1",
    idempotencyKey: uid("idem"),
  });
  commit(state);
  return { ok: true };
}

// ─── rules & guardrails (plan §6.2 rules, §8.2 spend guardrails) ──────────────

export function upsertGuardrail(guard: Guardrail): void {
  const state = clone(getState());
  const i = state.guardrails.findIndex((g) => g.id === guard.id);
  if (i >= 0) state.guardrails[i] = guard;
  else state.guardrails.push(guard);
  pushLog(state, {
    accountId: guard.accountId,
    actorType: "user",
    actorId: "u_admin",
    actionType: "guardrail.update",
    entityRef: guard.id,
    before: null,
    after: { dailyCap: guard.dailyCap, monthlyCap: guard.monthlyCap, maxBudgetChangePct: guard.maxBudgetChangePct },
    inverse: null,
    riskTier: "R3",
    idempotencyKey: uid("idem"),
  });
  commit(state);
}

export function patchRule(id: string, patch: { enabled?: boolean; mode?: string }): void {
  const state = clone(getState());
  const rule = state.rules.find((r) => r.id === id);
  if (!rule) return;
  Object.assign(rule, patch);
  commit(state);
}

// ─── sync (plan §6.3) ─────────────────────────────────────────────────────────

export function syncNow(accountId: string): void {
  const state = clone(getState());
  const account = state.accounts.find((a) => a.id === accountId);
  if (!account) return;
  const now = Date.now();
  account.lastSyncAt = now;

  // Intraday refresh: today's rows jitter forward deterministically (plan §6.3 insights sync).
  const today = daysAgoKey(0, now);
  const rand = prng(`${accountId}:${today}:${Math.floor(now / 60_000)}`);
  for (const row of state.insights) {
    if (row.accountId !== accountId || row.date !== today) continue;
    row.spend = Math.round(row.spend * (0.9 + rand() * 0.25) * 100) / 100;
    row.impressions = Math.round(row.impressions * (0.9 + rand() * 0.25));
    row.clicks = Math.round(row.clicks * (0.9 + rand() * 0.25));
    row.leads = Math.max(0, Math.round(row.leads * (0.85 + rand() * 0.35)));
    row.qualified = Math.max(0, Math.round(row.leads * 0.5));
    row.won = Math.max(0, Math.round(row.qualified * 0.2));
    row.revenue = row.won * 15000;
  }
  // Fresh campaigns get today's row so pacing shows up.
  for (const c of state.campaigns.filter((x) => x.accountId === accountId && x.status === "active")) {
    if (!state.insights.some((r) => r.campaignId === c.id && r.date === today)) {
      state.insights.push({
        date: today,
        accountId,
        campaignId: c.id,
        impressions: Math.round(c.dailyBudget * 8),
        clicks: Math.round(c.dailyBudget * 0.12),
        spend: Math.round(c.dailyBudget * 0.6 * 100) / 100,
        leads: Math.round(c.dailyBudget * 0.012),
        qualified: 0,
        won: 0,
        revenue: 0,
      });
    }
  }

  state.syncRuns.push({
    id: uid("sync"),
    accountId,
    kind: "insights",
    status: "ok",
    startedAt: now,
    stats: { rows: state.insights.filter((r) => r.accountId === accountId && r.date === today).length, durationMs: 400 + Math.floor(rand() * 900) },
  });
  commit(state);
}

export function setSelectedAccount(accountId: string | null): void {
  const state = clone(getState());
  if (state.selectedAccountId === accountId) return;
  state.selectedAccountId = accountId;
  commit(state);
}

/**
 * Record the Goal type chosen for a dataset in the Datasets & Pixel section.
 * Portal metadata — Meta's dataset has no goal field; the section shows it as the
 * "Goal type" badge column.
 */
export function setDatasetGoal(datasetId: string, goal: DatasetGoal): void {
  const state = clone(getState());
  state.datasetGoals = { ...(state.datasetGoals ?? {}), [datasetId]: goal };
  commit(state);
}

export function resetToSeed(): void {
  commit(makeSeedState());
}

export { verifyChain, GOOGLE_CANDIDATES };
