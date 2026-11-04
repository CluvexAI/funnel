"use client";

// Client Portals — Paid Ads Studio (Owner Dashboard · Paid Ads tab).
// An embedded Ads-Manager style console inside the private portal: window chrome with
// Ads / Leads / Media / Inserts / Ad Accounts tabs, a Launched Ads table (status, budget,
// spend, impressions, CTR, results, CPR), Ad Templates, an Instant Ad Builder
// (offer → niche → discount → ad copy preview) and an Ad Accounts tab with REAL
// Facebook & Google ad account login — Facebook opens facebook.com's own Login dialog
// and Google opens accounts.google.com's own "Choose an account" dialog (the same OAuth
// stack the agency AI Ads console uses; we never render a password screen).

import { useEffect, useMemo, useRef, useState } from "react";
import {
  uid,
  useAdsState,
  saveCampaignEdits,
  deleteCampaign,
  assertBudgetWithinGuardrails,
  GuardrailError,
} from "@/components/ai-ads/store";
import type { Campaign, Goal } from "@/components/ai-ads/types";
import { isRealMetaCampaign, runMetaCampaignAction, syncMetaCampaigns } from "@/components/ai-ads/fb-sync";
import { GoogleGLogo } from "@/components/ai-ads/google-connect-panel";
import { formatCustomerId } from "@/lib/google/logic";
import { toast, ToastHost } from "@/components/pipeline/ui";
import {
  authenticateOwnerFacebook,
  disconnectOwnerFacebook,
  fetchOwnerFacebookState,
  selectOwnerFacebookAccounts,
  NOT_CONFIGURED_MESSAGE,
  type FbAdAccount,
  type OwnerFacebookState,
} from "./owner-fb";
import {
  authenticateOwnerGoogle,
  disconnectOwnerGoogle,
  fetchOwnerGoogleState,
  selectOwnerGoogleCustomers,
  NOT_CONFIGURED_MESSAGE as GOOGLE_NOT_CONFIGURED_MESSAGE,
  type GoogleCustomer,
  type OwnerGoogleState,
} from "./owner-gg";
import type { WorkspaceResponse } from "./api";

type Workspace = WorkspaceResponse["workspace"];

// ─────────────────────────────────────────────────────────────────────────────
// Icons
// ─────────────────────────────────────────────────────────────────────────────

function MegaphoneIcon({ size = 16, color = "currentColor" }: { size?: number; color?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 10v4a1 1 0 0 0 1 1h2l4 4V5L6 9H4a1 1 0 0 0-1 1Z" />
      <path d="M14 8.5a5 5 0 0 1 0 7M17.5 6a9 9 0 0 1 0 12" />
    </svg>
  );
}
function LeadsIcon({ size = 15 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
      <path d="M4 6h16M4 6l5 6v6l6-3v-3l5-6" />
    </svg>
  );
}
function MediaIcon({ size = 15 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3" y="4" width="18" height="14" rx="2" />
      <path d="M10 9.5v3l3-1.5-3-1.5Z" fill="currentColor" />
    </svg>
  );
}
function CodeIcon({ size = 15 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M8 7l-5 5 5 5M16 7l5 5-5 5" />
    </svg>
  );
}
function AdsCastIcon({ size = 15 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
      <path d="M4 20V9m6 11V9m6 11V9m5 11V9" opacity="0.9" />
      <path d="M3 5h18" />
    </svg>
  );
}
function FilterIcon({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 5h18l-7 8v5.5L10 21v-8L3 5Z" />
    </svg>
  );
}
function SearchIcon({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
      <circle cx="11" cy="11" r="6.5" />
      <path d="m20 20-3.6-3.6" />
    </svg>
  );
}
function ChevronRightIcon({ size = 12 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="m9 5 7 7-7 7" />
    </svg>
  );
}
function ChevronDownIcon({ size = 12 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ transform: "rotate(90deg)" }}>
      <path d="m9 5 7 7-7 7" />
    </svg>
  );
}
function RocketIcon({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4.5 16.5 3 21l4.5-1.5M12 15l-3-3 6.5-7A14 14 0 0 1 21 3a14 14 0 0 1-2 5.5L12 15Z" />
      <path d="M9 12c-1.5.3-4 .5-5 3 1.8.7 2.7 2 3.5 3.5 2.5-1 2.7-3.5 3-5" />
    </svg>
  );
}
function PencilIcon({ size = 13 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 20h4L20 8l-4-4L4 16v4Z" />
    </svg>
  );
}
function TrashIcon({ size = 13, color = "currentColor" }: { size?: number; color?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 7h16M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2m3 0-1 13H7L6 7" />
      <path d="M10 11v6M14 11v6" />
    </svg>
  );
}
function XIcon({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
      <path d="M6 6l12 12M18 6 6 18" />
    </svg>
  );
}
function CheckIcon({ size = 12, color = "#059669" }: { size?: number; color?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 12.5 10 17l9-10" />
    </svg>
  );
}
function TimerIcon({ size = 15, color = "#3B82F6" }: { size?: number; color?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
      <circle cx="12" cy="13" r="7" />
      <path d="M12 10v3l2 1.5M10 2.5h4" />
    </svg>
  );
}
function FacebookF({ size = 14, color = "#FFFFFF" }: { size?: number; color?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill={color} aria-hidden="true">
      <path d="M13.6 21v-8h2.7l.4-3.1h-3.1V7.9c0-.9.25-1.5 1.54-1.5h1.65V3.6c-.29-.04-1.27-.12-2.4-.12-2.38 0-4 1.45-4 4.1v2.3H7.7V13h2.68v8h3.22Z" />
    </svg>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Constants & helpers
// ─────────────────────────────────────────────────────────────────────────────

const TABLE_GRID = "44px 64px 100px minmax(190px, 1.25fr) 130px 120px 110px 84px 84px 110px";

const DEMO_THUMBS: [emoji: string, bg: string][] = [
  ["🍕", "#FFF1F2"],
  ["🍔", "#FFF7ED"],
  ["💅", "#FDF2F8"],
  ["🛍️", "#EFF6FF"],
  ["☕", "#ECFDF5"],
  ["✂️", "#FEF9C3"],
];

function hashNum(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h;
}

function money(n: number): string {
  return `₹${n.toFixed(2)}`;
}

const BUILDER_OFFERS = [
  "10% Off Your First Order! 🥳",
  "Buy One Get One Free! 🎉",
  "Free Topping on Any Pizza! 😋",
  "Family Meal Deal - 20% Off! 👨‍👩‍👧",
  "Loyalty Card - Earn Free Pizzas! 📌",
];

const NICHE_GROUPS: { label: string; items: string[] }[] = [
  { label: "Food & Dining", items: ["Pizzeria", "Family Restaurant", "Cafe & Bakery", "Chinese Restaurant", "North Indian Restaurant", "Sweet Shop", "Cloud Kitchen"] },
  { label: "Beauty & Spas", items: ["Barbershops", "Body Sculpting", "Brows & Lashes", "Cosmetic Procedures", "Day Spa", "Fashion", "Massage", "Hair Salon"] },
  { label: "Fitness & Wellness", items: ["Gym & Fitness", "Yoga Studio", "Zumba Classes", "Physiotherapy", "Meditation Center"] },
  { label: "Local Services", items: ["Home Cleaning", "Pet Grooming", "Interior Studio", "Event Planner", "Tuition & Coaching", "Real Estate"] },
];

interface AdRow {
  key: string;
  name: string;
  num: string;
  platform: "meta" | "google";
  status: "active" | "paused" | "archived";
  attention: boolean;
  budget: number;
  spent: number;
  impressions: number;
  ctr: number;
  results: number;
  cpr: number;
  objective?: string;
  externalId?: string;
  delivery?: string;
  // Full-edit fields (store-backed rows carry the campaign's schedule + creative).
  startAt?: number;
  endAt?: number;
  headline?: string;
  primaryText?: string;
  destinationUrl?: string;
}

/** A full campaign edit submitted from the Edit dialog. */
interface CampaignEditPatch {
  name?: string;
  budget?: number;
  status?: AdRow["status"];
  objective?: Goal;
  startAt?: number;
  /** null clears the end date (run until paused). */
  endAt?: number | null;
  creative?: { headline?: string; primaryText?: string; destinationUrl?: string };
}

// Seeded demo rows — shown until a real ad account is connected and campaigns sync in
// (matches the portal sample data from the brand spec screenshots).
const DEMO_ROWS: AdRow[] = [
  { key: "demo-1", name: "Nextaas-1", num: "#9472", platform: "meta", status: "paused", attention: true, budget: 800, spent: 36000.05, impressions: 145352, ctr: 4.59, results: 0, cpr: 0, objective: "OUTCOME_TRAFFIC" },
  { key: "demo-2", name: "New Demo - Leads", num: "#9472", platform: "meta", status: "paused", attention: true, budget: 800, spent: 33051.65, impressions: 115685, ctr: 4.71, results: 0, cpr: 0, objective: "OUTCOME_LEADS" },
];

type AppTab = "ads" | "leads" | "media" | "inserts" | "accounts";
type SubTab = "launched" | "templates";
type SortKey = "status" | "name" | "spent" | "impressions" | "ctr" | "results" | "cpr";

// ─────────────────────────────────────────────────────────────────────────────
// Root — window chrome + factory
// ─────────────────────────────────────────────────────────────────────────────

export function PaidAdsStudio({
  workspace,
  fullscreen,
  onToggleFullscreen,
}: {
  workspace: Workspace;
  fullscreen: boolean;
  onToggleFullscreen: () => void;
}) {
  return (
    <div
      style={
        fullscreen
          ? { position: "fixed", inset: 0, zIndex: 90, background: "#FAF7F2", overflow: "auto", padding: "1.25rem 2.25rem 2rem" }
          : undefined
      }
    >
      {/* Page title row (fullscreen shows its own title bar, identical to the brand spec) */}
      {fullscreen ? (
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, maxWidth: 1180, margin: "0 auto 1rem" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <div style={{ width: 40, height: 40, borderRadius: 9999, background: "linear-gradient(135deg, #F472B6, #EC4899)", color: "#FFFFFF", display: "grid", placeItems: "center", boxShadow: "0 6px 14px rgba(236,72,153,0.35)" }}>
              <MegaphoneIcon size={18} />
            </div>
            <div>
              <div style={{ fontSize: "1.15rem", fontWeight: 800, color: "#111827", letterSpacing: "-0.01em" }}>Paid Ads</div>
              <div style={{ fontSize: "0.78rem", color: "#64748B", marginTop: 2 }}>Launch &amp; manage paid ad campaigns for your business</div>
            </div>
          </div>
          <button
            type="button"
            onClick={onToggleFullscreen}
            style={{
              background: "linear-gradient(135deg, #F472B6, #EC4899)",
              color: "#FFFFFF",
              border: "none",
              borderRadius: 9999,
              padding: "0.55rem 1.2rem",
              fontSize: "0.8rem",
              fontWeight: 700,
              display: "flex",
              alignItems: "center",
              gap: 8,
              cursor: "pointer",
              boxShadow: "0 6px 16px rgba(236,72,153,0.4)",
            }}
          >
            <XIcon size={12} /> Exit full screen
          </button>
        </div>
      ) : null}

      <div style={{ maxWidth: fullscreen ? 1180 : undefined, margin: "0 auto" }}>
        <AdsWindow workspace={workspace} />
        <div style={{ marginTop: "1.4rem", paddingBottom: "0.5rem", textAlign: "center", fontSize: "0.7rem", color: "#A8A29E" }}>
          Powered by <strong style={{ color: "#64748B" }}>Adoll</strong> · Private portal — do not share this link
        </div>
      </div>
      <ToastHost />
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// The ads window (browser-style app frame)
// ─────────────────────────────────────────────────────────────────────────────

function AdsWindow({ workspace }: { workspace: Workspace }) {
  const [appTab, setAppTab] = useState<AppTab>("ads");
  const displayName = workspace.portal.contact.ownerName || "Adoll";

  const APP_TABS: { id: AppTab; label: string; icon: React.ReactNode }[] = [
    { id: "ads", label: "Ads", icon: <MegaphoneIcon size={14} /> },
    { id: "leads", label: "Leads", icon: <LeadsIcon size={14} /> },
    { id: "media", label: "Media", icon: <MediaIcon size={14} /> },
    { id: "inserts", label: "Inserts", icon: <CodeIcon size={14} /> },
    { id: "accounts", label: "Ad Accounts", icon: <AdsCastIcon size={14} /> },
  ];

  return (
    <div
      style={{
        border: "3px solid #101828",
        borderRadius: 18,
        overflow: "hidden",
        background: "#FFFFFF",
        boxShadow: "0 24px 50px -12px rgba(15, 23, 42, 0.25)",
      }}
    >
      {/* Top chrome bar: logo · tabs · user */}
      <div style={{ display: "flex", alignItems: "center", padding: "0.6rem 1rem", borderBottom: "1px solid #EEF2F7", background: "#FFFFFF", position: "relative" }}>
        <div style={{ width: 26, height: 26, borderRadius: 8, background: "#EEF2FF", color: "#4F46E5", display: "grid", placeItems: "center", flexShrink: 0 }}>
          <MegaphoneIcon size={13} />
        </div>
        <div style={{ position: "absolute", left: "50%", transform: "translateX(-50%)", display: "flex", gap: 4 }}>
          {APP_TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setAppTab(t.id)}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 7,
                padding: "0.42rem 0.85rem",
                borderRadius: 10,
                border: "none",
                cursor: "pointer",
                fontSize: "0.78rem",
                fontWeight: 600,
                background: appTab === t.id ? "#EEF2FF" : "transparent",
                color: appTab === t.id ? "#4F46E5" : "#334155",
              }}
            >
              {t.icon}
              {t.label}
            </button>
          ))}
        </div>
        <div style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 8 }}>
          <div style={{ width: 27, height: 27, borderRadius: 9999, background: "linear-gradient(135deg, #6366F1, #4F46E5)", color: "#FFFFFF", display: "grid", placeItems: "center" }}>
            <UserGlyph />
          </div>
          <span style={{ fontSize: "0.8rem", fontWeight: 700, color: "#111827" }}>{displayName}</span>
        </div>
      </div>

      {appTab === "ads" ? <AdsTab workspace={workspace} /> : null}
      {appTab === "accounts" ? <AdAccountsTab workspace={workspace} /> : null}
      {appTab === "leads" ? <SoonTab title="Leads" icon={<LeadsIcon size={22} />} copy="Lead forms and instant form responses collected by your ad campaigns will land here." /> : null}
      {appTab === "media" ? <SoonTab title="Media" icon={<MediaIcon size={22} />} copy="Your creative library — images, videos and templates reused across every campaign." /> : null}
      {appTab === "inserts" ? <SoonTab title="Inserts" icon={<CodeIcon size={22} />} copy="Snippet inserts — offer codes, pixel events and tracking tags injected into your ads." /> : null}
    </div>
  );
}

function UserGlyph() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="#FFFFFF" aria-hidden="true">
      <circle cx="12" cy="8" r="4" />
      <path d="M4 20c0-4 3.6-6 8-6s8 2 8 6v1H4v-1Z" />
    </svg>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// ADS tab — Launched Ads / Ad Templates + campaigns table + Instant Ad Builder
// ─────────────────────────────────────────────────────────────────────────────

