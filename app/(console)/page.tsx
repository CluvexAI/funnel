"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

// ─── Types ───────────────────────────────────────────────────────────────────

type ToolCategory = "all" | "growth" | "agency";

interface Tool {
  id: string;
  key: string;
  name: string;
  description: string;
  icon: string;
  category: "growth" | "agency";
  stepOrder?: number; // agency track step
  locked: boolean;
  unlockReason?: string;
  href?: string;
}

// ─── Seed Data — 13 tools from the spec (8 growth + 5 agency) ────────────────

const TOOLS: Tool[] = [
  // — Growth track (unlocked by default) —
  {
    id: "t1", key: "lead-magnets", name: "Lead Magnets", category: "growth",
    icon: "🧲", locked: false,
    description: "Build high-converting opt-in pages, quizzes, and lead capture forms.",
    href: "/lead-magnets",
  },
  {
    id: "t2", key: "pipeline-crm", name: "Pipeline CRM", category: "growth",
    icon: "📊", locked: false,
    description: "Visual drag-and-drop boards for deals, tasks, and client tracking.",
    href: "/pipeline",
  },
  {
    id: "t3", key: "analytics", name: "Analytics", category: "growth",
    icon: "📈", locked: false,
    description: "Real-time metrics — views, leads, conversion rates per tool.",
    href: "/analytics",
  },
  {
    id: "t4", key: "inbox", name: "Inbox", category: "growth",
    icon: "💬", locked: false,
    description: "Unified messaging hub — WhatsApp, email, SMS, webchat threads.",
    href: "/inbox",
  },
  {
    id: "t5", key: "automation", name: "Automation", category: "growth",
    icon: "⚡", locked: false,
    description: "Drag-and-drop workflow builder with CRM, logic, and AI steps.",
    href: "/automation",
  },
  {
    id: "t6", key: "calendar", name: "Calendar Booking", category: "growth",
    icon: "📅", locked: false,
    description: "Sync Google, Outlook, and Office 365. Accept bookings automatically.",
    href: "/calendar",
  },
  {
    id: "t7", key: "ai-ads", name: "AI Ads Portal", category: "growth",
    icon: "🤖", locked: false,
    description: "Connect Facebook & Google Ads, launch campaigns in a few clicks, and optimize with AI.",
    href: "/ai-ads",
  },
  {
    id: "t8", key: "payments", name: "Payments & Billing", category: "growth",
    icon: "💳", locked: false,
    description: "Connect PayPal, Adyen, Cybersource. Manage subscriptions and refunds.",
    href: "/settings",
  },

  // — Agency track (sequential unlock) —
  {
    id: "a1", key: "lead-finder", name: "Lead Finder", category: "agency", stepOrder: 1,
    icon: "🔍", locked: false, // Step 01 unlocks on account creation
    description: "Discover and import high-quality local business leads from verified sources.",
    href: "/contacts",
  },
  {
    id: "a2", key: "ai-audit", name: "AI Audit", category: "agency", stepOrder: 2,
    icon: "🛡️", locked: true, unlockReason: "Add at least 1 lead via Lead Finder",
    description: "Generate a branded AI-powered audit report for any prospect's digital presence.",
  },
  {
    id: "a3", key: "outreach", name: "Outreach", category: "agency", stepOrder: 3,
    icon: "📣", locked: true, unlockReason: "Complete an AI Audit",
    description: "Automated multi-channel outreach sequences — email, WhatsApp, and call scripts.",
  },
  {
    id: "a4", key: "record-sale", name: "Record Sale", category: "agency", stepOrder: 4,
    icon: "🎯", locked: true, unlockReason: "Send an Outreach campaign",
    description: "Log client conversions, generate commission ledger entries, and trigger onboarding.",
  },
  {
    id: "a5", key: "client-portal", name: "Client Portals", category: "agency", stepOrder: 5,
    icon: "🏛️", locked: false, // Unlocked (was gated on "Record at least 1 sale")
    description: "Branded client dashboards with their own analytics, funnels, and communication tools.",
    href: "/client-portals",
  },
];

