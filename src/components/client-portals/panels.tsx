"use client";

// Client Portals — console panels: Snapshots (import/export), Billing & Credits
// (ledger, top-up, jobs) and the shared logs table (notifications, audit).

import { useEffect, useRef, useState } from "react";
import { toast } from "@/components/pipeline/ui";
import {
  exportSnapshotUrl,
  fetchOverview,
  importSnapshot,
  listSnapshots,
  runBillingJobs,
  type OverviewResponse,
  type SnapshotPublic,
} from "./api";
import { fmtCredits, fmtDateTime, statusColor } from "./helpers";
import type { CreditLedgerEntry, NotificationLogEntry, PortalAuditEntry, PortalPricing } from "@/lib/client-portals/types";

const th: React.CSSProperties = {
  textAlign: "left",
  fontSize: "0.62rem",
  fontWeight: 800,
  color: "var(--text-label)",
  letterSpacing: "0.07em",
  padding: "0.45rem 0.6rem",
  borderBottom: "1px solid var(--border)",
  textTransform: "uppercase",
};
const td: React.CSSProperties = {
  fontSize: "0.72rem",
  color: "var(--text-secondary)",
  padding: "0.5rem 0.6rem",
  borderBottom: "1px solid var(--border)",
  verticalAlign: "top",
};

// ─── Snapshots ──────────────────────────────────────────────────────────────

export function SnapshotsPanel() {
  const [tab, setTab] = useState<"system" | "mine" | "imported">("system");
  const [query, setQuery] = useState("");
  const [snapshots, setSnapshots] = useState<SnapshotPublic[] | null>(null);
  const [importing, setImporting] = useState(false);
  const [warnings, setWarnings] = useState<string[]>([]);
  const fileRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    let cancelled = false;
    listSnapshots(tab, query)
      .then((res) => {
        if (!cancelled) setSnapshots(res.snapshots);
      })
      .catch(() => {
        if (!cancelled) setSnapshots([]);
      });
    return () => {
      cancelled = true;
    };
  }, [tab, query]);

  async function onImportFile(file: File) {
    setImporting(true);
    setWarnings([]);
    try {
      const text = await file.text();
      const res = await importSnapshot(text, file.name);
      toast(`Imported "${res.snapshot.name}".`, "success");
      setWarnings(res.warnings ?? []);
      setTab("imported");
      const fresh = await listSnapshots("imported", "");
      setSnapshots(fresh.snapshots);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Import failed.", "error");
    } finally {
      setImporting(false);
    }
  }

  return (
    <div className="card" style={{ padding: "1.1rem" }}>
      <div style={{ display: "flex", alignItems: "center", gap: "0.6rem", flexWrap: "wrap", marginBottom: "0.9rem" }}>
        <div className="cat-tabs" style={{ marginBottom: 0 }}>
          {(["system", "mine", "imported"] as const).map((t) => (
            <button key={t} type="button" className={`cat-tab ${tab === t ? "active" : ""}`} onClick={() => setTab(t)}>
              {t === "system" ? "Snapshot Templates" : t === "mine" ? "My Snapshots" : "Imported Snapshots"}
            </button>
          ))}
        </div>
        <input className="input" style={{ width: 220 }} placeholder="Search snapshots…" value={query} onChange={(e) => setQuery(e.target.value)} />
        <div style={{ flex: 1 }} />
        <input
          ref={fileRef}
          type="file"
          accept=".json,application/json"
          style={{ display: "none" }}
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void onImportFile(file);
            e.target.value = "";
          }}
        />
        <button type="button" id="snapshot-import-btn" className="btn-secondary" style={{ fontSize: "0.72rem" }} disabled={importing} onClick={() => fileRef.current?.click()}>
          {importing ? "Importing…" : "Import snapshot (.json)"}
        </button>
      </div>

      {warnings.length > 0 ? (
        <div className="card" style={{ padding: "0.6rem 0.8rem", borderColor: "rgba(234,179,8,0.4)", marginBottom: "0.8rem" }}>
          {warnings.map((w) => (
            <div key={w} style={{ fontSize: "0.7rem", color: "#FACC15" }}>⚠ {w}</div>
          ))}
        </div>
      ) : null}

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(230px, 1fr))", gap: "0.75rem" }}>
        {snapshots === null ? (
          <div className="skeleton" style={{ height: 90, gridColumn: "1 / -1" }} />
        ) : (
          snapshots.map((s) => (
            <div key={s.id} className="card" style={{ padding: "0.85rem", background: "var(--bg-elevated)" }}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: "0.5rem" }}>
                <div>
                  <div style={{ fontSize: "0.82rem", fontWeight: 700, color: "var(--text-primary)" }}>{s.name}</div>
                  <div style={{ fontSize: "0.68rem", color: "var(--text-muted)", marginTop: "0.2rem" }}>{s.category}</div>
                </div>
                <span className="badge badge-neutral" style={{ fontSize: "0.58rem" }}>{s.type.toUpperCase()}</span>
              </div>
              <div style={{ display: "flex", gap: "0.45rem", marginTop: "0.7rem", flexWrap: "wrap" }}>
                <a className="btn-secondary" style={{ fontSize: "0.66rem", padding: "0.3rem 0.6rem" }} href={exportSnapshotUrl(s.id)}>
                  Export
                </a>
                {s.hasSampleData ? <span className="badge badge-accent" style={{ fontSize: "0.58rem" }}>SAMPLE DATA</span> : null}
              </div>
            </div>
          ))
        )}
        {snapshots !== null && snapshots.length === 0 ? (
          <div style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>Nothing here yet — import a file or save a portal as a snapshot.</div>
        ) : null}
      </div>
    </div>
  );
}