function AdsTab({ workspace }: { workspace: Workspace }) {
  const [subTab, setSubTab] = useState<SubTab>("launched");
  const [archivedOnly, setArchivedOnly] = useState(false);
  const [search, setSearch] = useState("");
  const [sortKey, setSortKey] = useState<SortKey | null>(null);
  const [sortAsc, setSortAsc] = useState(true);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [builderOpen, setBuilderOpen] = useState(false);

  // Local rows launched from the Instant Ad Builder in this session.
  const [launchedRows, setLaunchedRows] = useState<AdRow[]>([]);

  // Campaign Edit / Delete state.
  const [editRow, setEditRow] = useState<AdRow | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<AdRow | null>(null);
  // Demo placeholder rows are stateless samples — edits/deletes are tracked here so
  // demo campaigns can also be renamed, re-budgeted, paused or removed in the view.
  const [demoEdits, setDemoEdits] = useState<Record<string, Partial<AdRow>>>({});
  const [demoDeleted, setDemoDeleted] = useState<string[]>([]);

  const adsState = useAdsState();

  // Keep this table converged with Ads Manager — the same silent periodic sync the
  // agency console runs (reconcile: adds / updates / removes, safe when offline).
  // With rows now deleted ON Meta first, each sync also makes portal deletes
  // permanent: a campaign gone from Ads Manager can never be re-imported. Pauses
  // while an edit/delete dialog is open so live data can't shift under the form.
  const syncingRef = useRef(false);
  const dialogsOpen = editRow !== null || confirmDelete !== null;
  useEffect(() => {
    if (dialogsOpen) return;
    const run = async () => {
      if (syncingRef.current) return;
      syncingRef.current = true;
      try {
        const r = await syncMetaCampaigns();
        if (r.ok && r.added + r.updated + r.removed > 0) {
          toast(
            `Synced with Ads Manager — ${r.added} added, ${r.updated} updated, ${r.removed} removed`,
            "info",
          );
        }
      } finally {
        syncingRef.current = false;
      }
    };
    void run();
    const t = window.setInterval(() => {
      if (!document.hidden) void run();
    }, 60_000);
    return () => window.clearInterval(t);
  }, [dialogsOpen]);

  const rows = useMemo<AdRow[]>(() => {
    // Aggregate insights per campaign (spend / impressions / clicks / leads).
    const agg = new Map<string, { spend: number; impressions: number; clicks: number; leads: number }>();
    for (const r of adsState.insights) {
      const cur = agg.get(r.campaignId) ?? { spend: 0, impressions: 0, clicks: 0, leads: 0 };
      cur.spend += r.spend;
      cur.impressions += r.impressions;
      cur.clicks += r.clicks;
      cur.leads += r.leads;
      agg.set(r.campaignId, cur);
    }
    const storeRows: AdRow[] = adsState.campaigns.map((c) => {
      const a = agg.get(c.id);
      const impressions = a?.impressions ?? 0;
      const clicks = a?.clicks ?? 0;
      const results = a?.leads ?? 0;
      const spent = a?.spend ?? 0;
      // Creative (headline / primary text / destination) lives on the campaign's ads.
      const groupIds = adsState.adGroups.filter((g) => g.campaignId === c.id).map((g) => g.id);
      const firstAd = groupIds.length ? adsState.ads.find((ad) => groupIds.includes(ad.adGroupId)) : null;
      return {
        key: c.id,
        name: c.name,
        num: `#${(hashNum(c.externalId) % 9000) + 1000}`,
        platform: c.platform,
        status: c.status,
        attention: c.status === "active" && results === 0,
        budget: c.dailyBudget,
        spent,
        impressions,
        ctr: impressions ? (clicks / impressions) * 100 : 0,
        results,
        cpr: results ? spent / results : 0,
        objective: (c.objective || "").toUpperCase(),
        externalId: c.externalId,
        delivery: (c as { deliveryStatus?: string }).deliveryStatus || "",
        startAt: c.startAt,
        endAt: c.endAt,
        headline: firstAd?.headline,
        primaryText: firstAd?.primaryText,
        destinationUrl: firstAd?.destinationUrl,
      };
    });
    const all = [...launchedRows, ...storeRows];
    if (all.length) return all;
    const demo = DEMO_ROWS.filter((r) => !demoDeleted.includes(r.key)).map((r) => ({
      ...r,
      ...(demoEdits[r.key] ?? {}),
    }));
    return demo;
  }, [adsState, launchedRows, demoEdits, demoDeleted]);

  // Where does this row live? store-backed campaign / session-launched row / demo sample.
  const isStoreRow = (key: string) => adsState.campaigns.some((c) => c.id === key);
  const isLocalRow = (key: string) => launchedRows.some((r) => r.key === key);

  /** act_ id of the campaign's Meta ad account (empty when not resolvable). */
  function metaAccountIdOf(row: AdRow): string {
    const c = adsState.campaigns.find((x) => x.id === row.key);
    if (!c) return "";
    return adsState.accounts.find((a) => a.id === c.accountId)?.externalId ?? "";
  }

  /** True when this store row was actually created on Meta (not a portal-only copy). */
  function rowIsRealMeta(row: AdRow): boolean {
    return row.platform === "meta" && !!(row.externalId && isRealMetaCampaign({ externalId: row.externalId }));
  }

  /**
   * Apply a FULL edit (identity / budget+schedule / creative) wherever the row lives.
   * Store-backed rows commit via saveCampaignEdits; when the row is a REAL Meta
   * campaign, the provider change runs FIRST (status → ACTIVE/PAUSED, name + daily
   * budget → update) and the store is touched only after Facebook accepts — edits
   * then mirror Ads Manager instead of diverging from it. Returns an inline error
   * message, or null on success (async — await it).
   */
  async function saveEdit(row: AdRow, patch: CampaignEditPatch): Promise<string | null> {
    if (isStoreRow(row.key)) {
      try {
        // Guardrails first — never send a change to Meta that we would refuse locally.
        if (patch.budget !== undefined && patch.budget !== row.budget) {
          assertBudgetWithinGuardrails(row.key, patch.budget);
        }

        if (rowIsRealMeta(row)) {
          const accountId = metaAccountIdOf(row);
          if (!accountId) {
            return "This campaign's ad account is no longer in the portal's connections, so Facebook changes cannot be applied.";
          }
          if (patch.status !== undefined && patch.status !== row.status && patch.status !== "archived") {
            // Archived is a portal-only state (Meta has no archive of its own here).
            const r = await runMetaCampaignAction({
              action: "status",
              campaignId: row.externalId!,
              accountId,
              status: patch.status === "active" ? "ACTIVE" : "PAUSED",
            });
            if (!r.ok) return `Facebook rejected the status change: ${r.reason}`;
          }
          const metaPatch: { name?: string; dailyBudgetMinor?: number } = {};
          if (patch.name !== undefined && patch.name !== row.name) metaPatch.name = patch.name;
          if (patch.budget !== undefined && patch.budget !== row.budget) {
            metaPatch.dailyBudgetMinor = Math.round(patch.budget * 100);
          }
          if (Object.keys(metaPatch).length) {
            const r = await runMetaCampaignAction({
              action: "update",
              campaignId: row.externalId!,
              accountId,
              ...metaPatch,
            });
            if (!r.ok) return `Facebook rejected the change: ${r.reason}`;
          }
        }

        const res = saveCampaignEdits(row.key, {
          name: patch.name,
          objective: patch.objective,
          status: patch.status,
          dailyBudget: patch.budget,
          startAt: patch.startAt,
          endAt: patch.endAt,
          ...(patch.creative ? { creative: patch.creative } : {}),
        });
        if (!res.ok) return res.error ?? "Could not save changes.";
        toast(
          `Campaign updated${rowIsRealMeta(row) ? " on Facebook too — Ads Manager mirrors this ✅" : " ✅"}`,
          "success",
        );
        return null;
      } catch (e) {
        if (e instanceof GuardrailError) return e.message;
        throw e;
      }
    }
    if (isLocalRow(row.key)) {
      setLaunchedRows((prev) =>
        prev.map((r) =>
          r.key === row.key
            ? {
                ...r,
                ...(patch.name !== undefined ? { name: patch.name } : {}),
                ...(patch.budget !== undefined ? { budget: patch.budget } : {}),
                ...(patch.status !== undefined ? { status: patch.status } : {}),
                ...(patch.objective !== undefined ? { objective: patch.objective.toUpperCase() } : {}),
                ...(patch.startAt !== undefined ? { startAt: patch.startAt } : {}),
                ...(patch.endAt === null ? { endAt: undefined } : patch.endAt !== undefined ? { endAt: patch.endAt } : {}),
                ...(patch.creative?.headline ? { headline: patch.creative.headline } : {}),
                ...(patch.creative?.primaryText ? { primaryText: patch.creative.primaryText } : {}),
                ...(patch.creative?.destinationUrl ? { destinationUrl: patch.creative.destinationUrl } : {}),
              }
            : r,
        ),
      );
      toast("Campaign updated ✅", "success");
      return null;
    }
    // Demo placeholder row.
    const { endAt, creative, ...rest } = patch;
    setDemoEdits((prev) => ({
      ...prev,
      [row.key]: {
        ...prev[row.key],
        ...rest,
        ...(endAt === null ? {} : endAt !== undefined ? { endAt } : {}),
        ...(creative?.headline ? { headline: creative.headline } : {}),
        ...(creative?.primaryText ? { primaryText: creative.primaryText } : {}),
        ...(creative?.destinationUrl ? { destinationUrl: creative.destinationUrl } : {}),
      },
    }));
    toast("Campaign updated ✅", "success");
    return null;
  }

  /**
   * Remove the row from wherever it lives (permanent for store-backed campaigns).
   * REAL Meta campaigns are deleted on Facebook FIRST — only then is the portal row
   * removed, so the deletion is exactly what Ads Manager shows and the next
   * reconciliation cannot resurrect the campaign.
   */
  async function removeRow(row: AdRow): Promise<void> {
    setExpanded((cur) => (cur === row.key ? null : cur));
    if (isStoreRow(row.key)) {
      if (rowIsRealMeta(row)) {
        const accountId = metaAccountIdOf(row);
        if (!accountId) {
          toast("This campaign's ad account is no longer in the portal's connections, so it cannot be deleted on Facebook. Reconnect the account first.", "error");
          return;
        }
        const r = await runMetaCampaignAction({
          action: "delete",
          campaignId: row.externalId!,
          accountId,
        });
        if (!r.ok) {
          toast(`Facebook rejected the delete: ${r.reason} — the campaign still exists in Ads Manager and was kept here.`, "error");
          return;
        }
      }
      const res = deleteCampaign(row.key);
      if (res.ok) toast(`Campaign “${row.name}” deleted${rowIsRealMeta(row) ? " on Facebook too" : ""} 🗑️`, "info");
      else toast(res.error ?? "Could not delete the campaign.", "error");
      return;
    }
    if (isLocalRow(row.key)) {
      setLaunchedRows((prev) => prev.filter((r) => r.key !== row.key));
      toast(`Campaign “${row.name}” deleted 🗑️`, "info");
      return;
    }
    setDemoDeleted((prev) => (prev.includes(row.key) ? prev : [...prev, row.key]));
    toast(`Campaign “${row.name}” deleted 🗑️`, "info");
  }


  const visible = useMemo(() => {
    let list = rows;
    if (archivedOnly) list = list.filter((r) => r.status === "archived");
    else list = list.filter((r) => r.status !== "archived");
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      list = list.filter((r) => r.name.toLowerCase().includes(q) || r.num.includes(q));
    }
    if (sortKey) {
      list = [...list].sort((a, b) => {
        const av = a[sortKey] ?? "";
        const bv = b[sortKey] ?? "";
        const cmp = typeof av === "number" && typeof bv === "number" ? av - bv : String(av).localeCompare(String(bv));
        return sortAsc ? cmp : -cmp;
      });
    }
    return list;
  }, [rows, archivedOnly, search, sortKey, sortAsc]);

  const templates = adsState.templates;

  return (
    <div>
      {/* Sub-tab bar */}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "0.55rem 1.35rem 0", background: "#F8FAFC", borderBottom: "1px solid #E2E8F0" }}>
        <div style={{ display: "flex", gap: "1.75rem" }}>
          <button
            type="button"
            onClick={() => setSubTab("launched")}
            style={{
              display: "flex", alignItems: "center", gap: 7, padding: "0.65rem 0.2rem", border: "none", cursor: "pointer", background: "transparent",
              fontSize: "0.82rem", fontWeight: 700, color: subTab === "launched" ? "#4F46E5" : "#64748B",
              borderBottom: subTab === "launched" ? "3px solid #4F46E5" : "3px solid transparent",
            }}
          >
            <MegaphoneIcon size={13} /> Launched Ads
          </button>
          <button
            type="button"
            onClick={() => setSubTab("templates")}
            style={{
              display: "flex", alignItems: "center", gap: 7, padding: "0.65rem 0.2rem", border: "none", cursor: "pointer", background: "transparent",
              fontSize: "0.82rem", fontWeight: 600, color: subTab === "templates" ? "#4F46E5" : "#64748B",
              borderBottom: subTab === "templates" ? "3px solid #4F46E5" : "3px solid transparent",
            }}
          >
            <MediaIcon size={13} /> Ad Templates{templates.length ? ` (${templates.length})` : ""}
          </button>
        </div>
        <button
          type="button"
          onClick={() => setBuilderOpen(true)}
          style={{
            display: "flex", alignItems: "center", gap: 7, marginBottom: "0.55rem",
            background: "#FFFFFF", border: "1px solid #CBD5E1", borderRadius: 10, padding: "0.5rem 1rem",
            fontSize: "0.78rem", fontWeight: 700, color: "#0F172A", cursor: "pointer", boxShadow: "0 1px 3px rgba(15,23,42,0.08)",
          }}
        >
          <RocketIcon size={13} /> Launch Ad
        </button>
      </div>

      {subTab === "launched" ? (
        <>
          {/* Toolbar */}
          <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 14, padding: "1.6rem 1.35rem 1.3rem", flexWrap: "wrap" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 9 }}>
              <span style={{ fontSize: "0.78rem", fontWeight: 600, color: "#344054" }}>Archived Ads</span>
              <Switch checked={archivedOnly} onChange={setArchivedOnly} />
            </div>
            <span style={{ width: 1, height: 22, background: "#E4E7EC" }} />
            <button
              type="button"
              style={{ display: "flex", alignItems: "center", gap: 7, background: "#FFFFFF", border: "1px solid #D0D5DD", borderRadius: 9, padding: "0.45rem 0.85rem", fontSize: "0.78rem", fontWeight: 600, color: "#344054", cursor: "pointer" }}
            >
              <FilterIcon size={13} /> Filter
            </button>
            <span style={{ width: 1, height: 22, background: "#E4E7EC" }} />
            <div style={{ display: "flex", alignItems: "center", gap: 8, background: "#FFFFFF", border: "1px solid #D0D5DD", borderRadius: 9, padding: "0.45rem 0.9rem", width: 260 }}>
              <span style={{ color: "#667085", display: "grid", placeItems: "center" }}><SearchIcon size={14} /></span>
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search ad campaigns"
                style={{ border: "none", outline: "none", fontSize: "0.78rem", color: "#101828", width: "100%", background: "transparent" }}
              />
            </div>
          </div>

          {/* Table */}
          <div style={{ overflowX: "auto", borderTop: "1px solid #F1F5F9" }}>
            <div style={{ minWidth: 1020 }}>
              {/* header */}
              <div style={{ display: "grid", gridTemplateColumns: TABLE_GRID, gap: 8, padding: "0.55rem 1.35rem", borderBottom: "1px solid #EEF2F7" }}>
                <span />
                <span />
                {[["Status", "status"], ["Campaign Name", "name"], ["Ad Budget", null], ["Spent", "spent"], ["Imp.", "impressions"], ["CTR%", "ctr"], ["Results", "results"], ["CPR", "cpr"]].map(([label, key]) => (
                  <button
                    key={label as string}
                    type="button"
                    onClick={() => {
                      if (!key) return;
                      const k = key as SortKey;
                      if (sortKey === k) setSortAsc(!sortAsc);
                      else { setSortKey(k); setSortAsc(true); }
                    }}
                    style={{
                      display: "flex", alignItems: "center", gap: 4, background: "none", border: "none", padding: 0, cursor: key ? "pointer" : "default",
                      fontSize: "0.72rem", fontWeight: 700, color: "#5D6B82", textAlign: key === "cpr" ? undefined : "left",
                    }}
                  >
                    {label as string} {key ? <span style={{ fontSize: "0.66rem", opacity: 0.7 }}>{sortKey === (key as SortKey) ? (sortAsc ? "▲" : "▼") : "⇅"}</span> : null}
                  </button>
                ))}
              </div>

              {visible.length === 0 ? (
                <div style={{ padding: "3rem 1.35rem", textAlign: "center", color: "#667085", fontSize: "0.82rem" }}>
                  {archivedOnly ? "No archived ads — that's a good thing." : "No campaigns match your search."}
                </div>
              ) : null}

              {visible.map((row) => {
                const thumb = DEMO_THUMBS[hashNum(row.key) % DEMO_THUMBS.length];
                return (
                  <div key={row.key}>
                    <div
                      style={{
                        display: "grid", gridTemplateColumns: TABLE_GRID, gap: 8, alignItems: "center",
                        padding: "0.7rem 1.35rem", borderBottom: "1px solid #F1F5F9",
                        background: expanded === row.key ? "#F8FAFF" : "transparent",
                      }}
                    >
                      <button
                        type="button"
                        onClick={() => setExpanded(expanded === row.key ? null : row.key)}
                        style={{
                          width: 26, height: 26, borderRadius: 9999, border: "1px solid #D0D5DD", background: "#FFFFFF", color: "#667085",
                          display: "grid", placeItems: "center", cursor: "pointer", flexShrink: 0,
                        }}
                      >
                        {expanded === row.key ? <ChevronDownIcon size={11} /> : <ChevronRightIcon size={11} />}
                      </button>

                      {/* creative thumb */}
                      <div
                        style={{
                          position: "relative", width: 48, height: 40, borderRadius: 8, overflow: "hidden",
                          background: thumb[1], display: "grid", placeItems: "center", fontSize: "1.15rem",
                        }}
                      >
                        {thumb[0]}
                        {row.platform === "meta" ? (
                          <span style={{ position: "absolute", top: 2, left: 2, width: 13, height: 13, borderRadius: 9999, background: "#1877F2", display: "grid", placeItems: "center" }}>
                            <FacebookF size={9} />
                          </span>
                        ) : (
                          <span style={{ position: "absolute", top: 2, left: 2, width: 13, height: 13, borderRadius: 9999, background: "#FFFFFF", border: "1px solid #EEF2F7", display: "grid", placeItems: "center" }}>
                            <GoogleGLogo size={9} />
                          </span>
                        )}
                      </div>

                      {/* status cell */}
                      <div>
                        <div style={{ width: 24, height: 24, borderRadius: 6, background: "#F2F4F7", color: row.status === "active" ? "#059669" : "#667085", display: "grid", placeItems: "center" }}>
                          {row.status === "active" ? (
                            <svg width="9" height="9" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 4.5v15l12-7.5L7 4.5Z" /></svg>
                          ) : (
                            <svg width="9" height="9" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="4" width="4" height="16" rx="1" /><rect x="14" y="4" width="4" height="16" rx="1" /></svg>
                          )}
                        </div>
                        <div style={{ fontSize: "0.68rem", color: "#98A2B3", marginTop: 3 }}>{row.num}</div>
                      </div>

                      {/* name */}
                      <div>
                        <div style={{ fontSize: "0.82rem", fontWeight: 700, color: "#0F172A" }}>{row.name}</div>
                        {row.attention ? (
                          <span style={{ display: "inline-flex", alignItems: "center", gap: 5, marginTop: 3, background: "#FEF9C3", color: "#A16207", borderRadius: 9999, padding: "2px 9px", fontSize: "0.68rem", fontWeight: 700 }}>
                            <span style={{ width: 11, height: 11, borderRadius: 9999, background: "#EAB308", color: "#FFFFFF", fontSize: "0.6rem", display: "grid", placeItems: "center" }}>!</span>
                            Attention Needed
                          </span>
                        ) : null}
                      </div>

                      {/* budget */}
                      <div>
                        <div style={{ fontSize: "0.82rem", fontWeight: 700, color: "#101828" }}>₹{row.budget.toLocaleString("en-IN")}</div>
                        <div style={{ fontSize: "0.62rem", fontWeight: 700, color: "#98A2B3", letterSpacing: "0.04em" }}>DAILY</div>
                      </div>

                      <div style={{ fontSize: "0.82rem", fontWeight: 700, color: "#101828" }}>{money(row.spent)}</div>
                      <div style={{ fontSize: "0.82rem", fontWeight: 700, color: "#101828" }}>{row.impressions}</div>
                      <div style={{ fontSize: "0.82rem", fontWeight: 700, color: "#101828" }}>{row.ctr.toFixed(2)}%</div>
                      <div style={{ fontSize: "0.82rem", fontWeight: 700, color: "#101828" }}>{row.results}</div>
                      <div style={{ fontSize: "0.82rem", fontWeight: 700, color: "#101828" }}>₹{row.cpr > 0 ? row.cpr.toFixed(2) : "0"}</div>
                    </div>

                    {expanded === row.key ? (
                      <div style={{ background: "#F8FAFF", borderBottom: "1px solid #F1F5F9", padding: "0.8rem 1.35rem 1rem 5rem", display: "flex", flexWrap: "wrap", gap: "1.5rem", fontSize: "0.75rem", color: "#475467" }}>
                        <Detail label="Platform" value={row.platform === "meta" ? "Facebook / Meta" : "Google Ads"} />
                        <Detail label="Objective" value={row.objective || "—"} />
                        <Detail label="Delivery" value={row.delivery || "—"} />
                        <Detail label="External ID" value={row.externalId || row.num.slice(1)} />
                        <div style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: "0.6rem" }}>
                          <a href={workspace.links.shopUrl} target="_blank" rel="noreferrer" style={{ color: "#2563EB", fontWeight: 700, fontSize: "0.75rem", textDecoration: "none" }}>
                            Preview ad creative ↗
                          </a>
                          <button
                            type="button"
                            onClick={() => setEditRow(row)}
                            aria-label={`Edit ${row.name}`}
                            style={{
                              display: "inline-flex", alignItems: "center", gap: 6, background: "#EEF2FF", color: "#4F46E5",
                              border: "none", borderRadius: 9, padding: "0.4rem 0.85rem", fontSize: "0.74rem", fontWeight: 800, cursor: "pointer",
                            }}
                          >
                            <PencilIcon size={12} /> Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDelete(row)}
                            aria-label={`Delete ${row.name}`}
                            style={{
                              display: "inline-flex", alignItems: "center", gap: 6, background: "#FEF3F2", color: "#B42318",
                              border: "none", borderRadius: 9, padding: "0.4rem 0.85rem", fontSize: "0.74rem", fontWeight: 800, cursor: "pointer",
                            }}
                          >
                            <TrashIcon size={12} color="#B42318" /> Delete
                          </button>
                        </div>
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </div>

          {!archivedOnly && !search.trim() ? (
            <div style={{ height: 90 }} />
          ) : null}
        </>
      ) : (
        /* Ad Templates */
        <div style={{ padding: "1.5rem 1.35rem 2rem" }}>
          {templates.length === 0 ? (
            <div style={{ border: "1px dashed #D0D5DD", borderRadius: 14, padding: "2.5rem 1.5rem", textAlign: "center", color: "#667085" }}>
              <div style={{ fontSize: "1.4rem" }}>🧩</div>
              <div style={{ fontSize: "0.9rem", fontWeight: 700, color: "#344054", marginTop: 6 }}>No templates yet</div>
              <div style={{ fontSize: "0.78rem", marginTop: 4, maxWidth: 420, margin: "4px auto 0", lineHeight: 1.6 }}>
                Templates created by your agency appear here — one tap turns a proven ad into a new campaign.
              </div>
            </div>
          ) : (
            <div style={{ display: "grid", gap: "0.75rem" }}>
              {templates.map((t) => (
                <div key={t.id} style={{ display: "flex", alignItems: "center", gap: 12, border: "1px solid #EAECF0", borderRadius: 12, padding: "0.8rem 1rem" }}>
                  <div style={{ width: 34, height: 34, borderRadius: 9, background: t.platform === "meta" ? "#EFF6FF" : "#F0FDF4", display: "grid", placeItems: "center", color: t.platform === "meta" ? "#1877F2" : "#16A34A" }}>
                    {t.platform === "meta" ? <FacebookF size={16} /> : <GoogleGLogo size={16} />}
                  </div>
                  <div style={{ flex: 1 }}>
                    <div style={{ fontSize: "0.85rem", fontWeight: 700, color: "#101828" }}>{t.name}</div>
                    <div style={{ fontSize: "0.72rem", color: "#667085", marginTop: 2 }}>
                      {t.objective.toUpperCase()} · ₹{t.dailyBudget.toLocaleString("en-IN")}/day · {t.createdAt ? new Date(t.createdAt).toLocaleDateString("en-IN") : "—"}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setBuilderOpen(true)}
                    style={{ background: "#2563EB", color: "#FFFFFF", border: "none", borderRadius: 9, padding: "0.45rem 0.95rem", fontSize: "0.74rem", fontWeight: 700, cursor: "pointer" }}
                  >
                    Use template
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {builderOpen ? (
        <InstantAdBuilder
          workspace={workspace}
          onClose={() => setBuilderOpen(false)}
          onLaunched={(name, budget) => {
            setLaunchedRows((prev) => [
              {
                key: uid("launch"),
                name,
                num: `#${(hashNum(name + Date.now()) % 9000) + 1000}`,
                platform: "meta",
                status: "active",
                attention: true,
                budget,
                spent: 0,
                impressions: 0,
                ctr: 0,
                results: 0,
                cpr: 0,
                objective: "OUTCOME_LEADS",
                delivery: "pending_review",
              },
              ...prev,
            ]);
          }}
        />
      ) : null}

      {editRow ? (
        <CampaignEditDialog
          row={editRow}
          campaign={isStoreRow(editRow.key) ? (adsState.campaigns.find((c) => c.id === editRow.key) ?? null) : null}
          onClose={() => setEditRow(null)}
          onSave={async (patch) => {
            const err = await saveEdit(editRow, patch);
            if (err) return err;
            setEditRow(null);
            return null;
          }}
        />
      ) : null}

      {confirmDelete ? (
        <CampaignDeleteDialog
          row={confirmDelete}
          onClose={() => setConfirmDelete(null)}
          onDelete={() => {
            void removeRow(confirmDelete);
            setConfirmDelete(null);
          }}
        />
      ) : null}
    </div>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div style={{ fontSize: "0.64rem", fontWeight: 700, color: "#98A2B3", letterSpacing: "0.05em", textTransform: "uppercase" }}>{label}</div>
      <div style={{ marginTop: 2 }}>{value}</div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Campaign Edit / Delete dialogs (Paid Ads → Launched Ads). Store-backed
// campaigns commit through the shared ads store (audit-logged; budget edits go
// through its guardrails — a blocked change is shown as an inline error).
// ─────────────────────────────────────────────────────────────────────────────

function dateInputValue(ms?: number | null): string {
  if (!ms) return "";
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function dateFromInput(value: string): number | null {
  if (!value) return null;
  const [y, m, d] = value.split("-").map(Number);
  if (!y || !m || !d) return null;
  return new Date(y, m - 1, d, 12, 0, 0).getTime();
}

/** Row.objective is display text e.g. "LEADS" / "OUTCOME_TRAFFIC" → back to a Goal. */
function goalFromRow(row: AdRow): Goal {
  const raw = (row.objective || "").replace(/^OUTCOME_/i, "").toLowerCase();
  return raw === "traffic" || raw === "calls" || raw === "sales" ? raw : "leads";
}

function CampaignEditDialog({
  row,
  campaign,
  onClose,
  onSave,
}: {
  row: AdRow;
  /** Raw store-backed campaign when the row lives in the ads store (null otherwise). */
  campaign: Campaign | null;
  onClose: () => void;
  /** Applies the patch — returns an error message (shown inline) or null on success. May be async. */
  onSave: (patch: CampaignEditPatch) => string | null | Promise<string | null>;
}) {
  const rawObjective = campaign?.objective ?? goalFromRow(row);
  const rawStartAt = campaign?.startAt ?? row.startAt;
  const rawEndAt = campaign?.endAt ?? row.endAt;

  const [name, setName] = useState(row.name);
  const [budget, setBudget] = useState(String(row.budget));
  const [status, setStatus] = useState<AdRow["status"]>(row.status);
  const [objective, setObjective] = useState<Goal>(rawObjective);
  const [startDate, setStartDate] = useState(dateInputValue(rawStartAt));
  const [endEnabled, setEndEnabled] = useState(rawEndAt != null);
  const [endDate, setEndDate] = useState(dateInputValue(rawEndAt));
  const [headline, setHeadline] = useState(row.headline ?? "");
  const [primaryText, setPrimaryText] = useState(row.primaryText ?? "");
  const [destinationUrl, setDestinationUrl] = useState(row.destinationUrl ?? "");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const budgetNum = Number(budget.replace(/[^\d.]/g, ""));
  const validBudget = Number.isFinite(budgetNum) && budgetNum >= 20;

  async function save() {
    if (saving) return;
    setError(null);
    const trimmed = name.trim();
    if (!trimmed) return setError("Campaign name cannot be empty.");
    if (!validBudget) return setError("Enter a daily budget of at least ₹20.");

    const startMs = dateFromInput(startDate);
    if (!startMs) return setError("Pick a start date for the campaign.");
    let endPatch: number | null | undefined;
    if (endEnabled) {
      const endMs = dateFromInput(endDate);
      if (!endMs) return setError("Pick an end date or turn the end date off.");
      if (endMs < startMs) return setError("The end date must be after the start date.");
      if (endMs !== (rawEndAt ?? null)) endPatch = endMs;
    } else if (rawEndAt != null) {
      endPatch = null; // clear the end date — run until paused
    }

    const headlineChanged = headline.trim() !== "" && headline.trim() !== (row.headline ?? "");
    const primaryChanged = primaryText.trim() !== "" && primaryText.trim() !== (row.primaryText ?? "");
    const destChanged = destinationUrl.trim() !== "" && destinationUrl.trim() !== (row.destinationUrl ?? "");

    const patch: CampaignEditPatch = {
      name: trimmed !== row.name ? trimmed : undefined,
      budget: budgetNum !== row.budget ? Math.round(budgetNum * 100) / 100 : undefined,
      status: status !== row.status ? status : undefined,
      objective: objective !== rawObjective ? objective : undefined,
      startAt: startMs !== rawStartAt ? startMs : undefined,
      endAt: endPatch,
      ...(headlineChanged || primaryChanged || destChanged
        ? {
            creative: {
              ...(headlineChanged ? { headline: headline.trim() } : {}),
              ...(primaryChanged ? { primaryText: primaryText.trim() } : {}),
              ...(destChanged ? { destinationUrl: destinationUrl.trim() } : {}),
            },
          }
        : {}),
    };

    setSaving(true);
    try {
      const err = await onSave(patch);
      if (err) setError(err);
    } finally {
      setSaving(false);
    }
  }

  const objectives: { value: Goal; label: string }[] = [
    { value: "leads", label: "Leads" },
    { value: "traffic", label: "Traffic" },
    { value: "calls", label: "Calls" },
    { value: "sales", label: "Sales" },
  ];
  const statuses: { value: AdRow["status"]; label: string }[] = [
    { value: "active", label: "Active" },
    { value: "paused", label: "Paused" },
    { value: "archived", label: "Archived" },
  ];

  return (
    <div
      style={{
        position: "fixed", inset: 0, zIndex: 300, background: "rgba(15, 23, 42, 0.55)",
        backdropFilter: "blur(2px)", display: "grid", placeItems: "center", padding: "3.5rem 1rem 1rem",
      }}
      onClick={onClose}
    >
      <div
        style={{
          background: "#FFFFFF", borderRadius: 16, width: 660, maxWidth: "100%", overflow: "hidden",
          display: "flex", flexDirection: "column", boxShadow: "0 30px 80px rgba(15,23,42,0.45)",
          maxHeight: "calc(100vh - 5rem)",
        }}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={`Edit paid campaign ${row.name}`}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "0.7rem", padding: "1rem 1.2rem", borderBottom: "1px solid #EEF2F7" }}>
          <div style={{ width: 36, height: 36, borderRadius: 10, background: "#EEF2FF", color: "#4F46E5", display: "grid", placeItems: "center", flexShrink: 0 }}>
            <PencilIcon size={16} />
          </div>
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: "0.95rem", fontWeight: 800, color: "#101828" }}>Edit paid campaign</div>
            <div style={{ fontSize: "0.7rem", color: "#64748B" }}>
              {row.platform === "meta" ? "Facebook / Meta" : "Google Ads"} · {row.num}{row.externalId ? ` · ${row.externalId}` : ""}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            style={{ border: "none", background: "#F2F4F7", borderRadius: 8, width: 28, height: 28, display: "grid", placeItems: "center", cursor: "pointer", color: "#667085" }}
            aria-label="Close"
          >
            <XIcon size={13} />
          </button>
        </div>

        <div style={{ padding: "1rem 1.2rem 1.2rem", overflowY: "auto", flex: 1, display: "grid", gap: "0.9rem" }}>
          {error ? (
            <div style={{ background: "#FEF3F2", border: "1px solid #FECACA", color: "#B42318", fontSize: "0.76rem", borderRadius: 10, padding: "0.65rem 0.85rem", lineHeight: 1.55 }}>
              {error}
            </div>
          ) : null}

          {/* ── Campaign ── */}
          <div style={{ fontSize: "0.68rem", fontWeight: 800, color: "#98A2B3", letterSpacing: "0.05em" }}>CAMPAIGN</div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr auto", gap: "0.7rem", alignItems: "end", marginTop: "-0.55rem" }}>
            <div>
              <div style={{ fontSize: "0.72rem", fontWeight: 700, color: "#344054", marginBottom: 5 }}>Campaign name</div>
              <input
                autoFocus
                value={name}
                onChange={(e) => setName(e.target.value)}
                style={{ width: "100%", border: "1px solid #CBD5E1", borderRadius: 9, padding: "0.55rem 0.75rem", fontSize: "0.82rem", color: "#101828", outline: "none", boxSizing: "border-box" }}
              />
            </div>
            <div>
              <div style={{ fontSize: "0.72rem", fontWeight: 700, color: "#344054", marginBottom: 5 }}>Platform</div>
              <div style={{ display: "inline-flex", alignItems: "center", gap: 7, border: "1px solid #EAECF0", background: "#F8FAFC", borderRadius: 9, padding: "0.5rem 0.75rem", fontSize: "0.76rem", fontWeight: 700, color: "#475467" }}>
                {row.platform === "meta" ? <FacebookF size={13} color="#1877F2" /> : <GoogleGLogo size={13} />}
                {row.platform === "meta" ? "Facebook / Meta" : "Google Ads"}
              </div>
            </div>
          </div>

          <div>
            <div style={{ fontSize: "0.72rem", fontWeight: 700, color: "#344054", marginBottom: 5 }}>Objective</div>
            <div style={{ display: "inline-flex", background: "#F2F4F7", borderRadius: 10, padding: 3 }}>
              {objectives.map((o) => (
                <button
                  key={o.value}
                  type="button"
                  onClick={() => setObjective(o.value)}
                  style={{
                    border: "none", borderRadius: 8, padding: "0.4rem 0.85rem", cursor: "pointer",
                    fontSize: "0.76rem", fontWeight: 700,
                    background: objective === o.value ? "#FFFFFF" : "transparent",
                    color: objective === o.value ? "#101828" : "#667085",
                    boxShadow: objective === o.value ? "0 1px 3px rgba(15,23,42,0.12)" : "none",
                  }}
                >
                  {o.label}
                </button>
              ))}
            </div>
          </div>

          {/* ── Budget & schedule ── */}
          <div style={{ fontSize: "0.68rem", fontWeight: 800, color: "#98A2B3", letterSpacing: "0.05em" }}>BUDGET &amp; SCHEDULE</div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "0.7rem", marginTop: "-0.55rem" }}>
            <div>
              <div style={{ fontSize: "0.72rem", fontWeight: 700, color: "#344054", marginBottom: 5 }}>Daily budget</div>
              <div style={{ display: "flex", alignItems: "center", border: "1px solid #CBD5E1", borderRadius: 9, padding: "0 0.75rem" }}>
                <span style={{ fontSize: "0.82rem", fontWeight: 700, color: "#667085" }}>₹</span>
                <input
                  value={budget}
                  onChange={(e) => setBudget(e.target.value)}
                  inputMode="decimal"
                  style={{ flex: 1, border: "none", outline: "none", fontSize: "0.82rem", color: "#101828", padding: "0.55rem 0.4rem", background: "transparent", minWidth: 0 }}
                />
              </div>
            </div>
            <div>
              <div style={{ fontSize: "0.72rem", fontWeight: 700, color: "#344054", marginBottom: 5 }}>Start date</div>
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                style={{ width: "100%", border: "1px solid #CBD5E1", borderRadius: 9, padding: "0.5rem 0.6rem", fontSize: "0.8rem", color: "#101828", outline: "none", boxSizing: "border-box" }}
              />
            </div>
            <div>
              <div style={{ fontSize: "0.72rem", fontWeight: 700, color: "#344054", marginBottom: 5 }}>End date</div>
              <input
                type="date"
                value={endDate}
                disabled={!endEnabled}
                onChange={(e) => setEndDate(e.target.value)}
                style={{ width: "100%", border: "1px solid #CBD5E1", borderRadius: 9, padding: "0.5rem 0.6rem", fontSize: "0.8rem", color: "#101828", outline: "none", boxSizing: "border-box", opacity: endEnabled ? 1 : 0.45 }}
              />
              <label style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 5, fontSize: "0.68rem", color: "#667085", cursor: "pointer" }}>
                <input
                  type="checkbox"
                  checked={!endEnabled}
                  onChange={(e) => setEndEnabled(!e.target.checked)}
                  style={{ accentColor: "#4F46E5" }}
                />
                No end date — run until paused
              </label>
            </div>
          </div>

          <div>
            <div style={{ fontSize: "0.72rem", fontWeight: 700, color: "#344054", marginBottom: 5 }}>Status</div>
            <div style={{ display: "inline-flex", background: "#F2F4F7", borderRadius: 10, padding: 3 }}>
              {statuses.map((s) => (
                <button
                  key={s.value}
                  type="button"
                  onClick={() => setStatus(s.value)}
                  style={{
                    border: "none", borderRadius: 8, padding: "0.4rem 0.8rem", cursor: "pointer",
                    fontSize: "0.76rem", fontWeight: 700,
                    background: status === s.value ? "#FFFFFF" : "transparent",
                    color: status === s.value ? "#101828" : "#667085",
                    boxShadow: status === s.value ? "0 1px 3px rgba(15,23,42,0.12)" : "none",
                  }}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>

          {/* ── Ad creative ── */}
          <div style={{ fontSize: "0.68rem", fontWeight: 800, color: "#98A2B3", letterSpacing: "0.05em" }}>AD CREATIVE</div>
          <div style={{ display: "grid", gap: "0.75rem", marginTop: "-0.55rem" }}>
            <div>
              <div style={{ fontSize: "0.72rem", fontWeight: 700, color: "#344054", marginBottom: 5 }}>Headline</div>
              <input
                value={headline}
                onChange={(e) => setHeadline(e.target.value)}
                placeholder="e.g. Free strategy call this week"
                style={{ width: "100%", border: "1px solid #CBD5E1", borderRadius: 9, padding: "0.55rem 0.75rem", fontSize: "0.82rem", color: "#101828", outline: "none", boxSizing: "border-box" }}
              />
            </div>
            <div>
              <div style={{ fontSize: "0.72rem", fontWeight: 700, color: "#344054", marginBottom: 5 }}>Primary text</div>
              <textarea
                value={primaryText}
                onChange={(e) => setPrimaryText(e.target.value)}
                rows={3}
                placeholder="The text people see above your ad creative"
                style={{ width: "100%", border: "1px solid #CBD5E1", borderRadius: 9, padding: "0.55rem 0.75rem", fontSize: "0.8rem", color: "#101828", outline: "none", boxSizing: "border-box", resize: "vertical", fontFamily: "inherit" }}
              />
            </div>
            <div>
              <div style={{ fontSize: "0.72rem", fontWeight: 700, color: "#344054", marginBottom: 5 }}>Destination URL</div>
              <input
                value={destinationUrl}
                onChange={(e) => setDestinationUrl(e.target.value)}
                inputMode="url"
                placeholder="https://…"
                style={{ width: "100%", border: "1px solid #CBD5E1", borderRadius: 9, padding: "0.55rem 0.75rem", fontSize: "0.8rem", color: "#101828", outline: "none", boxSizing: "border-box" }}
              />
            </div>
          </div>

          <div style={{ fontSize: "0.7rem", color: "#98A2B3", lineHeight: 1.55 }}>
            Everything above is editable. Metrics (spent, impressions, results) keep flowing in — they are read-only performance data. Budget changes respect your plan&apos;s safety guardrails.
          </div>
        </div>

        <div style={{ display: "flex", alignItems: "center", justifyContent: "flex-end", gap: "0.65rem", padding: "0.85rem 1.2rem", borderTop: "1px solid #EEF2F7", background: "#FFFFFF" }}>
          <button
            type="button"
            onClick={onClose}
            style={{ border: "none", background: "transparent", color: "#667085", fontSize: "0.78rem", fontWeight: 700, cursor: "pointer" }}
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => {
              void save();
            }}
            disabled={saving}
            style={{ display: "flex", alignItems: "center", gap: 8, background: saving ? "#A5B4FC" : "#4F46E5", color: "#FFFFFF", border: "none", borderRadius: 10, padding: "0.55rem 1.3rem", fontSize: "0.8rem", fontWeight: 800, cursor: saving ? "wait" : "pointer", boxShadow: "0 4px 12px rgba(79, 70, 229, 0.35)", opacity: saving ? 0.85 : 1 }}
          >
            {saving ? "Saving…" : "Save changes"}
          </button>
        </div>
      </div>
    </div>
  );
}

function CampaignDeleteDialog({
  row,
  onClose,
  onDelete,
}: {
  row: AdRow;
  onClose: () => void;
  onDelete: () => void;
}) {
  return (
    <div
      style={{
        position: "fixed", inset: 0, zIndex: 300, background: "rgba(15, 23, 42, 0.55)",
        backdropFilter: "blur(2px)", display: "grid", placeItems: "center", padding: "3.5rem 1rem 1rem",
      }}
      onClick={onClose}
    >
      <div
        style={{
          background: "#FFFFFF", borderRadius: 16, width: 420, maxWidth: "100%", overflow: "hidden",
          display: "flex", flexDirection: "column", boxShadow: "0 30px 80px rgba(15,23,42,0.45)",
        }}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={`Delete campaign ${row.name}`}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "0.7rem", padding: "1rem 1.2rem", borderBottom: "1px solid #EEF2F7" }}>
          <div style={{ width: 36, height: 36, borderRadius: 10, background: "#FEF3F2", color: "#B42318", display: "grid", placeItems: "center", flexShrink: 0 }}>
            <TrashIcon size={16} color="#B42318" />
          </div>
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: "0.95rem", fontWeight: 800, color: "#101828" }}>Delete campaign?</div>
            <div style={{ fontSize: "0.7rem", color: "#64748B" }}>{row.name} · {row.num}</div>
          </div>
          <button
            type="button"
            onClick={onClose}
            style={{ border: "none", background: "#F2F4F7", borderRadius: 8, width: 28, height: 28, display: "grid", placeItems: "center", cursor: "pointer", color: "#667085" }}
            aria-label="Close"
          >
            <XIcon size={13} />
          </button>
        </div>

        <div style={{ padding: "1rem 1.2rem", flex: 1 }}>
          <div style={{ fontSize: "0.8rem", color: "#344054", lineHeight: 1.6 }}>
            {row.externalId && isRealMetaCampaign({ externalId: row.externalId }) ? (
              <>
                <strong>“{row.name}”</strong> will be deleted from Facebook <em>and</em> removed from this dashboard. This
                cannot be undone — spend already accrued stays on record.
              </>
            ) : (
              <>
                <strong>“{row.name}”</strong> will be removed from this dashboard. This cannot be undone — if the campaign
                is still running at {row.platform === "meta" ? "Meta" : "Google"}, spend already accrued stays on record.
              </>
            )}
          </div>
        </div>

        <div style={{ display: "flex", alignItems: "center", justifyContent: "flex-end", gap: "0.65rem", padding: "0.85rem 1.2rem", borderTop: "1px solid #EEF2F7", background: "#FFFFFF" }}>
          <button
            type="button"
            onClick={onClose}
            style={{ border: "1px solid #EAECF0", background: "#FFFFFF", color: "#344054", borderRadius: 10, padding: "0.5rem 1rem", fontSize: "0.78rem", fontWeight: 700, cursor: "pointer" }}
          >
            Keep campaign
          </button>
          <button
            type="button"
            onClick={onDelete}
            style={{ display: "flex", alignItems: "center", gap: 8, background: "#DC2626", color: "#FFFFFF", border: "none", borderRadius: 10, padding: "0.55rem 1.2rem", fontSize: "0.8rem", fontWeight: 800, cursor: "pointer", boxShadow: "0 4px 12px rgba(220, 38, 38, 0.35)" }}
          >
            <TrashIcon size={13} color="#FFFFFF" /> Delete permanently
          </button>
        </div>
      </div>
    </div>
  );
}

