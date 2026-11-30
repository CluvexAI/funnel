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
import { builtinCopies, builtinOffers, nicheProfile } from "@/lib/client-portals/ad-text";
import type { AdAnalysis } from "@/lib/client-portals/ad-brief";
import { fillAdVariables, type PlatformOutcome } from "@/lib/client-portals/ad-launch";
import { insertVars, type AdInserts } from "@/lib/client-portals/ad-inserts";
import { InsertsTab, useAdInserts } from "./ad-inserts-tab";
import type { ImportableCampaign } from "@/lib/client-portals/ad-import";
import { AdPortalAuthScreen, NicheSelect, useAdPortalAuth, type AdPortalAccount } from "./ad-portal-auth";
import {
  uid,
  useAdsState,
  saveCampaignEdits,
  deleteCampaign,
  assertBudgetWithinGuardrails,
  GuardrailError,
} from "@/components/ai-ads/store";
import type { Campaign, CampaignTemplate, Goal } from "@/components/ai-ads/types";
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
          Powered by <strong style={{ color: "#64748B" }}>Cluvex</strong> · Private portal — do not share this link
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
  const auth = useAdPortalAuth(workspace.portal.slug);
  const [menuOpen, setMenuOpen] = useState(false);
  const displayName = auth.account?.firstName || workspace.portal.contact.ownerName || "Cluvex";
  const insertsApi = useAdInserts(workspace.portal.slug, auth.ready, () => {
    const biz = auth.account?.business;
    return {
      businessName: biz?.name ?? "",
      ownerName: [auth.account?.firstName, auth.account?.lastName].filter(Boolean).join(" "),
      website: workspace.portal.contact.website ?? "",
      privacyUrl: "",
      area: biz?.city ?? "",
      phone: biz?.phone || auth.account?.phone || "",
      address: biz ? [[biz.street, biz.suite].filter(Boolean).join(" "), biz.city, [biz.state, biz.zip].filter(Boolean).join(" ")].filter(Boolean).join(", ") : "",
      custom: [],
    };
  });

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
        position: "relative",
        background: "#FFFFFF",
        boxShadow: "0 24px 50px -12px rgba(15, 23, 42, 0.25)",
      }}
    >
      {!auth.ready ? <div style={{ minHeight: 520 }} /> : null}
      {auth.ready && !auth.signedIn ? <AdPortalAuthScreen slug={workspace.portal.slug} auth={auth} /> : null}
      {auth.ready && auth.signedIn && !auth.onboarded ? (
        <AdsQuickStart
          slug={workspace.portal.slug}
          businessName={auth.account?.business?.name || workspace.portal.businessName}
          account={auth.account}
          onFinish={auth.finishOnboarding}
        />
      ) : null}
      {auth.ready && auth.signedIn && auth.onboarded ? (
      <>
      {/* Top chrome bar: logo · tabs · user */}
      <div style={{ display: "flex", alignItems: "center", padding: "0.55rem 1.25rem", background: "#FFFFFF", position: "relative", minHeight: 64 }}>
        <span style={{ color: "#C4C9D0", display: "grid", placeItems: "center", flexShrink: 0 }}>
          <MegaphoneIcon size={26} />
        </span>
        <div style={{ position: "absolute", left: "50%", transform: "translateX(-50%)", display: "flex", gap: 4, border: "1px solid #E3E9EF", borderRadius: 8, padding: 3, background: "#FFFFFF" }}>
          {APP_TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setAppTab(t.id)}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 8,
                padding: "0.5rem 1.1rem",
                borderRadius: 6,
                border: "none",
                cursor: "pointer",
                fontSize: "0.85rem",
                fontWeight: 400,
                background: appTab === t.id ? "#E4ECFB" : "transparent",
                color: appTab === t.id ? "#2E4FBF" : "#374151",
              }}
            >
              {t.icon}
              {t.label}
            </button>
          ))}
        </div>
        <div style={{ marginLeft: "auto", position: "relative" }}>
          <button
            type="button"
            onClick={() => setMenuOpen((o) => !o)}
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            style={{ display: "flex", alignItems: "center", gap: 8, background: "#FFFFFF", border: "1px solid #E3E9EF", borderRadius: 9999, padding: "0.3rem 1rem 0.3rem 0.4rem", cursor: "pointer", width: 124 }}
          >
            <span style={{ color: "#1F2937", display: "grid", placeItems: "center", flexShrink: 0 }}>
              <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
                <circle cx="12" cy="12" r="10" />
                <circle cx="12" cy="10" r="3.2" />
                <path d="M5.8 18.2c1.3-2.3 3.5-3.4 6.2-3.4s4.9 1.1 6.2 3.4" strokeLinecap="round" />
              </svg>
            </span>
            <span style={{ fontSize: "0.82rem", color: "#374151", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", minWidth: 0 }}>{displayName}&apos;s Account</span>
          </button>
          {menuOpen ? (
            <div role="menu" style={{ position: "absolute", right: 0, top: "calc(100% + 6px)", zIndex: 30, background: "#FFFFFF", border: "1px solid #E3E9EF", borderRadius: 8, boxShadow: "0 10px 24px rgba(15,23,42,0.14)", minWidth: 160, padding: 4 }}>
              <div style={{ padding: "0.5rem 0.75rem", fontSize: "0.78rem", color: "#64748B", borderBottom: "1px solid #F1F5F9" }}>{auth.account?.email || displayName}</div>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenuOpen(false);
                  auth.logOut();
                }}
                style={{ display: "block", width: "100%", textAlign: "left", background: "none", border: "none", padding: "0.55rem 0.75rem", fontSize: "0.85rem", color: "#B91C1C", cursor: "pointer", borderRadius: 6 }}
              >
                Log out
              </button>
            </div>
          ) : null}
        </div>
      </div>

      {appTab === "ads" ? <AdsTab workspace={workspace} defaultNiche={auth.account?.business?.niche ?? ""} adBusiness={auth.account?.business ? { name: auth.account.business.name, city: auth.account.business.city } : undefined} inserts={insertsApi.inserts} /> : null}
      {appTab === "accounts" ? <AdAccountsTab workspace={workspace} /> : null}
      {appTab === "leads" ? <SoonTab title="Leads" icon={<LeadsIcon size={22} />} copy="Lead forms and instant form responses collected by your ad campaigns will land here." /> : null}
      {appTab === "media" ? <SoonTab title="Media" icon={<MediaIcon size={22} />} copy="Your creative library — images, videos and templates reused across every campaign." /> : null}
      {appTab === "inserts" ? <InsertsTab inserts={insertsApi.inserts} onChange={insertsApi.setInserts} /> : null}
      </>
      ) : null}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Ads QuickStart — connect an ad platform right after the Ad Portal sign-up
// ─────────────────────────────────────────────────────────────────────────────

function AdsQuickStart({
  slug,
  businessName,
  account,
  onFinish,
}: {
  slug: string;
  businessName: string;
  account: AdPortalAccount | null;
  onFinish: () => void;
}) {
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

  const fbLinked = (fbOwner?.selectedAdAccountIds.length ?? 0) > 0;
  const ggLinked = (ggOwner?.selectedCustomerIds.length ?? 0) > 0;
  const canFinish = fbLinked || ggLinked;
  const biz = account?.business;

  const platforms: { key: string; name: string; logo: React.ReactNode; linked: boolean; open: () => void }[] = [
    {
      key: "facebook",
      name: "Facebook",
      logo: (
        <span style={{ width: 30, height: 30, borderRadius: 9999, background: "#1D4FB8", display: "grid", placeItems: "center" }}>
          <FacebookF size={16} />
        </span>
      ),
      linked: fbLinked,
      open: () => setFbOpen(true),
    },
    { key: "google", name: "Google", logo: <GoogleGLogo size={26} />, linked: ggLinked, open: () => setGgOpen(true) },
  ];

  return (
    <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) minmax(0, 1fr)", height: 520, background: "#F4F7F9" }}>
      {/* Left: intro / video area */}
      <div style={{ background: "#666666" }} aria-hidden="true" />

      {/* Right: steps */}
      <div style={{ display: "flex", flexDirection: "column", minWidth: 0, position: "relative" }}>
        <button
          type="button"
          onClick={onFinish}
          aria-label="Close"
          title="Close"
          style={{ position: "absolute", top: 14, right: 16, zIndex: 2, width: 32, height: 32, borderRadius: 9999, border: "none", background: "#FFFFFF", color: "#475569", display: "grid", placeItems: "center", cursor: "pointer", boxShadow: "0 1px 4px rgba(15,23,42,0.15)" }}
        >
          <XIcon size={14} />
        </button>
        <div style={{ flex: 1, overflowY: "auto", padding: "3.5rem 3rem 1rem" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10, color: "#2E4FBF", fontSize: "1.15rem" }}>
            <TimerIcon size={20} color="#2E4FBF" />
            Ads QuickStart
          </div>
          <p style={{ margin: "0.6rem 0 1.6rem", color: "#7B8794", fontSize: "1rem" }}>Connect your account and launch ad in minutes!</p>

          <div style={{ background: "#FFFFFF", borderRadius: 14, padding: "1.1rem 1rem 1.2rem" }}>
            <div style={{ fontSize: "1.05rem", color: "#2E4FBF" }}>Connect Your Ad Platform(s)</div>
            <div style={{ fontSize: "0.95rem", color: "#7B8794", margin: "2px 0 1.1rem" }}>You can also update this later as needed</div>
            <div style={{ display: "grid", gap: 16 }}>
              {platforms.map((p) => (
                <div key={p.key} style={{ display: "flex", alignItems: "center", gap: 16, border: "1px solid #E3E9EF", borderRadius: 10, padding: "0.9rem 1.5rem" }}>
                  <span style={{ width: 42, height: 42, borderRadius: 10, background: "#F1F5F9", display: "grid", placeItems: "center", flexShrink: 0 }}>{p.logo}</span>
                  <span style={{ flex: 1, fontSize: "1rem", color: "#1F2937" }}>{p.name}</span>
                  {p.linked ? (
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 5, background: "#DCFCE7", color: "#047857", borderRadius: 4, padding: "0.25rem 0.6rem", fontSize: "0.75rem", fontWeight: 600 }}>
                      <CheckIcon size={12} /> Linked
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={p.open}
                      style={{ display: "inline-flex", alignItems: "center", gap: 6, background: "#E4ECFB", color: "#2E4FBF", border: "none", borderRadius: 4, padding: "0.3rem 0.7rem", fontSize: "0.75rem", cursor: "pointer" }}
                    >
                      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="M10 13a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1" />
                        <path d="M14 11a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1" />
                      </svg>
                      Link Account
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>

          <div style={{ background: "#FFFFFF", borderRadius: 14, padding: "1.1rem 1rem", marginTop: 14 }}>
            <div style={{ fontSize: "1.05rem", color: "#2E4FBF" }}>Your Business</div>
            <div style={{ fontSize: "0.95rem", color: "#4B5563", marginTop: 6 }}>
              {biz?.name || businessName}
              {biz?.niche ? ` · ${biz.niche}` : ""}
              {biz?.country ? ` · ${biz.country}` : ""}
            </div>
          </div>
        </div>

        <div style={{ background: "#FFFFFF", borderTop: "1px solid #E3E9EF", padding: "1rem 1.5rem", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
          <button type="button" onClick={onFinish} style={{ background: "none", border: "none", color: "#64748B", fontSize: "0.85rem", cursor: "pointer" }}>
            Skip for now
          </button>
          <button
            type="button"
            disabled={!canFinish}
            onClick={onFinish}
            style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 10, minWidth: 186, background: "#506BFF", color: "#FFFFFF", border: "none", borderRadius: 6, padding: "0.95rem 1.4rem", fontSize: "1rem", cursor: canFinish ? "pointer" : "default", opacity: canFinish ? 1 : 0.5 }}
          >
            Finish
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="12" cy="12" r="9" />
              <path d="M8 12h8m-3-3 3 3-3 3" />
            </svg>
          </button>
        </div>
      </div>

      {fbOpen ? (
        <FacebookAccountDialog
          slug={slug}
          businessName={businessName}
          state={fbOwner}
          onClose={() => setFbOpen(false)}
          onChanged={() => fetchOwnerFacebookState(slug).then(setFbOwner)}
        />
      ) : null}
      {ggOpen ? (
        <GoogleAccountDialog
          slug={slug}
          businessName={businessName}
          state={ggOwner}
          onClose={() => setGgOpen(false)}
          onChanged={() => fetchOwnerGoogleState(slug).then(setGgOwner)}
        />
      ) : null}
    </div>
  );
}

function EyeIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

function TemplateIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3" y="3" width="18" height="18" rx="2" />
      <path d="M8 3v18M8 9h13M13 14h8M13 18h8" />
    </svg>
  );
}

function ImportIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 3v12m0 0-4-4m4 4 4-4" />
      <path d="M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4" />
    </svg>
  );
}

/** "Select Existing Template": a searchable list of the saved ad templates; picking one starts the builder from it. */
function TemplatePicker({ templates, onBack, onPick }: { templates: CampaignTemplate[]; onBack: () => void; onPick: (t: CampaignTemplate) => void }) {
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const list = templates.filter((t) => !q || t.name.toLowerCase().includes(q) || t.objective.toLowerCase().includes(q) || (t.platform === "meta" ? "facebook" : "google").includes(q));

  return (
    <div style={{ position: "absolute", inset: 0, zIndex: 40, display: "flex", justifyContent: "flex-end" }}>
      <div aria-hidden="true" style={{ position: "absolute", inset: 0, background: "rgba(40, 44, 52, 0.55)" }} />
      <div role="dialog" aria-label="Select an ad template" style={{ position: "relative", width: "86%", minWidth: 340, maxWidth: "100%", height: "100%", background: "#FFFFFF", display: "flex", flexDirection: "column" }}>
        <div style={{ height: 66, flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, padding: "0 1.2rem 0 1rem", borderBottom: "1px solid #E3E9EF" }}>
          <div>
            <div style={{ fontSize: "0.75rem", color: "#2A4DA8" }}>Launch Ad</div>
            <div style={{ fontSize: "1.15rem", color: "#1F2937" }}>Select An Ad Template</div>
          </div>
          <button type="button" onClick={onBack} aria-label="Close" style={{ width: 26, height: 26, borderRadius: 9999, border: "none", background: "#2A4DA8", color: "#FFFFFF", display: "grid", placeItems: "center", cursor: "pointer" }}>
            <XIcon size={12} />
          </button>
        </div>

        <div style={{ flex: 1, minHeight: 0, overflowY: "scroll", scrollbarWidth: "thin", scrollbarColor: "#9AA7BF #E8EDF3", padding: "1.6rem 2rem" }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 14, marginBottom: "1.4rem" }}>
            <span style={{ color: "#8A94A6", display: "grid", placeItems: "center" }}><SearchIcon size={16} /></span>
            <input
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search your folders"
              aria-label="Search your folders"
              style={{ width: 270, maxWidth: "100%", border: "1px solid #E3E9EF", borderRadius: 4, outline: "none", fontSize: "0.88rem", color: "#1F2937", background: "#FFFFFF", padding: "0.65rem 0.8rem" }}
            />
          </div>

          {templates.length === 0 ? (
            <div style={{ textAlign: "center", color: "#7B8794", fontSize: "0.88rem", padding: "2rem 1rem" }}>
              No templates yet — templates created by your agency appear here.
            </div>
          ) : list.length === 0 ? (
            <div style={{ textAlign: "center", color: "#7B8794", fontSize: "0.88rem", padding: "2rem 1rem" }}>No templates match &ldquo;{query}&rdquo;.</div>
          ) : (
            <div style={{ display: "grid", gap: 10, maxWidth: 640, margin: "0 auto" }}>
              {list.map((tpl) => (
                <button
                  key={tpl.id}
                  type="button"
                  onClick={() => onPick(tpl)}
                  style={{ display: "flex", alignItems: "center", gap: 14, width: "100%", textAlign: "left", background: "#FFFFFF", border: "1px solid #E3E9EF", borderRadius: 8, padding: "0.8rem 1rem", cursor: "pointer" }}
                >
                  <span style={{ width: 36, height: 36, borderRadius: 9, background: tpl.platform === "meta" ? "#EFF6FF" : "#F0FDF4", display: "grid", placeItems: "center", flexShrink: 0 }}>
                    {tpl.platform === "meta" ? <FacebookF size={16} color="#1877F2" /> : <GoogleGLogo size={16} />}
                  </span>
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <span style={{ display: "block", fontSize: "0.92rem", color: "#1F2937", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{tpl.name}</span>
                    <span style={{ display: "block", fontSize: "0.76rem", color: "#7B8794", marginTop: 2 }}>
                      {tpl.objective.toUpperCase()} · ₹{tpl.dailyBudget.toLocaleString("en-IN")}/day{tpl.createdAt ? ` · ${new Date(tpl.createdAt).toLocaleDateString("en-IN")}` : ""}
                    </span>
                  </span>
                  <span style={{ color: "#2A4DA8", fontSize: "0.82rem", whiteSpace: "nowrap" }}>Use template →</span>
                </button>
              ))}
            </div>
          )}
        </div>

        <div style={{ flexShrink: 0, display: "flex", justifyContent: "center", padding: "1rem 1.5rem", borderTop: "1px solid #E3E9EF", background: "#FFFFFF" }}>
          <button type="button" onClick={onBack} style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 10, minWidth: 224, background: "#EAF1FB", color: "#2A4DA8", border: "none", borderRadius: 4, padding: "0.95rem 1.4rem", fontSize: "1rem", cursor: "pointer" }}>
            <svg width="15" height="15" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10" fill="currentColor" /><path d="M16 12H8m3-3-3 3 3 3" fill="none" stroke="#EAF1FB" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
            Back
          </button>
        </div>
      </div>
    </div>
  );
}