// ─── Stats / Metrics ──────────────────────────────────────────────────────────

const METRICS = [
  { label: "Total Leads", value: "2,847", delta: "+18%", positive: true },
  { label: "Conversion Rate", value: "34.2%", delta: "+4.1pp", positive: true },
  { label: "Active Pages", value: "3 / 3", delta: "Quota full", positive: false },
  { label: "This Month Earned", value: "₹90,000", delta: "+2 sales", positive: true },
];

// ─── Icons (inline SVG) ───────────────────────────────────────────────────────

const LockIcon = () => (
  <svg viewBox="0 0 20 20" fill="currentColor" className="lock-icon" aria-hidden="true">
    <rect x="4" y="9" width="12" height="9" rx="1.5" />
    <path d="M7 9V7a3 3 0 0 1 6 0v2" fill="none" stroke="currentColor" strokeWidth="1.6" />
  </svg>
);

const CheckIcon = () => (
  <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" style={{ width: "0.8rem", height: "0.8rem" }}>
    <path d="M4 10l4 4 8-8" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

const ArrowRightIcon = () => (
  <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" style={{ width: "0.9rem", height: "0.9rem" }}>
    <path d="M4 10h12M12 6l4 4-4 4" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

const PlusIcon = () => (
  <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" style={{ width: "0.9rem", height: "0.9rem" }}>
    <line x1="10" y1="4" x2="10" y2="16" strokeLinecap="round" />
    <line x1="4" y1="10" x2="16" y2="10" strokeLinecap="round" />
  </svg>
);

const SparkIcon = () => (
  <svg viewBox="0 0 20 20" fill="currentColor" style={{ width: "0.875rem", height: "0.875rem" }}>
    <path d="M10 2l1.9 5.8H18l-4.9 3.6 1.9 5.8L10 13.6l-4.9 3.6 1.9-5.8L2 7.8h6.1L10 2z" />
  </svg>
);

// ─── Metric Card ─────────────────────────────────────────────────────────────

function MetricCard({
  label,
  value,
  delta,
  positive,
  delay,
}: {
  label: string;
  value: string;
  delta: string;
  positive: boolean;
  delay: string;
}) {
  return (
    <div className={`metric-card animate-fade-up ${delay}`}>
      <div className="metric-value">{value}</div>
      <div className="metric-label">{label}</div>
      <div
        className="metric-delta"
        style={{ color: positive ? "#4ADE80" : "var(--text-muted)" }}
      >
        {positive ? "↑ " : ""}{delta}
      </div>
    </div>
  );
}

// ─── Tool Card ────────────────────────────────────────────────────────────────

function ToolCard({ tool, delay }: { tool: Tool; delay: string }) {
  const router = useRouter();

  const handleCardClick = () => {
    if (!tool.locked && tool.href) {
      router.push(tool.href);
    }
  };

  return (
    <div
      className={`tool-card${tool.locked ? " locked" : ""} animate-fade-up ${delay}`}
      role="article"
      aria-label={tool.name}
      id={`tool-${tool.key}`}
      onClick={handleCardClick}
      style={{
        cursor: tool.locked ? "not-allowed" : tool.href ? "pointer" : "default",
      }}
    >
      {tool.locked && <LockIcon />}

      <div style={{ display: "flex", alignItems: "flex-start", gap: "0.75rem" }}>
        <div className="tool-icon-wrap" aria-hidden="true">{tool.icon}</div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
            <span className="tool-name">{tool.name}</span>
            {tool.stepOrder && (
              <span className="badge badge-neutral" style={{ fontSize: "0.6rem" }}>
                Step {String(tool.stepOrder).padStart(2, "0")}
              </span>
            )}
          </div>
          <p className="tool-description" style={{ marginTop: "0.25rem" }}>
            {tool.description}
          </p>
        </div>
      </div>

      {tool.locked ? (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "0.375rem",
            fontSize: "0.72rem",
            color: "var(--text-muted)",
            marginTop: "auto",
          }}
        >
          <LockIcon />
          {tool.unlockReason}
        </div>
      ) : tool.href ? (
        <Link
          href={tool.href}
          className="btn-primary"
          style={{
            fontSize: "0.78rem",
            padding: "0.45rem 0.875rem",
            alignSelf: "flex-start",
            marginTop: "auto",
            textDecoration: "none",
            display: "inline-flex",
            alignItems: "center",
            gap: "0.375rem",
          }}
          id={`open-${tool.key}`}
          aria-label={`Open ${tool.name}`}
          onClick={(e) => e.stopPropagation()}
        >
          Open <ArrowRightIcon />
        </Link>
      ) : (
        <button
          className="btn-primary"
          style={{
            fontSize: "0.78rem",
            padding: "0.45rem 0.875rem",
            alignSelf: "flex-start",
            marginTop: "auto",
            display: "inline-flex",
            alignItems: "center",
            gap: "0.375rem",
          }}
          id={`open-${tool.key}`}
          aria-label={`Open ${tool.name}`}
        >
          Open <ArrowRightIcon />
        </button>
      )}
    </div>
  );
}

