// AI Ads Portal — analytics dashboards (plan §7): overview metrics, platform comparison,
// daily trend, CRM-attributed cost metrics and account health. Numbers are computed from
// the stored insights grain; platform-reported vs CRM figures are labelled separately.

"use client";

import { useMemo, useState } from "react";
import { HEALTH_BADGES, PLATFORM_META } from "./catalog";
import { byCampaign, byDay, crmMetrics, rowsInRange, safeDiv, totalsFor, type Totals } from "./insights";
import { useAdsState } from "./store";
import type { Platform } from "./types";
import { fmtMoney, toast } from "@/components/pipeline/ui";

function MetricCard({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: string }) {
  return (
    <div className="metric-card">
      <div className="metric-value" style={tone ? { color: tone } : undefined}>{value}</div>
      <div className="metric-label">{label}</div>
      {sub ? <div style={{ fontSize: "0.68rem", color: "var(--text-muted)", marginTop: "0.3rem" }}>{sub}</div> : null}
    </div>
  );
}

export function AnalyticsView() {
  const state = useAdsState();
  const [range, setRange] = useState(30);

  const rows = useMemo(() => rowsInRange(state, { days: range, accountId: state.selectedAccountId }), [state, range]);
  const prevRows = useMemo(
    () => rowsInRange(state, { days: range, endOffset: range, accountId: state.selectedAccountId }),
    [state, range],
  );
  const totals = totalsFor(rows);
  const prevTotals = totalsFor(prevRows);
  const m = crmMetrics(totals);
  const pm = crmMetrics(prevTotals);
  const series = byDay(rows);
  const perCampaign = byCampaign(rows);
  const maxSpend = Math.max(1, ...series.map((s) => s.spend));

  const delta = (cur: number, prev: number, invert = false): { text: string; color: string } => {
    if (!prev) return { text: "—", color: "var(--text-muted)" };
    const pct = ((cur - prev) / prev) * 100;
    const good = invert ? pct < 0 : pct > 0;
    return { text: `${pct >= 0 ? "+" : ""}${pct.toFixed(1)}%`, color: good ? "var(--green-400)" : "var(--red-400)" };
  };

  const byPlatform = (p: Platform): Totals =>
    totalsFor(rows.filter((r) => state.campaigns.find((c) => c.id === r.campaignId)?.platform === p));

  return (
    <div>
      {/* controls */}
      <div className="card" style={{ padding: "0.85rem 1.15rem", display: "flex", gap: "0.65rem", alignItems: "center", flexWrap: "wrap" }}>
        <div className="cat-tabs" style={{ display: "flex", gap: "0.35rem" }}>
          {[7, 30, 90].map((d) => (
            <button key={d} className={`cat-tab ${range === d ? "active" : ""}`} onClick={() => setRange(d)} id={`ads-range-${d}`}>
              {d} days
            </button>
          ))}
        </div>
        <div style={{ flex: 1 }} />
        <span style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>
          Data freshness: last sync {state.accounts.find((a) => a.id === state.selectedAccountId)?.lastSyncAt
            ? new Date(state.accounts.find((a) => a.id === state.selectedAccountId)!.lastSyncAt!).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
            : "—"} · intraday delay ≤ 1 h
        </span>
        <button
          className="btn-secondary"
          style={{ fontSize: "0.72rem", padding: "0.35rem 0.85rem" }}
          onClick={() => toast("Report exported as CSV (simulated) — scheduled email reports arrive with phase A6", "info")}
        >
          Export CSV
        </button>
      </div>

      {/* metric cards */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: "1rem", marginTop: "1rem" }}>
        <MetricCard label="Spend" value={fmtMoney(totals.spend)} sub={`${delta(totals.spend, prevTotals.spend).text} vs prev ${range}d`} />
        <MetricCard label="Impressions" value={totals.impressions.toLocaleString("en-IN")} sub={`${delta(totals.impressions, prevTotals.impressions).text}`} />
        <MetricCard label="Clicks" value={totals.clicks.toLocaleString("en-IN")} sub={`CTR ${(m.ctr * 100).toFixed(2)}%`} />
        <MetricCard label="Leads (platform)" value={String(totals.leads)} sub={`${delta(totals.leads, prevTotals.leads).text}`} />
        <MetricCard label="Cost per lead" value={totals.leads ? fmtMoney(m.cpl) : "—"} sub={`${delta(m.cpl, pm.cpl, true).text}`} />
        <MetricCard label="CRM qualified" value={String(totals.qualified)} sub={`₹${m.cpql ? Math.round(m.cpql) : 0} / qualified`} />
        <MetricCard label="Won revenue" value={fmtMoney(totals.revenue)} sub={`${totals.won} deals won`} tone="var(--green-400)" />
        <MetricCard label="ROAS (CRM)" value={totals.spend ? `${m.roas.toFixed(2)}x` : "—"} sub="revenue ÷ spend" tone="var(--green-400)" />
      </div>

      {/* trend + platform comparison */}
      <div style={{ display: "grid", gridTemplateColumns: "minmax(320px, 2fr) minmax(260px, 1fr)", gap: "1rem", marginTop: "1rem" }}>
        <div className="card" style={{ padding: "1.15rem 1.25rem" }}>
          <div style={{ fontSize: "0.88rem", fontWeight: 800, color: "var(--text-primary)" }}>Daily spend & leads</div>
          <div style={{ fontSize: "0.68rem", color: "var(--text-muted)", margin: "0.2rem 0 0.9rem" }}>
            Bars = spend · line markers = leads. Attribution windows lag — “data may change” for the last 3 days.
          </div>
          <div style={{ display: "flex", alignItems: "flex-end", gap: 3, height: 150 }}>
            {series.map((s) => (
              <div key={s.date} title={`${s.date}: ${fmtMoney(s.spend)} · ${s.leads} leads`} style={{ flex: 1, display: "flex", flexDirection: "column", justifyContent: "flex-end", gap: 2, minWidth: 4 }}>
                <div
                  style={{
                    height: Math.max(2, (s.spend / maxSpend) * 110),
                    borderRadius: 3,
                    background: "linear-gradient(180deg, var(--accent), var(--accent-dark))",
                    opacity: 0.85,
                  }}
                />
                <div style={{ display: "flex", gap: 1, justifyContent: "center", minHeight: 8 }}>
                  {Array.from({ length: Math.min(s.leads, 4) }).map((_, i) => (
                    <span key={i} style={{ width: 3, height: 3, borderRadius: "50%", background: "var(--green-400)", alignSelf: "flex-end" }} />
                  ))}
                </div>
              </div>
            ))}
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.62rem", color: "var(--text-muted)", marginTop: "0.45rem" }}>
            <span>{series[0]?.date ?? ""}</span>
            <span>{series[series.length - 1]?.date ?? ""}</span>
          </div>
        </div>

        <div className="card" style={{ padding: "1.15rem 1.25rem" }}>
          <div style={{ fontSize: "0.88rem", fontWeight: 800, color: "var(--text-primary)", marginBottom: "0.85rem" }}>Facebook vs Google</div>
          {(["meta", "google"] as Platform[]).map((p) => {
            const t = byPlatform(p);
            const share = totals.spend ? (t.spend / totals.spend) * 100 : 0;
            return (
              <div key={p} style={{ marginBottom: "1rem" }}>
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.76rem" }}>
                  <span style={{ color: PLATFORM_META[p].color, fontWeight: 800 }}>{PLATFORM_META[p].glyph} {PLATFORM_META[p].short}</span>
                  <span style={{ color: "var(--text-primary)", fontWeight: 700 }}>{fmtMoney(t.spend)}</span>
                </div>
                <div className="progress-bar-track" style={{ marginTop: "0.4rem" }}>
                  <div className="progress-bar-fill" style={{ width: `${share}%`, background: PLATFORM_META[p].color, height: "100%", borderRadius: "var(--radius-pill)" }} />
                </div>
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.68rem", color: "var(--text-muted)", marginTop: "0.3rem" }}>
                  <span>{t.leads} leads · CPL {t.leads ? fmtMoney(safeDiv(t.spend, t.leads)) : "—"}</span>
                  <span>{share.toFixed(0)}% of spend</span>
                </div>
              </div>
            );
          })}
          <div className="divider" style={{ margin: "0.85rem 0" }} />
          <div style={{ fontSize: "0.68rem", color: "var(--text-muted)", lineHeight: 1.6 }}>
            Platform-reported conversions vs CRM outcomes differ by attribution model, time zone and consent-based loss.
            Both are shown side by side below with clear definitions.
          </div>
        </div>
      </div>

      {/* CRM-attributed table */}
      <div className="card" style={{ padding: "1.15rem 1.25rem", marginTop: "1rem" }}>
        <div style={{ fontSize: "0.88rem", fontWeight: 800, color: "var(--text-primary)" }}>CRM-attributed performance</div>
        <div style={{ fontSize: "0.68rem", color: "var(--text-muted)", margin: "0.2rem 0 0.9rem" }}>
          Cost per qualified lead / per won deal / ROAS from pipeline stages and won amounts (plan §7.2).
        </div>
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.74rem" }}>
            <thead>
              <tr>
                {["Campaign", "Spend", "Leads", "CPL", "Qualified", "Cost / qualified", "Won", "Revenue", "ROAS"].map((h) => (
                  <th
                    key={h}
                    style={{
                      textAlign: "left", padding: "0.5rem 0.65rem", fontSize: "0.63rem", fontWeight: 700,
                      color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: "0.06em",
                      borderBottom: "1px solid var(--border)", whiteSpace: "nowrap",
                    }}
                  >
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {[...perCampaign.entries()].map(([campaignId, t]) => {
                const c = state.campaigns.find((x) => x.id === campaignId);
                const cm = crmMetrics(t);
                return (
                  <tr key={campaignId}>
                    <td style={{ padding: "0.55rem 0.65rem", color: "var(--text-primary)", fontWeight: 600 }}>{c?.name ?? campaignId}</td>
                    <td style={{ padding: "0.55rem 0.65rem", color: "var(--text-secondary)" }}>{fmtMoney(t.spend)}</td>
                    <td style={{ padding: "0.55rem 0.65rem", color: "var(--text-secondary)" }}>{t.leads}</td>
                    <td style={{ padding: "0.55rem 0.65rem", color: "var(--text-secondary)" }}>{t.leads ? fmtMoney(cm.cpl) : "—"}</td>
                    <td style={{ padding: "0.55rem 0.65rem", color: "var(--text-secondary)" }}>{t.qualified}</td>
                    <td style={{ padding: "0.55rem 0.65rem", color: "var(--text-secondary)" }}>{t.qualified ? fmtMoney(cm.cpql) : "—"}</td>
                    <td style={{ padding: "0.55rem 0.65rem", color: "var(--text-secondary)" }}>{t.won}</td>
                    <td style={{ padding: "0.55rem 0.65rem", color: "var(--green-400)" }}>{fmtMoney(t.revenue)}</td>
                    <td style={{ padding: "0.55rem 0.65rem", color: "var(--green-400)", fontWeight: 700 }}>{t.spend ? `${cm.roas.toFixed(2)}x` : "—"}</td>
                  </tr>
                );
              })}
              {!perCampaign.size ? (
                <tr>
                  <td colSpan={9} style={{ padding: "1.75rem", textAlign: "center", color: "var(--text-muted)" }}>
                    No performance data in this range yet.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </div>

      {/* account health */}
      <div className="card" style={{ padding: "1.15rem 1.25rem", marginTop: "1rem" }}>
        <div style={{ fontSize: "0.88rem", fontWeight: 800, color: "var(--text-primary)", marginBottom: "0.8rem" }}>Account health</div>
        <div style={{ display: "grid", gap: "0.55rem" }}>
          {state.campaigns
            .filter((c) => c.healthIssues.length)
            .map((c) => (
              <div key={c.id} style={{ display: "flex", gap: "0.75rem", alignItems: "center", fontSize: "0.76rem" }}>
                <span style={{ color: "var(--text-primary)", fontWeight: 600, flex: 1 }}>{c.name}</span>
                {c.healthIssues.map((h) => (
                  <span key={h} className={`badge ${HEALTH_BADGES[h]?.tone === "danger" ? "badge-danger" : HEALTH_BADGES[h]?.tone === "success" ? "badge-success" : "badge-warning"}`} style={{ fontSize: "0.6rem" }}>
                    {HEALTH_BADGES[h]?.label ?? h}
                  </span>
                ))}
                <span style={{ color: "var(--text-muted)", fontSize: "0.68rem" }}>{new Date(c.updatedAt).toLocaleDateString()}</span>
              </div>
            ))}
          {!state.campaigns.some((c) => c.healthIssues.length) ? (
            <div style={{ fontSize: "0.76rem", color: "var(--green-400)" }}>✔ All campaigns healthy — no disapprovals, billing or tracking issues.</div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
