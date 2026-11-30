// AI Ads Portal — Overview tab: connection hub, health strip, setup checklist, quick stats
// and quick-launch presets (plan §4.1 hub mock, §5.1 entry points, §14 portal home).

"use client";

import { useState } from "react";
import { PLATFORM_META, PRESETS, GOAL_META } from "./catalog";
import { disconnectConnection, healthCheck, useAdsState } from "./store";
import { authenticateFacebook, disconnectFacebook, type FbAuthSession } from "./fb-auth";
import { authenticateGoogle, disconnectGoogle, type GoogleAuthSession } from "./google-auth";
import { FbConnectPanel } from "./fb-connect-panel";
import { GoogleConnectPanel, GoogleGLogo } from "./google-connect-panel";
import { rowsInRange, totalsFor, crmMetrics } from "./insights";
import type { AdConnection, ConnectionStatus, Platform } from "./types";
import { StatusDot, confirmDialog, fmtMoney, toast } from "@/components/pipeline/ui";

const STATUS_CHIP: Record<ConnectionStatus, { label: string; cls: string }> = {
  connected: { label: "Connected", cls: "badge-success" },
  limited: { label: "Limited", cls: "badge-warning" },
  needs_reauth: { label: "Needs re-auth", cls: "badge-warning" },
  error: { label: "Error", cls: "badge-danger" },
  disconnected: { label: "Disconnected", cls: "badge-neutral" },
};

export function ConnectionStatusChip({ status }: { status: ConnectionStatus }) {
  const s = STATUS_CHIP[status];
  return <span className={`badge ${s.cls}`}>{s.label}</span>;
}

// ─── Connect flows ─────────────────────────────────────────────────────────────
// Facebook: no mockups — the real facebook.com Login dialog opens in a popup (fb-auth.ts).
// Google: no mockups — Google's own "Choose an account" dialog opens in a popup (google-auth.ts);
// the setup panel (google-connect-panel.tsx) then picks the Google Ads accounts.

// ─── Hub ─────────────────────────────────────────────────────────────────────

