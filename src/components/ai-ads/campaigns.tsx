// AI Ads Portal — unified campaigns view (plan §6.1 table + §6.2 actions):
// one table for Meta & Google, filters, bulk actions, inline budget edits with
// guardrails, health badges and drill-down to ad groups / ads / keywords.

"use client";

import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { GOAL_META, HEALTH_BADGES, PLATFORM_META } from "./catalog";
import { byCampaign, rowsInRange, crmMetrics, type Totals } from "./insights";
import {
  GuardrailError,
  adoptCampaign,
  assertBudgetWithinGuardrails,
  cloneCampaign,
  deleteCampaign,
  orgGuardrail,
  setCampaignBudget,
  setCampaignStatus,
  updateCampaign,
  uploadCampaignTemplate,
  useAdsState,
} from "./store";
import { isRealMetaCampaign, runMetaCampaignAction, syncMetaCampaigns } from "./fb-sync";
import type { Campaign, Platform } from "./types";
import { Modal, confirmDialog, fmtMoney, toast } from "@/components/pipeline/ui";

function HealthBadge({ id }: { id: string }) {
  const meta = HEALTH_BADGES[id];
  if (!meta) return null;
  const cls = meta.tone === "success" ? "badge-success" : meta.tone === "warning" ? "badge-warning" : meta.tone === "danger" ? "badge-danger" : "badge-neutral";
  return <span className={`badge ${cls}`} style={{ fontSize: "0.58rem" }}>{meta.label}</span>;
}

function StatusBadge({ status }: { status: Campaign["status"] }) {
  const cls = status === "active" ? "badge-success" : status === "paused" ? "badge-warning" : "badge-neutral";
  return <span className={`badge ${cls}`} style={{ fontSize: "0.62rem" }}>{status}</span>;
}

const th: React.CSSProperties = {
  textAlign: "left",
  padding: "0.55rem 0.65rem",
  fontSize: "0.64rem",
  fontWeight: 700,
  color: "var(--text-muted)",
  textTransform: "uppercase",
  letterSpacing: "0.06em",
  borderBottom: "1px solid var(--border)",
  whiteSpace: "nowrap",
};

const td: React.CSSProperties = {
  padding: "0.65rem 0.65rem",
  fontSize: "0.75rem",
  color: "var(--text-secondary)",
  borderBottom: "1px solid color-mix(in srgb, var(--white) 5%, transparent)",
  whiteSpace: "nowrap",
};

