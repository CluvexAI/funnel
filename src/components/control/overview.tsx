"use client";

import Link from "next/link";
import { Metric, PageHead, useApi } from "./ui";

interface Overview {
  counts: { resellers: number; trial: number; paid: number; expired: number; suspended: number; held: number; trialsEnding: number; lowCredits: number; newApplications: number; portals: number };
  companyCredits: number;
  usageToday: Record<string, number>;
  attention: { kind: string; text: string; href: string }[];
}

const ICON: Record<string, string> = { applications: "📝", "trial-ending": "⏳", "low-credits": "🪙", quota: "🚦", held: "⛔" };

/** The admin's home: reseller health at a glance and the things that need a decision. Different from the reseller's Apps dashboard. */
export function AdminOverview() {
  const { data, error } = useApi<Overview>("/api/control/overview");
  const c = data?.counts;
  return (
    <>
      <PageHead title="Admin Control Center" subtitle="Every reseller, their clients and their tools, in one place.">
        <Link className="btn-secondary" href="/control/accounts" style={{ fontSize: "0.8rem" }}>Accounts</Link>
        <Link className="btn-primary" href="/apps" style={{ fontSize: "0.8rem" }}>Open my tools</Link>
      </PageHead>
      {error ? <div className="card" role="alert">{error}</div> : null}

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: "1rem", marginBottom: "1.5rem" }}>
        <Metric label="Resellers" value={c?.resellers ?? "…"} hint={c ? `${c.trial} trial · ${c.paid} paid` : undefined} />
        <Metric label="Expired" value={c?.expired ?? "…"} hint="Need renewing" />
        <Metric label="Paused or blocked" value={c?.held ?? "…"} tone={c && c.held ? "var(--red-400)" : undefined} />
        <Metric label="Trials ending in 7 days" value={c?.trialsEnding ?? "…"} />
        <Metric label="Low credits" value={c?.lowCredits ?? "…"} />
        <Metric label="Client portals" value={c?.portals ?? "…"} hint="Across all resellers" />
        <Metric label="Company credits" value={data?.companyCredits ?? "…"} hint="Platform pool" />
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: "1rem" }}>
        <div className="card">
          <h2 style={{ fontSize: "0.95rem", fontWeight: 700, marginBottom: "0.75rem" }}>Needs you</h2>
          {data && data.attention.length === 0 ? <p style={{ color: "var(--text-muted)", margin: 0 }}>Nothing needs you right now.</p> : null}
          <div style={{ display: "flex", flexDirection: "column", gap: "0.5rem" }}>
            {data?.attention.map((a, i) => (
              <Link key={i} href={a.href} style={{ display: "flex", gap: "0.6rem", alignItems: "center", padding: "0.55rem 0.7rem", border: "1px solid var(--border)", borderRadius: "var(--radius-md)", color: "var(--text-secondary)", fontSize: "0.82rem" }}>
                <span aria-hidden="true">{ICON[a.kind] ?? "•"}</span><span>{a.text}</span>
              </Link>
            ))}
          </div>
        </div>

        <div className="card">
          <h2 style={{ fontSize: "0.95rem", fontWeight: 700, marginBottom: "0.75rem" }}>Today&apos;s usage across resellers</h2>
          {data && Object.keys(data.usageToday).length === 0 ? <p style={{ color: "var(--text-muted)", margin: 0 }}>No metered tool has been used today.</p> : null}
          {data ? Object.entries(data.usageToday).map(([tool, n]) => (
            <div key={tool} style={{ display: "flex", justifyContent: "space-between", padding: "0.4rem 0", borderBottom: "1px solid var(--border)", fontSize: "0.85rem" }}>
              <span style={{ color: "var(--text-secondary)" }}>{tool}</span><b>{n}</b>
            </div>
          )) : null}
        </div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))", gap: "0.75rem", marginTop: "1.5rem" }}>
        {[["/control/accounts", "Accounts", "Search, block, extend, grant credits"], ["/control/offers", "Reseller Offers", "Batch offers, credit bundles & software access"], ["/control/portals", "Client Portals", "All portals, all resellers"], ["/control/courses", "Courses", "Academies and owners"], ["/control/webinars", "Webinars", "Evergreen webinars and owners"], ["/control/tools", "Apps and tools", "Records per owner"], ["/control/credits", "Credits", "Balances, ledger, prices"], ["/control/plans", "Plans and limits", "Trial and Active presets"], ["/control/agents", "AI agents", "Roles, skills, tiers, tests and versions"], ["/control/omniroute", "OmniRoute", "Backup model route for every agent"], ["/control/ruflo", "Ruflo", "Agent service and AI Coding Agent rules"], ["/control/platform-demo", "Platform Demo", "The demo video on every reseller dashboard"], ["/control/audit", "Audit log", "Every admin action"]].map(([href, t, d]) => (
          <Link key={href} href={href} className="card" style={{ display: "block" }}>
            <b style={{ color: "var(--text-primary)" }}>{t}</b>
            <p style={{ margin: "0.25rem 0 0", fontSize: "0.78rem", color: "var(--text-muted)" }}>{d}</p>
          </Link>
        ))}
      </div>
    </>
  );
}
