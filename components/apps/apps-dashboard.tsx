"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo } from "react";
import { useDashboardMetrics } from "@/components/nav/use-dashboard-metrics";
import { useUnlockFacts } from "@/components/nav/use-unlock-facts";
import { BuyCreditsButtons } from "@/components/credits/buy-credits";
import { formatCredits, useCredits } from "@/components/credits/use-credits";
import { APPS, isUnlocked, type UnlockFacts } from "@/lib/nav/registry";
import { ToolIcon, toolTint } from "./tool-visuals";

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
  comingSoon?: boolean;
}

// ─── Tools (from the shared registry, lib/nav/registry.ts) ─────────────────

function makeTools(facts: UnlockFacts): Tool[] {
  return APPS.map((a) => ({
    id: a.id,
    key: a.key,
    name: a.name,
    description: a.description,
    icon: a.emoji,
    category: a.category,
    stepOrder: a.stepOrder,
    locked: !isUnlocked(a, facts),
    unlockReason: a.unlockReason,
    href: a.comingSoon ? undefined : a.href,
    comingSoon: a.comingSoon,
  }));
}

// ─── Stats / Metrics ──────────────────────────────────────────────────────────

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
        style={{ color: positive ? "var(--green-400)" : "var(--text-muted)" }}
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
        background: `linear-gradient(160deg, color-mix(in srgb, ${toolTint(tool.key)} 9%, var(--bg-panel)), var(--bg-panel) 70%)`,
        borderColor: `color-mix(in srgb, ${toolTint(tool.key)} 18%, var(--border))`,
        minHeight: "12rem",
      }}
    >
      {tool.locked && <LockIcon />}

      <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: "0.5rem" }}>
        <ToolIcon toolKey={tool.key} />
        <div style={{ display: "flex", alignItems: "center", gap: "0.35rem", flexWrap: "wrap", justifyContent: "flex-end" }}>
          {tool.stepOrder ? (
            <span className="badge badge-neutral" style={{ fontSize: "0.6rem", color: toolTint(tool.key), background: `color-mix(in srgb, ${toolTint(tool.key)} 12%, transparent)` }}>
              Step {String(tool.stepOrder).padStart(2, "0")}
            </span>
          ) : null}
          <span className="badge badge-neutral" style={{ fontSize: "0.6rem" }}>{tool.category === "agency" ? "Agency" : "Growth"}</span>
        </div>
      </div>
      <div style={{ minWidth: 0 }}>
        <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
          <span className="tool-name" style={{ fontSize: "1.05rem", fontWeight: 700 }}>{tool.name}</span>
          {tool.locked ? <span className="badge badge-neutral" style={{ fontSize: "0.55rem", letterSpacing: "0.06em" }}>LOCKED</span> : null}
        </div>
        <p className="tool-description" style={{ marginTop: "0.35rem" }}>{tool.description}</p>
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
        <div
          className="tool-open-btn"
          id={`open-${tool.key}`}
          style={{
            color: toolTint(tool.key),
          }}
        >
          Open <span>→</span>
        </div>
      ) : (
        <span className="badge badge-neutral" style={{ alignSelf: "flex-start", marginTop: "auto", fontSize: "0.7rem" }} id={`open-${tool.key}`}>
          Coming soon
        </span>
      )}
    </div>
  );
}

// ─── Agency Track Progress ────────────────────────────────────────────────────

function AgencyTrack({ tools }: { tools: Tool[] }) {
  const agencyTools = tools.filter((t) => t.category === "agency").sort(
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
  const { info } = useCredits();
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
            color: "var(--white)",
          }}
        >
          <SparkIcon />
        </div>
        <div>
          <div style={{ fontSize: "0.875rem", fontWeight: 700, color: "var(--text-primary)" }}>
            {formatCredits(info)} Build Credits
          </div>
          <div style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>
            AI Ads creative generation, AI Audit reports
          </div>
        </div>
      </div>
      <BuyCreditsButtons info={info} />
    </div>
  );
}

// ─── Main Page ─────────────────────────────────────────────────────────────────

export default function AppsDashboard() {
  const [activeCategory, setActiveCategory] = useState<ToolCategory>("all");
  const facts = useUnlockFacts();
  const METRICS = useDashboardMetrics();
  const TOOLS = useMemo(() => makeTools(facts), [facts]);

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
      <AgencyTrack tools={TOOLS} />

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