export function CampaignsView() {
  const state = useAdsState();
  const guard = orgGuardrail(state);
  const [range, setRange] = useState(30);
  const [platform, setPlatform] = useState<Platform | "all">("all");
  const [status, setStatus] = useState<Campaign["status"] | "all">("all");
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [budgetEdit, setBudgetEdit] = useState<Campaign | null>(null);
  const [budgetValue, setBudgetValue] = useState(0);
  /** Row action menu (Ad Manager's ⋮) — one open at a time. */
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  /** Edit modal (name / objective / budget). */
  const [editTarget, setEditTarget] = useState<Campaign | null>(null);
  const [editName, setEditName] = useState("");
  const [editObjective, setEditObjective] = useState<Campaign["objective"]>("leads");
  const [editBudget, setEditBudget] = useState(0);
  const [editError, setEditError] = useState<string | null>(null);

  // ── Meta → portal sync (Ads Manager is the source of truth) ─────────────────
  // Reconcile quietly on mount, then keep pulling Ads Manager-side changes (renames,
  // pause/resume, budget edits, deletes made in Facebook) while this tab is open: a 60s
  // poll plus a refresh whenever the tab regains focus. Never overwrites a row while
  // its edit modal is open. A manual "Sync" is always available in the filter bar.
  const [syncedAt, setSyncedAt] = useState<number | null>(null);
  const [syncing, setSyncing] = useState(false);
  const syncingRef = useRef(false);
  const syncedAtRef = useRef<number | null>(null);
  const editOpenRef = useRef(false);

  useEffect(() => {
    editOpenRef.current = editTarget != null;
  }, [editTarget]);

  const runSync = useCallback(async (opts: { manual?: boolean; minGapMs?: number } = {}) => {
    if (syncingRef.current) return;
    if (opts.minGapMs && syncedAtRef.current && Date.now() - syncedAtRef.current < opts.minGapMs) return;
    syncingRef.current = true;
    setSyncing(true);
    try {
      const r = await syncMetaCampaigns();
      if (r.ok) {
        syncedAtRef.current = r.at;
        setSyncedAt(r.at);
        if (opts.manual) {
          const n = r.added + r.updated + r.removed;
          toast(
            n ? `Synced from Facebook — ${r.added} added, ${r.updated} updated, ${r.removed} removed` : "Already in sync with Facebook",
            n ? "success" : "info",
          );
        }
      } else if (opts.manual) {
        toast("Could not sync with Facebook — showing the last known state", "error");
      }
    } finally {
      syncingRef.current = false;
      setSyncing(false);
    }
  }, []);

  useEffect(() => {
    void runSync();
    const onActive = () => {
      if (!document.hidden && !editOpenRef.current) void runSync({ minGapMs: 15_000 });
    };
    const onInterval = () => {
      if (!document.hidden && !editOpenRef.current) void runSync();
    };
    document.addEventListener("visibilitychange", onActive);
    window.addEventListener("focus", onActive);
    const t = window.setInterval(onInterval, 60_000);
    return () => {
      document.removeEventListener("visibilitychange", onActive);
      window.removeEventListener("focus", onActive);
      window.clearInterval(t);
    };
  }, [runSync]);

  // Close the row menu on outside click / Escape.
  useEffect(() => {
    if (!menuFor) return;
    const onDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuFor(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuFor(null);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [menuFor]);

  const totals = useMemo(() => byCampaign(rowsInRange(state, { days: range, accountId: state.selectedAccountId })), [state, range]);

  // Filter by the selected account only while it still exists — a stale selection
  // (e.g. pointing at a replaced connection's account) must never hide all campaigns.
  const selectedAccountValid = !!state.selectedAccountId && state.accounts.some((a) => a.id === state.selectedAccountId);

  const rows = state.campaigns.filter((c) => {
    if (selectedAccountValid && c.accountId !== state.selectedAccountId) return false;
    if (platform !== "all" && c.platform !== platform) return false;
    if (status !== "all" && c.status !== status) return false;
    if (query && !c.name.toLowerCase().includes(query.toLowerCase())) return false;
    return true;
  });

  const accountName = (id: string) => state.accounts.find((a) => a.id === id)?.name ?? "—";

  const applyBudget = () => {
    if (!budgetEdit) return;
    try {
      setCampaignBudget(budgetEdit.id, budgetValue);
      toast(`Budget updated to ${fmtMoney(budgetValue)}/day — logged with undo available`, "success");
      setBudgetEdit(null);
    } catch (e) {
      toast(e instanceof GuardrailError ? e.message : "Budget change failed", "error");
    }
  };

  // ── per-campaign row actions (Ad Manager ⋮ menu) ────────────────────────────
  // Every action runs on Meta FIRST (real Marketing API call); the local store is
  // updated only after Facebook accepts, so the portal never drifts from Ads Manager.
  const metaAccountIdOf = (c: Campaign): string =>
    state.accounts.find((a) => a.id === c.accountId)?.externalId ?? "";

  const openEdit = (c: Campaign) => {
    setMenuFor(null);
    setEditTarget(c);
    setEditName(c.name);
    setEditObjective(c.objective);
    setEditBudget(c.dailyBudget);
    setEditError(null);
  };

  const saveEdit = async () => {
    if (!editTarget) return;
    const name = editName.trim();
    if (!name) {
      setEditError("Campaign name cannot be empty.");
      return;
    }
    const budgetChanged = editBudget !== editTarget.dailyBudget;
    try {
      // Guardrails first — never send a change to Meta that we would refuse locally.
      if (budgetChanged) assertBudgetWithinGuardrails(editTarget.id, editBudget);

      if (isRealMetaCampaign(editTarget)) {
        const patch: { name?: string; dailyBudgetMinor?: number } = {};
        if (name !== editTarget.name) patch.name = name;
        if (budgetChanged) patch.dailyBudgetMinor = Math.round(editBudget * 100);
        if (Object.keys(patch).length) {
          const r = await runMetaCampaignAction({
            action: "update",
            campaignId: editTarget.externalId,
            accountId: metaAccountIdOf(editTarget),
            ...patch,
          });
          if (!r.ok) {
            setEditError(`Facebook rejected the change: ${r.reason}`);
            return;
          }
        }
      }

      if (budgetChanged) setCampaignBudget(editTarget.id, editBudget);
      updateCampaign(editTarget.id, { name, objective: editObjective });
      toast(`“${name}” updated${isRealMetaCampaign(editTarget) ? " on Facebook" : ""} — logged with undo available`, "success");
      setEditTarget(null);
    } catch (e) {
      setEditError(e instanceof GuardrailError ? e.message : "Save failed");
    }
  };

  const toggleStatus = async (c: Campaign) => {
    setMenuFor(null);
    const resume = c.status !== "active";
    const ok = await confirmDialog(
      resume ? `Resume “${c.name}”? Spending starts immediately.` : `Pause “${c.name}”? Spending stops immediately. Logged and reversible.`,
      { confirmLabel: resume ? "Resume" : "Pause" },
    );
    if (!ok) return;
    if (isRealMetaCampaign(c)) {
      const r = await runMetaCampaignAction({
        action: "status",
        campaignId: c.externalId,
        accountId: metaAccountIdOf(c),
        status: resume ? "ACTIVE" : "PAUSED",
      });
      if (!r.ok) {
        toast(`Facebook rejected the change: ${r.reason}`, "error");
        return;
      }
    }
    setCampaignStatus([c.id], resume ? "active" : "paused");
    toast(`“${c.name}” ${resume ? "resumed" : "paused"}${isRealMetaCampaign(c) ? " on Facebook" : ""} — logged`, resume ? "success" : "info");
  };

  const cloneIt = async (c: Campaign) => {
    setMenuFor(null);
    let realExternalId: string | undefined;
    if (isRealMetaCampaign(c)) {
      const r = await runMetaCampaignAction({
        action: "clone",
        campaignId: c.externalId,
        accountId: metaAccountIdOf(c),
      });
      if (!r.ok) {
        toast(`Facebook rejected the clone: ${r.reason}`, "error");
        return;
      }
      realExternalId = r.campaignId;
    }
    const r = cloneCampaign(c.id, realExternalId);
    toast(
      r.ok
        ? `“${c.name}” cloned${realExternalId ? " on Facebook" : ""} as a paused copy — edit and launch when ready`
        : (r.error ?? "Clone failed"),
      r.ok ? "success" : "error",
    );
  };

  const toTemplateLibrary = (c: Campaign) => {
    setMenuFor(null);
    const r = uploadCampaignTemplate(c.id);
    toast(r.ok ? `“${c.name}” uploaded to the template library` : (r.error ?? "Upload failed"), r.ok ? "success" : "error");
  };

  const removeIt = async (c: Campaign) => {
    setMenuFor(null);
    const ok = await confirmDialog(
      `Delete “${c.name}”? The campaign and its ad sets / ads are removed from the portal${isRealMetaCampaign(c) ? " AND from Facebook" : ""}. This cannot be undone.`,
      { confirmLabel: "Delete", danger: true },
    );
    if (!ok) return;
    if (isRealMetaCampaign(c)) {
      const r = await runMetaCampaignAction({
        action: "delete",
        campaignId: c.externalId,
        accountId: metaAccountIdOf(c),
      });
      if (!r.ok) {
        toast(`Facebook rejected the delete: ${r.reason}`, "error");
        return;
      }
    }
    const r = deleteCampaign(c.id);
    if (r.ok) toast(`“${c.name}” deleted${isRealMetaCampaign(c) ? " on Facebook" : ""}`, "info");
    else toast(r.error ?? "Delete failed", "error");
  };

  const fmtDate = (ms?: number) =>
    ms ? new Date(ms).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }) : "—";
  const fmtTime = (ms?: number) =>
    ms ? new Date(ms).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" }) : "";

  /** Pause/resume — Meta-first for real campaigns, then mirror locally. */
  const applyStatus = async (ids: string[], status: "active" | "paused") => {
    const targets = state.campaigns.filter((c) => ids.includes(c.id));
    const done: string[] = [];
    let failed = 0;
    for (const c of targets) {
      if (isRealMetaCampaign(c)) {
        const r = await runMetaCampaignAction({
          action: "status",
          campaignId: c.externalId,
          accountId: metaAccountIdOf(c),
          status: status === "active" ? "ACTIVE" : "PAUSED",
        });
        if (!r.ok) {
          failed++;
          continue;
        }
      }
      done.push(c.id);
    }
    if (done.length) setCampaignStatus(done, status);
    return { done: done.length, failed };
  };

  return (
    <div>
      {/* filter bar (plan §14 sticky filter bar) */}
      <div className="card" style={{ padding: "0.85rem 1.15rem", display: "flex", gap: "0.65rem", alignItems: "center", flexWrap: "wrap" }}>
        <select className="input" style={{ width: 130, fontSize: "0.74rem", padding: "0.35rem 0.55rem" }} value={platform} onChange={(e) => setPlatform(e.target.value as Platform | "all")}>
          <option value="all">All platforms</option>
          <option value="meta">Facebook / Instagram</option>
          <option value="google">Google</option>
        </select>
        <select className="input" style={{ width: 120, fontSize: "0.74rem", padding: "0.35rem 0.55rem" }} value={status} onChange={(e) => setStatus(e.target.value as Campaign["status"] | "all")}>
          <option value="all">All statuses</option>
          <option value="active">Active</option>
          <option value="paused">Paused</option>
          <option value="archived">Archived</option>
        </select>
        <select className="input" style={{ width: 110, fontSize: "0.74rem", padding: "0.35rem 0.55rem" }} value={range} onChange={(e) => setRange(Number(e.target.value))}>
          <option value={7}>7 days</option>
          <option value={30}>30 days</option>
          <option value={90}>90 days</option>
        </select>
        <input className="input" style={{ width: 190, fontSize: "0.74rem", padding: "0.35rem 0.55rem" }} placeholder="Search campaigns…" value={query} onChange={(e) => setQuery(e.target.value)} />
        <div style={{ flex: 1 }} />
        <button
          className="btn-secondary"
          style={{ fontSize: "0.72rem", padding: "0.35rem 0.85rem", whiteSpace: "nowrap" }}
          id="ads-sync"
          disabled={syncing}
          onClick={() => void runSync({ manual: true })}
          title="Pull the latest campaigns from Facebook Ads Manager (renames, pause/resume, budget edits, deletes)"
        >
          {syncing ? "⟳ Syncing…" : "⟳ Sync"}
        </button>
        {syncedAt != null && (
          <span
            style={{ fontSize: "0.66rem", color: "var(--text-muted)", whiteSpace: "nowrap" }}
            title={new Date(syncedAt).toLocaleString()}
          >
            Synced {fmtTime(syncedAt)}
          </span>
        )}
        {selected.length ? (
          <div style={{ display: "flex", gap: "0.5rem", alignItems: "center" }}>
            <span style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>{selected.length} selected</span>
            <button
              className="btn-secondary"
              style={{ fontSize: "0.72rem", padding: "0.35rem 0.85rem" }}
              id="ads-bulk-pause"
              onClick={async () => {
                const ok = await confirmDialog(`Pause ${selected.length} campaign(s)? Spending stops immediately on Facebook and in the portal.`, { confirmLabel: "Pause" });
                if (ok) {
                  const r = await applyStatus(selected, "paused");
                  toast(
                    r.failed ? `Paused ${r.done} — Facebook rejected ${r.failed} campaign(s)` : `Paused ${r.done} campaign(s)`,
                    r.failed ? "error" : "info",
                  );
                  setSelected([]);
                }
              }}
            >
              ⏸ Pause
            </button>
            <button
              className="btn-secondary"
              style={{ fontSize: "0.72rem", padding: "0.35rem 0.85rem" }}
              id="ads-bulk-resume"
              onClick={async () => {
                const r = await applyStatus(selected, "active");
                toast(
                  r.failed ? `Resumed ${r.done} — Facebook rejected ${r.failed} campaign(s)` : `Resumed ${r.done} campaign(s)`,
                  r.failed ? "error" : "success",
                );
                setSelected([]);
              }}
            >
              ▶ Resume
            </button>
          </div>
        ) : null}
      </div>

      {/* table */}
      <div className="card" style={{ padding: "0.55rem 0.75rem", marginTop: "1rem", overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse" }}>
          <thead>
            <tr>
              <th style={th}>
                <input
                  type="checkbox"
                  checked={rows.length > 0 && selected.length === rows.length}
                  onChange={(e) => setSelected(e.target.checked ? rows.map((r) => r.id) : [])}
                />
              </th>
              <th style={th}>Platform</th>
              <th style={th}>Campaign name</th>
              <th style={th}>Objective</th>
              <th style={th}>Post</th>
              <th style={th}>Budget</th>
              <th style={th}>Created on</th>
              <th style={th}>Updated on</th>
              <th style={th}>Spend</th>
              <th style={th}>Clicks</th>
              <th style={th}>CTR</th>
              <th style={th}>Leads</th>
              <th style={th}>CPL</th>
              <th style={th}>Qualified</th>
              <th style={th}>Won rev.</th>
              <th style={th}>ROAS</th>
              <th style={th}>Health</th>
              <th style={th} aria-label="Actions"></th>
            </tr>
          </thead>
          <tbody>
            {rows.map((c) => {
              const t: Totals = totals.get(c.id) ?? { impressions: 0, clicks: 0, spend: 0, leads: 0, qualified: 0, won: 0, revenue: 0 };
              const m = crmMetrics(t);
              return (
                <Fragment key={c.id}>
                  <tr
                    style={{ cursor: "pointer" }}
                    onClick={() => setExpanded(expanded === c.id ? null : c.id)}
                  >
                    <td style={td} onClick={(e) => e.stopPropagation()}>
                      <input
                        type="checkbox"
                        checked={selected.includes(c.id)}
                        onChange={(e) => setSelected((prev) => (e.target.checked ? [...prev, c.id] : prev.filter((x) => x !== c.id)))}
                      />
                    </td>
                    <td style={td}>
                      <span style={{ color: PLATFORM_META[c.platform].color, fontWeight: 800 }}>{PLATFORM_META[c.platform].glyph}</span>
                    </td>
                    <td style={{ ...td, maxWidth: 260, overflow: "hidden", textOverflow: "ellipsis" }}>
                      <div style={{ color: "var(--text-primary)", fontWeight: 700 }}>{c.name}</div>
                      <div style={{ fontSize: "0.64rem", color: "var(--text-muted)", display: "flex", gap: "0.35rem", marginTop: "0.15rem" }}>
                        {accountName(c.accountId)}
                        {c.labels.map((l) => (
                          <span key={l} className="badge badge-neutral" style={{ fontSize: "0.55rem" }}>{l}</span>
                        ))}
                        {c.managedByAi ? <span className="badge badge-accent" style={{ fontSize: "0.55rem" }}>AI</span> : null}
                      </div>
                    </td>
                    <td style={td}>{GOAL_META[c.objective]?.label ?? c.objective}</td>
                    <td style={td} onClick={(e) => e.stopPropagation()}>
                      <div style={{ display: "flex", gap: "0.35rem", alignItems: "center" }}>
                        <StatusBadge status={c.status} />
                        <button
                          className="btn-ghost"
                          style={{ fontSize: "0.62rem", padding: "0.15rem 0.45rem" }}
                          onClick={async () => {
                            const next = c.status === "active" ? "paused" : "active";
                            const r = await applyStatus([c.id], next);
                            if (r.failed) toast(`Facebook rejected the change for “${c.name}”`, "error");
                            else toast(`${c.name} ${next === "paused" ? "paused" : "resumed"} on Facebook — logged`, "info");
                          }}
                        >
                          {c.status === "active" ? "Pause" : "Resume"}
                        </button>
                      </div>
                    </td>
                    <td style={td} onClick={(e) => e.stopPropagation()}>
                      <button
                        className="btn-ghost"
                        style={{ fontSize: "0.72rem", padding: "0.15rem 0.45rem" }}
                        id={`ads-budget-edit-${c.id}`}
                        onClick={() => {
                          setBudgetEdit(c);
                          setBudgetValue(c.dailyBudget);
                        }}
                      >
                        {fmtMoney(c.dailyBudget)} ✎
                      </button>
                    </td>
                    <td style={td}>
                      <div>{fmtDate(c.createdAt ?? c.startAt)}</div>
                      <div style={{ fontSize: "0.64rem", color: "var(--text-muted)" }}>{fmtTime(c.createdAt ?? c.startAt)}</div>
                    </td>
                    <td style={td}>
                      <div>{fmtDate(c.updatedAt)}</div>
                      <div style={{ fontSize: "0.64rem", color: "var(--text-muted)" }}>{fmtTime(c.updatedAt)}</div>
                    </td>
                    <td style={td}>{fmtMoney(t.spend)}</td>
                    <td style={td}>{t.clicks.toLocaleString("en-IN")}</td>
                    <td style={td}>{(m.ctr * 100).toFixed(2)}%</td>
                    <td style={td}>{t.leads}</td>
                    <td style={td}>{t.leads ? fmtMoney(m.cpl) : "—"}</td>
                    <td style={td}>{t.qualified}</td>
                    <td style={td}>{fmtMoney(t.revenue)}</td>
                    <td style={td}>{t.spend ? `${m.roas.toFixed(1)}x` : "—"}</td>
                    <td style={{ ...td, display: "flex", gap: "0.25rem", flexWrap: "wrap" }}>
                      {c.healthIssues.length ? c.healthIssues.map((h) => <HealthBadge key={h} id={h} />) : <HealthBadge id="ok" />}
                    </td>
                    <td style={{ ...td, position: "relative", textAlign: "right" }} onClick={(e) => e.stopPropagation()}>
                      <button
                        className="btn-ghost"
                        aria-label={`Actions for ${c.name}`}
                        aria-haspopup="menu"
                        aria-expanded={menuFor === c.id}
                        id={`ads-row-menu-${c.id}`}
                        style={{ fontSize: "0.9rem", padding: "0.15rem 0.55rem", lineHeight: 1 }}
                        onClick={() => setMenuFor(menuFor === c.id ? null : c.id)}
                      >
                        ⋮
                      </button>
                      {menuFor === c.id ? (
                        <div
                          ref={menuRef}
                          role="menu"
                          aria-label={`Actions for ${c.name}`}
                          style={{
                            position: "absolute", right: 8, top: "calc(100% - 4px)", zIndex: 30, minWidth: 190,
                            background: "var(--bg-panel)", border: "1px solid var(--border)", borderRadius: 10,
                            boxShadow: "0 12px 32px color-mix(in srgb, var(--black) 35%, transparent)", padding: "0.3rem", textAlign: "left",
                          }}
                        >
                          {[
                            { label: "Edit", glyph: "✎", run: () => openEdit(c) },
                            { label: c.status === "active" ? "Pause" : "Resume", glyph: c.status === "active" ? "⏸" : "▶", run: () => void toggleStatus(c) },
                            { label: "Clone", glyph: "⧉", run: () => cloneIt(c) },
                            { label: "Upload to template library", glyph: "⬆", run: () => toTemplateLibrary(c) },
                            { label: "Delete", glyph: "🗑", danger: true, run: () => void removeIt(c) },
                          ].map((item) => (
                            <button
                              key={item.label}
                              role="menuitem"
                              className="btn-ghost"
                              style={{
                                display: "flex", width: "100%", gap: "0.55rem", alignItems: "center",
                                fontSize: "0.76rem", padding: "0.45rem 0.65rem", borderRadius: 7,
                                color: item.danger ? "var(--red-400)" : "var(--text-primary)", justifyContent: "flex-start",
                              }}
                              onClick={item.run}
                            >
                              <span aria-hidden="true">{item.glyph}</span>
                              {item.label}
                            </button>
                          ))}
                        </div>
                      ) : null}
                    </td>
                  </tr>
                  {expanded === c.id ? (
                    <tr key={`${c.id}-detail`}>
                      <td colSpan={18} style={{ ...td, background: "var(--bg-elevated)", whiteSpace: "normal" }}>
                        <div style={{ display: "flex", gap: "1.5rem", flexWrap: "wrap", padding: "0.45rem 0" }}>
                          <div style={{ flex: "1 1 280px" }}>
                            <div style={{ fontSize: "0.68rem", fontWeight: 700, color: "var(--text-label)", marginBottom: "0.4rem" }}>
                              {c.platform === "meta" ? "AD SETS" : "AD GROUPS"}
                            </div>
                            {state.adGroups.filter((g) => g.campaignId === c.id).map((g) => (
                              <div key={g.id} style={{ marginBottom: "0.55rem" }}>
                                <div style={{ color: "var(--text-primary)", fontWeight: 600, fontSize: "0.75rem" }}>{g.name}</div>
                                <div style={{ fontSize: "0.66rem", color: "var(--text-muted)" }}>
                                  {g.optimization} · {fmtMoney(g.dailyBudget)}/day · {g.targetingSummary}
                                </div>
                                <div style={{ marginTop: "0.25rem" }}>
                                  {state.ads.filter((a) => a.adGroupId === g.id).map((a) => (
                                    <div key={a.id} style={{ fontSize: "0.68rem", color: "var(--text-secondary)" }}>
                                      ▸ {a.name}
                                      <span className={`badge ${a.reviewStatus === "approved" ? "badge-success" : a.reviewStatus === "disapproved" ? "badge-danger" : "badge-warning"}`} style={{ fontSize: "0.53rem", marginLeft: "0.4rem" }}>
                                        {a.reviewStatus}
                                      </span>
                                    </div>
                                  ))}
                                  {state.keywords.filter((k) => k.adGroupId === g.id).map((k) => (
                                    <div key={k.id} style={{ fontSize: "0.68rem", color: "var(--text-muted)" }}>
                                      🔍 {k.text} · {k.matchType}
                                    </div>
                                  ))}
                                </div>
                              </div>
                            ))}
                          </div>
                          <div style={{ flex: "0 1 240px" }}>
                            <div style={{ fontSize: "0.68rem", fontWeight: 700, color: "var(--text-label)", marginBottom: "0.4rem" }}>ACTIONS</div>
                            <div style={{ display: "flex", gap: "0.45rem", flexWrap: "wrap" }}>
                              {c.imported ? (
                                <button
                                  className="btn-primary"
                                  style={{ fontSize: "0.7rem", padding: "0.35rem 0.8rem" }}
                                  id={`ads-adopt-${c.id}`}
                                  onClick={() => {
                                    adoptCampaign(c.id);
                                    toast(`“${c.name}” adopted for AI management`, "success");
                                  }}
                                >
                                  Adopt for AI management
                                </button>
                              ) : null}
                              <button
                                className="btn-secondary"
                                style={{ fontSize: "0.7rem", padding: "0.35rem 0.8rem" }}
                                id={`ads-edit-${c.id}`}
                                onClick={() => openEdit(c)}
                              >
                                ✎ Edit
                              </button>
                              <button
                                className="btn-secondary"
                                style={{ fontSize: "0.7rem", padding: "0.35rem 0.8rem" }}
                                id={`ads-toggle-${c.id}`}
                                onClick={() => void toggleStatus(c)}
                              >
                                {c.status === "active" ? "⏸ Pause" : "▶ Resume"}
                              </button>
                              <button
                                className="btn-secondary"
                                style={{ fontSize: "0.7rem", padding: "0.35rem 0.8rem" }}
                                id={`ads-clone-${c.id}`}
                                onClick={() => cloneIt(c)}
                              >
                                ⧉ Clone
                              </button>
                              <button
                                className="btn-secondary"
                                style={{ fontSize: "0.7rem", padding: "0.35rem 0.8rem" }}
                                id={`ads-template-${c.id}`}
                                onClick={() => toTemplateLibrary(c)}
                              >
                                ⬆ Upload to template library
                              </button>
                              <button
                                className="btn-secondary"
                                style={{ fontSize: "0.7rem", padding: "0.35rem 0.8rem", color: "var(--red-400)", border: "1px solid color-mix(in srgb, var(--red-400) 35%, transparent)" }}
                                id={`ads-delete-${c.id}`}
                                onClick={() => void removeIt(c)}
                              >
                                🗑 Delete
                              </button>
                            </div>
                            <div style={{ fontSize: "0.66rem", color: "var(--text-muted)", marginTop: "0.65rem", lineHeight: 1.6 }}>
                              External ID {c.externalId}<br />
                              Objective: {GOAL_META[c.objective]?.label ?? c.objective}<br />
                              Delivery: {c.deliveryStatus}<br />
                              Created {new Date(c.createdAt ?? c.startAt).toLocaleString()}<br />
                              Updated {new Date(c.updatedAt).toLocaleString()}
                            </div>
                          </div>
                        </div>
                      </td>
                    </tr>
                  ) : null}
                </Fragment>
              );
            })}
            {!rows.length ? (
              <tr>
                <td colSpan={18} style={{ ...td, textAlign: "center", padding: "2.5rem 1rem", color: "var(--text-muted)" }}>
                  No campaigns match the current filters. Launch one from the wizard or adjust the filters.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>

      <div style={{ fontSize: "0.7rem", color: "var(--text-muted)", marginTop: "0.65rem" }}>
        Budget changes are limited to ±{guard.maxBudgetChangePct}% per change and capped at {fmtMoney(guard.dailyCap)}/day by guardrails. Every change is logged with before/after and can be undone in Guardrails → Action log.
      </div>

      {budgetEdit ? (
        <Modal
          id="ads-budget-modal"
          title="Edit daily budget"
          subtitle={budgetEdit.name}
          onClose={() => setBudgetEdit(null)}
          width={430}
          footer={
            <>
              <button className="btn-ghost" onClick={() => setBudgetEdit(null)}>Cancel</button>
              <button className="btn-primary" id="ads-budget-save" onClick={applyBudget}>Save change</button>
            </>
          }
        >
          <label style={{ fontSize: "0.74rem", color: "var(--text-secondary)" }}>Daily budget (₹)</label>
          <input className="input" type="number" value={budgetValue} onChange={(e) => setBudgetValue(Number(e.target.value))} style={{ marginTop: "0.4rem" }} />
          <div style={{ fontSize: "0.7rem", color: "var(--text-muted)", marginTop: "0.65rem", lineHeight: 1.6 }}>
            Current: {fmtMoney(budgetEdit.dailyBudget)}/day · change {budgetEdit.dailyBudget ? (((budgetValue - budgetEdit.dailyBudget) / budgetEdit.dailyBudget) * 100).toFixed(0) : 0}%
            <br />
            Guardrails: max ±{guard.maxBudgetChangePct}% per change, hard cap {fmtMoney(guard.dailyCap)}/day. Larger changes are blocked everywhere — UI, rules and AI.
          </div>
        </Modal>
      ) : null}

      {editTarget ? (
        <Modal
          id="ads-edit-modal"
          title="Edit campaign"
          subtitle={editTarget.name}
          onClose={() => setEditTarget(null)}
          width={470}
          footer={
            <>
              <button className="btn-ghost" onClick={() => setEditTarget(null)}>Cancel</button>
              <button className="btn-primary" id="ads-edit-save" onClick={saveEdit}>Save changes</button>
            </>
          }
        >
          <label style={{ fontSize: "0.74rem", color: "var(--text-secondary)" }}>Campaign name</label>
          <input
            className="input"
            value={editName}
            onChange={(e) => setEditName(e.target.value)}
            style={{ marginTop: "0.4rem" }}
            id="ads-edit-name"
          />
          <label style={{ fontSize: "0.74rem", color: "var(--text-secondary)", marginTop: "0.9rem", display: "block" }}>Objective</label>
          <select
            className="input"
            value={editObjective}
            onChange={(e) => setEditObjective(e.target.value as Campaign["objective"])}
            style={{ marginTop: "0.4rem" }}
            id="ads-edit-objective"
          >
            {(Object.keys(GOAL_META) as Campaign["objective"][]).map((g) => (
              <option key={g} value={g}>{GOAL_META[g].label}</option>
            ))}
          </select>
          <label style={{ fontSize: "0.74rem", color: "var(--text-secondary)", marginTop: "0.9rem", display: "block" }}>Daily budget (₹)</label>
          <input
            className="input"
            type="number"
            value={editBudget}
            onChange={(e) => setEditBudget(Number(e.target.value))}
            style={{ marginTop: "0.4rem" }}
            id="ads-edit-budget"
          />
          {editError ? (
            <div style={{ fontSize: "0.72rem", color: "var(--red-400)", marginTop: "0.75rem", lineHeight: 1.6 }}>{editError}</div>
          ) : (
            <div style={{ fontSize: "0.7rem", color: "var(--text-muted)", marginTop: "0.75rem", lineHeight: 1.6 }}>
              Every change is logged with before/after and can be undone in Guardrails → Action log.
              Budget changes respect the ±{guard.maxBudgetChangePct}% guardrail and the {fmtMoney(guard.dailyCap)}/day cap.
            </div>
          )}
        </Modal>
      ) : null}
    </div>
  );
}