/** "Import Campaign": pick one of the linked ad accounts, then the existing campaigns to bring into Launched Ads. */
function ImportCampaigns({
  slug,
  imported,
  onClose,
  onImport,
}: {
  slug: string;
  imported: Set<string>;
  onClose: () => void;
  onImport: (picked: ImportableCampaign[], platform: "facebook" | "google") => void;
}) {
  type Acct = { platform: "facebook" | "google"; id: string; name: string; shownId: string };
  const [accounts, setAccounts] = useState<Acct[] | null>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [acct, setAcct] = useState<Acct | null>(null);
  const [campaigns, setCampaigns] = useState<ImportableCampaign[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    Promise.all([fetchOwnerFacebookState(slug), fetchOwnerGoogleState(slug)]).then(([fb, gg]) => {
      if (cancelled) return;
      const list: Acct[] = [
        ...fb.adAccounts.filter((a) => fb.selectedAdAccountIds.includes(a.id)).map((a): Acct => ({ platform: "facebook", id: a.id, name: a.name || a.accountId, shownId: a.accountId })),
        ...gg.customers.filter((c) => gg.selectedCustomerIds.includes(c.customerId)).map((c): Acct => ({ platform: "google", id: c.customerId, name: c.descriptiveName || formatCustomerId(c.customerId), shownId: formatCustomerId(c.customerId) })),
      ];
      setAccounts(list);
    });
    return () => {
      cancelled = true;
    };
  }, [slug]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  async function choose(a: Acct) {
    setAcct(a);
    setOpen(false);
    setQuery("");
    setCampaigns(null);
    setSel(new Set());
    setError(null);
    setLoading(true);
    try {
      const res = await fetch(`/api/p/${encodeURIComponent(slug)}/ad-import?platform=${a.platform}&account=${encodeURIComponent(a.id)}`);
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; campaigns?: ImportableCampaign[]; error?: string; code?: string };
      if (!res.ok || !data.ok) {
        setError(data.code === "owner_session_required" ? "Your session has expired — reload this page and enter your access code again." : data.error || "Couldn't read that account's campaigns.");
      } else {
        setCampaigns(data.campaigns ?? []);
      }
    } catch {
      setError("Network error. Check your connection and try again.");
    } finally {
      setLoading(false);
    }
  }

  const q = query.trim().toLowerCase();
  const shownAccounts = (accounts ?? []).filter((a) => !q || a.name.toLowerCase().includes(q) || a.shownId.toLowerCase().includes(q) || a.id.toLowerCase().includes(q));
  const fresh = (campaigns ?? []).filter((c) => !imported.has(c.id));
  const doImport = (all: boolean) => {
    if (!acct || !campaigns) return;
    const picked = campaigns.filter((c) => !imported.has(c.id) && (all || sel.has(c.id)));
    if (!picked.length) return;
    onImport(picked, acct.platform);
    toast(`Imported ${picked.length} campaign${picked.length > 1 ? "s" : ""} from ${acct.name}.`, "success");
    onClose();
  };
  const canAll = !!acct && fresh.length > 0;
  const statusChip = (s: ImportableCampaign["status"]) =>
    s === "active" ? { bg: "#DCFCE7", fg: "#047857", label: "Active" } : s === "paused" ? { bg: "#FEF3C7", fg: "#92400E", label: "Paused" } : { bg: "#E5E7EB", fg: "#4B5563", label: "Other" };

  return (
    <div style={{ position: "absolute", inset: 0, zIndex: 40, display: "flex", justifyContent: "flex-end" }}>
      <div aria-hidden="true" style={{ position: "absolute", inset: 0, background: "rgba(40, 44, 52, 0.55)" }} />
      <div role="dialog" aria-label="Import existing ads" style={{ position: "relative", width: "58%", minWidth: 340, maxWidth: "100%", height: "100%", background: "#F4F7F9", display: "flex", flexDirection: "column" }}>
        <button type="button" onClick={onClose} aria-label="Close" style={{ position: "absolute", top: 24, right: 28, zIndex: 3, width: 26, height: 26, borderRadius: 9999, border: "none", background: "#2A4DA8", color: "#FFFFFF", display: "grid", placeItems: "center", cursor: "pointer" }}>
          <XIcon size={12} />
        </button>

        <div style={{ flex: 1, minHeight: 0, overflowY: "scroll", scrollbarWidth: "thin", scrollbarColor: "#9AA7BF #E8EDF3", padding: "2.6rem 3.4rem 1.2rem" }}>
          <div style={{ fontSize: "0.75rem", color: "#2A4DA8" }}>Ad Import</div>
          <div style={{ fontSize: "1.35rem", color: "#1F2937", margin: "2px 0 2.4rem" }}>Import Existing Ads</div>

          <div style={{ display: "flex", alignItems: "center", gap: 10, color: "#2A4DA8", fontSize: "1.12rem", marginBottom: 14 }}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="5" y="4" width="14" height="17" rx="2" /><path d="M9 4h6v3H9zM9 12h.01M9 16h.01M12.5 12H16M12.5 16H16" /></svg>
            Select Ad Campaign
          </div>

          <div ref={rootRef} style={{ position: "relative" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 12, background: "#FFFFFF", border: "1px solid #E3E9EF", borderRadius: 6, padding: "0.55rem 0.9rem" }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: "0.72rem", color: "#3F4DA8" }}>Ad Account</div>
                <div style={{ fontSize: "0.9rem", color: acct ? "#1F2937" : "#9CA3AF", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {acct ? `${acct.name} · ${acct.shownId}` : accounts === null ? "Loading your ad accounts…" : "Select your ad account"}
                </div>
              </div>
              <button type="button" onClick={() => setOpen((o) => !o)} aria-haspopup="listbox" aria-expanded={open} style={{ background: "#E4ECFB", color: "#2E4FBF", border: "none", borderRadius: 4, padding: "0.4rem 1rem", fontSize: "0.82rem", cursor: "pointer" }}>
                {acct ? "change" : "select"}
              </button>
            </div>

            {open ? (
              <div style={{ position: "absolute", left: 0, right: 0, top: "calc(100% + 4px)", zIndex: 20, background: "#FFFFFF", borderRadius: 8, boxShadow: "0 12px 32px rgba(15,23,42,0.16)", display: "flex", flexDirection: "column", maxHeight: 280, overflow: "hidden" }}>
                <div style={{ padding: "0.8rem 0.8rem 0.5rem", flexShrink: 0 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, border: "1px solid #CBD5E1", borderRadius: 6, padding: "0.5rem 0.7rem" }}>
                    <span style={{ color: "#6B7280", display: "grid", placeItems: "center" }}><SearchIcon size={15} /></span>
                    <input autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search ad accounts by name or account id" aria-label="Search ad accounts" style={{ flex: 1, minWidth: 0, border: "none", outline: "none", background: "transparent", fontSize: "0.85rem", color: "#1F2937", padding: 0 }} />
                  </div>
                </div>
                <div role="listbox" style={{ overflowY: "scroll", scrollbarWidth: "thin", scrollbarColor: "#9AA7BF #E8EDF3", padding: "0 0.6rem 0.6rem", minHeight: 0 }}>
                  {accounts === null ? <div style={{ padding: "0.8rem", fontSize: "0.85rem", color: "#6B7280" }}>Loading…</div> : null}
                  {accounts !== null && accounts.length === 0 ? (
                    <div style={{ padding: "0.8rem", fontSize: "0.85rem", color: "#6B7280", lineHeight: 1.55 }}>No ad accounts linked yet. Link Facebook or Google in the Ad Accounts tab, then come back.</div>
                  ) : null}
                  {accounts !== null && accounts.length > 0 && shownAccounts.length === 0 ? <div style={{ padding: "0.8rem", fontSize: "0.85rem", color: "#6B7280" }}>No ad accounts match &ldquo;{query}&rdquo;.</div> : null}
                  {(["facebook", "google"] as const).map((p) => {
                    const group = shownAccounts.filter((a) => a.platform === p);
                    if (!group.length) return null;
                    return (
                      <div key={p}>
                        <div style={{ padding: "0.5rem 0.4rem 0.3rem", fontSize: "0.88rem", color: "#3F4DA8" }}>{p === "facebook" ? "Facebook ad accounts" : "Google Ads accounts"}</div>
                        {group.map((a) => (
                          <button key={`${a.platform}-${a.id}`} type="button" role="option" aria-selected={acct?.id === a.id && acct.platform === a.platform} onClick={() => void choose(a)} style={{ display: "flex", alignItems: "center", gap: 12, width: "100%", textAlign: "left", background: "none", border: "none", cursor: "pointer", padding: "0.5rem 0.4rem" }}>
                            <span style={{ width: 20, height: 20, borderRadius: 9999, border: `1.5px solid ${acct?.id === a.id && acct.platform === a.platform ? "#2A4DA8" : "#9CA3AF"}`, display: "grid", placeItems: "center", flexShrink: 0 }}>
                              {acct?.id === a.id && acct.platform === a.platform ? <span style={{ width: 10, height: 10, borderRadius: 9999, background: "#2A4DA8" }} /> : null}
                            </span>
                            <span style={{ flex: 1, minWidth: 0 }}>
                              <span style={{ display: "block", fontSize: "0.88rem", color: "#374151", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{a.name}</span>
                              <span style={{ display: "block", fontSize: "0.82rem", color: "#7B8794" }}>Ad Account ID:{a.shownId}</span>
                            </span>
                            <span style={{ background: "#E4ECFB", color: "#2E4FBF", borderRadius: 4, padding: "0.15rem 0.6rem", fontSize: "0.72rem" }}>{a.platform === "facebook" ? "Facebook" : "Google"}</span>
                          </button>
                        ))}
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : null}
          </div>

          {error ? <div role="alert" style={{ marginTop: 14, background: "#FEF2F2", border: "1px solid #FECACA", color: "#991B1B", borderRadius: 8, padding: "0.6rem 0.8rem", fontSize: "0.82rem", lineHeight: 1.5 }}>{error}</div> : null}
          {loading ? <div style={{ marginTop: 18, fontSize: "0.88rem", color: "#7B8794" }}>Reading campaigns from {acct?.platform === "google" ? "Google Ads" : "Facebook"}…</div> : null}

          {campaigns && !loading ? (
            <div style={{ marginTop: 18 }}>
              {campaigns.length === 0 ? (
                <div style={{ fontSize: "0.88rem", color: "#7B8794" }}>This account has no campaigns to import.</div>
              ) : (
                <>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
                    <span style={{ fontSize: "0.88rem", color: "#2A4DA8" }}>{campaigns.length} campaign{campaigns.length > 1 ? "s" : ""}{imported.size && fresh.length < campaigns.length ? ` · ${campaigns.length - fresh.length} already imported` : ""}</span>
                    {fresh.length > 1 ? (
                      <button type="button" onClick={() => setSel(sel.size === fresh.length ? new Set() : new Set(fresh.map((c) => c.id)))} style={{ background: "none", border: "none", color: "#2E4FBF", fontSize: "0.82rem", cursor: "pointer", padding: 0 }}>
                        {sel.size === fresh.length ? "Clear selection" : "Select all"}
                      </button>
                    ) : null}
                  </div>
                  <div style={{ display: "grid", gap: 8 }}>
                    {campaigns.map((c) => {
                      const done = imported.has(c.id);
                      const on = sel.has(c.id);
                      const chip = statusChip(c.status);
                      return (
                        <button
                          key={c.id}
                          type="button"
                          disabled={done}
                          role="checkbox"
                          aria-checked={on || done}
                          onClick={() => setSel((cur) => { const n = new Set(cur); if (n.has(c.id)) n.delete(c.id); else n.add(c.id); return n; })}
                          style={{ display: "flex", alignItems: "center", gap: 12, width: "100%", textAlign: "left", background: "#FFFFFF", border: `1px solid ${on ? "#2A4DA8" : "#E3E9EF"}`, borderRadius: 8, padding: "0.65rem 0.9rem", cursor: done ? "default" : "pointer", opacity: done ? 0.55 : 1 }}
                        >
                          <span style={{ width: 17, height: 17, borderRadius: 3, border: `1.5px solid ${on || done ? "#2A4DA8" : "#6B7280"}`, background: on || done ? "#2A4DA8" : "#FFFFFF", display: "grid", placeItems: "center", flexShrink: 0 }}>
                            {on || done ? <CheckIcon size={11} color="#FFFFFF" /> : null}
                          </span>
                          <span style={{ flex: 1, minWidth: 0 }}>
                            <span style={{ display: "block", fontSize: "0.88rem", color: "#1F2937", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{c.name}</span>
                            <span style={{ display: "block", fontSize: "0.76rem", color: "#7B8794" }}>{c.objective.replace(/^OUTCOME_/, "")}{c.dailyBudget != null ? ` · ${c.dailyBudget.toLocaleString("en-IN")}/day` : ""}{done ? " · already imported" : ""}</span>
                          </span>
                          <span style={{ background: chip.bg, color: chip.fg, borderRadius: 4, padding: "0.15rem 0.6rem", fontSize: "0.72rem" }}>{chip.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </>
              )}
            </div>
          ) : null}
        </div>

        <div style={{ flexShrink: 0, display: "flex", justifyContent: "center", gap: 14, padding: "1rem 1.5rem", background: "#FFFFFF", borderTop: "1px solid #E3E9EF" }}>
          <button type="button" disabled={sel.size === 0} onClick={() => doImport(false)} style={{ minWidth: 220, background: "#EAF1FB", color: "#2A4DA8", border: "none", borderRadius: 4, padding: "0.95rem 1.2rem", fontSize: "1rem", cursor: sel.size ? "pointer" : "default", opacity: sel.size ? 1 : 0.55 }}>
            Import Selected ({sel.size})
          </button>
          <button type="button" disabled={!canAll} onClick={() => doImport(true)} style={{ minWidth: 220, background: "#2A4DA8", color: "#FFFFFF", border: "none", borderRadius: 4, padding: "0.95rem 1.2rem", fontSize: "1rem", cursor: canAll ? "pointer" : "default", opacity: canAll ? 1 : 0.5 }}>
            Import All Campaigns
          </button>
        </div>
      </div>
    </div>
  );
}

function EmptyAds() {
  return (
    <div style={{ display: "grid", placeItems: "center", padding: "3.2rem 1rem 3.6rem" }}>
      <svg width="240" height="170" viewBox="0 0 240 170" fill="none" aria-hidden="true">
        <ellipse cx="62" cy="108" rx="34" ry="30" fill="#E9ECEF" />
        <ellipse cx="190" cy="98" rx="38" ry="34" fill="#E9ECEF" />
        <rect x="26" y="40" width="190" height="44" rx="22" fill="#EEF0F2" />
        <rect x="40" y="132" width="160" height="34" rx="17" fill="#EEF0F2" />
        <rect x="52" y="14" width="124" height="148" rx="14" fill="#FFFFFF" stroke="#9CA3AF" strokeWidth="2" strokeDasharray="7 5" transform="rotate(-4 114 88)" />
        <rect x="72" y="8" width="124" height="150" rx="14" fill="#FFFFFF" stroke="#9CA3AF" strokeWidth="2" strokeDasharray="7 5" />
        <circle cx="134" cy="84" r="34" fill="#E5E7EB" />
        <path d="M134 66v36M116 84h36" stroke="#6B7280" strokeWidth="8" strokeLinecap="round" />
        <circle cx="58" cy="100" r="3" stroke="#9CA3AF" strokeWidth="1.5" />
        <path d="M206 98v10M201 103h10" stroke="#D1D5DB" strokeWidth="2.5" strokeLinecap="round" />
      </svg>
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

function AdsTab({ workspace, defaultNiche, adBusiness, inserts }: { workspace: Workspace; defaultNiche: string; adBusiness?: { name: string; city: string }; inserts: AdInserts }) {
  const [subTab, setSubTab] = useState<SubTab>("launched");
  const [archivedOnly, setArchivedOnly] = useState(false);
  const [search, setSearch] = useState("");
  const [sortKey, setSortKey] = useState<SortKey | null>(null);
  const [sortAsc, setSortAsc] = useState(true);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [builderOpen, setBuilderOpen] = useState(false);
  const [launchMenuOpen, setLaunchMenuOpen] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [pickedTemplate, setPickedTemplate] = useState<CampaignTemplate | null>(null);
  const launchMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!launchMenuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (launchMenuRef.current && !launchMenuRef.current.contains(e.target as Node)) setLaunchMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setLaunchMenuOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [launchMenuOpen]);

  // Local rows launched from the Instant Ad Builder in this session.
  const [launchedRows, setLaunchedRows] = useState<AdRow[]>([]);
  const [rowsLoaded, setRowsLoaded] = useState(false);
  const rowsKey = `adoll:ad-portal:${workspace.portal.slug}:ads`;
  // Launched and imported campaigns survive a reload (browser-only; read after mount so the first render matches the server).
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(rowsKey);
      const parsed: unknown = raw ? JSON.parse(raw) : [];
      if (Array.isArray(parsed)) {
        setLaunchedRows(parsed.filter((r): r is AdRow => !!r && typeof r.key === "string" && typeof r.name === "string" && (r.platform === "meta" || r.platform === "google")));
      }
    } catch {
      /* no saved rows */
    }
    setRowsLoaded(true);
  }, [rowsKey]);
  useEffect(() => {
    if (!rowsLoaded) return;
    try {
      window.localStorage.setItem(rowsKey, JSON.stringify(launchedRows.slice(0, 500)));
    } catch {
      /* storage unavailable — rows last until reload */
    }
  }, [launchedRows, rowsLoaded, rowsKey]);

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
    return [...launchedRows, ...storeRows];
  }, [adsState, launchedRows]);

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
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "0 1.25rem 0", background: "#EEF4FD", borderTop: "1px solid #E3E9EF" }}>
        <div style={{ display: "flex", gap: "0.6rem" }}>
          <button
            type="button"
            onClick={() => setSubTab("launched")}
            style={{
              display: "flex", alignItems: "center", gap: 9, padding: "1rem 0.9rem", border: "none", cursor: "pointer", background: "transparent",
              fontSize: "0.85rem", fontWeight: 400, color: subTab === "launched" ? "#2E4FBF" : "#4B5563",
              borderBottom: subTab === "launched" ? "2px solid #2E4FBF" : "2px solid transparent",
            }}
          >
            <MegaphoneIcon size={13} /> Launched Ads
          </button>
          <button
            type="button"
            onClick={() => setSubTab("templates")}
            style={{
              display: "flex", alignItems: "center", gap: 9, padding: "1rem 0.9rem", border: "none", cursor: "pointer", background: "transparent",
              fontSize: "0.85rem", fontWeight: 400, color: subTab === "templates" ? "#2E4FBF" : "#4B5563",
              borderBottom: subTab === "templates" ? "2px solid #2E4FBF" : "2px solid transparent",
            }}
          >
            <MediaIcon size={13} /> Ad Templates{templates.length ? ` (${templates.length})` : ""}
          </button>
        </div>
        <div ref={launchMenuRef} style={{ position: "relative" }}>
          <button
            type="button"
            aria-haspopup="menu"
            aria-expanded={launchMenuOpen}
            onClick={() => setLaunchMenuOpen((o) => !o)}
            style={{
              display: "flex", alignItems: "center", gap: 9, margin: "0.65rem 0",
              background: "#FFFFFF", border: "1px solid #D5DCE6", borderRadius: 8, padding: "0.7rem 1.4rem",
              fontSize: "0.88rem", fontWeight: 400, color: "#2E4FBF", cursor: "pointer", boxShadow: "0 2px 6px rgba(46,79,191,0.12)",
            }}
          >
            <RocketIcon size={13} /> Launch Ad
          </button>
          {launchMenuOpen ? (
            <div
              role="menu"
              style={{ position: "absolute", right: 0, top: "calc(100% - 4px)", zIndex: 30, width: 220, background: "#FFFFFF", borderRadius: 8, boxShadow: "0 10px 28px rgba(15,23,42,0.18)", padding: "0.6rem 0.4rem 0.5rem" }}
            >
              <div style={{ padding: "0.15rem 0.85rem 0.55rem", fontSize: "0.88rem", color: "#2E4FBF" }}>Launch Ad</div>
              {[
                { label: "Create New Ad", icon: <EyeIcon />, run: () => { setPickedTemplate(null); setBuilderOpen(true); } },
                { label: "Select Existing Template", icon: <TemplateIcon />, run: () => setPickerOpen(true) },
                { label: "Import Campaign", icon: <ImportIcon />, run: () => setImportOpen(true) },
              ].map((o) => (
                <button
                  key={o.label}
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setLaunchMenuOpen(false);
                    o.run();
                  }}
                  style={{ display: "flex", alignItems: "center", gap: 12, width: "100%", background: "none", border: "none", cursor: "pointer", padding: "0.55rem 0.85rem", fontSize: "0.88rem", color: "#374151", textAlign: "left", borderRadius: 6 }}
                >
                  <span style={{ color: "#2E4FBF", display: "grid", placeItems: "center", flexShrink: 0 }}>{o.icon}</span>
                  {o.label}
                </button>
              ))}
            </div>
          ) : null}
        </div>
      </div>

      {subTab === "launched" ? (
        <>
          {/* Toolbar */}
          <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 14, padding: "1.6rem 1.35rem 1.3rem", flexWrap: "wrap" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 9 }}>
              <span style={{ fontSize: "0.82rem", color: "#2E4FBF" }}>Archived Ads</span>
              <Switch checked={archivedOnly} onChange={setArchivedOnly} />
            </div>
            <span style={{ width: 1, height: 22, background: "#E4E7EC" }} />
            <button
              type="button"
              style={{ display: "flex", alignItems: "center", gap: 7, background: "#E4ECFB", border: "none", borderRadius: 4, padding: "0.35rem 0.6rem", fontSize: "0.78rem", color: "#2E4FBF", cursor: "pointer" }}
            >
              <FilterIcon size={13} /> Filter
            </button>
            <span style={{ width: 1, height: 22, background: "#E4E7EC" }} />
            <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
              <span style={{ color: "#667085", display: "grid", placeItems: "center" }}><SearchIcon size={15} /></span>
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search ad campaigns"
                style={{ border: "1px solid #E3E9EF", borderRadius: 4, outline: "none", fontSize: "0.85rem", color: "#101828", width: 270, background: "#FFFFFF", padding: "0.6rem 0.8rem" }}
              />
            </div>
          </div>

          {rows.length === 0 ? <EmptyAds /> : null}

          {/* Table */}
          <div style={{ overflowX: "auto", borderTop: "1px solid #F1F5F9", display: rows.length === 0 ? "none" : undefined }}>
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
                    onClick={() => { setPickedTemplate(t); setBuilderOpen(true); }}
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

      {importOpen ? (
        <ImportCampaigns
          slug={workspace.portal.slug}
          imported={new Set(launchedRows.map((r) => r.externalId).filter((x): x is string => !!x))}
          onClose={() => setImportOpen(false)}
          onImport={(picked, platform) => {
            setLaunchedRows((prev) => [
              ...picked.map((c): AdRow => ({
                key: uid("import"),
                name: c.name,
                num: `#${(hashNum(c.id) % 9000) + 1000}`,
                platform: platform === "google" ? "google" : "meta",
                status: c.status === "active" ? "active" : "paused",
                attention: false,
                budget: c.dailyBudget ?? 0,
                spent: 0,
                impressions: 0,
                ctr: 0,
                results: 0,
                cpr: 0,
                objective: c.objective,
                externalId: c.id,
                delivery: c.status === "active" ? "active" : "paused",
              })),
              ...prev,
            ]);
          }}
        />
      ) : null}

      {pickerOpen ? (
        <TemplatePicker
          templates={templates}
          onBack={() => setPickerOpen(false)}
          onPick={(tpl) => {
            setPickerOpen(false);
            setPickedTemplate(tpl);
            setBuilderOpen(true);
          }}
        />
      ) : null}

      {builderOpen ? (
        <InstantAdBuilder
          workspace={workspace}
          defaultNiche={defaultNiche}
          adBusiness={adBusiness}
          inserts={inserts}
          fromTemplate={pickedTemplate}
          onClose={() => { setBuilderOpen(false); setPickedTemplate(null); }}
          onLaunched={(name, budget, created) => {
            setLaunchedRows((prev) => [
              ...created.map((c): AdRow => ({
                key: uid("launch"),
                name,
                num: `#${(hashNum(name + c.platform + Date.now()) % 9000) + 1000}`,
                platform: c.platform === "google" ? "google" : "meta",
                // Created PAUSED in the platform's own manager — delivery is switched on there.
                status: "paused",
                attention: false,
                budget,
                spent: 0,
                impressions: 0,
                ctr: 0,
                results: 0,
                cpr: 0,
                objective: "OUTCOME_TRAFFIC",
                externalId: c.ids?.campaignId ?? c.ids?.campaign,
                delivery: "paused",
              })),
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

const BUILDER_STAGES = ["Niche", "Offer", "Platform", "Create"];

type AdPlatformId = "facebook" | "google";

function InstantAdBuilder({
  workspace,
  defaultNiche,
  adBusiness,
  inserts,
  fromTemplate,
  onClose,
  onLaunched,
}: {
  workspace: Workspace;
  defaultNiche: string;
  adBusiness?: { name: string; city: string };
  /** Paid Ads → Inserts: the owner's saved business defaults — used for every ad made here. */
  inserts: AdInserts;
  /** An existing ad template: its platform and daily budget are the starting point. */
  fromTemplate?: CampaignTemplate | null;
  onClose: () => void;
  onLaunched: (name: string, dailyBudget: number, created: PlatformOutcome[]) => void;
}) {
  // The ad is for the business entered in the Ad Portal profile (falls back to the portal's own business).
  const bizName = inserts.businessName.trim() || adBusiness?.name?.trim() || workspace.portal.businessName || "";
  const businessName = bizName || "YOUR BUSINESS";
  const businessBody = bizName ? { name: bizName, city: adBusiness?.city ?? "" } : undefined;
  const [step, setStep] = useState(0); // 0 niche · 1 offer · 2 ad copy + preview · 3 budget + launch
  const [niche, setNiche] = useState(defaultNiche);
  const [discount, setDiscount] = useState("");
  const [platforms, setPlatforms] = useState<AdPlatformId[]>(() => (fromTemplate ? [fromTemplate.platform === "google" ? "google" : "facebook"] : []));
  const [offers, setOffers] = useState<string[]>(() => builtinOffers({ niche: defaultNiche, discount: false }));
  const [editingIdx, setEditingIdx] = useState<number | null>(null);
  const [editingValue, setEditingValue] = useState("");
  const [selectedOffer, setSelectedOffer] = useState<number | null>(null);
  const [offerMode, setOfferMode] = useState<"ai" | "own">("ai");
  const [ownOffer, setOwnOffer] = useState("");
  const [generating, setGenerating] = useState(false);
  const [genError, setGenError] = useState<string | null>(null);
  const [aiPrompt, setAiPrompt] = useState(
    "Provide me with the top 5 high converting ad offers to generate new business for the {{Category Niche}} business niche.",
  );
  const [budget, setBudget] = useState(() => Math.max(120, Math.round(fromTemplate?.dailyBudget ?? 500)));
  const [targetArea, setTargetArea] = useState(inserts.area);
  const [createMode, setCreateMode] = useState<"ai" | "blank">("ai");
  const [copies, setCopies] = useState<string[]>([]);
  const [copying, setCopying] = useState(false);
  const [copyError, setCopyError] = useState<string | null>(null);
  const [launching, setLaunching] = useState(false);
  const [launchError, setLaunchError] = useState<string | null>(null);
  const [destinationUrl, setDestinationUrl] = useState(inserts.website || workspace.portal.contact.website || workspace.links.shopUrl || "");
  const [analysis, setAnalysis] = useState<AdAnalysis | null>(null);
  const [adImage, setAdImage] = useState<string | null>(null);
  const [imageBusy, setImageBusy] = useState(false);
  const imageSeq = useRef(0);

  const offer = offerMode === "own" ? ownOffer.trim() || null : selectedOffer != null ? offers[selectedOffer] ?? null : null;
  const business = businessName.toUpperCase();
  const headline = offer ?? "Your offer headline";

  /** Ask the server for three ad-copy drafts (shows the "generating" screen meanwhile). Never blocks the flow:
   *  when the server can't help (expired session, rate limit, offline) the standard copy is used instead. */
  async function generateCopies() {
    if (!offer) return;
    setCopyError(null);
    setCopying(true);
    const minDelay = new Promise((r) => window.setTimeout(r, 1400)); // avoid a flash on fast responses
    let drafts: string[] | null = null;
    let why: string | null = null;
    try {
      const [res] = await Promise.all([
        fetch(`/api/p/${encodeURIComponent(workspace.portal.slug)}/ad-copy`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ niche, offer, discount: discount === "Yes", business: businessBody, inserts }),
        }),
        minDelay,
      ]);
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; copies?: string[]; error?: string; code?: string; analysis?: AdAnalysis };
      if (res.ok && data.ok && data.copies?.length) {
        drafts = data.copies;
        setAnalysis(data.analysis ?? null);
      } else why = data.code === "owner_session_required" ? "your session has expired — reload and sign in again to use AI" : data.error || "AI is unavailable right now";
    } catch {
      why = "you appear to be offline";
    }
    if (!drafts) {
      drafts = builtinCopies({ niche, businessName: bizName, offer: offer ?? "", discount: discount === "Yes", phone: inserts.phone });
      toast(`Using standard ad copy — ${why}. You can edit it freely.`, "info");
    }
    setCopies(drafts);
    setCopying(false);
    void generateImage();
  }

  /** The ad picture — made from the same business analysis. Failure just keeps the designed placeholder. */
  async function generateImage() {
    if (!offer || !niche) return;
    const seq = ++imageSeq.current;
    setImageBusy(true);
    try {
      const res = await fetch(`/api/p/${encodeURIComponent(workspace.portal.slug)}/ad-image`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ niche, offer, business: businessBody, inserts }),
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; url?: string };
      if (seq === imageSeq.current && res.ok && data.ok && data.url) setAdImage(data.url);
    } catch {
      /* keep the placeholder */
    } finally {
      if (seq === imageSeq.current) setImageBusy(false);
    }
  }

  /** "Create Ad": AI drafts three ads from the earlier answers; Blank opens the editor empty. */
  function createAd() {
    setCopyError(null);
    setAdImage(null);
    setAnalysis(null);
    if (createMode === "blank") {
      setCopies([""]);
      setStep(4);
      void generateImage();
      return;
    }
    setCopies([]);
    setStep(4);
    void generateCopies();
  }

  /** "Generate": ask the server for fresh offer ideas for the chosen niche. */
  async function generateOffers() {
    if (generating) return;
    setGenError(null);
    setGenerating(true);
    try {
      const res = await fetch(`/api/p/${encodeURIComponent(workspace.portal.slug)}/ad-offers`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          niche,
          discount: discount === "Yes",
          prompt: aiPrompt.replace(/\{\{\s*Category Niche\s*\}\}/gi, niche),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; offers?: string[]; error?: string; code?: string };
      if (!res.ok || !data.ok || !data.offers?.length) {
        setGenError(
          data.code === "owner_session_required"
            ? "Your session has expired — reload this page and enter your access code again."
            : data.error || "Couldn't generate offers. Try again.",
        );
      } else {
        setOffers(data.offers);
        setSelectedOffer(null);
        setEditingIdx(null);
      }
    } catch {
      setGenError("Network error. Check your connection and try again.");
    } finally {
      setGenerating(false);
    }
  }

  const platformLabel = platforms.length === 2 ? "Facebook & Google" : platforms[0] === "google" ? "Google" : "Facebook";

  /** Create the campaign on the linked Facebook / Google Ads account(s) — for real, paused until switched on there. */
  async function launch(copyIdx: number) {
    if (!platforms.length || launching) return;
    const primaryText = (copies[copyIdx] ?? "").trim();
    if (!primaryText) return;
    setLaunching(true);
    setLaunchError(null);
    try {
      const res = await fetch(`/api/p/${encodeURIComponent(workspace.portal.slug)}/ad-launch`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          platforms,
          name: headline.replace(/[^\p{L}\p{N}\s&'.,-]/gu, "").replace(/\s+/g, " ").trim().slice(0, 100) || `${businessName} ad`,
          niche,
          headline,
          primaryText,
          dailyBudget: budget,
          targetArea,
          destinationUrl,
          image: adImage,
          business: businessBody,
          inserts,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; results?: PlatformOutcome[]; error?: string; code?: string };
      const results = data.results ?? [];
      if (!results.length) {
        setLaunchError(
          data.code === "owner_session_required"
            ? "Your session has expired — reload this page and enter your access code again."
            : data.error || "Couldn't reach the ad platforms. Try again.",
        );
        return;
      }
      const label = (p: string) => (p === "google" ? "Google" : "Facebook");
      const ok = results.filter((r) => r.ok);
      const bad = results.filter((r) => !r.ok);
      if (ok.length) {
        onLaunched(headline, budget, ok);
        toast(`✅ ${ok.map((r) => label(r.platform)).join(" & ")} ad created — it's paused in ${ok.length > 1 ? "their" : "its"} Ads Manager until you switch it on.`, "success");
      }
      if (bad.length) {
        setLaunchError(bad.map((r) => `${label(r.platform)}: ${r.error ?? "failed"}`).join("  ·  "));
        // A retry only targets what didn't go through.
        setPlatforms((cur) => cur.filter((p) => bad.some((r) => r.platform === p)));
      } else {
        onClose();
      }
    } catch {
      setLaunchError("Network error. Check your connection and try again.");
    } finally {
      setLaunching(false);
    }
  }

  const togglePlatform = (id: AdPlatformId) => setPlatforms((cur) => (cur.includes(id) ? cur.filter((p) => p !== id) : [...cur, id]));

  const canNext = step === 0 ? !!niche && !!discount : step === 1 ? !!offer : step === 2 ? platforms.length > 0 : true;

  function next() {
    if (!canNext) return;
    if (step === 0) {
      // Suggestions follow the chosen niche — never offers the business doesn't make.
      setOffers(builtinOffers({ niche, discount: discount === "Yes" }));
      setSelectedOffer(null);
      setEditingIdx(null);
    }
    setStep((s) => Math.min(3, s + 1));
  }

  const editorReady = step === 4 && !copying && copies.length > 0;

  if (editorReady) {
    return (
      <AdCopyEditor
        businessName={bizName || "Your Business"}
        niche={niche}
        headline={headline}
        discount={discount}
        copies={copies}
        onCopiesChange={setCopies}
        platforms={platforms}
        platformLabel={platformLabel}
        budget={budget}
        onBudget={setBudget}
        targetArea={targetArea}
        onTargetArea={setTargetArea}
        variables={insertVars(inserts)}
        onClose={onClose}
        onLaunch={(i) => void launch(i)}
        launching={launching}
        launchError={launchError}
        destinationUrl={destinationUrl}
        onDestination={setDestinationUrl}
        image={adImage}
        imageBusy={imageBusy}
        onNewImage={() => void generateImage()}
        analysis={analysis}
      />
    );
  }

  return (
    <div style={{ position: "absolute", inset: 0, zIndex: 40, display: "flex", justifyContent: "flex-end" }}>
      {/* dimmed dashboard behind the drawer */}
      <div aria-hidden="true" style={{ position: "absolute", inset: 0, background: "rgba(40, 44, 52, 0.55)" }} />

      <div
        role="dialog"
        aria-label="Instant Ad Builder"
        style={{
          position: "relative", width: "50%", minWidth: 340, maxWidth: "100%", height: "min(100%, 520px, calc(100vh - 150px))", minHeight: 360,
          background: "#F4F7F9", display: "flex", flexDirection: "column", boxShadow: "-12px 0 30px rgba(15,23,42,0.18)",
        }}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          style={{ position: "absolute", top: 24, right: 28, zIndex: 3, width: 26, height: 26, borderRadius: 9999, border: "none", background: "#2A4DA8", color: "#FFFFFF", display: "grid", placeItems: "center", cursor: "pointer" }}
        >
          <XIcon size={12} />
        </button>

        <div style={{ flex: 1, overflowY: "scroll", scrollbarWidth: "thin", scrollbarColor: "#9AA7BF #E8EDF3", padding: "2.6rem 2.4rem 1.2rem", minHeight: 0 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10, color: "#2A4DA8", fontSize: "1.15rem" }}>
            <TimerIcon size={20} color="#2A4DA8" />
            Instant Ad Builder
          </div>
          <p style={{ margin: "0.55rem 0 1.4rem", color: "#7B8794", fontSize: "0.95rem" }}>Create a great ad campaign in minutes!</p>

          {/* stage tracker */}
          <div style={{ display: "flex", alignItems: "center", marginBottom: "1.7rem" }} aria-label={`Step ${step + 1} of ${BUILDER_STAGES.length}: ${BUILDER_STAGES[step]}`}>
            {BUILDER_STAGES.map((label, i) => (
              <div key={label} style={{ display: "flex", alignItems: "center", flex: i < BUILDER_STAGES.length - 1 ? 1 : "0 0 auto", maxWidth: i < BUILDER_STAGES.length - 1 ? 112 : undefined }}>
                <span
                  title={label}
                  style={{
                    width: 17, height: 17, borderRadius: 9999, flexShrink: 0,
                    border: `1.5px solid ${i < step ? "#4C8FD8" : i === step ? "#6D5BD0" : "#9CA3AF"}`,
                    background: i < step ? "linear-gradient(135deg, #2A8CD8, #8B5CF6)" : "#FFFFFF",
                    boxShadow: i === step ? "0 0 0 3px rgba(109,91,208,0.15)" : "none",
                  }}
                />
                {i < BUILDER_STAGES.length - 1 ? (
                  <span style={{ flex: 1, height: 0, margin: "0 1px", borderTop: i < step ? "1.5px solid #6D8FE0" : "1.5px dashed #9CA3AF" }} />
                ) : null}
              </div>
            ))}
          </div>

          {/* ── Stage 1: target niche + discount ── */}
          {step === 0 ? (
            <div style={{ background: "#FFFFFF", borderRadius: 14, padding: "1.15rem 1rem 1.3rem" }}>
              <div style={{ fontSize: "1.08rem", color: "#2A4DA8" }}>Select Your Target Niche</div>
              <div style={{ fontSize: "0.92rem", color: "#7B8794", margin: "4px 0 1.3rem" }}>Select your industry to create a targeted ad.</div>
              <div style={{ display: "grid", gap: 14 }}>
                <NicheSelect value={niche} onChange={setNiche} label="Select Category Niche" placeholder="Select category niche" clearable inline />
                <label style={{ display: "block", position: "relative", background: "#FFFFFF", border: "1px solid #E3E9EF", borderRadius: 8, padding: "0.6rem 2.4rem 0.55rem 0.95rem", cursor: "pointer" }}>
                  <span style={{ display: "block", fontSize: "0.72rem", color: "#3F4DA8", marginBottom: 2 }}>Include a discount offer?</span>
                  <select
                    value={discount}
                    onChange={(e) => setDiscount(e.target.value)}
                    style={{ width: "100%", border: "none", outline: "none", background: "transparent", fontSize: "0.9rem", color: discount ? "#1F2937" : "#9CA3AF", padding: 0, appearance: "none", cursor: "pointer" }}
                  >
                    <option value="">Select discount offer</option>
                    <option value="Yes">Yes, include a discount</option>
                    <option value="No">No discount</option>
                  </select>
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#3F4DA8" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ position: "absolute", right: 14, top: "50%", transform: "translateY(-50%)", pointerEvents: "none" }}>
                    <path d="m6 9 6 6 6-6" />
                  </svg>
                </label>
              </div>
            </div>
          ) : null}

          {/* ── Stage 2: what will this ad promote ── */}
          {step === 1 ? (
            <div style={{ background: "#FFFFFF", borderRadius: 14, padding: "1.15rem 1rem 1.3rem" }}>
              <div style={{ fontSize: "1.08rem", color: "#2A4DA8" }}>What Will This Ad Promote?</div>
              <div style={{ fontSize: "0.92rem", color: "#7B8794", margin: "4px 0 1.1rem" }}>📝 This could be a special offer or a key service.</div>

              <div role="radiogroup" aria-label="Offer source" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14, marginBottom: "1.1rem" }}>
                {([
                  { id: "ai", label: "AI Suggestion", icon: <RobotIcon /> },
                  { id: "own", label: "Write Your Own", icon: <PencilIcon size={16} /> },
                ] as const).map((m) => {
                  const on = offerMode === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      role="radio"
                      aria-checked={on}
                      onClick={() => setOfferMode(m.id)}
                      style={{
                        display: "flex", alignItems: "center", gap: 12, padding: "0.9rem 1rem", borderRadius: 8, cursor: "pointer", textAlign: "left",
                        border: on ? "2px solid transparent" : "1px solid #E3E9EF",
                        background: on ? "linear-gradient(#EAF1FF, #EAF1FF) padding-box, linear-gradient(90deg, #2A8CD8, #8B5CF6) border-box" : "#FFFFFF",
                        color: on ? "#2A4DA8" : "#6B7280", fontSize: "0.95rem",
                      }}
                    >
                      <span style={{ width: 18, height: 18, borderRadius: 9999, border: `2px solid ${on ? "#2A4DA8" : "#9CA3AF"}`, display: "grid", placeItems: "center", flexShrink: 0 }}>
                        {on ? <span style={{ width: 8, height: 8, borderRadius: 9999, background: "#2A4DA8" }} /> : null}
                      </span>
                      <span style={{ display: "grid", placeItems: "center", color: on ? "#4F6BD8" : "#9CA3AF" }}>{m.icon}</span>
                      {m.label}
                    </button>
                  );
                })}
              </div>

              {offerMode === "ai" ? (
                <>
                  <div style={{ fontSize: "0.78rem", color: "#2A4DA8", marginBottom: 10 }}>Select from AI suggestions based on top performing ads:</div>
                  <div style={{ display: "grid", gap: "0.55rem" }}>
                    {offers.map((o, i) => (
                      <div
                        key={`${i}-${o}`}
                        onClick={() => setSelectedOffer(i)}
                        style={{ display: "flex", alignItems: "center", gap: 10, border: "1px solid #E3E9EF", borderRadius: 8, padding: "0.7rem 0.9rem", background: selectedOffer === i ? "#F1F5FF" : "#FFFFFF", cursor: "pointer" }}
                      >
                        <span style={{ width: 16, height: 16, borderRadius: 9999, border: "1.5px solid", borderColor: selectedOffer === i ? "#2A4DA8" : "#9CA3AF", display: "grid", placeItems: "center", flexShrink: 0 }}>
                          {selectedOffer === i ? <span style={{ width: 8, height: 8, borderRadius: 9999, background: "#2A4DA8" }} /> : null}
                        </span>
                        {editingIdx === i ? (
                          <input
                            autoFocus
                            value={editingValue}
                            onClick={(e) => e.stopPropagation()}
                            onChange={(e) => setEditingValue(e.target.value)}
                            onBlur={() => { setOffers((prev) => prev.map((x, ix) => (ix === i ? editingValue.trim() || x : x))); setEditingIdx(null); }}
                            onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
                            style={{ flex: 1, border: "1px solid #CBD5E1", borderRadius: 6, padding: "0.25rem 0.5rem", fontSize: "0.85rem", outline: "none" }}
                          />
                        ) : (
                          <span style={{ flex: 1, fontSize: "0.88rem", color: "#1F2937" }}>{o}</span>
                        )}
                        <button
                          type="button"
                          aria-label="Edit offer"
                          onClick={(e) => { e.stopPropagation(); setEditingIdx(i); setEditingValue(o); }}
                          style={{ border: "none", background: "transparent", color: "#2A4DA8", cursor: "pointer", display: "grid", placeItems: "center" }}
                        >
                          <PencilIcon size={14} />
                        </button>
                      </div>
                    ))}
                  </div>

                  {/* prompt box — gradient border, Generate below */}
                  <div style={{ marginTop: "1.2rem", borderRadius: 10, padding: 3, background: "linear-gradient(90deg, #8B4FC9 0%, #4C8FD8 55%, #2DE3C4 100%)" }}>
                    <textarea
                      value={aiPrompt}
                      onChange={(e) => setAiPrompt(e.target.value)}
                      aria-label="AI prompt"
                      rows={4}
                      style={{ width: "100%", border: "none", outline: "none", borderRadius: 8, padding: "0.8rem 0.9rem", fontSize: "0.85rem", lineHeight: 1.55, color: "#1F2937", resize: "none", background: "#FFFFFF", boxSizing: "border-box" }}
                    />
                  </div>
                  {genError ? <div style={{ marginTop: 8, fontSize: "0.8rem", color: "#B91C1C" }}>{genError}</div> : null}
                  <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 12 }}>
                    <button
                      type="button"
                      onClick={() => void generateOffers()}
                      disabled={generating || !niche}
                      title={niche ? undefined : "Pick a niche first"}
                      style={{
                        display: "inline-flex", alignItems: "center", gap: 8, padding: "0.5rem 1.1rem", borderRadius: 9999, cursor: generating || !niche ? "default" : "pointer",
                        border: "2px solid transparent", fontSize: "0.88rem", color: "#2A4DA8", opacity: generating || !niche ? 0.6 : 1,
                        background: "linear-gradient(#FFFFFF, #FFFFFF) padding-box, linear-gradient(90deg, #2A8CD8, #8B5CF6) border-box",
                      }}
                    >
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={generating ? { animation: "adb-spin 0.9s linear infinite" } : undefined}>
                        <path d="M20 12a8 8 0 1 1-2.6-5.9" />
                        <path d="M20 4v5h-5" />
                      </svg>
                      {generating ? "Generating…" : "Generate"}
                    </button>
                  </div>
                  <style>{"@keyframes adb-spin { to { transform: rotate(360deg); } }"}</style>
                </>
              ) : (
                <>
                  <div style={{ fontSize: "0.78rem", color: "#2A4DA8", marginBottom: 10 }}>Describe the offer or service this ad should promote:</div>
                  <textarea
                    value={ownOffer}
                    onChange={(e) => setOwnOffer(e.target.value.slice(0, 70))}
                    aria-label="Your offer"
                    placeholder="e.g. Free SEO audit for local businesses 🔍"
                    rows={4}
                    style={{ width: "100%", border: "1px solid #E3E9EF", borderRadius: 8, padding: "0.8rem 0.9rem", fontSize: "0.88rem", lineHeight: 1.55, color: "#1F2937", outline: "none", resize: "none", boxSizing: "border-box", background: "#FFFFFF" }}
                  />
                  <div style={{ textAlign: "right", fontSize: "0.72rem", color: "#98A2B3", marginTop: 4 }}>{ownOffer.length}/70</div>
                </>
              )}
            </div>
          ) : null}

          {/* ── Stage 3: target ad platform(s) ── */}
          {step === 2 ? (
            <div style={{ background: "#FFFFFF", borderRadius: 14, padding: "1.15rem 1rem 1.5rem" }}>
              <div style={{ fontSize: "1.08rem", color: "#2A4DA8" }}>Confirm Your Target Ad Platform(s)</div>
              <div style={{ fontSize: "0.92rem", color: "#7B8794", margin: "4px 0 1.3rem" }}>Select platforms to attract different audiences.</div>
              <div role="group" aria-label="Ad platforms" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14 }}>
                {([
                  { id: "facebook", name: "Facebook", logo: <span style={{ width: 26, height: 26, borderRadius: 9999, background: "#1877F2", display: "grid", placeItems: "center" }}><FacebookF size={15} /></span> },
                  { id: "google", name: "Google", logo: <GoogleGLogo size={26} /> },
                ] as const).map((p) => {
                  const on = platforms.includes(p.id);
                  return (
                    <button
                      key={p.id}
                      type="button"
                      role="checkbox"
                      aria-checked={on}
                      onClick={() => togglePlatform(p.id)}
                      style={{
                        display: "flex", alignItems: "center", gap: 14, padding: "0.85rem 0.9rem", borderRadius: 8, cursor: "pointer", textAlign: "left",
                        border: `1px solid ${on ? "#2A4DA8" : "#E3E9EF"}`, background: on ? "#F1F5FF" : "#FFFFFF", color: on ? "#1F2937" : "#7B8794", fontSize: "0.9rem",
                      }}
                    >
                      <span style={{ width: 17, height: 17, borderRadius: 3, border: `1.5px solid ${on ? "#2A4DA8" : "#6B7280"}`, background: on ? "#2A4DA8" : "#FFFFFF", display: "grid", placeItems: "center", flexShrink: 0 }}>
                        {on ? <CheckIcon size={11} color="#FFFFFF" /> : null}
                      </span>
                      <span style={{ display: "flex", alignItems: "center", gap: 12, margin: "0 auto 0 12px" }}>
                        {p.logo}
                        {p.name}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}

          {/* ── Stage 4: bring your ad to life (AI or blank) ── */}
          {step === 3 ? (
            <div style={{ background: "#FFFFFF", borderRadius: 14, padding: "1.15rem 1rem 1.5rem" }}>
              <div style={{ fontSize: "1.08rem", color: "#2A4DA8" }}>Bring Your Ad to Life</div>
              <div style={{ fontSize: "0.92rem", color: "#7B8794", margin: "4px 0 1.3rem" }}>Let our AI work its magic or take creative control—your ad, your choice!</div>
              <div role="radiogroup" aria-label="How to create the ad" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14 }}>
                {([
                  { id: "ai", label: "Generate With AI", icon: <RobotIcon /> },
                  { id: "blank", label: "Start With Blank", icon: null },
                ] as const).map((m) => {
                  const on = createMode === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      role="radio"
                      aria-checked={on}
                      onClick={() => setCreateMode(m.id)}
                      style={{
                        display: "flex", alignItems: "center", gap: 10, padding: "0.9rem 1rem", borderRadius: 8, cursor: "pointer", textAlign: "left",
                        border: on ? "2px solid transparent" : "1px solid #E3E9EF",
                        background: on ? "linear-gradient(#EAF1FF, #EAF1FF) padding-box, linear-gradient(90deg, #2A8CD8, #8B5CF6) border-box" : "#FFFFFF",
                        boxShadow: on ? "none" : "0 1px 3px rgba(15,23,42,0.08)",
                        color: on ? "#2A4DA8" : "#7B8794", fontSize: "0.92rem",
                      }}
                    >
                      <span style={{ width: 18, height: 18, borderRadius: 9999, border: `2px solid ${on ? "#2A4DA8" : "#9CA3AF"}`, display: "grid", placeItems: "center", flexShrink: 0 }}>
                        {on ? <span style={{ width: 8, height: 8, borderRadius: 9999, background: "#2A4DA8" }} /> : null}
                      </span>
                      {m.icon ? <span style={{ display: "grid", placeItems: "center", color: "#4F6BD8" }}>{m.icon}</span> : <span style={{ width: 4 }} />}
                      {m.label}
                    </button>
                  );
                })}
              </div>
              <p style={{ margin: "1rem 0 0", fontSize: "0.8rem", color: "#7B8794", lineHeight: 1.55 }}>
                {createMode === "ai"
                  ? `AI uses your niche (${niche || "—"}), offer and platform choice to draft three ads for ${platformLabel}.`
                  : "You'll start with an empty ad and write the copy yourself."}
              </p>
            </div>
          ) : null}

          {/* ── Generating ad copy ── */}
          {step === 4 ? (
            <div style={{ background: "#FAFBFC", borderRadius: 14, minHeight: 230, display: "grid", placeItems: "center", padding: "1.5rem 1rem", textAlign: "center" }}>
              {copyError ? (
                <div role="alert" style={{ color: "#B91C1C", fontSize: "0.95rem" }}>{copyError}</div>
              ) : (
                <div role="status" aria-live="polite">
                  <div style={{ fontSize: "1.02rem", color: "#1F2937" }}>Generating high-converting ads for you, just a moment...</div>
                  <div style={{ fontSize: "0.8rem", color: "#7B8794", marginTop: 6 }}>First analysing your business, niche and offer so the ad only promotes what you really do.</div>
                  <div style={{ display: "flex", justifyContent: "center", gap: 8, marginTop: 18 }} aria-hidden="true">
                    <span style={{ width: 12, height: 12, borderRadius: 9999, background: "#2A4DA8", animation: "adb-bounce 0.9s ease-in-out infinite" }} />
                    <span style={{ width: 12, height: 12, borderRadius: 9999, background: "#06B6D4", animation: "adb-bounce 0.9s ease-in-out 0.45s infinite" }} />
                  </div>
                  <style>{"@keyframes adb-bounce { 0%, 100% { transform: translateY(0); opacity: .6; } 50% { transform: translateY(-7px); opacity: 1; } }"}</style>
                </div>
              )}
            </div>
          ) : null}
        </div>

        {/* footer */}
        <div style={{ display: "flex", alignItems: "center", justifyContent: step > 0 ? "space-between" : "flex-end", gap: 12, padding: "1rem 1.5rem", background: "#FFFFFF", borderTop: "1px solid #E3E9EF" }}>
          {step > 0 ? (
            <button
              type="button"
              disabled={copying}
              onClick={() => { setCopyError(null); setStep((s) => Math.max(0, s - 1)); }}
              style={{ background: step >= 3 ? "#EAF1FB" : "none", border: "none", borderRadius: 6, color: "#2A4DA8", fontSize: "0.95rem", cursor: copying ? "default" : "pointer", padding: step >= 3 ? "0.95rem 1.4rem" : "0.6rem 0.4rem", opacity: copying ? 0.55 : 1 }}
            >
              ← Back
            </button>
          ) : null}
          {step === 4 ? (
            <button
              type="button"
              disabled={copying}
              onClick={() => void generateCopies()}
              aria-label={copying ? "Generating" : "Try again"}
              style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 10, minWidth: 154, background: "#2A4DA8", color: "#FFFFFF", border: "none", borderRadius: 6, padding: "0.95rem 1.4rem", fontSize: "1rem", cursor: copying ? "default" : "pointer" }}
            >
              {copying ? (
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true" style={{ animation: "adb-spin 0.9s linear infinite" }}>
                  <path d="M12 3a9 9 0 1 0 9 9" />
                </svg>
              ) : (
                "Try again"
              )}
              <style>{"@keyframes adb-spin { to { transform: rotate(360deg); } }"}</style>
            </button>
          ) : (
            <button
              type="button"
              disabled={!canNext}
              onClick={step === 3 ? createAd : next}
              style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 10, minWidth: 154, background: "#2A4DA8", color: "#FFFFFF", border: "none", borderRadius: 6, padding: "0.95rem 1.4rem", fontSize: "1rem", cursor: canNext ? "pointer" : "default", opacity: canNext ? 1 : 0.5 }}
            >
              {step === 3 ? "Create Ad" : "Next"}
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10" fill="currentColor" stroke="none" /><path d="M8 12h8m-3-3 3 3-3 3" stroke="#2A4DA8" /></svg>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

/** Full-window ad editor shown once the three ad copies are ready: live preview on the left, editor + settings on the right. */
function AdCopyEditor({
  businessName,
  niche,
  headline,
  discount,
  copies,
  onCopiesChange,
  platforms,
  platformLabel,
  budget,
  onBudget,
  targetArea,
  onTargetArea,
  onClose,
  variables,
  onLaunch,
  launching,
  launchError,
  destinationUrl,
  onDestination,
  image,
  imageBusy,
  onNewImage,
  analysis,
}: {
  image: string | null;
  imageBusy: boolean;
  onNewImage: () => void;
  analysis: AdAnalysis | null;
  businessName: string;
  niche: string;
  headline: string;
  discount: string;
  copies: string[];
  onCopiesChange: (next: string[]) => void;
  platforms: AdPlatformId[];
  platformLabel: string;
  budget: number;
  onBudget: (n: number) => void;
  targetArea: string;
  onTargetArea: (v: string) => void;
  onClose: () => void;
  /** Extra {{variables}} from the Inserts tab, filled in the preview exactly as they will be posted. */
  variables: Record<string, string>;
  onLaunch: (copyIdx: number) => void;
  launching: boolean;
  launchError: string | null;
  destinationUrl: string;
  onDestination: (v: string) => void;
}) {
  const [idx, setIdx] = useState(0);
  const [pane, setPane] = useState<"editor" | "settings">("editor");
  const [copyOpen, setCopyOpen] = useState(true);
  const [seeMore, setSeeMore] = useState(false);
  const [previewOn, setPreviewOn] = useState<AdPlatformId>(platforms[0] ?? "facebook");

  const text = copies[idx] ?? "";
  const shown = fillAdVariables(text, { business: businessName, area: targetArea, extra: variables });
  const short = shown.length > 150 ? shown.slice(0, 150).trimEnd() + "..." : shown;

  const setText = (v: string) => onCopiesChange(copies.map((c, i) => (i === idx ? v : c)));

  const railBtn = (id: AdPlatformId) => {
    const on = previewOn === id;
    return (
      <button
        key={id}
        type="button"
        onClick={() => setPreviewOn(id)}
        aria-label={`${id === "facebook" ? "Facebook" : "Google"} preview`}
        aria-pressed={on}
        style={{ width: "100%", height: 56, border: "none", cursor: "pointer", background: on ? "#4A6CB8" : "transparent", display: "grid", placeItems: "center" }}
      >
        {id === "facebook" ? (
          <span style={{ width: 30, height: 30, borderRadius: 9999, background: "#1877F2", border: on ? "2px solid #FFC107" : "2px solid transparent", display: "grid", placeItems: "center" }}>
            <FacebookF size={16} />
          </span>
        ) : (
          <span style={{ width: 30, height: 30, borderRadius: 9999, background: "#FFFFFF", border: on ? "2px solid #FFC107" : "2px solid transparent", display: "grid", placeItems: "center" }}>
            <GoogleGLogo size={18} />
          </span>
        )}
      </button>
    );
  };

  return (
    <div style={{ position: "absolute", inset: 0, zIndex: 40, display: "flex", background: "#FFFFFF" }}>
      {/* platform rail */}
      <div style={{ width: 64, flexShrink: 0, background: "#3F5A98", display: "flex", flexDirection: "column" }}>
        <div style={{ height: 66, background: "#34497F", display: "grid", placeItems: "center", color: "#FFFFFF" }}>
          <MegaphoneIcon size={26} />
        </div>
        <div style={{ marginTop: 6 }}>{platforms.map((p) => railBtn(p))}</div>
      </div>

      <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column" }}>
        {/* campaign bar */}
        <div style={{ height: 66, flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, padding: "0 1.2rem 0 1rem", borderBottom: "1px solid #E3E9EF", background: "#FFFFFF" }}>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: "0.75rem", color: "#2A4DA8" }}>Campaign</div>
            <div style={{ fontSize: "1.15rem", color: "#1F2937", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{headline}</div>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" style={{ width: 26, height: 26, borderRadius: 9999, border: "none", background: "#2A4DA8", color: "#FFFFFF", display: "grid", placeItems: "center", cursor: "pointer", flexShrink: 0 }}>
            <XIcon size={12} />
          </button>
        </div>

        <div style={{ flex: 1, minHeight: 0, display: "flex" }}>
          {/* preview */}
          <div style={{ flex: "0 0 44%", minWidth: 0, background: "#4A6CB8", overflowY: "auto", scrollbarWidth: "thin", padding: "1.5rem 2rem 2rem" }}>
            <div style={{ height: 40, borderRadius: 9999, background: "#2E56AE", color: "#FFFFFF", display: "flex", alignItems: "center", justifyContent: "center", gap: 10, fontSize: "1.05rem" }}>
              {previewOn === "facebook" ? <FacebookF size={16} /> : <GoogleGLogo size={16} />}
              Ad Preview
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z" /><circle cx="12" cy="12" r="3" /></svg>
            </div>

            {previewOn === "facebook" ? (
              <div style={{ background: "#FFFFFF", borderRadius: 8, marginTop: 28, overflow: "hidden" }}>
                <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "1rem 1rem 0.6rem" }}>
                  <span style={{ width: 38, height: 38, borderRadius: 9999, background: "#BDBDBD", flexShrink: 0 }} />
                  <div style={{ flex: 1, minWidth: 0, lineHeight: 1.35 }}>
                    <div style={{ fontSize: "0.92rem", fontWeight: 700, color: "#111827", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{businessName}</div>
                    <div style={{ fontSize: "0.75rem", color: "#6B7280" }}>Sponsored · 🌐</div>
                  </div>
                  <span style={{ color: "#6B7280" }}>···</span>
                </div>
                <div style={{ padding: "0.4rem 1rem 0.8rem", fontSize: "0.88rem", lineHeight: 1.6, color: "#1F2937", whiteSpace: "pre-wrap" }}>
                  {seeMore ? shown : short}
                  {shown.length > 150 ? (
                    <button type="button" onClick={() => setSeeMore((s) => !s)} style={{ display: "block", marginLeft: "auto", background: "none", border: "none", color: "#2A4DA8", fontSize: "0.78rem", cursor: "pointer", padding: 0 }}>
                      {seeMore ? "see less" : "...see more"}
                    </button>
                  ) : null}
                </div>
                <div style={{ position: "relative", height: 250, display: "grid", placeItems: "center", background: "radial-gradient(circle at 50% 42%, rgba(254,215,120,0.7) 0%, rgba(249,115,22,0.35) 34%, #1E1B4B 80%)", overflow: "hidden" }}>
                  {image ? (
                    // eslint-disable-next-line @next/next/no-img-element -- generated image (data URI / uploads path), size unknown
                    <img src={image} alt={`Ad image for ${headline}`} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover" }} />
                  ) : (
                    <AdPoster niche={niche} headline={headline} businessName={businessName} />
                  )}
                  {imageBusy ? (
                    <span style={{ position: "absolute", left: 10, top: 10, background: "rgba(15,23,42,0.7)", color: "#FFFFFF", fontSize: "0.72rem", borderRadius: 9999, padding: "0.25rem 0.7rem" }}>Creating your ad image…</span>
                  ) : null}
                  <button
                    type="button"
                    onClick={onNewImage}
                    disabled={imageBusy}
                    style={{ position: "absolute", right: 10, bottom: 10, background: "rgba(255,255,255,0.92)", color: "#2A4DA8", border: "none", borderRadius: 9999, padding: "0.35rem 0.85rem", fontSize: "0.75rem", cursor: imageBusy ? "default" : "pointer", opacity: imageBusy ? 0.6 : 1 }}
                  >
                    ↻ New image
                  </button>
                </div>
                {/* Facebook link bar under the picture */}
                <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "0.65rem 1rem", background: "#F0F2F5" }}>
                  <div style={{ flex: 1, minWidth: 0, lineHeight: 1.35 }}>
                    <div style={{ fontSize: "0.68rem", color: "#65676B", textTransform: "uppercase", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{businessName}</div>
                    <div style={{ fontSize: "0.9rem", fontWeight: 600, color: "#050505", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{headline}</div>
                  </div>
                  <span style={{ background: "#E4E6EB", color: "#050505", borderRadius: 6, padding: "0.45rem 0.8rem", fontSize: "0.8rem", fontWeight: 600, whiteSpace: "nowrap" }}>Learn more</span>
                </div>
              </div>
            ) : (
              <div style={{ background: "#FFFFFF", borderRadius: 8, marginTop: 28, padding: "1rem 1.1rem 1.2rem" }}>
                <div style={{ fontSize: "0.78rem", color: "#202124" }}><strong>Sponsored</strong> · {businessName}</div>
                <div style={{ fontSize: "1.2rem", color: "#1A0DAB", margin: "6px 0 4px", lineHeight: 1.3 }}>{headline}</div>
                <div style={{ fontSize: "0.88rem", color: "#4D5156", lineHeight: 1.55, whiteSpace: "pre-wrap" }}>{short}</div>
              </div>
            )}
          </div>

          {/* editor / settings */}
          <div style={{ flex: 1, minWidth: 0, background: "#F4F7F9", display: "flex", flexDirection: "column" }}>
            <div style={{ padding: "1.2rem 1.4rem 0.4rem", flexShrink: 0 }}>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", background: "#E9EEF4", borderRadius: 9999, padding: 4 }}>
                {(["editor", "settings"] as const).map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setPane(p)}
                    style={{ border: "none", cursor: "pointer", borderRadius: 9999, padding: "0.65rem 0.6rem", fontSize: "0.9rem", background: pane === p ? "#FFFFFF" : "transparent", color: pane === p ? "#1F2937" : "#9AA7BF", boxShadow: pane === p ? "0 1px 4px rgba(15,23,42,0.18)" : "none" }}
                  >
                    {p === "editor" ? "Ad Editor" : "Ad Settings"}
                  </button>
                ))}
              </div>
            </div>

            <div style={{ flex: 1, minHeight: 0, overflowY: "scroll", scrollbarWidth: "thin", scrollbarColor: "#9AA7BF #E8EDF3", padding: "0.8rem 2rem 1rem" }}>
              {pane === "editor" ? (
                <>
                  {analysis && (analysis.offerings.length > 0 || analysis.gmbCategory) ? (
                    <div style={{ background: "#EEF4FD", border: "1px solid #D5E2F7", borderRadius: 8, padding: "0.65rem 0.85rem", marginBottom: 10, fontSize: "0.78rem", color: "#3B4A63", lineHeight: 1.55 }}>
                      <strong style={{ color: "#2A4DA8" }}>🔎 Business analysed</strong>
                      {analysis.gmbCategory ? <> · Google category: {analysis.gmbCategory}</> : null}
                      {analysis.offerings.length ? <div>Ad built around: {analysis.offerings.slice(0, 4).join(", ")}</div> : null}
                      {analysis.notOffered.length ? <div>Never mentioned: {analysis.notOffered.slice(0, 4).join(", ")}</div> : null}
                    </div>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => setCopyOpen((o) => !o)}
                    aria-expanded={copyOpen}
                    style={{ display: "flex", alignItems: "center", gap: 12, width: "100%", background: "none", border: "none", borderBottom: "1px solid #DDE3EA", padding: "0.7rem 0", cursor: "pointer", color: "#2A4DA8", fontSize: "1.02rem", textAlign: "left" }}
                  >
                    <span style={{ width: 22, height: 22, borderRadius: 9999, background: "#43A047", display: "grid", placeItems: "center", flexShrink: 0 }}>
                      <CheckIcon size={12} color="#FFFFFF" />
                    </span>
                    <span style={{ flex: 1 }}>Ad Copy {idx + 1}/{copies.length}</span>
                    <span style={{ display: "grid", placeItems: "center", transform: copyOpen ? "rotate(180deg)" : "none" }}><ChevronDownIcon size={14} /></span>
                  </button>
                  {copyOpen ? (
                    <div style={{ marginTop: 12 }}>
                      <div style={{ background: "#FFFFFF", border: "1px solid #E3E9EF", borderRadius: 6, padding: "0.6rem 0.2rem 0.4rem 0.8rem" }}>
                        <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.78rem", color: "#2A4DA8", paddingRight: 12 }}>
                          <span>Ad Copy {idx + 1}</span>
                          <span>{text.length}</span>
                        </div>
                        <textarea
                          value={text}
                          onChange={(e) => setText(e.target.value)}
                          aria-label={`Ad copy ${idx + 1}`}
                          rows={9}
                          style={{ width: "100%", border: "none", outline: "none", resize: "none", background: "transparent", fontSize: "0.92rem", lineHeight: 1.6, color: "#1F2937", padding: "6px 6px 6px 0", boxSizing: "border-box" }}
                        />
                      </div>
                      <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
                        {copies.map((_, i) => (
                          <button
                            key={i}
                            type="button"
                            onClick={() => { setIdx(i); setSeeMore(false); }}
                            aria-label={`Ad copy ${i + 1}`}
                            aria-pressed={i === idx}
                            style={{ minWidth: 34, height: 30, borderRadius: 6, border: `1px solid ${i === idx ? "#2A4DA8" : "#D5DCE6"}`, background: i === idx ? "#2A4DA8" : "#FFFFFF", color: i === idx ? "#FFFFFF" : "#4B5563", cursor: "pointer", fontSize: "0.85rem" }}
                          >
                            {i + 1}
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : null}
                </>
              ) : (
                <div style={{ display: "grid", gap: 14, paddingTop: 6 }}>
                  <label style={{ display: "block", background: "#FFFFFF", border: "1px solid #E3E9EF", borderRadius: 6, padding: "0.6rem 0.95rem 0.55rem" }}>
                    <span style={{ display: "block", fontSize: "0.72rem", color: "#3F4DA8", marginBottom: 2 }}>Daily budget (₹)</span>
                    <input type="number" min={120} value={budget} onChange={(e) => onBudget(Math.max(120, Number(e.target.value) || 120))} style={{ width: "100%", border: "none", outline: "none", background: "transparent", fontSize: "0.9rem", color: "#1F2937", padding: 0 }} />
                  </label>
                  <label style={{ display: "block", background: "#FFFFFF", border: "1px solid #E3E9EF", borderRadius: 6, padding: "0.6rem 0.95rem 0.55rem" }}>
                    <span style={{ display: "block", fontSize: "0.72rem", color: "#3F4DA8", marginBottom: 2 }}>Target area</span>
                    <input value={targetArea} onChange={(e) => onTargetArea(e.target.value)} placeholder={`e.g. 5 km around ${businessName}`} style={{ width: "100%", border: "none", outline: "none", background: "transparent", fontSize: "0.9rem", color: "#1F2937", padding: 0 }} />
                  </label>
                  <label style={{ display: "block", background: "#FFFFFF", border: "1px solid #E3E9EF", borderRadius: 6, padding: "0.6rem 0.95rem 0.55rem" }}>
                    <span style={{ display: "block", fontSize: "0.72rem", color: "#3F4DA8", marginBottom: 2 }}>Website link (where the ad sends people)</span>
                    <input value={destinationUrl} onChange={(e) => onDestination(e.target.value)} placeholder="https://yourbusiness.com" inputMode="url" style={{ width: "100%", border: "none", outline: "none", background: "transparent", fontSize: "0.9rem", color: "#1F2937", padding: 0 }} />
                  </label>
                  <div style={{ fontSize: "0.82rem", color: "#4B5563", lineHeight: 1.7 }}>
                    Niche: <strong style={{ color: "#101828" }}>{niche}</strong> · Discount offer: <strong style={{ color: "#101828" }}>{discount}</strong> · Platform: <strong style={{ color: "#101828" }}>{platformLabel}</strong>
                  </div>
                </div>
              )}
            </div>

            <div style={{ padding: "0.9rem 2rem 1rem", background: "#FFFFFF", borderTop: "1px solid #E3E9EF", flexShrink: 0 }}>
              {launchError ? (
                <div role="alert" style={{ marginBottom: 10, background: "#FEF2F2", border: "1px solid #FECACA", color: "#991B1B", borderRadius: 8, padding: "0.6rem 0.8rem", fontSize: "0.8rem", lineHeight: 1.5 }}>
                  {launchError}
                </div>
              ) : null}
              <button
                type="button"
                onClick={() => onLaunch(idx)}
                disabled={launching || !copies.some((c) => c.trim())}
                title={copies.some((c) => c.trim()) ? undefined : "Write your ad copy first"}
                style={{ width: "100%", display: "flex", alignItems: "center", justifyContent: "center", gap: 10, background: "#FFAB00", color: "#2A4DA8", border: "none", borderRadius: 8, padding: "0.95rem 1rem", fontSize: "1.05rem", cursor: launching || !copies.some((c) => c.trim()) ? "default" : "pointer", opacity: launching || !copies.some((c) => c.trim()) ? 0.6 : 1 }}
              >
                <RocketIcon size={15} />
                {launching ? `Posting to ${platformLabel}…` : platforms.length > 1 ? "Launch Ads" : `Launch ${platformLabel} Ad`}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function RobotIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="4" y="8" width="16" height="11" rx="3" />
      <path d="M12 8V4.5M10.5 4.5h3" />
      <circle cx="9" cy="13" r="1.3" />
      <circle cx="15" cy="13" r="1.3" />
      <path d="M9.5 16.5h5M2 12.5v3M22 12.5v3" />
    </svg>
  );
}

/** Designed ad creative used until (or instead of) a generated photo: niche colours, a big icon and the headline. */
function AdPoster({ niche, headline, businessName }: { niche: string; headline: string; businessName: string }) {
  const p = nicheProfile(niche);
  return (
    <div style={{ position: "absolute", inset: 0, background: `linear-gradient(135deg, ${p.palette[0]}, ${p.palette[1]})`, overflow: "hidden", color: "#FFFFFF" }}>
      <span aria-hidden="true" style={{ position: "absolute", right: -50, top: -60, width: 220, height: 220, borderRadius: 9999, background: "rgba(255,255,255,0.14)" }} />
      <span aria-hidden="true" style={{ position: "absolute", left: -40, bottom: -70, width: 190, height: 190, borderRadius: 9999, background: "rgba(255,255,255,0.1)" }} />
      <span aria-hidden="true" style={{ position: "absolute", right: 26, top: 22, fontSize: "4.6rem", lineHeight: 1, filter: "drop-shadow(0 8px 14px rgba(0,0,0,0.3))" }}>{p.emoji}</span>
      <span style={{ position: "absolute", left: 18, top: 18, background: "rgba(255,255,255,0.22)", borderRadius: 9999, padding: "0.25rem 0.75rem", fontSize: "0.72rem", fontWeight: 700, letterSpacing: "0.04em", maxWidth: "55%", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{businessName}</span>
      <div style={{ position: "absolute", left: 18, right: 18, bottom: 22, fontSize: "1.55rem", fontWeight: 800, lineHeight: 1.18, textShadow: "0 2px 10px rgba(0,0,0,0.28)", display: "-webkit-box", WebkitLineClamp: 3, WebkitBoxOrient: "vertical", overflow: "hidden" }}>{headline}</div>
    </div>
  );
}

function NICHE_EMOJI(niche: string | null): string {
  const table: Record<string, string> = {
    Gyms: "🏋️", "Fitness Classes": "🏋️", Yoga: "🧘", Barbershops: "💈", Salons: "💇", "Day Spa": "🧖",
    Pizzeria: "🍕", "Family Restaurant": "🍽️", "Cafe & Bakery": "☕", "Sweet Shop": "🍮",
    "House Cleaning": "🧹", "Pet Services": "🐕", Massage: "💆", Fashion: "👗", "Auto Dealers": "🚗",
    "Digital Marketing Agency": "📈", "Marketing Agency": "📈", Photography: "📸", "Real Estate Agents": "🏠",
  };
  return table[niche ?? ""] ?? "🛍️";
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
          <strong>Managed by your agency (Cluvex).</strong> Agency-run accounts (including client ad accounts) are set up only by your agency — <strong>nothing connects to your dashboard automatically</strong>. The only accounts you can connect yourself are your own Facebook and Google Ads accounts below. Need an agency account added?{" "}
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
