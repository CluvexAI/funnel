// AI Ads Portal — shell (plan §14 portal home / launcher / manage / analyze / AI inbox):
// account switcher, kill-switch status, tab strip and the six workspaces.

"use client";

import { useEffect, useState } from "react";
import { AdsHub } from "./hub";
import { LaunchWizard } from "./launch-wizard";
import { CampaignsView } from "./campaigns";
import { DatasetsView } from "./datasets";
import { AnalyticsView } from "./analytics";
import { AiInbox } from "./ai-inbox";
import { GuardrailsView } from "./guardrails";
import { EmployeeView } from "./employee-view";
import { InsertsView } from "./inserts-view";
import { LaunchMenu } from "./launch-menu";
import { AdManagerOnboarding, useOnboarded, markOnboarded } from "./ad-manager-onboarding";
import { setSelectedAccount, syncNow, useAdsState } from "./store";
import { syncGoogleConnection } from "./google-sync";
import { InstantAdBuilder, InstantAdBuilderContent } from "./instant-ad-builder";
import type { PlanSeed } from "./niches";
import { PLATFORM_META } from "./catalog";
import { toast } from "@/components/pipeline/ui";

const TABS = ["employee", "overview", "launch", "campaigns", "datasets", "analytics", "ai", "guardrails", "inserts"] as const;
type Tab = (typeof TABS)[number];

const TAB_LABEL: Record<Tab, string> = {
  employee: "AI Employee",
  overview: "Accounts",
  launch: "Launch",
  campaigns: "Campaigns",
  datasets: "Datasets & Pixel",
  analytics: "Analyze",
  ai: "AI inbox",
  guardrails: "Guardrails",
  inserts: "Inserts",
};

