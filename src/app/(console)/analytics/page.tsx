"use client";

import Link from "next/link";
import { LeadMagnetPagesAnalytics } from "@/components/analytics/lead-magnet-pages";
import { useDashboardMetrics } from "@/components/nav/use-dashboard-metrics";
import { useCrm } from "@/components/pipeline/store";

// Real figures from this workspace's own data (never another account's). Page views are not tracked yet.
export default function AnalyticsPage() {
  const live = useDashboardMetrics();
  const crm = useCrm();
  const metrics = [
    { label: "Total Page Views", value: "—", delta: "", color: "var(--text-muted)" },
    ...live.slice(0, 3).map((m) => ({ label: m.label === "Total Leads" ? "Total Leads Captured" : m.label === "Conversion Rate" ? "Conversion Rate" : m.label, value: m.value, delta: "", color: "var(--text-muted)" })),
  ];
  const pages = live[2]?.value ?? "0";
  const leads = live[0]?.value ?? "0";

  const tableData = [
    { tool: "Lead Magnets", pages: pages, views: "—", leads, cvr: live[1]?.value ?? "—", trend: "—" },
    { tool: "Pipeline CRM", pages: crm.pipelines.length, views: "—", leads: "—", cvr: "—", trend: "—" },
  ];

  return (
    <>
      <div className="page-header animate-fade-up" style={{ display: "flex", alignItems: "flex-start", gap: "0.75rem" }}>
        <Link
          href="/apps"
          aria-label="Back to Apps"
          title="Back to Apps"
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
        <div>
          <h1 className="page-title">Analytics</h1>
          <p className="page-subtitle">Real-time performance across all tools and pages</p>
        </div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: "1rem", marginBottom: "2rem" }}>
        {metrics.map((m, i) => (
          <div key={m.label} className={`metric-card animate-fade-up animate-delay-${(i + 1) * 100}`}>
            <div className="metric-value">{m.value}</div>
            <div className="metric-label">{m.label}</div>
            {m.delta && <div style={{ fontSize: "0.75rem", color: m.color, marginTop: "0.5rem", fontWeight: 600 }}>↑ {m.delta}</div>}
          </div>
        ))}
      </div>

      <div className="card animate-fade-up animate-delay-200">
        <h2 style={{ fontSize: "0.9375rem", fontWeight: 700, marginBottom: "1rem" }}>Per-tool breakdown</h2>
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.8125rem" }}>
            <thead>
              <tr style={{ borderBottom: "1px solid var(--border)" }}>
                {["Tool", "Pages", "Views", "Leads", "CVR", "Trend"].map((h) => (
                  <th key={h} style={{ textAlign: "left", padding: "0.625rem", color: "var(--text-muted)", fontWeight: 600, fontSize: "0.72rem", textTransform: "uppercase", letterSpacing: "0.06em" }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {tableData.map((row) => (
                <tr key={row.tool} style={{ borderBottom: "1px solid var(--border)" }}>
                  <td style={{ padding: "0.75rem 0.625rem", fontWeight: 600, color: "var(--text-primary)" }}>{row.tool}</td>
                  <td style={{ padding: "0.75rem 0.625rem", color: "var(--text-secondary)" }}>{row.pages}</td>
                  <td style={{ padding: "0.75rem 0.625rem", color: "var(--text-secondary)" }}>{row.views}</td>
                  <td style={{ padding: "0.75rem 0.625rem", color: "var(--text-secondary)" }}>{row.leads}</td>
                  <td style={{ padding: "0.75rem 0.625rem", color: row.cvr !== "—" ? "var(--green-400)" : "var(--text-muted)" }}>{row.cvr}</td>
                  <td style={{ padding: "0.75rem 0.625rem", color: row.trend === "↑" ? "var(--green-400)" : "var(--text-muted)" }}>{row.trend}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <LeadMagnetPagesAnalytics />
    </>
  );
}