// ─── Billing & Credits ──────────────────────────────────────────────────────

export function BillingPanel({ onChanged }: { onChanged: () => void }) {
  const [overview, setOverview] = useState<OverviewResponse | null>(null);
  const [topUp, setTopUp] = useState("1500");
  const [busy, setBusy] = useState(false);

  function refresh() {
    fetchOverview().then(setOverview).catch(() => setOverview(null));
  }
  useEffect(refresh, []);

  async function adjust(credit: boolean) {
    setBusy(true);
    try {
      const res = await fetch("/api/client-portals/overview", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ amount: Math.abs(Number(topUp) || 0), credit }),
      });
      const payload = (await res.json()) as { ok?: boolean; error?: string };
      if (!payload.ok) throw new Error(payload.error ?? "Adjustment failed.");
      toast(credit ? "Credits added (admin adjustment)." : "Credits deducted (admin adjustment).", "success");
      refresh();
      onChanged();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Adjustment failed.", "error");
    } finally {
      setBusy(false);
    }
  }

  async function jobs() {
    setBusy(true);
    try {
      const res = await runBillingJobs();
      toast(`Billing jobs ran — ${res.reminders} reminder(s), ${res.frozen} frozen, ${res.renewed} renewed.`, "info");
      refresh();
      onChanged();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Billing jobs failed.", "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card" style={{ padding: "1.1rem" }}>
      <div style={{ display: "flex", gap: "1rem", flexWrap: "wrap", alignItems: "flex-end", marginBottom: "1rem" }}>
        <div>
          <div style={{ fontSize: "0.68rem", color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: "0.07em" }}>Build Credits balance</div>
          <div className="metric-value" style={{ fontSize: "1.6rem" }}>{overview ? overview.creditBalance.toLocaleString("en-IN") : "—"}</div>
        </div>
        {overview ? (
          <div>
            <div style={{ fontSize: "0.68rem", color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: "0.07em" }}>Portal price</div>
            <div style={{ fontSize: "0.95rem", fontWeight: 700, color: "var(--text-primary)" }}>
              {fmtCredits(overview.pricing.credits)} · {overview.pricing.termMonths} months
            </div>
          </div>
        ) : null}
        <div style={{ flex: 1 }} />
        <button type="button" className="btn-secondary" style={{ fontSize: "0.72rem" }} disabled={busy} onClick={jobs}>
          Run billing jobs
        </button>
      </div>

      <div className="card" style={{ padding: "0.85rem", background: "var(--bg-elevated)", marginBottom: "1rem" }}>
        <div style={{ fontSize: "0.72rem", fontWeight: 700, color: "var(--text-label)", marginBottom: "0.55rem" }}>
          ADMIN CREDIT ADJUSTMENT (§8 — refunds/adjustments are manual)
        </div>
        <div style={{ display: "flex", gap: "0.55rem", alignItems: "center", flexWrap: "wrap" }}>
          <input className="input" style={{ width: 130 }} value={topUp} inputMode="numeric" onChange={(e) => setTopUp(e.target.value.replace(/\D/g, ""))} />
          <button type="button" id="credits-topup" className="btn-primary" style={{ fontSize: "0.72rem" }} disabled={busy} onClick={() => adjust(true)}>
            Add credits
          </button>
          <button type="button" className="btn-secondary" style={{ fontSize: "0.72rem" }} disabled={busy} onClick={() => adjust(false)}>
            Deduct credits
          </button>
          <div style={{ fontSize: "0.68rem", color: "var(--text-muted)" }}>
            Portals created with a balance under {overview ? fmtCredits(overview.pricing.credits) : "1,500 credits"} start as <strong>Due</strong> with a 30-day grace.
          </div>
        </div>
      </div>

      <div style={{ fontSize: "0.72rem", fontWeight: 700, color: "var(--text-label)", marginBottom: "0.55rem" }}>CREDIT LEDGER</div>
      <div style={{ overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse" }}>
          <thead>
            <tr>
              <th style={th}>When</th>
              <th style={th}>Type</th>
              <th style={th}>Portal</th>
              <th style={th}>Amount</th>
              <th style={th}>Balance after</th>
              <th style={th}>Actor</th>
              <th style={th}>Idempotency key</th>
            </tr>
          </thead>
          <tbody>
            {(overview?.ledger ?? []).map((e: CreditLedgerEntry) => (
              <tr key={e.id}>
                <td style={td}>{fmtDateTime(e.createdAt)}</td>
                <td style={td}><span className="badge badge-neutral" style={{ fontSize: "0.58rem" }}>{e.type.toUpperCase()}</span></td>
                <td style={td}>{e.portalId ? e.portalId.slice(-8) : "—"}</td>
                <td style={{ ...td, color: e.amount >= 0 ? "#4ADE80" : "#F87171", fontWeight: 700 }}>
                  {e.amount >= 0 ? "+" : ""}{e.amount.toLocaleString("en-IN")}
                </td>
                <td style={td}>{e.balanceAfter.toLocaleString("en-IN")}</td>
                <td style={td}>{e.actorId}</td>
                <td style={{ ...td, fontFamily: "var(--font-mono)", fontSize: "0.64rem" }}>{e.idempotencyKey}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {overview && overview.ledger.length === 0 ? (
          <div style={{ fontSize: "0.75rem", color: "var(--text-muted)", padding: "0.6rem" }}>No ledger entries yet.</div>
        ) : null}
      </div>
    </div>
  );
}

// ─── Logs (notifications & audit) ───────────────────────────────────────────

export function LogsPanel({ kind, overview, portalNames }: {
  kind: "notifications" | "audit";
  overview: OverviewResponse | null;
  portalNames: Record<string, string>;
}) {
  return (
    <div className="card" style={{ padding: "1.1rem" }}>
      <div style={{ overflowX: "auto" }}>
        {kind === "notifications" ? (
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead>
              <tr>
                <th style={th}>When</th>
                <th style={th}>Channel</th>
                <th style={th}>Template</th>
                <th style={th}>Portal</th>
                <th style={th}>Recipient</th>
                <th style={th}>Status</th>
                <th style={th}>Provider ID</th>
              </tr>
            </thead>
            <tbody>
              {(overview?.notifications ?? []).map((n: NotificationLogEntry) => (
                <tr key={n.id}>
                  <td style={td}>{fmtDateTime(n.createdAt)}</td>
                  <td style={td}>{n.channel}</td>
                  <td style={td}>{n.template}</td>
                  <td style={td}>{n.portalId ? (portalNames[n.portalId] ?? n.portalId.slice(-8)) : "—"}</td>
                  <td style={td}>{n.recipient}</td>
                  <td style={{ ...td, color: statusColor(n.status), fontWeight: 700 }}>{n.status}</td>
                  <td style={{ ...td, fontFamily: "var(--font-mono)", fontSize: "0.64rem" }}>{n.providerMessageId ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead>
              <tr>
                <th style={th}>When</th>
                <th style={th}>Action</th>
                <th style={th}>Portal</th>
                <th style={th}>Actor</th>
                <th style={th}>Details</th>
                <th style={th}>IP</th>
              </tr>
            </thead>
            <tbody>
              {(overview?.audit ?? []).map((a: PortalAuditEntry) => (
                <tr key={a.id}>
                  <td style={td}>{fmtDateTime(a.createdAt)}</td>
                  <td style={td}><span className="badge badge-accent" style={{ fontSize: "0.58rem" }}>{a.action}</span></td>
                  <td style={td}>{a.portalId ? (portalNames[a.portalId] ?? a.portalId.slice(-8)) : "—"}</td>
                  <td style={td}>{a.actorType}:{a.actorId}</td>
                  <td style={{ ...td, fontFamily: "var(--font-mono)", fontSize: "0.62rem", maxWidth: 260, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {JSON.stringify(a.details)}
                  </td>
                  <td style={td}>{a.ip || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {overview && overview[kind].length === 0 ? (
          <div style={{ fontSize: "0.75rem", color: "var(--text-muted)", padding: "0.6rem" }}>Nothing recorded yet.</div>
        ) : null}
      </div>
    </div>
  );
}

export type { PortalPricing };
