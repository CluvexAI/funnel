// AI Ads Portal — Datasets & Pixel: a dedicated section for Meta Datasets (Pixels).
// The real Events Manager list (dataset name · dataset id · pixel code) from the
// Marketing API — business portfolios + connected ad accounts — with create and
// copy-code actions. No mocks: every row and every action is live Facebook data.

"use client";

import { useEffect, useState } from "react";
import { Modal, toast } from "@/components/pipeline/ui";
import { setDatasetGoal, useAdsState } from "./store";
import type { DatasetGoal } from "./types";

/** Goal type choices for a new dataset (shown as the "Goal type" badge column). */
const GOAL_OPTIONS: { value: DatasetGoal; label: string }[] = [
  { value: "lead", label: "Lead event" },
  { value: "funnel", label: "Funnel event" },
  { value: "instagram_dm", label: "Instagram DM" },
];

const goalLabel = (goal?: DatasetGoal) => GOAL_OPTIONS.find((o) => o.value === goal)?.label;

interface DatasetSource {
  kind: "account" | "business";
  externalId: string;
  label: string;
}

interface DatasetRow {
  id: string;
  name: string;
  code: string | null;
  createdAt: number | null;
  lastFiredAt: number | null;
  sources: DatasetSource[];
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

const fmtStamp = (ms: number | null) =>
  ms
    ? new Date(ms).toLocaleString(undefined, { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" })
    : "—";

/** Clipboard with a fallback for non-secure contexts. */
async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const ta = document.createElement("textarea");
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand("copy");
      ta.remove();
      return ok;
    } catch {
      return false;
    }
  }
}

