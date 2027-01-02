"use client";

import Link from "next/link";
import { useState } from "react";
import { PageHead, StatusBadge } from "@/components/control/ui";
import { TABS, useProfile, usd, type TabId } from "./shared";
import { GuardrailsTab, InstructionsTab, MemoryFilesTab, RoleTab, SkillsTab, TiersTab, WorkspaceTab } from "./tabs-config";
import { RulesTab } from "./policy-panel";
import { DutiesTab } from "./duties-panel";
import { OutputTab } from "./output-panel";
import { ConnectorsTab, MemoryTab, PerformanceTab, SchedulingTab, TestingTab } from "./tabs-ops";
import { DecisionTab } from "./decision-panel";
import { LongTasksTab } from "./long-tasks-panel";
import { ProactivityTab } from "./proactivity-panel";
import { NotifyTab } from "./notify-panel";
import { TalkTab } from "./talk-panel";
import { SkillLibraryTab } from "./skills-panel";
import { ImproveTab, LearnTab, ReviewTab } from "./tabs-review";

/** One agent's profile: 17 tabs. Edits go to a draft; Review publishes. */
export function AgentProfileScreen({ slug }: { slug: string }) {
  const a = useProfile(slug);
  const [tab, setTab] = useState<TabId>("skills");
  const p = a.profile;

  if (!p) {
    return (
      <>
        <Link href="/control/agents" style={{ fontSize: "0.8rem" }}>← All agents</Link>
        <p style={{ marginTop: "1rem", color: a.error ? "var(--red-400)" : "var(--text-muted)" }} role={a.error ? "alert" : "status"}>{a.error || "Loading…"}</p>
      </>
    );
  }

  const props = { p, a };
  const badge = (id: TabId): number => (id === "review" ? p.approvals.filter((x) => x.status === "pending").length + (p.draft ? 1 : 0) : id === "improve" ? p.suggestions.filter((s) => s.status === "pending").length : 0);

  return (
    <>
      <Link href="/control/agents" style={{ fontSize: "0.8rem", display: "inline-block", marginBottom: "0.5rem" }}>← All agents</Link>
      <PageHead title={p.agent.name} subtitle={`${p.agent.classLabel} · ${p.agent.summary}`}>
        <StatusBadge value={p.agent.status} />
        <button className="btn-secondary" onClick={() => void a.act({ action: "status", status: p.agent.status === "active" ? "paused" : "active" }, p.agent.status === "active" ? "Agent paused." : "Agent resumed.")}>{p.agent.status === "active" ? "Pause" : "Resume"}</button>
      </PageHead>

      <p style={{ fontSize: "0.74rem", color: "var(--text-muted)", margin: "-0.5rem 0 1rem" }}>
        {p.live ? `Live: v${p.live.n}` : "Nothing published yet: the built-in prompt is used"}
        {p.draft ? ` · Draft v${p.draft.n} waiting` : ""} · {p.agent.wired ? "Reads this config at run time" : "Registered, but its code does not read this config yet"} · Spend this month {usd(p.performance.spendMonthUsd)}
      </p>

      <section className="card" aria-label="Backend connection" style={{ marginBottom: "1rem", padding: "0.85rem 1rem" }}>
        <div style={{ display: "flex", justifyContent: "space-between", gap: "0.75rem", flexWrap: "wrap", alignItems: "baseline" }}>
          <b style={{ fontSize: "0.82rem" }}>Connected to the backend</b>
          <span className={`badge ${p.wiring.allExist && p.wiring.connectedFiles > 0 ? "badge-success" : "badge-danger"}`}>
            {p.wiring.allExist && p.wiring.connectedFiles > 0 ? `${p.wiring.connectedFiles} of ${p.wiring.files.length} files call this config` : "Not connected"}
          </span>
        </div>
        <ul style={{ margin: "0.5rem 0 0", padding: 0, listStyle: "none", fontSize: "0.74rem", lineHeight: 1.7 }}>
          {p.wiring.files.map((f) => (
            <li key={f.path} style={{ display: "flex", gap: "0.5rem", alignItems: "center" }}>
              <span style={{ color: f.exists ? "var(--green-400)" : "var(--red-400)" }} aria-hidden>{f.exists ? "●" : "○"}</span>
              <code>{f.path}</code>
              <span style={{ color: "var(--text-muted)" }}>{!f.exists ? "file not found" : f.connected ? "reads this config" : "part of the agent"}</span>
            </li>
          ))}
        </ul>
        {p.wiring.reads.length ? (
          <p style={{ fontSize: "0.72rem", color: "var(--text-muted)", margin: "0.55rem 0 0", lineHeight: 1.6 }}>
            This page controls: {p.wiring.reads.join(" · ")}. Changes take effect on the agent&apos;s next run, with no deploy.
          </p>
        ) : null}
      </section>

      {p.conformance ? (
        <section className="card" aria-label="Conformance" style={{ marginBottom: "1rem", padding: "0.85rem 1rem" }}>
          <div style={{ display: "flex", justifyContent: "space-between", gap: "0.75rem", flexWrap: "wrap", alignItems: "baseline" }}>
            <b style={{ fontSize: "0.82rem" }}>Skill, memory and instructions conform</b>
            <span className={`badge ${p.conformance.status === "pass" ? "badge-success" : p.conformance.status === "warn" ? "badge-warning" : "badge-danger"}`}>
              {p.conformance.status === "pass" ? "All checks pass" : `${p.conformance.fail} failing · ${p.conformance.warn} to review`}
            </span>
          </div>
          <ul style={{ margin: "0.5rem 0 0", padding: 0, listStyle: "none", fontSize: "0.74rem", lineHeight: 1.7 }}>
            {p.conformance.checks.map((c) => (
              <li key={c.id} style={{ display: "flex", gap: "0.5rem", alignItems: "baseline" }}>
                <span aria-label={c.status} style={{ color: c.status === "pass" ? "var(--green-400)" : c.status === "warn" ? "var(--yellow-400)" : "var(--red-400)", width: 12 }}>{c.status === "pass" ? "●" : c.status === "warn" ? "▲" : "✕"}</span>
                <b style={{ minWidth: 110 }}>{c.label}</b>
                <span style={{ color: "var(--text-muted)" }}>{c.detail}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <div role="tablist" aria-label="Agent settings" style={{ display: "flex", gap: "0.3rem", flexWrap: "wrap", borderBottom: "1px solid var(--border)", marginBottom: "1.25rem", paddingBottom: "0.5rem" }}>
        {TABS.map((t) => {
          const n = badge(t.id);
          return (
            <button key={t.id} role="tab" aria-selected={tab === t.id} className={tab === t.id ? "btn-primary" : "btn-secondary"} style={{ fontSize: "0.76rem", padding: "0.3rem 0.75rem" }} onClick={() => setTab(t.id)}>
              {t.label}{n ? ` (${n})` : ""}
            </button>
          );
        })}
      </div>

      {/* key: remount on agent change or after a reload creates a new version, so forms re-seed from the saved values */}
      <div key={`${p.agent.slug}:${tab}:${p.live?.n ?? 0}:${p.draft?.n ?? 0}:${p.draft?.createdAt ?? 0}`}>
        {tab === "skills" ? <SkillsTab {...props} /> : null}
        {tab === "role" ? <RoleTab {...props} /> : null}
        {tab === "instructions" ? <InstructionsTab {...props} /> : null}
        {tab === "workspace" ? <WorkspaceTab {...props} /> : null}
        {tab === "guardrails" ? <GuardrailsTab {...props} /> : null}
        {tab === "rules" ? <RulesTab {...props} /> : null}
      {tab === "duties" ? <DutiesTab {...props} /> : null}
        {tab === "output" ? <OutputTab {...props} /> : null}
        {tab === "tiers" ? <TiersTab {...props} /> : null}
        {tab === "connectors" ? <ConnectorsTab {...props} /> : null}
        {tab === "decision" ? <DecisionTab {...props} /> : null}
        {tab === "proactivity" ? <ProactivityTab {...props} /> : null}
        {tab === "talk" ? <TalkTab {...props} /> : null}
        {tab === "notifications" ? <NotifyTab {...props} /> : null}
        {tab === "long-tasks" ? <LongTasksTab {...props} /> : null}
        {tab === "skill-library" ? <SkillLibraryTab {...props} /> : null}
        {tab === "memory" ? <><MemoryTab {...props} /><MemoryFilesTab {...props} /></> : null}
        {tab === "scheduling" ? <SchedulingTab {...props} /> : null}
        {tab === "testing" ? <TestingTab {...props} /> : null}
        {tab === "performance" ? <PerformanceTab {...props} /> : null}
        {tab === "learn" ? <LearnTab {...props} /> : null}
        {tab === "improve" ? <ImproveTab {...props} /> : null}
        {tab === "review" ? <ReviewTab {...props} /> : null}
      </div>
    </>
  );
}