function Switch({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <button
      type="button"
      onClick={() => onChange(!checked)}
      aria-pressed={checked}
      style={{
        width: 38, height: 21, borderRadius: 9999, border: "none", cursor: "pointer", position: "relative",
        background: checked ? "#6366F1" : "#CBD5E1", transition: "background 0.15s ease", flexShrink: 0,
      }}
    >
      <span
        style={{
          position: "absolute", top: 2.5, left: checked ? 20 : 2.5, width: 16, height: 16, borderRadius: 9999,
          background: "#FFFFFF", boxShadow: "0 1px 3px rgba(0,0,0,0.25)", transition: "left 0.15s ease", display: "block",
        }}
      />
    </button>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Instant Ad Builder (offer → niche → discount → ad copy preview → launch)
// ─────────────────────────────────────────────────────────────────────────────

function InstantAdBuilder({
  workspace,
  onClose,
  onLaunched,
}: {
  workspace: Workspace;
  onClose: () => void;
  onLaunched: (name: string, dailyBudget: number) => void;
}) {
  const businessName = workspace.portal.businessName || "YOUR BUSINESS";
  const [step, setStep] = useState(0); // 0 offers · 1 niche · 2 preview
  const [offers, setOffers] = useState<string[]>(BUILDER_OFFERS);
  const [editingIdx, setEditingIdx] = useState<number | null>(null);
  const [editingValue, setEditingValue] = useState("");
  const [selectedOffer, setSelectedOffer] = useState<number | null>(0);
  const [aiPrompt, setAiPrompt] = useState("");
  const [niche, setNiche] = useState<string | null>(null);
  const [nicheQuery, setNicheQuery] = useState("");
  const [discount, setDiscount] = useState("Yes");
  const [budget, setBudget] = useState(500);
  const [targetArea, setTargetArea] = useState("");
  const [editorPane, setEditorPane] = useState<"editor" | "settings">("editor");
  const [copyOpen, setCopyOpen] = useState(true);
  const [copy, setCopy] = useState("");

  const offer = selectedOffer != null ? offers[selectedOffer] : null;
  const business = businessName.toUpperCase();

  const headline = offer ? offer.replace(/!+$/, "") + "! 🎉" : "Your offer headline";
  const niches = NICHE_GROUPS.flatMap((g) => g.items).filter((n) => !nicheQuery.trim() || n.toLowerCase().includes(nicheQuery.trim().toLowerCase()));

  async function launch() {
    const name = headline;
    toast(`🚀 Facebook Ad queued for launch — your agency reviews pacing shortly`, "success");
    onLaunched(name, budget);
    onClose();
  }

  return (
    <div
      style={{
        position: "fixed", inset: 0, zIndex: 300, background: "rgba(15, 23, 42, 0.55)",
        backdropFilter: "blur(2px)", display: "grid", placeItems: step === 2 ? "stretch center" : "center", padding: "3.5rem 1rem 1rem",
      }}
    >
      <div
        style={{
          background: step === 2 ? "#EAECF5" : "#FFFFFF",
          borderRadius: 16,
          width: step === 2 ? "min(980px, 100%)" : 480,
          maxWidth: "100%",
          maxHeight: "calc(100vh - 5rem)",
          overflow: "hidden",
          display: "flex",
          flexDirection: "column",
          boxShadow: "0 30px 80px rgba(15,23,42,0.45)",
        }}
      >
        {step === 0 ? (
          <>
            <BuilderHeader onClose={onClose} />
            <div style={{ overflowY: "auto", padding: "1rem 1.4rem", flex: 1 }}>
              <div style={{ fontSize: "1.08rem", fontWeight: 800, color: "#2563EB", display: "flex", alignItems: "center", gap: 8 }}>
                <TimerIcon size={16} /> Instant Ad Builder
              </div>
              <div style={{ fontSize: "0.8rem", color: "#64748B", margin: "0.35rem 0 1rem" }}>Create a great ad campaign in minutes!</div>

              <div style={{ display: "grid", gap: "0.55rem" }}>
                {offers.map((o, i) => (
                  <div
                    key={i}
                    style={{
                      display: "flex", alignItems: "center", gap: 10, border: "1px solid #E4E7EC", borderRadius: 10,
                      padding: "0.7rem 0.9rem", background: selectedOffer === i ? "#F5F8FF" : "#FFFFFF", cursor: "pointer",
                    }}
                    onClick={() => setSelectedOffer(i)}
                  >
                    <span style={{ width: 15, height: 15, borderRadius: 9999, border: "2px solid", borderColor: selectedOffer === i ? "#4F46E5" : "#CBD5E1", background: selectedOffer === i ? "#4F46E5" : "#FFFFFF", flexShrink: 0 }} />
                    {editingIdx === i ? (
                      <input
                        autoFocus
                        value={editingValue}
                        onChange={(e) => setEditingValue(e.target.value)}
                        onBlur={() => { setOffers((prev) => prev.map((x, ix) => (ix === i ? editingValue || x : x))); setEditingIdx(null); }}
                        style={{ flex: 1, border: "1px solid #CBD5E1", borderRadius: 7, padding: "0.25rem 0.5rem", fontSize: "0.82rem", outline: "none" }}
                      />
                    ) : (
                      <span style={{ flex: 1, fontSize: "0.85rem", fontWeight: 600, color: "#101828" }}>{o}</span>
                    )}
                    <button
                      type="button"
                      onClick={(e) => { e.stopPropagation(); setEditingIdx(i); setEditingValue(o); }}
                      style={{ border: "none", background: "transparent", color: "#6B7280", cursor: "pointer", display: "grid", placeItems: "center" }}
                    >
                      <PencilIcon size={14} />
                    </button>
                  </div>
                ))}
              </div>

              {/* custom AI prompt — gradient border box */}
              <div
                style={{
                  marginTop: "1rem", borderRadius: 12, padding: 2,
                  background: "linear-gradient(90deg, #22C55E 0%, #06B6D4 50%, #3B82F6 100%)",
                }}
              >
                <textarea
                  value={aiPrompt}
                  onChange={(e) => setAiPrompt(e.target.value)}
                  placeholder={`Provide me with the top 5 high converting ad offers for ${business}...`}
                  rows={3}
                  style={{ width: "100%", border: "none", outline: "none", borderRadius: 10, padding: "0.7rem 0.85rem", fontSize: "0.82rem", color: "#101828", resize: "none", background: "#FFFFFF", boxSizing: "border-box" }}
                />
              </div>
            </div>
            <BuilderFooter
              onBack={() => {}}
              onNext={async () => {
                setStep(1);
              }}
              backDisabled
            />
          </>
        ) : null}

        {step === 1 ? (
          <>
            <BuilderHeader onClose={onClose} />
            <div style={{ overflowY: "auto", padding: "1rem 1.4rem", flex: 1 }}>
              {!niche ? (
                <>
                  <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: "0.8rem" }}>
                    <div style={{ position: "relative", flex: 1 }}>
                      <span style={{ position: "absolute", left: 10, top: 9, color: "#98A2B3" }}>
                        <SearchIcon size={14} />
                      </span>
                      <input
                        value={nicheQuery}
                        onChange={(e) => setNicheQuery(e.target.value)}
                        placeholder="Select Category Niche — search industry"
                        style={{ width: "100%", border: "1px solid #E4E7EC", borderRadius: 10, padding: "0.55rem 0.8rem 0.55rem 2rem", fontSize: "0.82rem", outline: "none", boxSizing: "border-box" }}
                      />
                    </div>
                  </div>
                  <div style={{ fontSize: "0.68rem", fontWeight: 800, color: "#98A2B3", letterSpacing: "0.08em", margin: "0.4rem 0 0.5rem" }}>TOP LEVEL · INDUSTRY</div>
                  {NICHE_GROUPS.filter((g) => niches.some((n) => g.items.includes(n))).map((g) => (
                    <div key={g.label} style={{ marginBottom: "0.7rem" }}>
                      <div style={{ fontSize: "0.78rem", fontWeight: 700, color: "#2563EB", margin: "0.35rem 0" }}>{g.label}</div>
                      {g.items
                        .filter((n) => niches.includes(n))
                        .map((n) => (
                          <div
                            key={n}
                            onClick={() => setNiche(n)}
                            style={{
                              display: "flex", alignItems: "center", gap: 10, padding: "0.5rem 0.6rem", borderRadius: 8, cursor: "pointer",
                              fontSize: "0.84rem", color: "#101828",
                            }}
                          >
                            <span style={{ width: 15, height: 15, borderRadius: 9999, border: "2px solid #CBD5E1", flexShrink: 0 }} />
                            {n}
                          </div>
                        ))}
                    </div>
                  ))}
                </>
              ) : (
                <>
                  <div style={{ fontSize: "1.08rem", fontWeight: 800, color: "#2563EB", marginBottom: 4 }}>Select Your Target Niche</div>
                  <div style={{ fontSize: "0.8rem", color: "#64748B", marginBottom: "1.1rem" }}>Select your industry to create a targeted ad.</div>

                  <div style={{ border: "1px solid #E4E7EC", borderRadius: 12, padding: "0.75rem 0.95rem", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, marginBottom: "0.75rem" }}>
                    <div>
                      <div style={{ fontSize: "0.7rem", fontWeight: 700, color: "#64748B" }}>Select Category Niche</div>
                      <div style={{ fontSize: "0.88rem", fontWeight: 700, color: "#101828", marginTop: 2 }}>{niche}</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setNiche(null)}
                      style={{ width: 24, height: 24, borderRadius: 9999, background: "#1F2937", color: "#FFFFFF", border: "none", cursor: "pointer", display: "grid", placeItems: "center" }}
                    >
                      <XIcon size={12} />
                    </button>
                  </div>

                  <select
                    value={discount}
                    onChange={(e) => setDiscount(e.target.value)}
                    style={{ width: "100%", border: "1px solid #E4E7EC", borderRadius: 12, padding: "0.7rem 0.9rem", fontSize: "0.84rem", color: "#101828", background: "#FFFFFF", outline: "none" }}
                  >
                    <option value="Yes">Include a discount offer? — Yes</option>
                    <option value="No">Include a discount offer? — No</option>
                  </select>
                </>
              )}
            </div>
            <BuilderFooter
              onBack={() => (niche ? setNiche(null) : setStep(0))}
              onNext={() => {
                if (!offer || !niche) return;
                setCopy(
                  `🔥 Calling all ${niche.toLowerCase()} lovers in {{Target Area Name}}!! Get ready to enjoy ${offer} only at {{Business Name}}!\n\nSavor it today — visit your nearest ${businessName} or order online. ${discount === "Yes" ? "Limited-period offer — grab it before it's gone!" : "Walk in today and treat yourself!"}\n\nHurry! This offer is just for first-time customers in your area. Don't miss out! 🎉`,
                );
                setStep(2);
              }}
              nextDisabled={!niche}
            />
          </>
        ) : null}

        {step === 2 ? (
          <>
            {/* campaign preview top bar */}
            <div style={{ display: "flex", alignItems: "center", gap: 12, background: "#FFFFFF", borderBottom: "1px solid #E4E7EC", padding: "0.7rem 1rem" }}>
              <div style={{ width: 26, height: 26, borderRadius: 8, background: "#EEF2FF", color: "#4F46E5", display: "grid", placeItems: "center" }}>
                <MegaphoneIcon size={13} />
              </div>
              <div>
                <div style={{ fontSize: "0.66rem", fontWeight: 700, color: "#98A2B3", letterSpacing: "0.06em" }}>CAMPAIGN</div>
                <div style={{ fontSize: "0.92rem", fontWeight: 800, color: "#101828" }}>{headline}</div>
              </div>
              <button
                type="button"
                onClick={onClose}
                style={{ marginLeft: "auto", width: 30, height: 30, borderRadius: 9999, background: "#1F2937", color: "#FFFFFF", border: "none", cursor: "pointer", display: "grid", placeItems: "center" }}
              >
                <XIcon size={13} />
              </button>
            </div>

            <div style={{ overflowY: "auto", padding: "1rem 1.2rem 1.2rem", display: "grid", gridTemplateColumns: "minmax(0, 302px) minmax(0, 1fr)", gap: "1.1rem", flex: 1 }}>
              {/* Facebook post preview */}
              <div style={{ position: "relative" }}>
                <div style={{ position: "absolute", left: -14, top: 14, zIndex: 2, width: 34, height: 34, borderRadius: 10, background: "#1877F2", display: "grid", placeItems: "center", boxShadow: "0 4px 10px rgba(24,119,242,0.4)" }}>
                  <FacebookF size={19} />
                </div>
                <div style={{ background: "#3D5A98", borderRadius: 4, padding: "10px 4px 0", height: "100%" }}>
                  <div style={{ background: "#FFFFFF", borderRadius: 3, overflow: "hidden" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "0.55rem 0.7rem" }}>
                      <div style={{ width: 28, height: 28, borderRadius: 9999, background: "linear-gradient(135deg, #6366F1, #4F46E5)", color: "#FFFFFF", display: "grid", placeItems: "center", fontSize: "0.7rem", fontWeight: 800 }}>
                        {businessName.charAt(0).toUpperCase()}
                      </div>
                      <div style={{ flex: 1, lineHeight: 1.3 }}>
                        <div style={{ fontSize: "0.72rem", fontWeight: 700, color: "#101828" }}>{businessName}</div>
                        <div style={{ fontSize: "0.6rem", color: "#667085" }}>🌍 Sponsored</div>
                      </div>
                    </div>
                    <div
                      style={{
                        height: 270, display: "grid", placeItems: "center", position: "relative",
                        background: "radial-gradient(circle at 50% 42%, rgba(254,215,120,0.75) 0%, rgba(249,115,22,0.4) 34%, #1E1B4B 78%)",
                      }}
                    >
                      <span style={{ fontSize: "4.2rem", filter: "drop-shadow(0 10px 18px rgba(0,0,0,0.45))" }}>{niche === "Pizzeria" || hashNum(businessName) % 2 === 0 ? "🍕" : NICHE_EMOJI(niche)}</span>
                      <div style={{ position: "absolute", bottom: 10, left: 10, right: 10, background: "rgba(15,23,42,0.72)", backdropFilter: "blur(4px)", borderRadius: 10, padding: "0.6rem 0.75rem" }}>
                        <div style={{ color: "#FFFFFF", fontSize: "0.8rem", fontWeight: 800, lineHeight: 1.35 }}>{headline}</div>
                        <button type="button" style={{ marginTop: 6, background: "#FFFFFF", color: "#101828", border: "none", borderRadius: 7, padding: "0.3rem 0.85rem", fontSize: "0.7rem", fontWeight: 800, cursor: "pointer" }}>
                          Get Offer
                        </button>
                      </div>
                    </div>
                    <div style={{ padding: "0.5rem 0.7rem", display: "flex", justifyContent: "space-between", fontSize: "0.62rem", color: "#667085" }}>
                      <span>👍❤️ {String(120 + (hashNum(headline) % 200))}</span>
                      <span>{String(8 + (hashNum(businessName) % 20))} Comments · {String(2 + (hashNum(offer || "") % 10))} Shares</span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Right: ad editor / settings */}
              <div style={{ padding: "0.9rem 0.1rem", display: "flex", flexDirection: "column", gap: "0.75rem", minWidth: 0 }}>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", background: "#F1F5F9", borderRadius: 9999, padding: 3 }}>
                  {(["editor", "settings"] as const).map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setEditorPane(p)}
                      style={{
                        border: "none", cursor: "pointer", borderRadius: 9999, padding: "0.42rem 0.6rem",
                        fontSize: "0.76rem", fontWeight: 700,
                        background: editorPane === p ? "#FFFFFF" : "transparent",
                        color: editorPane === p ? "#1E293B" : "#64748B",
                        boxShadow: editorPane === p ? "0 1px 3px rgba(15,23,42,0.15)" : "none",
                      }}
                    >
                      {p === "editor" ? "Ad Editor" : "Ad Settings"}
                    </button>
                  ))}
                </div>

                {editorPane === "editor" ? (
                  <>
                    <button
                      type="button"
                      onClick={() => setCopyOpen(!copyOpen)}
                      style={{ display: "flex", alignItems: "center", gap: 8, background: "none", border: "none", padding: 0, cursor: "pointer" }}
                    >
                      <span style={{ width: 18, height: 18, borderRadius: 9999, background: "#D1FAE5", display: "grid", placeItems: "center" }}>
                        <CheckIcon size={10} />
                      </span>
                      <span style={{ fontSize: "0.84rem", fontWeight: 800, color: "#101828" }}>Ad Copy 1/3</span>
                      <span style={{ color: "#98A2B3", display: "grid", placeItems: "center", marginLeft: "auto" }}>
                        <ChevronDownIcon size={12} />
                      </span>
                    </button>
                    {copyOpen ? (
                      <>
                        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                          <span style={{ fontSize: "0.72rem", fontWeight: 700, color: "#64748B" }}>Ad Copy 1</span>
                          <span style={{ fontSize: "0.68rem", color: "#98A2B3" }}>{copy.length}</span>
                        </div>
                        <textarea
                          value={copy}
                          onChange={(e) => setCopy(e.target.value)}
                          rows={7}
                          style={{ width: "100%", border: "1px solid #E4E7EC", borderRadius: 10, padding: "0.6rem 0.75rem", fontSize: "0.78rem", lineHeight: 1.6, color: "#101828", outline: "none", resize: "vertical", boxSizing: "border-box" }}
                        />
                        <textarea
                          value={`Savor the ${niche?.toLowerCase() ?? "experience"} everyone in {{Target Area Name}} is talking about — come see why locals rate ${businessName} five stars.`}
                          onChange={() => {}}
                          rows={2}
                          style={{ width: "100%", border: "1px solid #F1F5F9", borderRadius: 10, padding: "0.55rem 0.7rem", fontSize: "0.74rem", lineHeight: 1.6, color: "#344054", background: "#F8FAFC", outline: "none", resize: "none", boxSizing: "border-box" }}
                        />
                      </>
                    ) : null}
                  </>
                ) : (
                  <>
                    <label style={{ display: "block" }}>
                      <span style={{ display: "block", fontSize: "0.72rem", fontWeight: 700, color: "#64748B", marginBottom: 5 }}>Daily budget (₹)</span>
                      <input
                        type="number"
                        min={120}
                        value={budget}
                        onChange={(e) => setBudget(Math.max(120, Number(e.target.value) || 120))}
                        style={{ width: "100%", border: "1px solid #E4E7EC", borderRadius: 10, padding: "0.55rem 0.75rem", fontSize: "0.84rem", outline: "none", boxSizing: "border-box" }}
                      />
                    </label>
                    <label style={{ display: "block" }}>
                      <span style={{ display: "block", fontSize: "0.72rem", fontWeight: 700, color: "#64748B", marginBottom: 5 }}>Target area</span>
                      <input
                        value={targetArea}
                        onChange={(e) => setTargetArea(e.target.value)}
                        placeholder={`e.g. 5 km around ${businessName}`}
                        style={{ width: "100%", border: "1px solid #E4E7EC", borderRadius: 10, padding: "0.55rem 0.75rem", fontSize: "0.84rem", outline: "none", boxSizing: "border-box" }}
                      />
                    </label>
                    <div style={{ fontSize: "0.72rem", color: "#64748B", lineHeight: 1.6 }}>
                      Niche: <strong style={{ color: "#101828" }}>{niche}</strong> · Discount offer: <strong style={{ color: "#101828" }}>{discount}</strong> · Platform: <strong style={{ color: "#101828" }}>Facebook</strong>
                    </div>
                  </>
                )}

                <div style={{ marginTop: "auto", display: "flex", justifyContent: "flex-end" }}>
                  <button
                    type="button"
                    onClick={() => void launch()}
                    style={{
                      background: "linear-gradient(135deg, #FCD34D, #F59E0B)", color: "#78350F", border: "none",
                      borderRadius: 10, padding: "0.7rem 1.4rem", fontSize: "0.84rem", fontWeight: 800, cursor: "pointer",
                      boxShadow: "0 8px 20px rgba(245, 158, 11, 0.35)", display: "flex", alignItems: "center", gap: 8,
                    }}
                  >
                    <span style={{ width: 15, height: 15, borderRadius: 9999, background: "#FFFFFF33", display: "grid", placeItems: "center" }}>
                      <FacebookF size={10} color="#78350F" />
                    </span>
                    Launch Facebook Ad
                  </button>
                </div>
              </div>
            </div>
          </>
        ) : null}
      </div>
    </div>
  );
}

