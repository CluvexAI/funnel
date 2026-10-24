"use client";

// Analytics Dashboard stub — Phase 4
export default function AnalyticsPage() {
  const metrics = [
    { label: "Total Page Views", value: "8,432", delta: "+12%", color: "#4ADE80" },
    { label: "Total Leads Captured", value: "2,847", delta: "+18%", color: "#4ADE80" },
    { label: "Avg Conversion Rate", value: "33.8%", delta: "+4.1pp", color: "#4ADE80" },
    { label: "Active Pages", value: "3", delta: "", color: "var(--text-muted)" },
  ];

  const tableData = [
    { tool: "Lead Magnets", pages: 3, views: "8,432", leads: "2,847", cvr: "33.8%", trend: "↑" },
    { tool: "Pipeline CRM", pages: 2, views: "—", leads: "—", cvr: "—", trend: "—" },
    { tool: "AI Ads Portal", pages: 0, views: "1,200", leads: "—", cvr: "—", trend: "↑" },
  ];

  return (
    <>
      <div className="page-header animate-fade-up">
        <h1 className="page-title">Analytics</h1>
        <p className="page-subtitle">Real-time performance across all tools and pages</p>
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
                  <td style={{ padding: "0.75rem 0.625rem", color: row.cvr !== "—" ? "#4ADE80" : "var(--text-muted)" }}>{row.cvr}</td>
                  <td style={{ padding: "0.75rem 0.625rem", color: row.trend === "↑" ? "#4ADE80" : "var(--text-muted)" }}>{row.trend}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