// ─── Agency Track Progress ────────────────────────────────────────────────────

function AgencyTrack() {
  const agencyTools = TOOLS.filter((t) => t.category === "agency").sort(
    (a, b) => (a.stepOrder ?? 0) - (b.stepOrder ?? 0)
  );
  const completedCount = agencyTools.filter((t) => !t.locked).length;

  return (
    <div className="card animate-fade-up animate-delay-300" style={{ marginBottom: "2rem" }}>
      <div
        style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "1rem" }}
      >
        <div>
          <h2 style={{ fontSize: "0.9375rem", fontWeight: 700, color: "var(--text-primary)" }}>
            Agency Track
          </h2>
          <p style={{ fontSize: "0.75rem", color: "var(--text-muted)", marginTop: "0.125rem" }}>
            Complete steps sequentially to unlock the full agency toolkit
          </p>
        </div>
        <span className="badge badge-accent">
          {completedCount}/{agencyTools.length} unlocked
        </span>
      </div>

      {/* Progress bar */}
      <div className="progress-bar-track" style={{ marginBottom: "1rem" }}>
        <div
          className="progress-bar-fill"
          style={{ width: `${(completedCount / agencyTools.length) * 100}%` }}
        />
      </div>

      {/* Steps */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(5, 1fr)",
          gap: "0.5rem",
        }}
      >
        {agencyTools.map((tool) => {
          const isClickable = !tool.locked && Boolean(tool.href);
          const stepContent = (
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                gap: "0.375rem",
                textAlign: "center",
                cursor: isClickable ? "pointer" : "default",
              }}
            >
              <div
                className={`step-dot${!tool.locked ? " completed" : tool.stepOrder === completedCount + 1 ? " active" : ""}`}
              >
                {!tool.locked ? (
                  <CheckIcon />
                ) : (
                  String(tool.stepOrder).padStart(2, "0")
                )}
              </div>
              <span
                style={{
                  fontSize: "0.65rem",
                  fontWeight: 600,
                  color: !tool.locked ? "var(--accent-light)" : "var(--text-muted)",
                  lineHeight: 1.3,
                }}
              >
                {tool.name}
              </span>
            </div>
          );

          return isClickable ? (
            <Link key={tool.id} href={tool.href!} style={{ textDecoration: "none" }}>
              {stepContent}
            </Link>
          ) : (
            <div key={tool.id}>{stepContent}</div>
          );
        })}
      </div>
    </div>
  );
}

// ─── Credits Widget ───────────────────────────────────────────────────────────