function NICHE_EMOJI(niche: string | null): string {
  const table: Record<string, string> = {
    "Gym & Fitness": "🏋️", "Yoga Studio": "🧘", Barbershops: "💈", "Hair Salon": "💇", "Day Spa": "🧖",
    Pizzeria: "🍕", "Family Restaurant": "🍽️", "Cafe & Bakery": "☕", "Sweet Shop": "🍮",
    "Home Cleaning": "🧹", "Pet Grooming": "🐕", Massage: "💆", Fashion: "👗", "Dental Clinic": "🦷",
  };
  return table[niche ?? ""] ?? "🛍️";
}

function BuilderHeader({ onClose }: { onClose: () => void }) {
  return (
    <div style={{ display: "flex", justifyContent: "flex-end", padding: "0.9rem 0.9rem 0" }}>
      <button
        type="button"
        onClick={onClose}
        style={{ width: 30, height: 30, borderRadius: 9999, background: "#1F2937", color: "#FFFFFF", border: "none", cursor: "pointer", display: "grid", placeItems: "center" }}
      >
        <XIcon size={13} />
      </button>
    </div>
  );
}

function BuilderFooter({
  onBack,
  onNext,
  backDisabled,
  nextDisabled,
  backLabel = "Back",
  nextLabel = "Next",
}: {
  onBack: () => void;
  onNext: () => void;
  backDisabled?: boolean;
  nextDisabled?: boolean;
  backLabel?: string;
  nextLabel?: string;
}) {
  return (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "flex-end", gap: "0.65rem", padding: "0.85rem 1.2rem", borderTop: "1px solid #EEF2F7", background: "#FFFFFF" }}>
      <button
        type="button"
        disabled={backDisabled}
        onClick={onBack}
        style={{
          display: "flex", alignItems: "center", gap: 6, background: "#2563EB", color: "#FFFFFF",
          border: "none", borderRadius: 10, padding: "0.55rem 1.15rem", fontSize: "0.8rem", fontWeight: 700,
          cursor: backDisabled ? "default" : "pointer", opacity: backDisabled ? 0.55 : 1,
        }}
      >
        ⬦ {backLabel}
      </button>
      <button
        type="button"
        disabled={nextDisabled}
        onClick={onNext}
        style={{
          background: "#1D4ED8", color: "#FFFFFF", border: "none", borderRadius: 10, padding: "0.55rem 1.5rem",
          fontSize: "0.8rem", fontWeight: 800, cursor: nextDisabled ? "default" : "pointer", opacity: nextDisabled ? 0.5 : 1,
          boxShadow: "0 4px 12px rgba(37, 99, 235, 0.35)",
        }}
      >
        {nextLabel} ▾
      </button>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// AD ACCOUNTS tab — ONE connectable account per platform: the OWNER's own
