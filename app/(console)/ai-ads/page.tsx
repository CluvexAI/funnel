"use client";

export default function AiAdsPage() {
  return (
    <>
      <div className="page-header animate-fade-up">
        <h1 className="page-title">AI Ads Portal</h1>
        <p className="page-subtitle">Dashboard ▷ Ad Portal — AI-powered Facebook & Google Ads</p>
      </div>

      <div className="card animate-fade-up card-glow" style={{ padding: "3rem", textAlign: "center" }}>
        <div style={{ fontSize: "3rem", marginBottom: "1rem" }}>🤖</div>
        <h2 style={{ fontSize: "1.25rem", fontWeight: 700, marginBottom: "0.5rem" }}>Ad Portal</h2>
        <p style={{ fontSize: "0.875rem", color: "var(--text-muted)", marginBottom: "1.5rem", maxWidth: "400px", margin: "0 auto 1.5rem" }}>
          The AI Ads Portal runs as a separate authenticated app. Single sign-on (SSO) via signed JWT will be implemented in Phase 7.
        </p>
        <button className="btn-primary" id="open-ad-portal-btn">
          Open Ad Portal →
        </button>
      </div>
    </>
  );
}
