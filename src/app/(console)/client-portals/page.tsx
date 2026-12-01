"use client";

// Apps → Client Portals (plan §4.1, §5): the agency console — portal cards,
// creation wizard, snapshot management, credits/billing and the audit trail.

import Link from "next/link";
import { BinPanel } from "@/components/client-portals/bin-panel";
import { useCallback, useEffect, useState } from "react";
import { toast } from "@/components/pipeline/ui";
import { fetchOverview, listPortals, type OverviewResponse } from "@/components/client-portals/api";
import { CreateWizard } from "@/components/client-portals/create-wizard";
import { EditDetailsModal } from "@/components/client-portals/edit-details-modal";
import { BillingPanel, LogsPanel, SnapshotsPanel } from "@/components/client-portals/panels";
import { PortalCardView } from "@/components/client-portals/portal-card";
import type { PortalCard } from "@/lib/client-portals/types";

const TABS = ["Portals", "Snapshots", "Billing & Credits", "Notifications", "Audit", "Bin"] as const;
type Tab = (typeof TABS)[number];

export default function ClientPortalsPage() {
  const [portals, setPortals] = useState<PortalCard[] | null>(null);
  const [bin, setBin] = useState<PortalCard[]>([]);
  const [overview, setOverview] = useState<OverviewResponse | null>(null);
  const [tab, setTab] = useState<Tab>("Portals");
  const [wizardOpen, setWizardOpen] = useState(false);
  const [editing, setEditing] = useState<PortalCard | null>(null);

  const refresh = useCallback(() => {
    listPortals()
      .then((res) => {
        setPortals(res.portals.filter((p) => !p.storeOnly)); // Online Stores live under Apps → Online Store
        setBin((res.bin ?? []).filter((p) => !p.storeOnly));
      })
      .catch(() => setPortals([]));
    fetchOverview()
      .then(setOverview)
      .catch(() => setOverview(null));
  }, []);

  useEffect(refresh, [refresh]);

  const portalNames: Record<string, string> = {};
  for (const p of portals ?? []) portalNames[p.id] = p.businessName;

  const active = (portals ?? []).filter((p) => p.status === "active").length;
  const dueCount = (portals ?? []).filter((p) => p.displayState.startsWith("due") || p.displayState === "frozen").length;

  return (
    <div>
      <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: "1rem", flexWrap: "wrap" }}>
        <div style={{ display: "flex", alignItems: "flex-start", gap: "0.75rem", minWidth: 0 }}>
          <Link
            href="/apps"
            aria-label="Back to Apps"
            title="Back to Apps"
            style={{
              width: "34px",
              height: "34px",
              borderRadius: "50%",
              background: "var(--bg-elevated)",
              border: "1px solid var(--border)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              color: "var(--text-primary)",
              fontSize: "1rem",
              flexShrink: 0,
            }}
          >
            ←
          </Link>
          <div>
            <h1 className="page-title">Client Portals</h1>
            <p className="page-subtitle">
              Branded portals for your client businesses — customer shop, private owner dashboard, WhatsApp store and an
              installable business app.
            </p>
          </div>
        </div>
        <button type="button" id="new-client-portal" className="btn-primary" onClick={() => setWizardOpen(true)}>
          + New Client Portal
        </button>
      </div>

      {/* Metric cards */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: "0.85rem", margin: "1.15rem 0" }}>
        <div className="metric-card">
          <div className="metric-value">{portals ? portals.length : "—"}</div>
          <div className="metric-label">Total portals</div>
        </div>
        <div className="metric-card">
          <div className="metric-value" style={{ color: "var(--green-400)" }}>{portals ? active : "—"}</div>
          <div className="metric-label">Active</div>
        </div>
        <div className="metric-card">
          <div className="metric-value" style={{ color: dueCount > 0 ? "var(--yellow-400)" : undefined }}>{portals ? dueCount : "—"}</div>
          <div className="metric-label">Due / Frozen</div>
        </div>
        <div className="metric-card">
          <div className="metric-value">{overview ? overview.creditBalance.toLocaleString("en-IN") : "—"}</div>
          <div className="metric-label">Build Credits</div>
        </div>
      </div>

      <div className="cat-tabs">
        {TABS.map((t) => (
          <button key={t} type="button" className={`cat-tab ${tab === t ? "active" : ""}`} onClick={() => setTab(t)}>
            {t}{t === "Bin" && bin.length > 0 ? ` (${bin.length})` : ""}
          </button>
        ))}
      </div>

      <div style={{ marginTop: "1rem" }}>
        {tab === "Portals" ? (
          portals === null ? (
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(340px, 1fr))", gap: "0.9rem" }}>
              <div className="skeleton" style={{ height: 320 }} />
              <div className="skeleton" style={{ height: 320 }} />
            </div>
          ) : portals.length === 0 ? (
            <div className="card" style={{ padding: "2.25rem", textAlign: "center" }}>
              <div style={{ fontSize: "2rem" }}>🏢</div>
              <div style={{ fontSize: "0.95rem", fontWeight: 700, color: "var(--text-primary)", marginTop: "0.5rem" }}>
                No client portals yet
              </div>
              <div style={{ fontSize: "0.78rem", color: "var(--text-secondary)", marginTop: "0.35rem", maxWidth: 420, marginInline: "auto" }}>
                Create one in under 5 minutes: pick a snapshot, find the business address, fill in the details — you&apos;ll get
                the shop link, the private owner link and the access code immediately.
              </div>
              <button type="button" className="btn-primary" style={{ marginTop: "1rem" }} onClick={() => setWizardOpen(true)}>
                + New Client Portal
              </button>
            </div>
          ) : (
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(360px, 1fr))", gap: "0.9rem" }}>
              {portals.map((p) => (
                <PortalCardView
                  key={p.id}
                  card={p}
                  onEdit={(card) => setEditing(card)}
                  onRemoved={(id) => setPortals((cur) => (cur ? cur.filter((x) => x.id !== id) : cur))}
                  onChanged={(next, message) => {
                    if (message) toast(message, "info");
                    refresh();
                    if (next) setEditing((cur) => (cur && cur.id === next.id ? next : cur));
                  }}
                />
              ))}
            </div>
          )
        ) : null}

        {tab === "Bin" ? <BinPanel bin={bin} onChanged={refresh} /> : null}
        {tab === "Snapshots" ? <SnapshotsPanel /> : null}
        {tab === "Billing & Credits" ? <BillingPanel onChanged={refresh} /> : null}
        {tab === "Notifications" ? <LogsPanel kind="notifications" overview={overview} portalNames={portalNames} /> : null}
        {tab === "Audit" ? <LogsPanel kind="audit" overview={overview} portalNames={portalNames} /> : null}
      </div>

      {wizardOpen ? (
        <CreateWizard
          onClose={() => setWizardOpen(false)}
          onCreated={() => {
            setWizardOpen(false);
            refresh();
          }}
        />
      ) : null}

      {editing ? (
        <EditDetailsModal
          card={editing}
          onClose={() => setEditing(null)}
          onSaved={(next) => {
            setEditing(null);
            refresh();
            void next;
          }}
        />
      ) : null}
    </div>
  );
}
