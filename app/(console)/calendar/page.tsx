"use client";

export default function CalendarPage() {
  const providers = [
    { name: "GMail", icon: "📧", status: "Not connected" },
    { name: "Google Workspace", icon: "🏢", status: "Not connected" },
    { name: "Office 365", icon: "🪟", status: "Not connected" },
    { name: "Outlook", icon: "📮", status: "Not connected" },
  ];

  return (
    <>
      <div className="page-header animate-fade-up">
        <h1 className="page-title">Calendar Settings</h1>
        <p className="page-subtitle">Connect your calendar providers and manage booking settings</p>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "1rem" }}>
        {providers.map((p, i) => (
          <div key={p.name} className={`card animate-fade-up animate-delay-${(i + 1) * 100}`} style={{ display: "flex", alignItems: "center", gap: "1rem" }}>
            <span style={{ fontSize: "1.75rem" }}>{p.icon}</span>
            <div style={{ flex: 1 }}>
              <div style={{ fontWeight: 600, fontSize: "0.875rem" }}>{p.name}</div>
              <div style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>{p.status}</div>
            </div>
            <button className="btn-secondary" style={{ fontSize: "0.75rem" }} id={`connect-${p.name.toLowerCase().replace(" ", "-")}`}>
              Connect
            </button>
          </div>
        ))}
      </div>
    </>
  );
}