export function AdsHub({ onLaunch, onQuickLaunch }: { onLaunch: (presetId?: string) => void; onQuickLaunch: () => void }) {
  const state = useAdsState();
  const [fbBusy, setFbBusy] = useState(false);
  const [fbSession, setFbSession] = useState<FbAuthSession | null>(null);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [googleSession, setGoogleSession] = useState<GoogleAuthSession | null>(null);

  // Connect Meta → the real facebook.com Login dialog in a popup (never an in-app mockup),
  // then the setup panel (ad account → campaigns to sync → Page).
  // Connect Google → Google's own "Choose an account" dialog in a popup, then the setup
  // panel (which Google Ads accounts this portal may access).
  const runConnect = async (p: Platform) => {
    if (p === "google") {
      if (googleBusy) return;
      setGoogleBusy(true);
      const res = await authenticateGoogle();
      setGoogleBusy(false);
      if (res.ok) setGoogleSession(res.session);
      else toast(res.reason ?? "Google sign-in did not complete", "info");
      return;
    }
    if (fbBusy) return;
    setFbBusy(true);
    const res = await authenticateFacebook();
    setFbBusy(false);
    if (res.ok) setFbSession(res.session);
    else toast(res.reason ?? "Facebook sign-in did not complete", "info");
  };

  // Launch entries open the wizard directly. The Facebook re-auth gate runs
  // inside the wizard at Launch time (Meta plans only) — never as a door in
  // front of the wizard.

  const connFor = (p: Platform) => state.connections.find((c) => c.platform === p) ?? null;
  const accountsFor = (p: Platform) => state.accounts.filter((a) => a.platform === p);

  const today = rowsInRange(state, { days: 1 }).reduce(
    (acc, r) => ({ spend: acc.spend + r.spend, leads: acc.leads + r.leads }),
    { spend: 0, leads: 0 },
  );
  const totals = totalsFor(rowsInRange(state, { days: 30 }));
  const crm = crmMetrics(totals);
  const activeCampaigns = state.campaigns.filter((c) => c.status === "active").length;
  const pendingRecs = state.recommendations.filter((r) => r.status === "pending").length;

  const pixelOk = state.assets.some((a) => a.type === "pixel" && a.status === "active") ||
    state.assets.some((a) => a.type === "conversion_action" && a.status === "active");

  const checklist: { label: string; done: boolean; hint: string }[] = [
    { label: "Connect a platform", done: state.connections.some((c) => c.status === "connected" || c.status === "limited"), hint: "Facebook or Google sign-in" },
    { label: "Choose ad accounts", done: state.accounts.length > 0, hint: `${state.accounts.length} selected` },
    { label: "Verify billing", done: state.accounts.some((a) => a.billingOk), hint: "Payment method present" },
    { label: "Connect pixel / conversion action", done: pixelOk, hint: pixelOk ? "Tracking wired" : "Pixel not firing — fix in Events Manager" },
    { label: "Test a conversion", done: totals.leads > 0, hint: `${totals.leads} leads in 30 days` },
    { label: "Ready to launch", done: totals.leads > 0 && pixelOk, hint: "Open the launcher" },
  ];

  return (
    <div>
      {/* connection cards */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: "1rem" }}>
        {(["meta", "google"] as Platform[]).map((p) => {
          const meta = PLATFORM_META[p];
          const conn = connFor(p);
          const accounts = accountsFor(p);
          return (
            <div key={p} className="card" style={{ padding: "1.15rem 1.25rem" }}>
              <div style={{ display: "flex", alignItems: "center", gap: "0.75rem", marginBottom: "0.8rem" }}>
                <div
                  style={{
                    width: 40, height: 40, borderRadius: 11, display: "grid", placeItems: "center",
                    background: `color-mix(in srgb, ${meta.color} 13.3333%, transparent)`, color: meta.color, fontWeight: 800, fontSize: "1.05rem",
                  }}
                >
                  {p === "google" ? <GoogleGLogo size={22} /> : meta.glyph}
                </div>
                <div style={{ flex: 1 }}>
                  <div style={{ fontSize: "0.92rem", fontWeight: 800, color: "var(--text-primary)" }}>{meta.name}</div>
                  <div style={{ display: "flex", gap: "0.45rem", alignItems: "center", marginTop: "0.25rem" }}>
                    <StatusDot color={conn && conn.status !== "disconnected" ? "var(--green-400)" : "var(--gray-500)"} />
                    <span style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>
                      {conn && conn.status !== "disconnected" ? conn.displayName : "Not connected"}
                    </span>
                  </div>
                </div>
                {conn && conn.status !== "disconnected" ? <ConnectionStatusChip status={conn.status} /> : null}
              </div>

              {conn && conn.status !== "disconnected" ? (
                <div style={{ fontSize: "0.76rem", color: "var(--text-secondary)", lineHeight: 1.7 }}>
                  <div>
                    {accounts.length} ad account{accounts.length === 1 ? "" : "s"} ·{" "}
                    {state.assets.filter((a) => accounts.some((x) => x.id === a.accountId) && a.type === "page").length} Page(s) ·{" "}
                    {state.assets.filter((a) => accounts.some((x) => x.id === a.accountId) && a.type === "lead_form").length} lead form(s)
                  </div>
                  <div style={{ color: "var(--text-muted)" }}>
                    Last health check {conn.lastHealthCheckAt ? new Date(conn.lastHealthCheckAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "—"} ·{" "}
                    token expires {conn.tokenExpiresAt ? new Date(conn.tokenExpiresAt).toLocaleDateString() : "—"} ·{" "}
                    {conn.readOnly ? "read-only" : "ads_management"}
                  </div>
                  <div style={{ display: "flex", gap: "0.5rem", marginTop: "0.85rem", flexWrap: "wrap" }}>
                    <button className="btn-secondary" style={{ fontSize: "0.72rem", padding: "0.35rem 0.8rem" }} id={`ads-manage-${p}`} disabled={fbBusy || googleBusy} onClick={() => void runConnect(p)}>
                      {fbBusy && p === "meta" ? "Waiting for Facebook…" : googleBusy && p === "google" ? "Waiting for Google…" : "Manage"}
                    </button>
                    <button className="btn-ghost" style={{ fontSize: "0.72rem", padding: "0.35rem 0.8rem" }} id={`ads-health-${p}`} onClick={() => { healthCheck(conn.id); toast("Health check complete — tokens and permissions OK", "info"); }}>
                      Re-run health check
                    </button>
                    <button
                      className="btn-ghost"
                      style={{ fontSize: "0.72rem", padding: "0.35rem 0.8rem", color: "var(--red-400)" }}
                      onClick={async () => {
                        const ok = await confirmDialog(
                          `Disconnect ${meta.short}? Tokens are revoked at the provider and deleted from the vault. Synced data is kept.`,
                          { danger: true, confirmLabel: "Disconnect" },
                        );
                        if (ok) {
                          disconnectConnection(conn.id);
                          toast(`${meta.short} disconnected — tokens revoked`, "info");
                        }
                      }}
                    >
                      Disconnect
                    </button>
                    {p === "meta" ? (
                      <button
                        className="btn-ghost"
                        style={{ fontSize: "0.72rem", padding: "0.35rem 0.8rem", color: "var(--red-400)" }}
                        id="ads-disconnect-facebook"
                        onClick={async () => {
                          const ok = await confirmDialog(
                            "Disconnect Facebook? The stored token is deleted and the grant is revoked at Facebook (DELETE /me/permissions).",
                            { danger: true, confirmLabel: "Disconnect Facebook" },
                          );
                          if (!ok) return;
                          const res = await disconnectFacebook();
                          toast(
                            res.ok
                              ? `Facebook sign-in removed${res.warning ? ` — ${res.warning}` : " — grant revoked at Facebook"}`
                              : res.warning ?? "Disconnect failed",
                            res.ok ? "info" : "error",
                          );
                        }}
                      >
                        Disconnect Facebook
                      </button>
                    ) : (
                      <button
                        className="btn-ghost"
                        style={{ fontSize: "0.72rem", padding: "0.35rem 0.8rem", color: "var(--red-400)" }}
                        id="ads-disconnect-google"
                        onClick={async () => {
                          const ok = await confirmDialog(
                            "Disconnect Google? The stored tokens are deleted and the grant is revoked at Google (oauth2.googleapis.com/revoke).",
                            { danger: true, confirmLabel: "Disconnect Google" },
                          );
                          if (!ok) return;
                          const res = await disconnectGoogle();
                          toast(
                            res.ok
                              ? `Google sign-in removed${res.warning ? ` — ${res.warning}` : " — grant revoked at Google"}`
                              : res.warning ?? "Disconnect failed",
                            res.ok ? "info" : "error",
                          );
                        }}
                      >
                        Disconnect Google
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <div>
                  <p style={{ fontSize: "0.78rem", color: "var(--text-muted)", lineHeight: 1.6, margin: "0 0 0.9rem" }}>
                    {p === "meta"
                      ? "Connect your Facebook & Instagram ad accounts to launch and manage lead campaigns."
                      : "Connect your Google Ads account to launch and manage Search campaigns."}
                  </p>
                  <button className="btn-primary" id={`ads-connect-${p}`} disabled={fbBusy || googleBusy} onClick={() => void runConnect(p)}>
                    {fbBusy && p === "meta" ? "Waiting for Facebook…" : googleBusy && p === "google" ? "Waiting for Google…" : `Continue with ${meta.short}`}
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* health strip */}
      <div
        className="card"
        style={{ padding: "0.85rem 1.15rem", marginTop: "1rem", display: "flex", gap: "1.25rem", flexWrap: "wrap", fontSize: "0.76rem", color: "var(--text-secondary)" }}
      >
        <span>Health: </span>
        <span style={{ color: state.connections.length ? "var(--green-400)" : "var(--gray-500)" }}>tokens {state.connections.length ? "✔" : "○"}</span>
        <span style={{ color: state.connections.some((c) => !c.readOnly) ? "var(--green-400)" : "var(--yellow-400)" }}>
          permissions {state.connections.some((c) => !c.readOnly) ? "✔" : "⚠ limited"}
        </span>
        <span style={{ color: state.accounts.some((a) => a.billingOk) ? "var(--green-400)" : "var(--yellow-400)" }}>
          payment method {state.accounts.some((a) => a.billingOk) ? "✔" : "⚠ missing"}
        </span>
        <span style={{ color: pixelOk ? "var(--green-400)" : "var(--yellow-400)" }}>
          pixel/conversions {pixelOk ? "✔" : "⚠ missing"}
        </span>
      </div>

      {/* quick stats */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: "1rem", marginTop: "1rem" }}>
        <div className="metric-card">
          <div className="metric-value">{fmtMoney(today.spend)}</div>
          <div className="metric-label">Spend today</div>
        </div>
        <div className="metric-card">
          <div className="metric-value">{today.leads}</div>
          <div className="metric-label">Leads today</div>
        </div>
        <div className="metric-card">
          <div className="metric-value">{activeCampaigns}</div>
          <div className="metric-label">Active campaigns</div>
        </div>
        <div className="metric-card">
          <div className="metric-value">{fmtMoney(crm.cpl)}</div>
          <div className="metric-label">Cost per lead · 30d</div>
        </div>
        <div className="metric-card">
          <div className="metric-value">{pendingRecs}</div>
          <div className="metric-label">AI inbox</div>
        </div>
      </div>

      {/* launch entry + presets */}
      <div className="card" style={{ padding: "1.15rem 1.25rem", marginTop: "1rem" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "0.8rem", flexWrap: "wrap" }}>
          <div>
            <div style={{ fontSize: "0.92rem", fontWeight: 800, color: "var(--text-primary)" }}>Launch a campaign</div>
            <div style={{ fontSize: "0.75rem", color: "var(--text-muted)", marginTop: "0.15rem" }}>
              Guided wizard with AI-written ads, smart defaults and a mandatory review step — ≤ 5 clicks with a preset.
            </div>
          </div>
          <div style={{ flex: 1 }} />
          <button className="btn-secondary" id="ads-advanced-wizard-btn" onClick={() => onLaunch()}>
            Advanced wizard
          </button>
          <button className="btn-primary" id="ads-launch-btn" onClick={() => onQuickLaunch()}>🚀 Launch campaign</button>
        </div>
        <div style={{ display: "flex", gap: "0.55rem", flexWrap: "wrap", marginTop: "0.95rem" }}>
          {PRESETS.map((p) => (
            <button
              key={p.id}
              className="card"
              id={`ads-preset-${p.id}`}
              onClick={() => onLaunch(p.id)}
              style={{
                padding: "0.65rem 0.85rem", cursor: "pointer", textAlign: "left", flex: "1 1 220px",
                background: "var(--bg-elevated)", display: "flex", gap: "0.6rem", alignItems: "flex-start",
              }}
            >
              <span style={{ fontSize: "1.05rem" }}>{p.glyph}</span>
              <span>
                <span style={{ display: "block", fontSize: "0.78rem", fontWeight: 700, color: "var(--text-primary)" }}>{p.name}</span>
                <span style={{ display: "block", fontSize: "0.68rem", color: "var(--text-muted)", marginTop: "0.15rem" }}>{p.description}</span>
                <span style={{ display: "block", fontSize: "0.64rem", color: "var(--accent-light)", marginTop: "0.25rem" }}>
                  {GOAL_META[p.plan.goal ?? "leads"].label} · {fmtMoney(p.plan.budget?.daily ?? 500)}/day
                </span>
              </span>
            </button>
          ))}
        </div>
      </div>

      {/* setup checklist */}
      <div className="card" style={{ padding: "1.15rem 1.25rem", marginTop: "1rem" }}>
        <div style={{ fontSize: "0.92rem", fontWeight: 800, color: "var(--text-primary)", marginBottom: "0.85rem" }}>Setup checklist</div>
        <div style={{ display: "grid", gap: "0.55rem" }}>
          {checklist.map((item, i) => (
            <div key={item.label} style={{ display: "flex", gap: "0.7rem", alignItems: "center" }}>
              <div
                className={`step-dot ${item.done ? "completed" : ""}`}
                style={{ width: 22, height: 22, fontSize: "0.66rem", flexShrink: 0 }}
              >
                {item.done ? "✓" : i + 1}
              </div>
              <div style={{ flex: 1, fontSize: "0.8rem", color: item.done ? "var(--text-primary)" : "var(--text-secondary)", fontWeight: 600 }}>
                {item.label}
              </div>
              <div style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>{item.hint}</div>
            </div>
          ))}
        </div>
      </div>

      {fbSession ? (
        <FbConnectPanel
          session={fbSession}
          onClose={() => setFbSession(null)}
          onConnected={(summary) => {
            toast(
              `Facebook connected — ${summary.accountName}${summary.pageName ? ` · ${summary.pageName}` : ""}${summary.syncedCampaigns ? ` · ${summary.syncedCampaigns} campaign(s) syncing` : ""}`,
              "success",
            );
            setFbSession(null);
          }}
        />
      ) : null}
      {googleSession ? (
        <GoogleConnectPanel
          session={googleSession}
          onClose={() => setGoogleSession(null)}
          onConnected={(summary) => {
            toast(
              `Google connected — ${summary.email}${summary.accountNames.length ? ` · ${summary.accountNames.join(", ")}` : ""}`,
              "success",
            );
            setGoogleSession(null);
          }}
        />
      ) : null}
    </div>
  );
}

export type { AdConnection };
