"use client";

export default function AutomationPage() {
  return (
    <>
      <div className="page-header animate-fade-up">
        <h1 className="page-title">Automation</h1>
        <p className="page-subtitle">Visual drag-and-drop workflow builder — Phase 9</p>
      </div>

      <div className="card animate-fade-up" style={{ padding: "2rem" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "1rem" }}>
          <h2 style={{ fontSize: "0.9375rem", fontWeight: 700 }}>My Automations</h2>
          <button className="btn-primary" style={{ fontSize: "0.8rem" }} id="create-automation-btn">
            + New Automation
          </button>
        </div>

        {/* Mock automation row */}
        <div style={{ border: "1px solid var(--border)", borderRadius: "var(--radius-md)", padding: "1rem", display: "flex", alignItems: "center", gap: "1rem" }}>
          <div className="tool-icon-wrap">⚡</div>
          <div style={{ flex: 1 }}>
            <div style={{ fontWeight: 600, fontSize: "0.875rem" }}>Reseller automation</div>
            <div style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>
              Form Submission → Create Pipeline Item
            </div>
          </div>
          <span className="badge badge-success">Active</span>
          <span style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>0 contacts subscribed</span>
          <button className="btn-secondary" style={{ fontSize: "0.75rem" }} id="edit-automation-btn">Edit</button>
        </div>

        <div style={{ marginTop: "1.5rem", padding: "2rem", textAlign: "center", border: "1px dashed var(--border)", borderRadius: "var(--radius-md)" }}>
          <div style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>
            Drag-and-drop automation canvas (Phase 9) — Steps library: CRM, Data Services, Logic, Messaging, AI Employee
          </div>
        </div>
      </div>
    </>
  );
}
