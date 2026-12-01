"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useMemo } from "react";
import { useDashboardMetrics } from "@/components/nav/use-dashboard-metrics";
import { useUnlockFacts } from "@/components/nav/use-unlock-facts";
import { useMe } from "@/components/auth/use-me";
import { BuyCreditsButtons } from "@/components/credits/buy-credits";
import { formatCredits, useCredits } from "@/components/credits/use-credits";
import { APPS, isUnlocked, type UnlockFacts } from "@/lib/nav/registry";
import { LIBRARY_TOOLS, groupName, isLibraryToolOpen } from "@/lib/tool-library/catalogue";
import { LockIcon, ToolCard, type Tool } from "./tool-card";

// ─── Types ───────────────────────────────────────────────────────────────────

type ToolCategory = "all" | "growth" | "agency";


// ─── Tools (from the shared registry, lib/nav/registry.ts) ─────────────────

function makeTools(facts: UnlockFacts): Tool[] {
  // Payments & Billing lives under Settings → Payments, not on the Apps page.
  return APPS.filter((a) => a.key !== "payments").map((a) => ({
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

// ─── White-label client ──────────────────────────────────────────────────────

interface ClientMe { tools?: string[]; businessName: string; clientName: string; appKeys: string[]; poweredBy?: boolean; brand: { name: string; whatsapp: string; phone: string; email: string; website: string; address?: string } }

function ClientHelp({ brand, businessName, poweredBy }: { brand: ClientMe["brand"]; businessName: string; poweredBy: boolean }) {
  const wa = brand.whatsapp.replace(/\D/g, "");
  const links = [wa ? ["WhatsApp", `https://wa.me/${wa}`] : null, brand.phone ? ["Call", `tel:${brand.phone.replace(/[^\d+]/g, "")}`] : null, brand.email ? ["Email", `mailto:${brand.email}`] : null, brand.website ? ["Website", brand.website] : null].filter((l): l is string[] => !!l);
  // "Powered by": the provider's name, address and contact details, for more help. Shown only when the provider switched it on for this client.
  const site = /^https:\/\//i.test(brand.website) ? brand.website : "";
  type Row = [string, React.ReactNode];
  const rows = ([
    brand.address ? ["Address", brand.address] : null,
    brand.phone ? ["Phone", <a key="p" href={`tel:${brand.phone.replace(/[^\d+]/g, "")}`} style={{ color: "var(--accent-light)" }}>{brand.phone}</a>] : null,
    wa ? ["WhatsApp", <a key="w" href={`https://wa.me/${wa}`} target="_blank" rel="noreferrer" style={{ color: "var(--accent-light)" }}>{brand.whatsapp}</a>] : null,
    brand.email ? ["Email", <a key="e" href={`mailto:${brand.email}`} style={{ color: "var(--accent-light)" }}>{brand.email}</a>] : null,
    site ? ["Website", <a key="s" href={site} target="_blank" rel="noopener noreferrer" style={{ color: "var(--accent-light)" }}>{site.replace(/^https:\/\//i, "")}</a>] : null,
  ] as (Row | null)[]).filter((r): r is Row => !!r);
  if (poweredBy) {
    return (
      <div className="card" id="powered-by" style={{ marginTop: "2rem" }}>
        <div style={{ fontSize: "0.7rem", letterSpacing: "0.08em", textTransform: "uppercase", color: "var(--text-muted)" }}>Powered by</div>
        <div style={{ fontWeight: 800, fontSize: "1.05rem", margin: "0.15rem 0 0.2rem" }}>{brand.name}</div>
        <p style={{ fontSize: "0.8rem", color: "var(--text-muted)", margin: "0 0 0.7rem" }}>For more assistance, contact us:</p>
        {rows.length ? (
          <dl style={{ display: "grid", gridTemplateColumns: "max-content 1fr", gap: "0.3rem 1rem", margin: 0, fontSize: "0.82rem" }}>
            {rows.map(([k, v]) => <div key={k} style={{ display: "contents" }}><dt style={{ color: "var(--text-muted)" }}>{k}</dt><dd style={{ margin: 0, overflowWrap: "anywhere" }}>{v}</dd></div>)}
          </dl>
        ) : <p style={{ fontSize: "0.8rem", color: "var(--text-muted)", margin: 0 }}>Contact details will appear here.</p>}
        <p style={{ fontSize: "0.7rem", color: "var(--text-muted)", marginTop: "0.8rem" }}>© {new Date().getFullYear()} {businessName}</p>
      </div>
    );
  }
  return (
    <div className="card" style={{ marginTop: "2rem" }}>
      <div style={{ fontWeight: 700 }}>Need a hand?</div>
      <p style={{ fontSize: "0.8rem", color: "var(--text-muted)", margin: "0.25rem 0 0.6rem" }}>Your account manager is one message away.</p>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>{links.map(([l, h]) => <a key={l} className="btn btn-secondary" href={h} target="_blank" rel="noreferrer">{l}</a>)}</div>
      <p style={{ fontSize: "0.7rem", color: "var(--text-muted)", marginTop: "0.8rem" }}>© {new Date().getFullYear()} {businessName}</p>
    </div>
  );
}

// ─── Main Page ─────────────────────────────────────────────────────────────────

export default function AppsDashboard() {
  const [activeCategory, setActiveCategory] = useState<ToolCategory>("all");
  const facts = useUnlockFacts();
  const METRICS = useDashboardMetrics();
  const me = useMe();
  const isClient = !!me?.clientOf;
  // A white-label client sees only the tools its provider gave it; a reseller sees whether the Tool Library add-on is on for them.
  const [client, setClient] = useState<ClientMe | null>(null);
  const [wlEnabled, setWlEnabled] = useState(false);
  useEffect(() => {
    if (!me) return;
    if (me.clientOf) { fetch("/api/wl/me", { cache: "no-store" }).then((r) => r.json()).then((j: { me?: ClientMe }) => setClient(j.me ?? null)).catch(() => undefined); return; }
    if (me.kind === "reseller") fetch("/api/white-label/overview", { cache: "no-store" }).then((r) => r.json()).then((j: { enabled?: boolean }) => setWlEnabled(j.enabled === true)).catch(() => undefined);
  }, [me]);
  const ALL_TOOLS = useMemo(() => makeTools(facts), [facts]);
  const TOOLS = useMemo(() => {
    if (!isClient) return ALL_TOOLS;
    const apps = ALL_TOOLS.filter((t) => client?.appKeys.includes(t.key)).map((t) => ({ ...t, locked: false, category: "growth" as const, stepOrder: undefined }));
    // Tool Library tools the provider gave this client (they are not in the Apps registry, so they are added here).
    const library: Tool[] = LIBRARY_TOOLS.filter((t) => isLibraryToolOpen(t) && client?.tools?.includes(t.key)).map((t) => ({
      id: `lib-${t.key}`, key: t.key, name: t.name, description: t.tagline, icon: "", category: "growth" as const, locked: false, href: t.href, newTab: t.newTab, badge: groupName(t.group),
    }));
    return [...apps, ...library];
  }, [isClient, client, ALL_TOOLS]);

  const filteredTools =
    activeCategory === "all"
      ? TOOLS
      : TOOLS.filter((t) => t.category === activeCategory);

  const categories: { id: ToolCategory; label: string; count: number }[] = [
    { id: "all", label: "All Apps", count: TOOLS.length },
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
        {/* A client has no reselling earnings: that tile is the reseller's own. */}
        {METRICS.filter((m) => !(isClient && m.label === "Total Earned")).map((m, i) => (
          <MetricCard
            key={m.label}
            {...m}
            delay={`animate-delay-${(i + 1) * 100}`}
          />
        ))}
      </div>

      {/* Credits and the agency track are the reseller's own: a client has neither. */}
      {isClient ? null : <CreditsWidget />}
      {isClient ? null : <AgencyTrack tools={TOOLS} />}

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

      {/* Client Accounts: tools for selling to clients under the reseller's own brand. Locked until the ₹59K plan. */}
      {isClient || me?.kind !== "reseller" ? null : (
      <section aria-labelledby="client-accounts-title" style={{ marginTop: "2.25rem" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "0.6rem", flexWrap: "wrap" }}>
          <h2 id="client-accounts-title" style={{ fontSize: "1.25rem", fontWeight: 800, color: "var(--text-primary)", margin: 0 }}>Client Accounts</h2>
          <span className="badge badge-neutral" style={{ fontSize: "0.6rem", letterSpacing: "0.06em", display: "inline-flex", alignItems: "center", gap: 4 }}>
            {wlEnabled ? null : <span style={{ width: 12, height: 12, display: "inline-flex" }}><LockIcon /></span>} ₹59K PLAN
          </span>
        </div>
        <p style={{ fontSize: "0.85rem", color: "var(--text-muted)", margin: "0.25rem 0 0.9rem" }}>Sell your tools to clients under your own brand.</p>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(280px, 1fr))", gap: "1rem" }}>
          <ToolCard
            delay="animate-delay-100"
            tool={{
              id: "client-tool-library", key: "tool-library", name: "Tool Library", icon: "🧰", category: "agency", locked: false, href: "/tool-library",
              description: "AI tools coming soon, plus white-label accounts for your clients.",
              badge: "Clients",
            }}
          />
          <ToolCard
            delay="animate-delay-200"
            tool={{
              id: "client-white-label", key: "white-label", name: "White Label", icon: "🏷️", category: "agency", locked: false, href: "/tool-library?tab=clients",
              description: "Add your clients under your own brand and choose exactly which apps and tools each one can use.",
              badge: "White Label",
            }}
          />
        </div>
      </section>
      )}

      {isClient && client ? <ClientHelp brand={client.brand} businessName={client.businessName || client.clientName || "My business"} poweredBy={client.poweredBy !== false} /> : null}

      {/* Bottom spacer */}
      <div style={{ height: "3rem" }} />
    </>
  );
}