export function DatasetsView() {
  const state = useAdsState();
  const [rows, setRows] = useState<DatasetRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [showCreate, setShowCreate] = useState(false);
  const [newName, setNewName] = useState("");
  const [newGoal, setNewGoal] = useState<DatasetGoal>("funnel");
  const [newAccount, setNewAccount] = useState("");
  const [creating, setCreating] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const metaAccounts = state.accounts.filter((a) => a.platform === "meta");

  const load = async () => {
    try {
      const res = await fetch("/api/facebook/datasets", { cache: "no-store" });
      const json = (await res.json().catch(() => ({}))) as { datasets?: DatasetRow[]; error?: string };
      if (!res.ok) {
        setError(json.error ?? `Could not load datasets (status ${res.status}).`);
        setRows((r) => r ?? []);
        return;
      }
      setRows(json.datasets ?? []);
      setError(null);
    } catch {
      setError("Could not reach the Facebook datasets endpoint.");
      setRows((r) => r ?? []);
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const copyCode = async (d: DatasetRow) => {
    setBusyId(d.id);
    try {
      let code = d.code;
      if (!code) {
        const res = await fetch(`/api/facebook/datasets?datasetId=${encodeURIComponent(d.id)}`, { cache: "no-store" });
        const json = (await res.json().catch(() => ({}))) as { dataset?: DatasetRow; error?: string };
        if (!res.ok) {
          toast(`Could not load the pixel code: ${json.error ?? res.status}`, "error");
          return;
        }
        code = json.dataset?.code ?? null;
      }
      if (!code) {
        toast("No pixel code available for this dataset yet.", "info");
        return;
      }
      const ok = await copyText(code);
      toast(ok ? `Pixel code for “${d.name}” copied — paste it in your site's <head>` : "Could not copy — select the code manually", ok ? "success" : "error");
    } finally {
      setBusyId(null);
    }
  };

  const create = async () => {
    const name = newName.trim();
    if (!name) {
      toast("Dataset name is required.", "error");
      return;
    }
    const account = newAccount || metaAccounts[0]?.externalId || "";
    if (!account) {
      toast("Connect a Facebook ad account first.", "error");
      return;
    }
    setCreating(true);
    try {
      // Meta first — the list refreshes only after Facebook returns the new id.
      const res = await fetch("/api/facebook/datasets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ accountId: account, name }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string; id?: string; name?: string };
      if (!res.ok) {
        toast(`Facebook rejected the create: ${json.error ?? `status ${res.status}`}`, "error");
        return;
      }
      if (json.id) setDatasetGoal(json.id, newGoal);
      toast(`Dataset “${json.name}” created — ID ${json.id}`, "success");
      setShowCreate(false);
      setNewName("");
      await load();
    } finally {
      setCreating(false);
    }
  };

  const filtered = (rows ?? []).filter((d) => {
    const q = query.trim().toLowerCase();
    return !q || d.name.toLowerCase().includes(q) || d.id.includes(q);
  });

  const sourceLabel = (s: DatasetSource) =>
    s.kind === "business"
      ? `Business: ${s.label}`
      : `Ad account: ${state.accounts.find((a) => a.externalId === s.externalId)?.name ?? s.externalId}`;

  return (
    <div>
      {/* header */}
      <div className="card" style={{ padding: "1.15rem 1.25rem", display: "flex", alignItems: "flex-start", gap: "1rem", flexWrap: "wrap" }}>
        <div style={{ flex: 1, minWidth: 260 }}>
          <div style={{ display: "flex", alignItems: "center", gap: "0.55rem" }}>
            <span style={{ fontSize: "1.15rem" }}>📊</span>
            <h2 style={{ fontSize: "1.02rem", fontWeight: 800, color: "var(--text-primary)" }}>Datasets & Pixel</h2>
          </div>
          <div style={{ fontSize: "0.76rem", color: "var(--text-muted)", marginTop: "0.35rem" }}>
            Add and manage the datasets that track your ad campaigns — copy the pixel code, or create a new dataset for conversion tracking.
          </div>
        </div>
        <button
          className="btn-primary"
          id="ads-dataset-create"
          style={{ whiteSpace: "nowrap" }}
          onClick={() => {
            setNewAccount(metaAccounts[0]?.externalId ?? "");
            setShowCreate(true);
          }}
        >
          + Create new dataset
        </button>
      </div>

      {/* list */}
      <div className="card" style={{ padding: "1.05rem 1.25rem", marginTop: "1rem" }}>
        <div style={{ display: "flex", gap: "0.65rem", alignItems: "center", flexWrap: "wrap", marginBottom: "0.8rem" }}>
          <input
            className="input"
            style={{ width: 240, fontSize: "0.74rem", padding: "0.35rem 0.55rem" }}
            placeholder="Search for a dataset…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <div style={{ flex: 1 }} />
          <button className="btn-secondary" style={{ fontSize: "0.72rem", padding: "0.35rem 0.85rem" }} onClick={() => void load()}>
            ⟳ Refresh
          </button>
        </div>

        {error ? (
          <div style={{ fontSize: "0.76rem", color: "var(--red-400)", padding: "0.75rem 0" }}>{error}</div>
        ) : rows == null ? (
          <div style={{ fontSize: "0.76rem", color: "var(--text-muted)", padding: "0.75rem 0" }}>Loading datasets from Facebook…</div>
        ) : !filtered.length ? (
          <div style={{ fontSize: "0.78rem", color: "var(--text-muted)", padding: "0.9rem 0" }}>
            No datasets yet. Create one to track conversions and optimize ad delivery.
          </div>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse" }}>
              <thead>
                <tr>
                  <th style={th}>Goal type</th>
                  <th style={th}>Dataset name</th>
                  <th style={th}>Dataset ID</th>
                  <th style={th}>Pixel code</th>
                  <th style={th}>Created</th>
                  <th style={th}>Last event fired</th>
                  <th style={th}>Where</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((d) => (
                  <tr key={d.id}>
                    <td style={td}>
                      {goalLabel(state.datasetGoals?.[d.id]) ? (
                        <span className="badge badge-neutral" style={{ fontSize: "0.58rem" }}>
                          {goalLabel(state.datasetGoals?.[d.id])}
                        </span>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td style={{ ...td, color: "var(--text-primary)", fontWeight: 700 }}>{d.name}</td>
                    <td style={td}>{d.id}</td>
                    <td style={td}>
                      <button
                        className="btn-secondary"
                        style={{ fontSize: "0.68rem", padding: "0.25rem 0.65rem" }}
                        disabled={busyId === d.id}
                        onClick={() => void copyCode(d)}
                        title="Copy the Meta pixel snippet"
                      >
                        {busyId === d.id ? "Loading…" : "⧉ Copy code"}
                      </button>
                    </td>
                    <td style={td}>{fmtStamp(d.createdAt)}</td>
                    <td style={td}>{fmtStamp(d.lastFiredAt)}</td>
                    <td style={{ ...td, fontSize: "0.68rem", color: "var(--text-muted)" }}>
                      {d.sources.map((s) => sourceLabel(s)).join(" · ")}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div style={{ fontSize: "0.68rem", color: "var(--text-muted)", marginTop: "0.6rem" }}>
              Showing {filtered.length} of {rows.length} dataset(s)
            </div>
          </div>
        )}
      </div>

      {/* create dialog */}
      {showCreate ? (
        <Modal
          id="ads-dataset-modal"
          title="Create new dataset"
          subtitle="A dataset (Meta Pixel) collects the events your campaigns optimize for. Meta allows one dataset per ad account — if the account already has one, reuse it from the list instead."
          onClose={() => setShowCreate(false)}
          width={480}
          footer={
            <>
              <button className="btn-ghost" onClick={() => setShowCreate(false)}>
                Cancel
              </button>
              <button className="btn-primary" id="ads-dataset-create-submit" disabled={creating || !newName.trim()} onClick={() => void create()}>
                {creating ? "Creating…" : "Create dataset"}
              </button>
            </>
          }
        >
          <label style={{ fontSize: "0.74rem", color: "var(--text-secondary)" }}>Goal type</label>
          <select
            className="input"
            id="ads-dataset-goal"
            style={{ marginTop: "0.4rem" }}
            value={newGoal}
            onChange={(e) => setNewGoal(e.target.value as DatasetGoal)}
          >
            {GOAL_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
          <label style={{ fontSize: "0.74rem", color: "var(--text-secondary)", display: "block", marginTop: "0.85rem" }}>Dataset name</label>
          <input
            className="input"
            id="ads-dataset-name"
            style={{ marginTop: "0.4rem" }}
            placeholder="e.g. Sales Campaign 27-10-26"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") void create();
            }}
          />
          <label style={{ fontSize: "0.74rem", color: "var(--text-secondary)", display: "block", marginTop: "0.85rem" }}>Ad account</label>
          <select
            className="input"
            id="ads-dataset-account"
            style={{ marginTop: "0.4rem" }}
            value={newAccount}
            onChange={(e) => setNewAccount(e.target.value)}
          >
            {metaAccounts.map((a) => (
              <option key={a.id} value={a.externalId}>
                {a.name} ({a.externalId})
              </option>
            ))}
          </select>
        </Modal>
      ) : null}
    </div>
  );
}