function CreditsWidget() {
  return (
    <div
      className="card card-glow animate-fade-up animate-delay-200"
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: "1rem",
        marginBottom: "2rem",
        flexWrap: "wrap",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: "0.75rem" }}>
        <div
          style={{
            width: "2.5rem",
            height: "2.5rem",
            borderRadius: "50%",
            background: "linear-gradient(135deg, var(--accent), var(--accent-dark))",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            color: "#fff",
          }}
        >
          <SparkIcon />
        </div>
        <div>
          <div style={{ fontSize: "0.875rem", fontWeight: 700, color: "var(--text-primary)" }}>
            1,240 Build Credits
          </div>
          <div style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>
            AI Ads creative generation, AI Audit reports
          </div>
        </div>
      </div>
      <div style={{ display: "flex", gap: "0.625rem" }}>
        <button className="btn-secondary" style={{ fontSize: "0.8rem" }} id="buy-credits-btn">
          Buy Credits
        </button>
        <button className="btn-primary" style={{ fontSize: "0.8rem" }} id="buy-credits-primary-btn">
          <PlusIcon /> Top Up
        </button>
      </div>
    </div>
  );
}

// ─── Main Page ─────────────────────────────────────────────────────────────────

export default function AppsPage() {
  const [activeCategory, setActiveCategory] = useState<ToolCategory>("all");

  const filteredTools =
    activeCategory === "all"
      ? TOOLS
      : TOOLS.filter((t) => t.category === activeCategory);

  const categories: { id: ToolCategory; label: string; count: number }[] = [
    { id: "all", label: "All Tools", count: TOOLS.length },
    { id: "growth", label: "Growth", count: TOOLS.filter((t) => t.category === "growth").length },
    { id: "agency", label: "Agency Track", count: TOOLS.filter((t) => t.category === "agency").length },
  ];

  return (
    <>
      {/* Page Header */}
      <div className="page-header animate-fade-up">
        <h1 className="page-title">Apps Dashboard</h1>
        <p className="page-subtitle">
          Your white-label business suite — all tools in one place
        </p>
      </div>

      {/* Metrics Row */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
          gap: "1rem",
          marginBottom: "2rem",
        }}
      >
        {METRICS.map((m, i) => (
          <MetricCard
            key={m.label}
            {...m}
            delay={`animate-delay-${(i + 1) * 100}`}
          />
        ))}
      </div>

      {/* Credits Widget */}
      <CreditsWidget />

      {/* Agency Track */}
      <AgencyTrack />

      {/* Category Filter + Tools Grid */}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "1rem", flexWrap: "wrap", gap: "0.75rem" }}>
        <div className="cat-tabs" role="tablist" aria-label="Tool categories">
          {categories.map((c) => (
            <button
              key={c.id}
              className={`cat-tab${activeCategory === c.id ? " active" : ""}`}
              role="tab"
              aria-selected={activeCategory === c.id}
              id={`tab-${c.id}`}
              onClick={() => setActiveCategory(c.id)}
            >
              {c.label}{" "}
              <span
                style={{
                  opacity: 0.7,
                  fontSize: "0.65rem",
                  marginLeft: "0.2rem",
                }}
              >
                ({c.count})
              </span>
            </button>
          ))}
        </div>

        <div style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>
          {filteredTools.filter((t) => !t.locked).length} of {filteredTools.length} unlocked
        </div>
      </div>

      {/* Tool Grid */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fill, minmax(280px, 1fr))",
          gap: "1rem",
        }}
        role="tabpanel"
        aria-labelledby={`tab-${activeCategory}`}
      >
        {filteredTools.map((tool, i) => (
          <ToolCard
            key={tool.id}
            tool={tool}
            delay={`animate-delay-${Math.min((i + 1) * 100, 500)}`}
          />
        ))}
      </div>

      {/* Bottom spacer */}
      <div style={{ height: "3rem" }} />
    </>
  );
}