// Facebook / Google Ads account. The connect dialogs open facebook.com's /
// accounts.google.com's OWN Login popups and the grants are stored per portal
// (("portal:<portalId>" in the token vaults) — they NEVER touch the agency
// vaults, and nothing from the agency's shared ads console (useAdsState)
// auto-appears or auto-connects here. Agency-run accounts (including other
// clients') are set up only by the agency on request.
// ─────────────────────────────────────────────────────────────────────────────

// ─────────────────────────────────────────────────────────────────────────────
// Facebook connect dialog — the OWNER's own Facebook ad account. Opens facebook.com's
// OWN Login dialog in the popup window (600×700 — we never render or collect a
// password screen; the whole dialog is on facebook.com), then the owner picks which
// ad account to connect. Committing stores only the facebook-hosted grant's token on
// the server (encrypted), scoped to THIS portal — never inside the agency vault.
// ─────────────────────────────────────────────────────────────────────────────

function FacebookAccountDialog({
  slug,
  businessName,
  state,
  onClose,
  onChanged,
}: {
  slug: string;
  businessName: string;
  state: OwnerFacebookState | null;
  onClose: () => void;
  onChanged: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Ad accounts returned by the Facebook popup, waiting for the owner to pick one.
  const [pending, setPending] = useState<FbAdAccount[] | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [fbUser, setFbUser] = useState<{ id: string; name: string } | null>(null);

  const connected = state?.status === "connected";
  const expired = state?.status === "token_expired";
  const selectedName = pending?.find((a) => a.id === selectedId)?.name ?? null;

  /** Continue with Facebook → facebook.com's own OAuth dialog in the popup. */
  async function startConnect() {
    setError(null);
    setBusy(true);
    try {
      const outcome = await authenticateOwnerFacebook(slug);
      if (!outcome.ok) {
        setError(outcome.code === "not_configured" ? NOT_CONFIGURED_MESSAGE : outcome.reason);
        return;
      }
      if (!outcome.adAccounts.length) {
        setError("Facebook sign-in succeeded, but no ad account was found — create one in Meta Business Manager.");
        return;
      }
      setFbUser(outcome.fbUser ?? null);
      setSelectedId(outcome.adAccounts[0]?.id ?? null);
      setPending(outcome.adAccounts);
    } finally {
      setBusy(false);
    }
  }

  /** Commit the picked ad account — stored server-side, scoped to this portal. */
  async function commit() {
    if (!pending || !selectedId) return;
    setError(null);
    setBusy(true);
    try {
      const res = await selectOwnerFacebookAccounts(slug, [selectedId]);
      if (!res.ok) {
        setError(res.error ?? "This ad account could not be connected. Please try again.");
        return;
      }
      toast(`${selectedName ?? "Facebook ad account"} connected ✅`, "success");
      setPending(null);
      onChanged();
    } finally {
      setBusy(false);
    }
  }

  async function doDisconnect() {
    setError(null);
    setBusy(true);
    try {
      const res = await disconnectOwnerFacebook(slug);
      if (!res.ok) {
        setError(res.error ?? "Disconnect failed — please try again.");
        return;
      }
      toast("Facebook account disconnected.", "info");
      onChanged();
    } finally {
      setBusy(false);
    }
  }

  const view = pending != null ? "pick" : connected ? "managed" : "connect";
  const banner = error ?? (state != null && !state.configured && !fbUser ? NOT_CONFIGURED_MESSAGE : null);

  return (
    <div
      style={{
        position: "fixed", inset: 0, zIndex: 300, background: "rgba(15, 23, 42, 0.55)",
        backdropFilter: "blur(2px)", display: "grid", placeItems: "center", padding: "3.5rem 1rem 1rem",
      }}
      onClick={busy ? undefined : onClose}
    >
      <div
        style={{
          background: "#FFFFFF", borderRadius: 16, width: 480, maxWidth: "100%",
          maxHeight: "calc(100vh - 5rem)", overflow: "hidden", display: "flex", flexDirection: "column",
          boxShadow: "0 30px 80px rgba(15,23,42,0.45)",
        }}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Connect Facebook ad account"
      >
        {/* Header */}
        <div style={{ display: "flex", alignItems: "center", gap: "0.7rem", padding: "1rem 1.2rem", borderBottom: "1px solid #EEF2F7" }}>
          <div style={{ width: 36, height: 36, borderRadius: 10, background: "#1877F2", display: "grid", placeItems: "center", flexShrink: 0 }}>
            <FacebookF size={18} />
          </div>
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: "0.95rem", fontWeight: 800, color: "#101828" }}>
              {view === "pick" ? "Pick a Facebook ad account" : "Connect Facebook account"}
            </div>
            <div style={{ fontSize: "0.7rem", color: "#64748B" }}>
              {view === "pick" ? "Choose the account that runs ads for your business." : `Runs alongside your agency-managed ads · ${businessName}`}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            style={{ border: "none", background: "#F2F4F7", borderRadius: 8, width: 28, height: 28, display: "grid", placeItems: "center", cursor: "pointer", color: "#667085" }}
            aria-label="Close"
          >
            <XIcon size={13} />
          </button>
        </div>

        {/* Body */}
        <div style={{ overflowY: "auto", padding: "1rem 1.2rem", flex: 1 }}>
          {banner ? (
            <div style={{ background: "#FEF3F2", border: "1px solid #FECACA", color: "#B42318", fontSize: "0.76rem", borderRadius: 10, padding: "0.65rem 0.85rem", lineHeight: 1.55, marginBottom: "0.85rem" }}>
              {banner}
            </div>
          ) : null}

          {state == null || (state != null && !pending && busy) ? (
            <div style={{ display: "grid", placeItems: "center", padding: "2rem 0" }}>
              <div style={{ width: 26, height: 26, border: "3px solid #DBEAFE", borderTopColor: "#1877F2", borderRadius: "50%", animation: "spin 0.9s linear infinite" }} />
              <div style={{ fontSize: "0.76rem", color: "#64748B", marginTop: "0.7rem" }}>
                {state == null ? "Checking your Facebook connection…" : "Waiting for Facebook…"}
              </div>
            </div>
          ) : view === "pick" ? (
            <>
              <div style={{ fontSize: "0.76rem", color: "#344054", marginBottom: "0.7rem", lineHeight: 1.55 }}>
                {fbUser ? (
                  <>
                    Signed in as <strong>{fbUser.name}</strong>. These are the ad accounts Facebook shared for this sign-in — pick the one to use for {businessName}.
                  </>
                ) : (
                  <>These are the ad accounts Facebook shared for this sign-in — pick the one to use for {businessName}.</>
                )}
              </div>
              <div style={{ display: "grid", gap: "0.55rem" }}>
                {pending!.map((a) => (
                  <div
                    key={a.id}
                    onClick={() => setSelectedId(a.id)}
                    style={{
                      display: "flex", alignItems: "center", gap: 10, border: "1px solid #E4E7EC", borderRadius: 10,
                      padding: "0.7rem 0.9rem", background: selectedId === a.id ? "#F5F8FF" : "#FFFFFF",
                      borderColor: selectedId === a.id ? "#1877F2" : "#E4E7EC", cursor: "pointer",
                    }}
                  >
                    <span style={{ width: 15, height: 15, borderRadius: 9999, border: "2px solid", borderColor: selectedId === a.id ? "#1877F2" : "#CBD5E1", background: selectedId === a.id ? "#1877F2" : "#FFFFFF", flexShrink: 0 }} />
                    <FacebookF size={13} color="#1877F2" />
                    <div style={{ flex: 1, lineHeight: 1.4 }}>
                      <div style={{ fontSize: "0.8rem", fontWeight: 700, color: "#101828" }}>{a.name}</div>
                      <div style={{ fontSize: "0.66rem", color: "#98A2B3" }}>{a.accountId} · {a.currency} · {a.timezoneName}</div>
                    </div>
                  </div>
                ))}
              </div>
            </>
          ) : view === "managed" ? (
            <>
              <div style={{ display: "flex", alignItems: "center", gap: 10, background: "#ECFDF5", border: "1px solid #A7F3D0", borderRadius: 12, padding: "0.75rem 0.9rem" }}>
                <span style={{ width: 26, height: 26, borderRadius: 8, background: "#D1FAE5", color: "#059669", display: "grid", placeItems: "center", flexShrink: 0 }}>✓</span>
                <div style={{ fontSize: "0.78rem", color: "#065F46", lineHeight: 1.5 }}>
                  <strong>{state.profile?.name ?? "Your Facebook account"}</strong> is connected. Your selected ad accounts are listed below.
                </div>
              </div>
              <div style={{ marginTop: "0.85rem", fontSize: "0.7rem", fontWeight: 800, color: "#98A2B3", letterSpacing: "0.04em" }}>
                CONNECTED AD ACCOUNTS
              </div>
              <div style={{ display: "grid", gap: "0.55rem", marginTop: "0.45rem" }}>
                {state.adAccounts.filter((a) => state.selectedAdAccountIds.includes(a.id)).map((a) => {
                  const granted = state.adAccounts.some((x) => x.id === a.id);
                  return (
                    <div key={a.id} style={{ border: "1px solid #EAECF0", borderRadius: 10, padding: "0.65rem 0.8rem", display: "flex", alignItems: "center", gap: 10, background: granted ? "#FFFFFF" : "#F9FAFB" }}>
                      <FacebookF size={13} color="#1877F2" />
                      <div style={{ flex: 1, lineHeight: 1.4 }}>
                        <div style={{ fontSize: "0.78rem", fontWeight: 700, color: "#101828" }}>{a.name}</div>
                        <div style={{ fontSize: "0.66rem", color: "#98A2B3" }}>{a.accountId} · {a.currency}</div>
                      </div>
                      {granted ? <CheckIcon size={12} /> : null}
                    </div>
                  );
                })}
                {state.adAccounts.filter((a) => state.selectedAdAccountIds.includes(a.id)).length === 0 ? (
                  <div style={{ fontSize: "0.78rem", color: "#64748B" }}>No ad account was picked yet — reconnect to choose one.</div>
                ) : null}
              </div>
              <div style={{ fontSize: "0.7rem", color: "#98A2B3", marginTop: "0.9rem", lineHeight: 1.55 }}>
                This grant is yours alone: it was made through Facebook&apos;s official login on facebook.com and is stored separately from anything your agency connects — removing it never touches agency ads.
              </div>
            </>
          ) : (
            <>
              <div style={{ fontSize: "0.8rem", color: "#344054", lineHeight: 1.6 }}>
                {expired ? (
                  <>Your Facebook sign-in <strong>expired</strong>. Reconnect so your campaigns keep reading spend and results — everything stays on your account.</>
                ) : (
                  <>Connect your own Facebook ad account to run campaigns for {businessName}. You&apos;ll sign in through <strong>Facebook&apos;s official login popup</strong> — then pick the ad account you want to use.</>
                )}
              </div>
              <div style={{ background: "#F0F6FF", border: "1px solid #C7D2FE", borderRadius: 12, padding: "0.75rem 0.9rem", marginTop: "0.85rem", fontSize: "0.74rem", color: "#1E40AF", lineHeight: 1.6 }}>
                🔒 <strong>Secure by design.</strong> The entire sign-in happens on facebook.com — your password is never seen by this app. Only an encrypted, Facebook-issued access key is saved on our servers, for this dashboard alone.
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        <div style={{ display: "flex", alignItems: "center", justifyContent: view === "managed" ? "space-between" : "flex-end", gap: "0.65rem", padding: "0.85rem 1.2rem", borderTop: "1px solid #EEF2F7", background: "#FFFFFF" }}>
          {view === "managed" ? (
            <button
              type="button"
              disabled={busy}
              onClick={doDisconnect}
              style={{ border: "1px solid #FECACA", background: "#FFFFFF", color: "#B42318", borderRadius: 10, padding: "0.5rem 1rem", fontSize: "0.78rem", fontWeight: 700, cursor: busy ? "default" : "pointer", opacity: busy ? 0.5 : 1 }}
            >
              Disconnect
            </button>
          ) : null}
          {view === "pick" ? (
            <button
              type="button"
              disabled={busy || !selectedId}
              onClick={commit}
              style={{ display: "flex", alignItems: "center", gap: 8, background: "#1877F2", color: "#FFFFFF", border: "none", borderRadius: 10, padding: "0.55rem 1.3rem", fontSize: "0.8rem", fontWeight: 800, cursor: busy || !selectedId ? "default" : "pointer", opacity: busy || !selectedId ? 0.5 : 1, boxShadow: "0 4px 12px rgba(24, 119, 242, 0.35)" }}
            >
              {busy ? "Connecting…" : `Connect ${selectedName ? `“${selectedName}”` : "account"}`}
            </button>
          ) : view === "managed" ? (
            <button
              type="button"
              disabled={busy}
              onClick={startConnect}
              style={{ border: "1px solid #EAECF0", background: "#FFFFFF", color: "#344054", borderRadius: 10, padding: "0.5rem 1rem", fontSize: "0.78rem", fontWeight: 700, cursor: busy ? "default" : "pointer", opacity: busy ? 0.5 : 1 }}
            >
              Connect a different account…
            </button>
          ) : (
            <div style={{ display: "flex", alignItems: "center", gap: "0.65rem" }}>
              <button
                type="button"
                onClick={onClose}
                style={{ border: "none", background: "transparent", color: "#667085", fontSize: "0.78rem", fontWeight: 700, cursor: "pointer" }}
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busy || (state != null && state.configured === false)}
                onClick={startConnect}
                style={{ display: "flex", alignItems: "center", gap: 8, background: "#1877F2", color: "#FFFFFF", border: "none", borderRadius: 10, padding: "0.55rem 1.3rem", fontSize: "0.8rem", fontWeight: 800, cursor: busy || (state != null && !state.configured) ? "default" : "pointer", opacity: busy || (state != null && !state.configured) ? 0.5 : 1, boxShadow: "0 4px 12px rgba(24, 119, 242, 0.35)" }}
              >
                <FacebookF size={13} /> {expired ? "Reconnect with Facebook" : busy ? "Waiting for Facebook…" : "Continue with Facebook"}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Google connect dialog — the OWNER's own Google Ads account. Opens GOOGLE's OWN
// "Choose an account" dialog in the popup window (600×700 — the whole sign-in and
// consent happen on accounts.google.com; we never render or collect a password
// screen), then the owner picks which Google Ads account to connect. Committing
// stores only the Google-issued grant on the server (encrypted), scoped to THIS
// portal — never inside the agency vault.
// ─────────────────────────────────────────────────────────────────────────────

function GoogleAccountDialog({
  slug,
  businessName,
  state,
  onClose,
  onChanged,
}: {
  slug: string;
  businessName: string;
  state: OwnerGoogleState | null;
  onClose: () => void;
  onChanged: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Google Ads accounts returned by the Google popup, waiting for the owner to pick one.
  const [pending, setPending] = useState<GoogleCustomer[] | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [googleUser, setGoogleUser] = useState<{ id: string; email: string; name: string } | null>(null);

  const connected = state?.status === "connected";
  const expired = state?.status === "token_expired";
  const selectedName = pending?.find((c) => c.customerId === selectedId)?.descriptiveName ?? null;

  /** Continue with Google → Google's own OAuth dialog in the popup. */
  async function startConnect() {
    setError(null);
    setBusy(true);
    try {
      const outcome = await authenticateOwnerGoogle(slug);
      if (!outcome.ok) {
        setError(outcome.code === "not_configured" ? GOOGLE_NOT_CONFIGURED_MESSAGE : outcome.reason);
        return;
      }
      if (!outcome.customers.length) {
        setError(
          outcome.customersError
            ? `Google sign-in succeeded, but the Google Ads accounts could not be listed: ${outcome.customersError}`
            : "Google sign-in succeeded, but no Google Ads account was found — create one at ads.google.com and grant this Google account access.",
        );
        return;
      }
      setGoogleUser(outcome.googleUser);
      setSelectedId(outcome.customers[0]?.customerId ?? null);
      setPending(outcome.customers);
    } finally {
      setBusy(false);
    }
  }

  /** Commit the picked Google Ads account — stored server-side, scoped to this portal. */
  async function commit() {
    if (!pending || !selectedId) return;
    setError(null);
    setBusy(true);
    try {
      const res = await selectOwnerGoogleCustomers(slug, [selectedId]);
      if (!res.ok) {
        setError(res.error ?? "This Google Ads account could not be connected. Please try again.");
        return;
      }
      toast(`${selectedName ?? "Google Ads account"} connected ✅`, "success");
      setPending(null);
      onChanged();
    } finally {
      setBusy(false);
    }
  }

  async function doDisconnect() {
    setError(null);
    setBusy(true);
    try {
      const res = await disconnectOwnerGoogle(slug);
      if (!res.ok) {
        setError(res.error ?? "Disconnect failed — please try again.");
        return;
      }
      toast("Google Ads account disconnected.", "info");
      onChanged();
    } finally {
      setBusy(false);
    }
  }

  const view = pending != null ? "pick" : connected ? "managed" : "connect";
  const banner = error ?? (state != null && !state.configured && !googleUser ? GOOGLE_NOT_CONFIGURED_MESSAGE : null);

  return (
    <div
      style={{
        position: "fixed", inset: 0, zIndex: 300, background: "rgba(15, 23, 42, 0.55)",
        backdropFilter: "blur(2px)", display: "grid", placeItems: "center", padding: "3.5rem 1rem 1rem",
      }}
      onClick={busy ? undefined : onClose}
    >
      <div
        style={{
          background: "#FFFFFF", borderRadius: 16, width: 480, maxWidth: "100%",
          maxHeight: "calc(100vh - 5rem)", overflow: "hidden", display: "flex", flexDirection: "column",
          boxShadow: "0 30px 80px rgba(15,23,42,0.45)",
        }}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Connect Google Ads account"
      >
        {/* Header */}
        <div style={{ display: "flex", alignItems: "center", gap: "0.7rem", padding: "1rem 1.2rem", borderBottom: "1px solid #EEF2F7" }}>
          <div style={{ width: 36, height: 36, borderRadius: 10, background: "#F8FAFC", border: "1px solid #EEF2F7", display: "grid", placeItems: "center", flexShrink: 0 }}>
            <GoogleGLogo size={20} />
          </div>
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: "0.95rem", fontWeight: 800, color: "#101828" }}>
              {view === "pick" ? "Pick a Google Ads account" : "Connect Google Ads account"}
            </div>
            <div style={{ fontSize: "0.7rem", color: "#64748B" }}>
              {view === "pick" ? "Choose the account that runs Search campaigns for your business." : `Runs alongside your agency-managed ads · ${businessName}`}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            style={{ border: "none", background: "#F2F4F7", borderRadius: 8, width: 28, height: 28, display: "grid", placeItems: "center", cursor: "pointer", color: "#667085" }}
            aria-label="Close"
          >
            <XIcon size={13} />
          </button>
        </div>

        {/* Body */}
        <div style={{ overflowY: "auto", padding: "1rem 1.2rem", flex: 1 }}>
          {banner ? (
            <div style={{ background: "#FEF3F2", border: "1px solid #FECACA", color: "#B42318", fontSize: "0.76rem", borderRadius: 10, padding: "0.65rem 0.85rem", lineHeight: 1.55, marginBottom: "0.85rem" }}>
              {banner}
            </div>
          ) : null}

          {state == null || (state != null && !pending && busy) ? (
            <div style={{ display: "grid", placeItems: "center", padding: "2rem 0" }}>
              <div style={{ width: 26, height: 26, border: "3px solid #E2E8F0", borderTopColor: "#4285F4", borderRadius: "50%", animation: "spin 0.9s linear infinite" }} />
              <div style={{ fontSize: "0.76rem", color: "#64748B", marginTop: "0.7rem" }}>
                {state == null ? "Checking your Google connection…" : "Waiting for Google…"}
              </div>
            </div>
          ) : view === "pick" ? (
            <>
              <div style={{ fontSize: "0.76rem", color: "#344054", marginBottom: "0.7rem", lineHeight: 1.55 }}>
                {googleUser ? (
                  <>
                    Signed in as <strong>{googleUser.email}</strong>. These are the Google Ads accounts shared with this sign-in — pick the one to use for {businessName}.
                  </>
                ) : (
                  <>These are the Google Ads accounts shared with this sign-in — pick the one to use for {businessName}.</>
                )}
              </div>
              <div style={{ display: "grid", gap: "0.55rem" }}>
                {pending!.map((c) => (
                  <div
                    key={c.customerId}
                    onClick={() => setSelectedId(c.customerId)}
                    style={{
                      display: "flex", alignItems: "center", gap: 10, border: "1px solid #E4E7EC", borderRadius: 10,
                      padding: "0.7rem 0.9rem", background: selectedId === c.customerId ? "#F5F8FF" : "#FFFFFF",
                      borderColor: selectedId === c.customerId ? "#4285F4" : "#E4E7EC", cursor: "pointer",
                    }}
                  >
                    <span style={{ width: 15, height: 15, borderRadius: 9999, border: "2px solid", borderColor: selectedId === c.customerId ? "#4285F4" : "#CBD5E1", background: selectedId === c.customerId ? "#4285F4" : "#FFFFFF", flexShrink: 0 }} />
                    <GoogleGLogo size={13} />
                    <div style={{ flex: 1, lineHeight: 1.4 }}>
                      <div style={{ fontSize: "0.8rem", fontWeight: 700, color: "#101828" }}>{c.descriptiveName || `Google Ads ${formatCustomerId(c.customerId)}`}</div>
                      <div style={{ fontSize: "0.66rem", color: "#98A2B3" }}>{formatCustomerId(c.customerId)} · {c.currencyCode}{c.timeZone ? ` · ${c.timeZone}` : ""}</div>
                    </div>
                  </div>
                ))}
              </div>
            </>
          ) : view === "managed" ? (
            <>
              <div style={{ display: "flex", alignItems: "center", gap: 10, background: "#ECFDF5", border: "1px solid #A7F3D0", borderRadius: 12, padding: "0.75rem 0.9rem" }}>
                <span style={{ width: 26, height: 26, borderRadius: 8, background: "#D1FAE5", color: "#059669", display: "grid", placeItems: "center", flexShrink: 0 }}>✓</span>
                <div style={{ fontSize: "0.78rem", color: "#065F46", lineHeight: 1.5 }}>
                  <strong>{state.profile?.email ?? state.profile?.name ?? "Your Google account"}</strong> is connected. Your selected Google Ads account is listed below.
                </div>
              </div>
              <div style={{ marginTop: "0.85rem", fontSize: "0.7rem", fontWeight: 800, color: "#98A2B3", letterSpacing: "0.04em" }}>
                CONNECTED ACCOUNTS
              </div>
              <div style={{ display: "grid", gap: "0.55rem", marginTop: "0.45rem" }}>
                {state.customers.filter((c) => state.selectedCustomerIds.includes(c.customerId)).map((c) => (
                  <div key={c.customerId} style={{ border: "1px solid #EAECF0", borderRadius: 10, padding: "0.65rem 0.8rem", display: "flex", alignItems: "center", gap: 10 }}>
                    <GoogleGLogo size={13} />
                    <div style={{ flex: 1, lineHeight: 1.4 }}>
                      <div style={{ fontSize: "0.78rem", fontWeight: 700, color: "#101828" }}>{c.descriptiveName || `Google Ads ${formatCustomerId(c.customerId)}`}</div>
                      <div style={{ fontSize: "0.66rem", color: "#98A2B3" }}>{formatCustomerId(c.customerId)} · {c.currencyCode}</div>
                    </div>
                    <CheckIcon size={12} />
                  </div>
                ))}
                {state.customers.filter((c) => state.selectedCustomerIds.includes(c.customerId)).length === 0 ? (
                  <div style={{ fontSize: "0.78rem", color: "#64748B" }}>No Google Ads account was picked yet — reconnect to choose one.</div>
                ) : null}
              </div>
              <div style={{ fontSize: "0.7rem", color: "#98A2B3", marginTop: "0.9rem", lineHeight: 1.55 }}>
                This grant is yours alone: it was made through Google&apos;s official login on accounts.google.com and is stored separately from anything your agency connects — removing it never touches agency ads.
              </div>
            </>
          ) : (
            <>
              <div style={{ fontSize: "0.8rem", color: "#344054", lineHeight: 1.6 }}>
                {expired ? (
                  <>Your Google sign-in <strong>expired</strong>. Reconnect so your campaigns keep reading spend and results — everything stays on your account.</>
                ) : (
                  <>Connect your own Google Ads account to run Search campaigns for {businessName}. You&apos;ll sign in through <strong>Google&apos;s official &ldquo;Choose an account&rdquo; popup</strong> — then pick the account you want to use.</>
                )}
              </div>
              <div style={{ background: "#F0F6FF", border: "1px solid #C7D2FE", borderRadius: 12, padding: "0.75rem 0.9rem", marginTop: "0.85rem", fontSize: "0.74rem", color: "#1E40AF", lineHeight: 1.6 }}>
                🔒 <strong>Secure by design.</strong> The entire sign-in happens on accounts.google.com — your password is never seen by this app. Only an encrypted, Google-issued access key is saved on our servers, for this dashboard alone.
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        <div style={{ display: "flex", alignItems: "center", justifyContent: view === "managed" ? "space-between" : "flex-end", gap: "0.65rem", padding: "0.85rem 1.2rem", borderTop: "1px solid #EEF2F7", background: "#FFFFFF" }}>
          {view === "managed" ? (
            <button
              type="button"
              disabled={busy}
              onClick={doDisconnect}
              style={{ border: "1px solid #FECACA", background: "#FFFFFF", color: "#B42318", borderRadius: 10, padding: "0.5rem 1rem", fontSize: "0.78rem", fontWeight: 700, cursor: busy ? "default" : "pointer", opacity: busy ? 0.5 : 1 }}
            >
              Disconnect
            </button>
          ) : null}
          {view === "pick" ? (
            <button
              type="button"
              disabled={busy || !selectedId}
              onClick={commit}
              style={{ display: "flex", alignItems: "center", gap: 8, background: "#1A73E8", color: "#FFFFFF", border: "none", borderRadius: 10, padding: "0.55rem 1.3rem", fontSize: "0.8rem", fontWeight: 800, cursor: busy || !selectedId ? "default" : "pointer", opacity: busy || !selectedId ? 0.5 : 1, boxShadow: "0 4px 12px rgba(26, 115, 232, 0.35)" }}
            >
              {busy ? "Connecting…" : `Connect ${selectedName ? `“${selectedName}”` : "account"}`}
            </button>
          ) : view === "managed" ? (
            <button
              type="button"
              disabled={busy}
              onClick={startConnect}
              style={{ border: "1px solid #EAECF0", background: "#FFFFFF", color: "#344054", borderRadius: 10, padding: "0.5rem 1rem", fontSize: "0.78rem", fontWeight: 700, cursor: busy ? "default" : "pointer", opacity: busy ? 0.5 : 1 }}
            >
              Connect a different account…
            </button>
          ) : (
            <div style={{ display: "flex", alignItems: "center", gap: "0.65rem" }}>
              <button
                type="button"
                onClick={onClose}
                style={{ border: "none", background: "transparent", color: "#667085", fontSize: "0.78rem", fontWeight: 700, cursor: "pointer" }}
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busy || (state != null && state.configured === false)}
                onClick={startConnect}
                style={{ display: "flex", alignItems: "center", gap: 8, background: "#1A73E8", color: "#FFFFFF", border: "none", borderRadius: 10, padding: "0.55rem 1.3rem", fontSize: "0.8rem", fontWeight: 800, cursor: busy || (state != null && !state.configured) ? "default" : "pointer", opacity: busy || (state != null && !state.configured) ? 0.5 : 1, boxShadow: "0 4px 12px rgba(26, 115, 232, 0.35)" }}
              >
                {expired ? "Reconnect with Google" : busy ? "Waiting for Google…" : "Continue with Google"}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function AdAccountsTab({ workspace }: { workspace: Workspace }) {
  const businessName = workspace.portal.businessName || "URBAN RESTRO";
  const slug = workspace.portal.slug;

  // Owner's own connections (server-scoped per portal). The agency's
  // shared localStorage vault (useAdsState) is deliberately NOT read here —
  // agency/other-client accounts must never auto-appear as connected in a
  // portal; only the owner's own Facebook / Google Ads accounts are connected
  // and listed.
  const [fbOpen, setFbOpen] = useState(false);
  const [fbOwner, setFbOwner] = useState<OwnerFacebookState | null>(null);
  const [ggOpen, setGgOpen] = useState(false);
  const [ggOwner, setGgOwner] = useState<OwnerGoogleState | null>(null);
  useEffect(() => {
    let cancelled = false;
    fetchOwnerFacebookState(slug).then((s) => {
      if (!cancelled) setFbOwner(s);
    });
    fetchOwnerGoogleState(slug).then((s) => {
      if (!cancelled) setGgOwner(s);
    });
    return () => {
      cancelled = true;
    };
  }, [slug]);
  const reloadFbOwner = () => {
    fetchOwnerFacebookState(slug).then(setFbOwner);
  };
  const reloadGgOwner = () => {
    fetchOwnerGoogleState(slug).then(setGgOwner);
  };

  const ownerAdAccounts = (fbOwner?.adAccounts ?? []).filter((a) => (fbOwner?.selectedAdAccountIds ?? []).includes(a.id));
  const ownerGoogleCustomers = (ggOwner?.customers ?? []).filter((c) => (ggOwner?.selectedCustomerIds ?? []).includes(c.customerId));

  return (
    <div style={{ padding: "1.4rem 1.5rem 1.8rem" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: "0.35rem" }}>
        <div style={{ width: 34, height: 34, borderRadius: 10, background: "#EEF2FF", color: "#4F46E5", display: "grid", placeItems: "center" }}>
          <AdsCastIcon size={17} />
        </div>
        <div>
          <div style={{ fontSize: "0.95rem", fontWeight: 800, color: "#0F172A" }}>Ad Accounts</div>
          <div style={{ fontSize: "0.76rem", color: "#64748B" }}>
            Connect your own Facebook or Google Ads account for {businessName} — agency-owned accounts are never connected automatically.
          </div>
        </div>
      </div>

      {/* Agency-managed banner — no self-serve connect in the portal. */}
      <div
        style={{
          display: "flex",
          alignItems: "flex-start",
          gap: 10,
          marginTop: "0.9rem",
          background: "#F0F6FF",
          border: "1px solid #C7D2FE",
          borderRadius: 12,
          padding: "0.8rem 1rem",
        }}
      >
        <span style={{ width: 26, height: 26, borderRadius: 8, background: "#DBEAFE", display: "grid", placeItems: "center", flexShrink: 0, fontSize: "0.8rem" }}>
          🔒
        </span>
        <div style={{ fontSize: "0.78rem", color: "#1E40AF", lineHeight: 1.55 }}>
          <strong>Managed by your agency (Adoll).</strong> Agency-run accounts (including client ad accounts) are set up only by your agency — <strong>nothing connects to your dashboard automatically</strong>. The only accounts you can connect yourself are your own Facebook and Google Ads accounts below. Need an agency account added?{" "}
          <a
            href={`tel:${workspace.portal.contact.phone}`}
            style={{ color: "#2563EB", fontWeight: 700, textDecoration: "none" }}
          >
            Contact your agency
          </a>
          .
        </div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: "1rem", marginTop: "1.1rem" }}>
          {/* ── Facebook Ads — ONLY the owner's own account (never auto-connected) ── */}
          <div style={{ border: "1px solid #E4E7EC", borderRadius: 14, padding: "1.1rem 1.15rem" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "0.7rem" }}>
              <div style={{ width: 40, height: 40, borderRadius: 11, background: "#1877F2", display: "grid", placeItems: "center" }}>
                <FacebookF size={21} />
              </div>
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: "0.9rem", fontWeight: 800, color: "#101828" }}>Facebook Ads</div>
                <div style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 2 }}>
                  <span style={{ width: 7, height: 7, borderRadius: "50%", background: fbOwner?.status === "connected" ? "#22C55E" : "#94A3B8" }} />
                  <span style={{ fontSize: "0.72rem", color: "#64748B" }}>
                    {fbOwner?.status === "connected" ? fbOwner.profile?.name || "Connected" : "Not connected"}
                  </span>
                </div>
              </div>
              {fbOwner?.status === "connected" ? (
                <span style={{ fontSize: "0.62rem", fontWeight: 800, color: "#059669", background: "#ECFDF5", borderRadius: 9999, padding: "3px 10px" }}>✓ YOUR ACCOUNT</span>
              ) : null}
            </div>
            <p style={{ fontSize: "0.78rem", color: "#64748B", lineHeight: 1.6, margin: "0.85rem 0 0.9rem" }}>
              Only <strong>your own</strong> Facebook account can be connected here — your agency&apos;s or other clients&apos; ad accounts are never attached to your dashboard automatically.
            </p>

            {/* ── Owner's OWN Facebook account — self-serve, grant stored per portal ── */}
            <div style={{ borderTop: "1px dashed #E4E7EC", marginTop: "0.85rem", paddingTop: "0.8rem" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: "0.76rem", fontWeight: 800, color: "#101828" }}>Your own account</div>
                  <div style={{ fontSize: "0.68rem", color: "#64748B", marginTop: 2, lineHeight: 1.45 }}>
                    {fbOwner == null
                      ? "Checking your connection…"
                      : fbOwner.status === "connected"
                        ? `Connected as ${fbOwner.profile?.name || "your Facebook"}${ownerAdAccounts.length ? ` · ${ownerAdAccounts.length} ad account${ownerAdAccounts.length === 1 ? "" : "s"}` : ""}`
                        : fbOwner.status === "token_expired"
                          ? "Sign-in expired — reconnect to keep your ads live."
                          : "Connect in minutes with Facebook's official login."}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setFbOpen(true)}
                  style={{
                    display: "inline-flex", alignItems: "center", gap: 6,
                    background: fbOwner?.status === "connected" ? "#EEF2FF" : "#1877F2",
                    color: fbOwner?.status === "connected" ? "#2563EB" : "#FFFFFF",
                    border: "none", borderRadius: 10, padding: "0.45rem 0.95rem", fontSize: "0.72rem",
                    fontWeight: 800, cursor: "pointer",
                    boxShadow: fbOwner?.status === "connected" ? "none" : "0 4px 12px rgba(24, 119, 242, 0.35)",
                  }}
                >
                  {fbOwner?.status === "connected" ? "Manage" : "Connect account"}
                </button>
              </div>
              {ownerAdAccounts.length > 0 ? (
                <div style={{ display: "grid", gap: "0.5rem", marginTop: "0.7rem" }}>
                  {ownerAdAccounts.map((a) => (
                    <div key={a.id} style={{ border: "1px solid #EAECF0", borderRadius: 10, padding: "0.6rem 0.75rem", display: "flex", alignItems: "center", gap: 10, background: "#F8FAFF" }}>
                      <FacebookF size={13} color="#1877F2" />
                      <div style={{ flex: 1, lineHeight: 1.4 }}>
                        <div style={{ fontSize: "0.78rem", fontWeight: 700, color: "#101828" }}>{a.name}</div>
                        <div style={{ fontSize: "0.66rem", color: "#98A2B3" }}>{a.accountId} · {a.currency}</div>
                      </div>
                      <span style={{ fontSize: "0.62rem", fontWeight: 800, color: "#059669", background: "#ECFDF5", borderRadius: 9999, padding: "3px 10px" }}>✓ CONNECTED BY YOU</span>
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          </div>

          {/* ── Google Ads — ONLY the owner's own account (never auto-connected) ── */}
          <div style={{ border: "1px solid #E4E7EC", borderRadius: 14, padding: "1.1rem 1.15rem" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "0.7rem" }}>
              <div style={{ width: 40, height: 40, borderRadius: 11, background: "#F8FAFC", border: "1px solid #EEF2F7", display: "grid", placeItems: "center" }}>
                <GoogleGLogo size={22} />
              </div>
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: "0.9rem", fontWeight: 800, color: "#101828" }}>Google Ads</div>
                <div style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 2 }}>
                  <span style={{ width: 7, height: 7, borderRadius: "50%", background: ggOwner?.status === "connected" ? "#22C55E" : "#94A3B8" }} />
                  <span style={{ fontSize: "0.72rem", color: "#64748B" }}>
                    {ggOwner?.status === "connected" ? ggOwner.profile?.email || "Connected" : "Not connected"}
                  </span>
                </div>
              </div>
              {ggOwner?.status === "connected" ? (
                <span style={{ fontSize: "0.62rem", fontWeight: 800, color: "#059669", background: "#ECFDF5", borderRadius: 9999, padding: "3px 10px" }}>✓ YOUR ACCOUNT</span>
              ) : null}
            </div>
            <p style={{ fontSize: "0.78rem", color: "#64748B", lineHeight: 1.6, margin: "0.85rem 0 0.9rem" }}>
              Only <strong>your own</strong> Google Ads account can be connected here — your agency&apos;s or other clients&apos; accounts are never attached to your dashboard automatically.
            </p>

            {/* ── Owner's OWN Google Ads account — self-serve, grant stored per portal ── */}
            <div style={{ borderTop: "1px dashed #E4E7EC", marginTop: "0.85rem", paddingTop: "0.8rem" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: "0.76rem", fontWeight: 800, color: "#101828" }}>Your own account</div>
                  <div style={{ fontSize: "0.68rem", color: "#64748B", marginTop: 2, lineHeight: 1.45 }}>
                    {ggOwner == null
                      ? "Checking your connection…"
                      : ggOwner.status === "connected"
                        ? `Connected as ${ggOwner.profile?.email || ggOwner.profile?.name || "your Google"}${ownerGoogleCustomers.length ? ` · ${ownerGoogleCustomers.length} account${ownerGoogleCustomers.length === 1 ? "" : "s"}` : ""}`
                        : ggOwner.status === "token_expired"
                          ? "Sign-in expired — reconnect to keep your ads live."
                          : "Connect in minutes with Google's official login."}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setGgOpen(true)}
                  style={{
                    display: "inline-flex", alignItems: "center", gap: 6,
                    background: ggOwner?.status === "connected" ? "#EEF2FF" : "#1A73E8",
                    color: ggOwner?.status === "connected" ? "#2563EB" : "#FFFFFF",
                    border: "none", borderRadius: 10, padding: "0.45rem 0.95rem", fontSize: "0.72rem",
                    fontWeight: 800, cursor: "pointer",
                    boxShadow: ggOwner?.status === "connected" ? "none" : "0 4px 12px rgba(26, 115, 232, 0.35)",
                  }}
                >
                  {ggOwner?.status === "connected" ? "Manage" : "Connect account"}
                </button>
              </div>
              {ownerGoogleCustomers.length > 0 ? (
                <div style={{ display: "grid", gap: "0.5rem", marginTop: "0.7rem" }}>
                  {ownerGoogleCustomers.map((c) => (
                    <div key={c.customerId} style={{ border: "1px solid #EAECF0", borderRadius: 10, padding: "0.6rem 0.75rem", display: "flex", alignItems: "center", gap: 10, background: "#F8FAFF" }}>
                      <GoogleGLogo size={13} />
                      <div style={{ flex: 1, lineHeight: 1.4 }}>
                        <div style={{ fontSize: "0.78rem", fontWeight: 700, color: "#101828" }}>{c.descriptiveName || `Google Ads ${formatCustomerId(c.customerId)}`}</div>
                        <div style={{ fontSize: "0.66rem", color: "#98A2B3" }}>{formatCustomerId(c.customerId)} · {c.currencyCode}</div>
                      </div>
                      <span style={{ fontSize: "0.62rem", fontWeight: 800, color: "#059669", background: "#ECFDF5", borderRadius: 9999, padding: "3px 10px" }}>✓ CONNECTED BY YOU</span>
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          </div>
        </div>

      <div style={{ marginTop: "1rem", fontSize: "0.7rem", color: "#98A2B3", textAlign: "center" }}>
        All connections use Facebook&apos;s (facebook.com) and Google&apos;s (accounts.google.com) official secure logins — agency accounts are handled by your agency; your own Facebook and Google Ads accounts are connected by you.
      </div>

      {fbOpen ? (
        <FacebookAccountDialog
          slug={slug}
          businessName={businessName}
          state={fbOwner}
          onClose={() => setFbOpen(false)}
          onChanged={reloadFbOwner}
        />
      ) : null}

      {ggOpen ? (
        <GoogleAccountDialog
          slug={slug}
          businessName={businessName}
          state={ggOwner}
          onClose={() => setGgOpen(false)}
          onChanged={reloadGgOwner}
        />
      ) : null}
    </div>
  );
}

function SoonTab({ title, icon, copy }: { title: string; icon: React.ReactNode; copy: string }) {
  return (
    <div style={{ display: "grid", placeItems: "center", padding: "4rem 1.5rem 5rem" }}>
      <div style={{ width: 54, height: 54, borderRadius: 16, background: "#EEF2FF", color: "#4F46E5", display: "grid", placeItems: "center" }}>
        {icon}
      </div>
      <div style={{ fontSize: "1rem", fontWeight: 800, color: "#101828", marginTop: "0.9rem" }}>{title}</div>
      <div style={{ fontSize: "0.8rem", color: "#64748B", marginTop: 5, maxWidth: 380, textAlign: "center", lineHeight: 1.65 }}>{copy}</div>
      <div style={{ marginTop: "1.1rem", fontSize: "0.72rem", color: "#98A2B3" }}>Included in your paid ads plan — coming to the portal soon.</div>
    </div>
  );
}