export function AdsPortal() {
  const state = useAdsState();
  const [tab, setTab] = useState<Tab>("employee");
  const [presetId, setPresetId] = useState<string | undefined>(undefined);
  const [showOnboarding, setShowOnboarding] = useState(false);
  // First open of the portal shows the "Get started with Ad Manager" onboarding.
  const onboarded = useOnboarded();

  // Converge the local console store onto the server-side Google grant so every
  // browser shows the same connected Google Ads accounts (external system sync —
  // the store update, not React state, is what re-renders). Runs on mount and
  // whenever the tab regains focus, so an already-open browser heals without a
  // reload after a sign-in or reconnect elsewhere.
  useEffect(() => {
    const refresh = () => void syncGoogleConnection();
    refresh();
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);

  const pendingRecs = state.recommendations.filter((r) => r.status === "pending").length;

  // Campaign launch is the 3-step Instant Ad Builder (Select Niche → Create
  // Offer → Publish). The 5-step wizard is the advanced path only.
  const [adSeed, setAdSeed] = useState<PlanSeed | undefined>(undefined);
  const [seedNonce, setSeedNonce] = useState(0);
  const [useWizard, setUseWizard] = useState(false);
  const [instantOpen, setInstantOpen] = useState(false);

  // "Create New Ad" opens the Instant Ad Builder as a window over whatever tab you are on.
  const openInstant = () => setInstantOpen(true);
  const openWizard = (preset?: string) => {
    setPresetId(preset);
    setAdSeed(undefined);
    setUseWizard(true);
    setTab("launch");
  };
  const openWizardWithSeed = (seed: PlanSeed | null) => {
    setAdSeed(seed ?? undefined);
    setSeedNonce((n) => n + 1);
    setUseWizard(true);
    setTab("launch");
  };

  // "+ Launch campaign" opens the wizard directly. The Facebook re-auth gate
  // runs inside the wizard at Launch time (Meta plans only) — never as a door in
  // front of the wizard, so Google Ads campaign creation is never blocked
  // behind a Facebook popup.

  return (
    <div>
      {/* header controls */}
      <div style={{ display: "flex", gap: "0.65rem", alignItems: "center", flexWrap: "wrap", marginBottom: "0.85rem" }}>
        <label style={{ display: "flex", gap: "0.45rem", alignItems: "center", fontSize: "0.74rem", color: "var(--text-muted)" }}>
          Account
          <select
            className="input"
            style={{ width: 220, fontSize: "0.74rem", padding: "0.38rem 0.6rem" }}
            value={state.selectedAccountId ?? ""}
            id="ads-account-switcher"
            onChange={(e) => setSelectedAccount(e.target.value || null)}
          >
            <option value="">All accounts</option>
            {state.accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {PLATFORM_META[a.platform].glyph} {a.name} · {a.currency}
              </option>
            ))}
          </select>
        </label>
        <button
          className="btn-ghost"
          style={{ fontSize: "0.72rem", padding: "0.38rem 0.85rem" }}
          id="ads-sync-now"
          onClick={() => {
            const targets = state.selectedAccountId ? [state.selectedAccountId] : state.accounts.map((a) => a.id);
            targets.forEach(syncNow);
            toast(`Synced ${targets.length} account(s) — insights refreshed`, "info");
          }}
        >
          ↻ Sync now
        </button>
        <div style={{ flex: 1 }} />
        <button
          className="btn-ghost"
          style={{ fontSize: "0.72rem", padding: "0.38rem 0.85rem" }}
          id="ads-connect-accounts"
          onClick={() => setShowOnboarding(true)}
        >
          ⚙ Connect accounts
        </button>
        {state.killSwitch ? <span className="badge badge-danger" style={{ fontSize: "0.62rem" }}>Kill switch ON</span> : null}
        <LaunchMenu
          onCreateNew={openInstant}
          onPreset={(id) => openWizard(id)}
          onSavedTemplate={(seed) => openWizardWithSeed(seed)}
          onImported={() => setTab("campaigns")}
          onConnect={() => setShowOnboarding(true)}
        />
      </div>

      {/* tabs */}
      <div role="tablist" aria-label="AI Ads Portal sections" style={{ display: "flex", gap: "0.15rem", overflowX: "auto", borderBottom: "1px solid var(--border)" }}>
        {TABS.map((t) => (
          <button
            key={t}
            type="button"
            role="tab"
            id={`ads-tab-${t}`}
            aria-selected={tab === t}
            onClick={() => setTab(t)}
            style={{
              padding: "0.55rem 0.85rem",
              fontSize: "0.76rem",
              fontWeight: 700,
              whiteSpace: "nowrap",
              color: tab === t ? "var(--text-primary)" : "var(--text-muted)",
              background: "transparent",
              border: "none",
              borderBottom: `2px solid ${tab === t ? "var(--accent)" : "transparent"}`,
              cursor: "pointer",
            }}
          >
            {TAB_LABEL[t]}
            {t === "ai" && pendingRecs ? ` (${pendingRecs})` : ""}
          </button>
        ))}
      </div>

      {/* tab body */}
      <div role="tabpanel" id="ads-tabpanel" style={{ marginTop: "1.15rem" }}>
        {tab === "employee" ? <EmployeeView onCreate={openInstant} onOpenCampaigns={() => setTab("campaigns")} /> : null}
        {tab === "overview" ? <AdsHub onLaunch={openWizard} onQuickLaunch={openInstant} /> : null}
        {tab === "launch" ? (
          useWizard ? (
            <>
              <div style={{ marginBottom: "0.85rem" }}>
                <button className="btn-secondary" id="ads-back-to-instant" onClick={openInstant}>
                  ← Instant builder (3 steps)
                </button>
              </div>
              <LaunchWizard
                key={`${presetId ?? "custom"}:${seedNonce}`}
                presetId={presetId}
                seedPlan={adSeed}
                onDone={() => {
                  setPresetId(undefined);
                  setTab("campaigns");
                }}
                onGoToHub={() => setTab("overview")}
              />
            </>
          ) : (
            <InstantAdBuilderContent onEditInWizard={openWizardWithSeed} />
          )
        ) : null}
        {tab === "campaigns" ? <CampaignsView /> : null}
        {tab === "datasets" ? <DatasetsView /> : null}
        {tab === "analytics" ? <AnalyticsView /> : null}
        {tab === "ai" ? <AiInbox /> : null}
        {tab === "guardrails" ? <GuardrailsView /> : null}
        {tab === "inserts" ? <InsertsView /> : null}
      </div>

      {instantOpen ? (
        <InstantAdBuilder
          onClose={() => setInstantOpen(false)}
          onEditInWizard={(seed) => {
            setInstantOpen(false);
            openWizardWithSeed(seed);
          }}
        />
      ) : null}

      {showOnboarding || !onboarded ? (
        <AdManagerOnboarding
          onClose={() => {
            markOnboarded();
            setShowOnboarding(false);
          }}
        />
      ) : null}
    </div>
  );
}
