"use client";

import { useState } from "react";

// Reselling Dashboard — Phase 5 implementation
export default function ResellingPage() {
  const [activeTab, setActiveTab] = useState("overview");

  const tabs = ["Overview", "Hot", "My Clients", "Account Pipeline", "Dues"];

  const metrics = [
    { label: "Total Earned", value: "₹2,70,000", sub: "All time" },
    { label: "Total Clients", value: "12", sub: "Active accounts" },
    { label: "Pending Dues", value: "₹20,000", sub: "Owed to admin" },
    { label: "Paid Commission", value: "₹2,50,000", sub: "Settled" },
  ];

  // Circular progress ring helpers
  const RADIUS = 40;
  const CIRC = 2 * Math.PI * RADIUS;
  const freeTrial = { used: 8, limit: 50 };
  const salesGoal = { achieved: 3, goal: 4 };
  const freeOffset = CIRC - (freeTrial.used / freeTrial.limit) * CIRC;
  const salesOffset = CIRC - (salesGoal.achieved / salesGoal.goal) * CIRC;

  return (
    <>
      <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", marginBottom: "2rem", flexWrap: "wrap", gap: "1rem" }}>
        <div className="animate-fade-up">
          <h1 className="page-title">Reselling Program</h1>
          <p className="page-subtitle">Commission economics, client pipeline, and monthly goals</p>
        </div>
        <div className="animate-fade-up" style={{ display: "flex", gap: "0.625rem" }}>
          <button className="btn-secondary" style={{ fontSize: "0.8rem" }} id="free-trial-btn">🎁 Free Trial</button>
          <button className="btn-secondary" style={{ fontSize: "0.8rem" }} id="add-client-btn">+ Add Client</button>
          <button className="btn-primary" style={{ fontSize: "0.8rem" }} id="signup-link-btn">🔗 Signup Link</button>
        </div>
      </div>

      {/* Metrics */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: "1rem", marginBottom: "2rem" }}>
        {metrics.map((m, i) => (
          <div key={m.label} className={`metric-card animate-fade-up animate-delay-${(i + 1) * 100}`}>
            <div className="metric-value" style={{ fontSize: "1.5rem" }}>{m.value}</div>
            <div className="metric-label">{m.label}</div>
            <div style={{ fontSize: "0.7rem", color: "var(--text-muted)", marginTop: "0.25rem" }}>{m.sub}</div>
          </div>
        ))}
      </div>

      {/* Tabs */}
      <div className="cat-tabs animate-fade-up" style={{ marginBottom: "1.5rem" }} role="tablist">
        {tabs.map((t) => (
          <button
            key={t}
            className={`cat-tab${activeTab === t.toLowerCase().replace(" ", "-") ? " active" : ""}`}
            onClick={() => setActiveTab(t.toLowerCase().replace(" ", "-"))}
            id={`reselling-tab-${t.toLowerCase().replace(" ", "-")}`}
            role="tab"
          >
            {t}
          </button>
        ))}
      </div>

      {/* Overview Tab */}
      {activeTab === "overview" && (
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "1.25rem" }}>
          {/* Free Trials Ring */}
          <div className="card animate-fade-up">
            <h3 style={{ fontSize: "0.875rem", fontWeight: 700, marginBottom: "1rem" }}>Free Trials — September 2026</h3>
            <div style={{ display: "flex", alignItems: "center", gap: "1.5rem" }}>
              <svg width="100" height="100" viewBox="0 0 100 100" style={{ flexShrink: 0 }} aria-label={`${freeTrial.used} of ${freeTrial.limit} free trials used`}>
                <circle cx="50" cy="50" r={RADIUS} fill="none" stroke="var(--bg-hover)" strokeWidth="10" />
                <circle
                  cx="50" cy="50" r={RADIUS}
                  fill="none"
                  stroke="var(--accent)"
                  strokeWidth="10"
                  strokeDasharray={CIRC}
                  strokeDashoffset={freeOffset}
                  strokeLinecap="round"
                  transform="rotate(-90 50 50)"
                  style={{ transition: "stroke-dashoffset 0.6s ease-in-out" }}
                />
                <text x="50" y="45" textAnchor="middle" fill="#fff" fontSize="16" fontWeight="700">{freeTrial.used}</text>
                <text x="50" y="62" textAnchor="middle" fill="#6B7280" fontSize="10">of {freeTrial.limit}</text>
              </svg>
              <div>
                <div style={{ fontSize: "0.8rem", fontWeight: 600, color: "var(--text-primary)", marginBottom: "0.25rem" }}>
                  {freeTrial.limit - freeTrial.used} trials remaining
                </div>
                <div style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>Resets monthly</div>
                <div className="badge badge-neutral" style={{ marginTop: "0.5rem", fontSize: "0.65rem" }}>30% may convert to ₹50K</div>
              </div>
            </div>
          </div>

          {/* Sales Goal Progress */}
          <div className="card animate-fade-up animate-delay-100">
            <h3 style={{ fontSize: "0.875rem", fontWeight: 700, marginBottom: "0.5rem" }}>Monthly Sales Goal</h3>
            <div style={{ fontSize: "0.75rem", color: "var(--text-muted)", marginBottom: "1rem" }}>₹50K Plan Sales</div>
            <div style={{ display: "flex", alignItems: "center", gap: "1.5rem" }}>
              <svg width="100" height="100" viewBox="0 0 100 100" style={{ flexShrink: 0 }} aria-label={`${salesGoal.achieved} of ${salesGoal.goal} sales achieved`}>
                <circle cx="50" cy="50" r={RADIUS} fill="none" stroke="var(--bg-hover)" strokeWidth="10" />
                <circle
                  cx="50" cy="50" r={RADIUS}
                  fill="none"
                  stroke="var(--accent)"
                  strokeWidth="10"
                  strokeDasharray={CIRC}
                  strokeDashoffset={salesOffset}
                  strokeLinecap="round"
                  transform="rotate(-90 50 50)"
                  style={{ transition: "stroke-dashoffset 0.6s ease-in-out" }}
                />
                <text x="50" y="45" textAnchor="middle" fill="#fff" fontSize="16" fontWeight="700">{salesGoal.achieved}</text>
                <text x="50" y="62" textAnchor="middle" fill="#6B7280" fontSize="10">of {salesGoal.goal}</text>
              </svg>
              <div>
                <div style={{ fontSize: "0.8rem", fontWeight: 600, color: "var(--text-primary)", marginBottom: "0.375rem" }}>
                  {salesGoal.goal - salesGoal.achieved} more to hit goal
                </div>
                <div style={{ fontSize: "0.72rem", color: "var(--text-muted)", marginBottom: "0.5rem" }}>
                  Collect ₹50K · Pay ₹20K to admin
                </div>
                <div style={{ background: "var(--accent-glow)", border: "1px solid var(--border-accent)", borderRadius: "var(--radius-md)", padding: "0.5rem", fontSize: "0.7rem" }}>
                  <div style={{ color: "var(--accent-light)", fontWeight: 700 }}>₹30,000 × sale (you keep)</div>
                  <div style={{ color: "var(--text-muted)" }}>Commission per ₹50K plan</div>
                </div>
              </div>
            </div>
          </div>

          {/* 3 sub-cards */}
          {[
            { icon: "🎁", label: "Free Trials", value: `${freeTrial.used} created`, hint: "30% may convert to ₹50K" },
            { icon: "💰", label: "₹50K Plan Sales", value: `${salesGoal.achieved} sales · ₹1,50,000`, hint: "₹30K kept per sale" },
            { icon: "📊", label: "Total Earnings", value: "₹2,70,000", hint: "12 total accounts lifetime" },
          ].map((s, i) => (
            <div key={s.label} className={`card animate-fade-up animate-delay-${(i + 2) * 100}`} style={{ gridColumn: i === 2 ? "span 2" : "span 1" }}>
              <div style={{ display: "flex", alignItems: "center", gap: "0.75rem" }}>
                <span style={{ fontSize: "1.5rem" }}>{s.icon}</span>
                <div>
                  <div style={{ fontSize: "0.8rem", fontWeight: 700, color: "var(--text-primary)" }}>{s.label}</div>
                  <div className="metric-value" style={{ fontSize: "1.25rem" }}>{s.value}</div>
                  <div style={{ fontSize: "0.7rem", color: "var(--text-muted)" }}>{s.hint}</div>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Other tabs — placeholder states */}
      {activeTab !== "overview" && (
        <div className="card" style={{ textAlign: "center", padding: "3rem" }}>
          <div style={{ fontSize: "2rem", marginBottom: "1rem" }}>
            {activeTab === "hot" ? "🔥" : activeTab === "my-clients" ? "👥" : activeTab === "account-pipeline" ? "📊" : "💸"}
          </div>
          <h2 style={{ fontSize: "1rem", fontWeight: 700, marginBottom: "0.5rem" }}>
            {tabs.find((t) => t.toLowerCase().replace(" ", "-") === activeTab)} coming in Phase 5
          </h2>
          <p style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>
            Full client table, pipeline board, and dues ledger will be built here.
          </p>
        </div>
      )}
    </>
  );
}
