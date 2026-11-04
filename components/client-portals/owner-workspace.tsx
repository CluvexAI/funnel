"use client";

// Client Portals — Owner Dashboard · Private (Redesigned to match brand spec)
// Layout: Left Navigation Sidebar, Top Header Bar with Need Help & Notifications,
// Ivory / Cream background, Hero Blue Banner on Overview, Customer Link & QR Poster on Store,
// Customers Order Board, Offers, Paid Ads, Reviews, Invoicing, and Agency Support Modal.

import { useState } from "react";
import { confirmDialog, toast } from "@/components/pipeline/ui";
import {
  appApkUrl,
  patchWorkspace,
  type WorkspaceResponse,
} from "./api";
import { fmtDateTime, fmtDate } from "./helpers";
import type { OrderStatus } from "@/lib/client-portals/types";
import { qrImageUrl } from "@/lib/client-portals/pwa";
import { StoreStudio } from "./store-studio";
import { PaidAdsStudio } from "./paid-ads-studio";
import { ContentStudio } from "@/components/content-studio/content-studio";
import { GoogleGIcon, GoogleReviewFlow } from "./google-review-flow";
import { writeReviewUrl as googleWriteReviewUrl } from "@/lib/client-portals/google-reviews";

type Workspace = WorkspaceResponse["workspace"];
const TABS = [
  "Overview",
  "Store",
  "Offer",
  "Customers",
  "Paid Ads",
  "Content Studio",
  "Review",
  "Invoice",
] as const;
type Tab = (typeof TABS)[number];

const ORDER_FLOW: OrderStatus[] = [
  "new",
  "confirmed",
  "preparing",
  "ready",
  "delivered",
  "cancelled",
];

export function OwnerWorkspaceView({
  workspace,
  onChanged,
  onLogout,
}: {
  workspace: Workspace;
  onChanged: (next: Workspace | null) => void;
  onLogout: () => void;
}) {
  const [tab, setTab] = useState<Tab>("Overview");
  const [busy, setBusy] = useState(false);
  const [newCode, setNewCode] = useState("");
  const [helpOpen, setHelpOpen] = useState(false);
  const [bellOpen, setBellOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [storeStudioOpen, setStoreStudioOpen] = useState(false);
  const [adsFullscreen, setAdsFullscreen] = useState(false);

  async function run(
    fn: () => Promise<{ message?: string; workspace?: Workspace | null }>
  ) {
    setBusy(true);
    try {
      const res = await fn();
      if (res.message) toast(res.message, "success");
      if (res.workspace) onChanged(res.workspace);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Action failed.", "error");
    } finally {
      setBusy(false);
    }
  }

  const paused = workspace.portal.status === "paused";
  const businessName = workspace.portal.businessName || "URBAN RESTRO";
  const initial = businessName.trim().charAt(0).toUpperCase() || "A";

  if (storeStudioOpen) {
    return (
      <StoreStudio
        workspace={workspace}
        onBack={() => setStoreStudioOpen(false)}
        onChanged={onChanged}
      />
    );
  }

  return (
    <div
      style={{
        minHeight: "100vh",
        background: "#FAF7F2",
        color: "#1E293B",
        display: "flex",
        fontFamily:
          '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif',
      }}
    >
      {/* ── Left Sidebar ──────────────────────────────────────────────────────── */}
      <aside
        style={{
          width: 250,
          flexShrink: 0,
          background: "#FAF7F2",
          borderRight: "1px solid #ECE7DE",
          padding: "1.25rem 1rem 1.5rem",
          display: "flex",
          flexDirection: "column",
          minHeight: "100vh",
          position: "sticky",
          top: 0,
          height: "100vh",
          overflowY: "auto",
        }}
      >
        {/* Business Badge / Profile Card */}
        <div
          style={{
            background: "#FFFFFF",
            borderRadius: 16,
            padding: "0.75rem 0.85rem",
            boxShadow: "0 4px 18px -2px rgba(0, 0, 0, 0.05)",
            border: "1px solid rgba(255, 255, 255, 0.8)",
            display: "flex",
            alignItems: "center",
            gap: "0.75rem",
          }}
        >
          <div
            style={{
              width: 42,
              height: 42,
              borderRadius: 12,
              background: "linear-gradient(135deg, #3B82F6 0%, #1D4ED8 100%)",
              display: "grid",
              placeItems: "center",
              color: "#FFFFFF",
              fontWeight: 800,
              fontSize: "1.1rem",
              flexShrink: 0,
              boxShadow: "0 4px 12px rgba(37, 99, 235, 0.25)",
            }}
          >
            {initial}
          </div>
          <div style={{ overflow: "hidden" }}>
            <div
              style={{
                fontSize: "0.82rem",
                fontWeight: 800,
                color: "#1E293B",
                whiteSpace: "nowrap",
                overflow: "hidden",
                textOverflow: "ellipsis",
                letterSpacing: "0.02em",
                textTransform: "uppercase",
              }}
              title={businessName}
            >
              {businessName}
            </div>
            <div
              style={{
                fontSize: "0.62rem",
                fontWeight: 700,
                color: "#64748B",
                letterSpacing: "0.08em",
                textTransform: "uppercase",
                marginTop: 1,
              }}
            >
              BUSINESS PORTAL
            </div>
          </div>
        </div>

        {/* MENU Section */}
        <div
          style={{
            fontSize: "0.62rem",
            fontWeight: 800,
            letterSpacing: "0.1em",
            color: "#94A3B8",
            margin: "1.35rem 0 0.5rem 0.5rem",
            textTransform: "uppercase",
          }}
        >
          MENU
        </div>

        <nav
          style={{
            display: "flex",
            flexDirection: "column",
            gap: "0.35rem",
            flex: 1,
          }}
        >
          <SidebarNavItem
            label="Overview"
            icon={<DashboardIcon />}
            iconColor="#8B5CF6"
            activeBg="linear-gradient(135deg, #6366F1 0%, #4F46E5 100%)"
            active={tab === "Overview"}
            onClick={() => setTab("Overview")}
          />
          <SidebarNavItem
            label="Store"
            icon={<StoreIcon />}
            iconColor="#3B82F6"
            activeBg="linear-gradient(135deg, #6366F1 0%, #4F46E5 100%)"
            active={tab === "Store"}
            onClick={() => setTab("Store")}
          />
          <SidebarNavItem
            label="Offer"
            icon={<SparkleIcon />}
            iconColor="#EAB308"
            activeBg="linear-gradient(135deg, #F59E0B 0%, #D97706 100%)"
            active={tab === "Offer"}
            onClick={() => setTab("Offer")}
          />
          <SidebarNavItem
            label="Customers"
            icon={<CustomersIcon />}
            iconColor="#10B981"
            activeBg="linear-gradient(135deg, #10B981 0%, #059669 100%)"
            active={tab === "Customers"}
            onClick={() => setTab("Customers")}
          />
          <SidebarNavItem
            label="Paid Ads"
            icon={<MegaphoneIcon />}
            iconColor="#EC4899"
            activeBg="linear-gradient(135deg, #F43F5E 0%, #E11D48 100%)"
            active={tab === "Paid Ads"}
            onClick={() => setTab("Paid Ads")}
          />
          <SidebarNavItem
            label="Content Studio"
            icon={<SparkleIcon />}
            iconColor="#8B5CF6"
            activeBg="linear-gradient(135deg, #8B5CF6 0%, #6D28D9 100%)"
            active={tab === "Content Studio"}
            onClick={() => setTab("Content Studio")}
          />
          <SidebarNavItem
            label="Review"
            icon={<StarIcon />}
            iconColor="#22C55E"
            activeBg="linear-gradient(135deg, #10B981 0%, #059669 100%)"
            active={tab === "Review"}
            onClick={() => setTab("Review")}
          />
          <SidebarNavItem
            label="Invoice"
            icon={<InvoiceIcon />}
            iconColor="#F97316"
            activeBg="linear-gradient(135deg, #EA580C 0%, #C2410C 100%)"
            active={tab === "Invoice"}
            onClick={() => setTab("Invoice")}
          />
        </nav>

        {/* Live Portal Card */}
        <div
          style={{
            border: "1px solid #E2E8F0",
            borderRadius: 14,
            padding: "0.85rem",
            background: "#FFFFFF",
            marginTop: "auto",
            boxShadow: "0 2px 8px rgba(0,0,0,0.02)",
          }}
        >
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 6,
              fontSize: "0.68rem",
              fontWeight: 800,
              color: "#15803D",
              letterSpacing: "0.06em",
            }}
          >
            <span
              style={{
                width: 7,
                height: 7,
                borderRadius: "50%",
                background: "#22C55E",
                display: "inline-block",
                boxShadow: "0 0 6px rgba(34, 197, 94, 0.6)",
              }}
            />
            LIVE PORTAL
          </div>
          <div
            style={{
              fontSize: "0.72rem",
              color: "#64748B",
              marginTop: "0.35rem",
              lineHeight: 1.4,
            }}
          >
            Need a hand with your portal? Your agency is one tap away.
          </div>
          <button
            type="button"
            onClick={() => setHelpOpen(true)}
            style={{
              background: "#2563EB",
              color: "#FFFFFF",
              borderRadius: 10,
              padding: "0.45rem",
              fontSize: "0.76rem",
              fontWeight: 600,
              width: "100%",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: 6,
              border: "none",
              cursor: "pointer",
              marginTop: "0.65rem",
              boxShadow: "0 2px 8px rgba(37, 99, 235, 0.25)",
              transition: "background 0.15s ease",
            }}
            onMouseOver={(e) => (e.currentTarget.style.background = "#1D4ED8")}
            onMouseOut={(e) => (e.currentTarget.style.background = "#2563EB")}
          >
            <PhoneIcon size={13} />
            Support
          </button>
        </div>

        {/* Bottom sign out & settings links */}
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            marginTop: "0.85rem",
            padding: "0 0.25rem",
            fontSize: "0.68rem",
            color: "#94A3B8",
          }}
        >
          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            style={{
              background: "none",
              border: "none",
              color: "#64748B",
              cursor: "pointer",
              padding: 0,
            }}
          >
            Settings &amp; Code
          </button>
          <button
            type="button"
            onClick={onLogout}
            style={{
              background: "none",
              border: "none",
              color: "#EF4444",
              cursor: "pointer",
              padding: 0,
              fontWeight: 600,
            }}
          >
            Sign out
          </button>
        </div>
      </aside>

      {/* ── Main Content Area ─────────────────────────────────────────────────── */}
      <main style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column" }}>
        {/* Top Header Bar */}
        <header
          style={{
            padding: "1.1rem 2.25rem",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            borderBottom: "1px solid #ECE7DE",
            background: "#FAF7F2",
            position: "sticky",
            top: 0,
            zIndex: 20,
          }}
        >
          {/* Active section title with pill indicator */}
          <div style={{ display: "flex", alignItems: "flex-start", gap: 10 }}>
            {tab === "Paid Ads" ? (
              <div
                style={{
                  width: 36,
                  height: 36,
                  borderRadius: 9999,
                  background: "linear-gradient(135deg, #F472B6, #EC4899)",
                  color: "#FFFFFF",
                  display: "grid",
                  placeItems: "center",
                  boxShadow: "0 6px 14px rgba(236, 72, 153, 0.35)",
                  flexShrink: 0,
                }}
              >
                <MegaphoneIcon size={17} />
              </div>
            ) : (
              <span
                style={{
                  width: 4,
                  height: 20,
                  borderRadius: 9999,
                  background:
                    tab === "Customers"
                      ? "#10B981"
                      : tab === "Store" || tab === "Overview"
                      ? "#6366F1"
                      : tab === "Offer"
                      ? "#F59E0B"
                      : tab === "Review"
                      ? "#22C55E"
                      : "#F97316",
                  display: "inline-block",
                  marginTop: 7,
                }}
              />
            )}
            <div>
              <h1
                style={{
                  fontSize: "1.35rem",
                  fontWeight: 700,
                  color: "#111827",
                  margin: 0,
                  letterSpacing: "-0.01em",
                }}
              >
                {tab}
              </h1>
              {tab === "Paid Ads" ? (
                <div style={{ fontSize: "0.78rem", color: "#64748B", marginTop: 2 }}>
                  Launch &amp; manage paid ad campaigns for your business
                </div>
              ) : null}
            </div>
          </div>

          {/* Right Header Buttons */}
          <div style={{ display: "flex", alignItems: "center", gap: "0.75rem" }}>
            {tab !== "Paid Ads" ? (
              <button
                type="button"
                onClick={() => setHelpOpen(true)}
                style={{
                  background: "#2563EB",
                  color: "#FFFFFF",
                  borderRadius: 9999,
                  padding: "0.45rem 1.15rem",
                  fontSize: "0.78rem",
                  fontWeight: 600,
                  display: "flex",
                  alignItems: "center",
                  gap: 7,
                  border: "none",
                  cursor: "pointer",
                  boxShadow: "0 2px 8px rgba(37, 99, 235, 0.25)",
                  transition: "all 0.15s ease",
                }}
                onMouseOver={(e) => (e.currentTarget.style.background = "#1D4ED8")}
                onMouseOut={(e) => (e.currentTarget.style.background = "#2563EB")}
              >
                <PhoneIcon size={14} />
                Need help?
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setAdsFullscreen(true)}
                style={{
                  background: "linear-gradient(135deg, #F472B6, #EC4899)",
                  color: "#FFFFFF",
                  borderRadius: 9999,
                  padding: "0.55rem 1.3rem",
                  fontSize: "0.8rem",
                  fontWeight: 700,
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                  border: "none",
                  cursor: "pointer",
                  boxShadow: "0 6px 16px rgba(236, 72, 153, 0.4)",
                  transition: "all 0.15s ease",
                }}
                onMouseOver={(e) => (e.currentTarget.style.opacity = "0.92")}
                onMouseOut={(e) => (e.currentTarget.style.opacity = "1")}
              >
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M15 4h5v5M9 20H4v-5M20 4l-6 6M4 20l6-6" />
                </svg>
                Open full screen
              </button>
            )}

            <button
              type="button"
              onClick={() => setBellOpen(!bellOpen)}
              style={{
                width: 36,
                height: 36,
                borderRadius: 10,
                border: "1px solid #E5E7EB",
                background: "#FFFFFF",
                display: "grid",
                placeItems: "center",
                color: "#374151",
                cursor: "pointer",
                position: "relative",
                boxShadow: "0 1px 3px rgba(0,0,0,0.04)",
              }}
              title="Notifications"
            >
              <BellIcon size={16} />
              {workspace.revenue.pending > 0 && (
                <span
                  style={{
                    position: "absolute",
                    top: 6,
                    right: 6,
                    width: 7,
                    height: 7,
                    borderRadius: "50%",
                    background: "#EF4444",
                  }}
                />
              )}
            </button>

            {/* Notifications Dropdown */}
            {bellOpen && (
              <div
                style={{
                  position: "absolute",
                  top: "3.75rem",
                  right: "2.25rem",
                  width: 300,
                  background: "#FFFFFF",
                  border: "1px solid #E5E7EB",
                  borderRadius: 14,
                  boxShadow: "0 10px 25px rgba(0,0,0,0.1)",
                  padding: "0.9rem",
                  zIndex: 50,
                }}
              >
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    borderBottom: "1px solid #F1F5F9",
                    paddingBottom: "0.5rem",
                    marginBottom: "0.5rem",
                  }}
                >
                  <span style={{ fontSize: "0.8rem", fontWeight: 700, color: "#111827" }}>
                    Notifications
                  </span>
                  <button
                    type="button"
                    onClick={() => setBellOpen(false)}
                    style={{ background: "none", border: "none", fontSize: "0.75rem", color: "#94A3B8", cursor: "pointer" }}
                  >
                    ✕
                  </button>
                </div>
                {workspace.orders.length === 0 ? (
                  <div style={{ fontSize: "0.75rem", color: "#64748B", padding: "0.75rem 0", textAlign: "center" }}>
                    No new alerts or notifications.
                  </div>
                ) : (
                  <div style={{ display: "flex", flexDirection: "column", gap: "0.5rem" }}>
                    {workspace.orders.slice(0, 3).map((o) => (
                      <div key={o.id} style={{ fontSize: "0.72rem", padding: "0.35rem 0", borderBottom: "1px solid #F8FAFC" }}>
                        <span style={{ fontWeight: 600, color: "#0F172A" }}>New Order #{o.id.slice(-6)}</span>
                        <div style={{ color: "#64748B" }}>₹{o.total} · {o.customerName}</div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </header>

        {/* Paused Banner (§5.3) */}
        {paused && (
          <div
            style={{
              margin: "1rem 2.25rem 0",
              padding: "0.75rem 1rem",
              background: "#FEF3C7",
              border: "1px solid #FCD34D",
              borderRadius: 12,
              fontSize: "0.78rem",
              color: "#92400E",
              display: "flex",
              alignItems: "center",
              gap: 8,
            }}
          >
            <span>🔧</span>
            <span>
              Your shop shows a <strong>temporarily closed</strong> notice right now. Your data is safe — your agency can resume service at any time.
            </span>
          </div>
        )}

        {/* Change Code Notice */}
        {workspace.portal.shouldChangeCode && (
          <div
            style={{
              margin: "1rem 2.25rem 0",
              padding: "0.85rem 1.25rem",
              background: "#EFF6FF",
              border: "1px solid #BFDBFE",
              borderRadius: 14,
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "1rem",
              flexWrap: "wrap",
            }}
          >
            <div>
              <div style={{ fontSize: "0.82rem", fontWeight: 700, color: "#1E40AF" }}>
                Welcome! Set your own private access code
              </div>
              <div style={{ fontSize: "0.72rem", color: "#3B82F6", marginTop: 2 }}>
                Choosing your own keeps your dashboard private to you.
              </div>
            </div>
            <div style={{ display: "flex", gap: "0.5rem", alignItems: "center" }}>
              <input
                id="owner-new-code"
                placeholder="6 digits"
                inputMode="numeric"
                maxLength={6}
                value={newCode}
                onChange={(e) => setNewCode(e.target.value.replace(/\D/g, ""))}
                style={{
                  width: 110,
                  padding: "0.4rem 0.6rem",
                  fontSize: "0.8rem",
                  letterSpacing: "0.2em",
                  border: "1px solid #93C5FD",
                  borderRadius: 8,
                  background: "#FFFFFF",
                }}
              />
              <button
                type="button"
                disabled={busy || newCode.length !== 6}
                onClick={() =>
                  void run(async () => {
                    const res = await patchWorkspace(workspace.portal.slug, {
                      section: "code",
                      newCode: newCode || undefined,
                    });
                    setNewCode("");
                    return res;
                  })
                }
                style={{
                  background: "#2563EB",
                  color: "#FFFFFF",
                  border: "none",
                  borderRadius: 8,
                  padding: "0.4rem 0.85rem",
                  fontSize: "0.75rem",
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                Set Code
              </button>
            </div>
          </div>
        )}

        {/* Scrollable Content Body */}
        <div style={{ padding: "1.75rem 2.25rem 3.5rem", maxWidth: 1020, width: "100%", margin: "0 auto" }}>
          {tab === "Overview" && <OverviewTabContent workspace={workspace} setTab={setTab} />}
          {tab === "Store" && (
            <StoreTabContent
              workspace={workspace}
              run={run}
              busy={busy}
              onOpenStudio={() => setStoreStudioOpen(true)}
            />
          )}
          {tab === "Offer" && <OfferTabContent workspace={workspace} />}
          {tab === "Customers" && <CustomersTabContent workspace={workspace} run={run} />}
          {tab === "Paid Ads" && (
            <PaidAdsStudio
              workspace={workspace}
              fullscreen={adsFullscreen}
              onToggleFullscreen={() => setAdsFullscreen((s) => !s)}
            />
          )}
          {tab === "Content Studio" && (
            <ContentStudio
              portalId={workspace.portal.id}
              timezone={workspace.portal.timezone}
              businessName={workspace.portal.businessName}
            />
          )}
          {tab === "Review" && (
            <ReviewTabContent workspace={workspace} onOpenStudio={() => setStoreStudioOpen(true)} />
          )}
          {tab === "Invoice" && <InvoiceTabContent workspace={workspace} />}
        </div>
      </main>

      {/* ── Help / Contact Agency Modal ─────────────────────────────────────── */}
      {helpOpen && (
        <AgencyHelpModal
          workspace={workspace}
          onClose={() => setHelpOpen(false)}
        />
      )}

      {/* ── Settings & Code Modal ───────────────────────────────────────────── */}
      {settingsOpen && (
        <SettingsModal
          workspace={workspace}
          run={run}
          busy={busy}
          onClose={() => setSettingsOpen(false)}
        />
      )}
    </div>
  );
}

type RunFn = (
  fn: () => Promise<{ message?: string; workspace?: Workspace | null }>
) => Promise<void>;

// ─────────────────────────────────────────────────────────────────────────────
// 1. OVERVIEW TAB (Matching Image 2)
// ─────────────────────────────────────────────────────────────────────────────

function OverviewTabContent({
  workspace,
  setTab,
}: {
  workspace: Workspace;
  setTab: (t: Tab) => void;
}) {
  const businessName = workspace.portal.businessName || "URBAN RESTRO";
  const firstName = businessName.trim().split(" ")[0].toUpperCase() || "URBAN";
  const collected = workspace.revenue.total;
  const ordersCount = workspace.revenue.orders;

  return (
    <div>
      {/* Blue Hero Banner Card */}
      <div
        style={{
          background: "#1E4ED8",
          borderRadius: 20,
          padding: "1.75rem 2rem",
          color: "#FFFFFF",
          boxShadow: "0 10px 25px -4px rgba(30, 78, 216, 0.35)",
        }}
      >
        <div
          style={{
            fontSize: "0.72rem",
            fontWeight: 800,
            letterSpacing: "0.14em",
            color: "#93C5FD",
            textTransform: "uppercase",
          }}
        >
          DASHBOARD
        </div>

        <h2
          style={{
            fontSize: "1.85rem",
            fontWeight: 800,
            margin: "0.45rem 0 0.25rem",
            letterSpacing: "-0.01em",
            color: "#FFFFFF",
            textTransform: "uppercase",
          }}
        >
          WELCOME BACK, {firstName}! 👋
        </h2>

        <p
          style={{
            fontSize: "0.85rem",
            color: "#BFDBFE",
            margin: 0,
            fontWeight: 400,
          }}
        >
          Here&apos;s what&apos;s happening with {businessName} today.
        </p>

        {/* Progress Strip inside Blue Banner */}
        <div
          style={{
            background: "rgba(255, 255, 255, 0.08)",
            border: "1px solid rgba(255, 255, 255, 0.2)",
            borderRadius: 14,
            padding: "1rem 1.25rem",
            marginTop: "1.5rem",
          }}
        >
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              fontSize: "0.8rem",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 7, fontWeight: 600 }}>
              <TrendingWaveIcon />
              <span>Payments collected</span>
            </div>
            <div style={{ color: "#BFDBFE", fontSize: "0.75rem" }}>
              {ordersCount === 0 ? "No invoices yet" : `${ordersCount} orders recorded`}
            </div>
          </div>

          {/* Progress bar line */}
          <div
            style={{
              height: 6,
              borderRadius: 9999,
              background: "rgba(255, 255, 255, 0.22)",
              margin: "0.65rem 0 0.5rem",
              overflow: "hidden",
            }}
          >
            <div
              style={{
                height: "100%",
                width: collected > 0 ? "100%" : "0%",
                background: "#FFFFFF",
                borderRadius: 9999,
                transition: "width 0.4s ease",
              }}
            />
          </div>

          <div style={{ fontSize: "0.72rem", color: "#FFFFFF", fontWeight: 600 }}>
            ₹{collected.toLocaleString("en-IN")} collected
          </div>
        </div>
      </div>

      {/* Smart Insights Card (AI) */}
      <div
        style={{
          background: "#FFFFFF",
          border: "1px solid #ECE7DE",
          borderRadius: 18,
          padding: "1.35rem 1.6rem",
          marginTop: "1.25rem",
          boxShadow: "0 2px 10px rgba(0,0,0,0.02)",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "0.75rem" }}>
          <div
            style={{
              width: 36,
              height: 36,
              borderRadius: "50%",
              background: "#2563EB",
              color: "#FFFFFF",
              display: "grid",
              placeItems: "center",
              flexShrink: 0,
            }}
          >
            <SparkleIcon size={18} />
          </div>
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <span style={{ fontSize: "0.95rem", fontWeight: 700, color: "#0F172A" }}>
                Smart Insights
              </span>
              <span
                style={{
                  background: "#2563EB",
                  color: "#FFFFFF",
                  fontSize: "0.6rem",
                  fontWeight: 700,
                  padding: "1px 6px",
                  borderRadius: 9999,
                }}
              >
                AI
              </span>
            </div>
            <div style={{ fontSize: "0.74rem", color: "#64748B", marginTop: 2 }}>
              Personalized takeaways from your latest activity
            </div>
          </div>
        </div>

        {/* Inner Light Beige / Cream Insights Box */}
        <div
          style={{
            background: "#FEFAF2",
            border: "1px solid #F5EAD4",
            borderRadius: 14,
            padding: "1.1rem 1.25rem",
            marginTop: "1rem",
            display: "flex",
            alignItems: "flex-start",
            gap: "0.9rem",
          }}
        >
          <div
            style={{
              width: 36,
              height: 36,
              borderRadius: "50%",
              background: "#2563EB",
              color: "#FFFFFF",
              display: "grid",
              placeItems: "center",
              flexShrink: 0,
              marginTop: 2,
            }}
          >
            <LightbulbIcon size={18} />
          </div>
          <div>
            <div style={{ fontSize: "0.85rem", fontWeight: 700, color: "#1E293B" }}>
              Your insights will appear here
            </div>
            <div
              style={{
                fontSize: "0.76rem",
                color: "#64748B",
                marginTop: "0.25rem",
                lineHeight: 1.45,
              }}
            >
              Share your shop link to get your first order — the more activity you get, the smarter your tips become.
            </div>
            <button
              type="button"
              onClick={() => setTab("Store")}
              style={{
                background: "none",
                border: "none",
                color: "#2563EB",
                fontWeight: 600,
                fontSize: "0.76rem",
                padding: 0,
                marginTop: "0.5rem",
                cursor: "pointer",
                display: "inline-flex",
                alignItems: "center",
                gap: 4,
              }}
            >
              Open your store →
            </button>
          </div>
        </div>
      </div>

      {/* Install App on Phone Card */}
      <div
        style={{
          background: "#FFFFFF",
          border: "1px solid #ECE7DE",
          borderRadius: 18,
          padding: "1.15rem 1.6rem",
          marginTop: "1.25rem",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "1rem",
          boxShadow: "0 2px 10px rgba(0,0,0,0.02)",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "0.85rem" }}>
          <div
            style={{
              width: 42,
              height: 42,
              borderRadius: 12,
              background: "#EFF6FF",
              color: "#2563EB",
              display: "grid",
              placeItems: "center",
              flexShrink: 0,
            }}
          >
            <SmartphoneIcon size={20} />
          </div>
          <div>
            <div style={{ fontSize: "0.88rem", fontWeight: 700, color: "#0F172A" }}>
              Install {businessName} on your phone
            </div>
            <div style={{ fontSize: "0.74rem", color: "#64748B", marginTop: 2 }}>
              Download the Android app (APK) for 1-tap access to this shop.
            </div>
          </div>
        </div>

        <a
          href={appApkUrl(workspace.portal.slug)}
          download={`${workspace.portal.slug}.apk`}
          style={{
            background: "#2563EB",
            color: "#FFFFFF",
            borderRadius: 9999,
            padding: "0.45rem 1.25rem",
            fontSize: "0.78rem",
            fontWeight: 600,
            textDecoration: "none",
            display: "inline-block",
            whiteSpace: "nowrap",
          }}
        >
          Install App
        </a>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// 2. STORE TAB (Matching Image 3)
// ─────────────────────────────────────────────────────────────────────────────

function StoreTabContent({
  workspace,
  run,
  busy,
  onOpenStudio,
}: {
  workspace: Workspace;
  run: RunFn;
  busy: boolean;
  onOpenStudio: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const [editingStore, setEditingStore] = useState(false);
  const [catName, setCatName] = useState("");
  const [product, setProduct] = useState({
    id: "",
    categoryId: "",
    name: "",
    description: "",
    price: "",
  });

  const shopUrl = workspace.links.shopUrl;
  const qrUrl = qrImageUrl(shopUrl, 260);

  function copyLink() {
    navigator.clipboard?.writeText(shopUrl).then(() => {
      setCopied(true);
      toast("Customer shop link copied to clipboard!", "success");
      setTimeout(() => setCopied(false), 2500);
    });
  }

  // Removing a product is irreversible for the customer shop — always confirm
  // in-app (never a browser alert) before deleting.
  async function removeProduct(id: string) {
    const ok = await confirmDialog("Are you sure you want to remove this item?", {
      title: "Remove item?",
      confirmLabel: "Remove",
      danger: true,
    });
    if (!ok) return;
    await run(() => patchWorkspace(workspace.portal.slug, { section: "products", productId: id }));
  }

  function saveProduct() {
    if (!product.name.trim() || !product.price) {
      toast("Item name and price are required.", "warn");
      return;
    }
    void run(async () => {
      const res = await patchWorkspace(workspace.portal.slug, {
        section: "products",
        product: {
          id: product.id || undefined,
          categoryId: product.categoryId || null,
          name: product.name.trim(),
          description: product.description.trim(),
          price: Number(product.price),
        },
      });
      setProduct({ id: "", categoryId: "", name: "", description: "", price: "" });
      return res;
    });
  }

  return (
    <div>
      {/* Card 1: YOUR CUSTOMER SHOP LINK */}
      <div
        style={{
          background: "#FFFFFF",
          border: "1px solid #ECE7DE",
          borderRadius: 18,
          padding: "1.35rem 1.6rem",
          boxShadow: "0 2px 10px rgba(0,0,0,0.02)",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <div
            style={{
              width: 22,
              height: 22,
              borderRadius: 6,
              background: "#ECFDF5",
              color: "#059669",
              display: "grid",
              placeItems: "center",
            }}
          >
            <CheckIcon size={13} />
          </div>
          <span
            style={{
              fontSize: "0.72rem",
              fontWeight: 800,
              color: "#059669",
              letterSpacing: "0.08em",
              textTransform: "uppercase",
            }}
          >
            YOUR CUSTOMER SHOP LINK
          </span>
        </div>

        <p
          style={{
            fontSize: "0.76rem",
            color: "#64748B",
            margin: "0.45rem 0 0.85rem",
            lineHeight: 1.45,
          }}
        >
          Share this with your customers so they can browse &amp; buy. They only see your shop — never your orders or customers.
        </p>

        {/* Link Input Row */}
        <div style={{ display: "flex", gap: "0.55rem", flexWrap: "wrap" }}>
          <input
            readOnly
            value={shopUrl}
            style={{
              flex: 1,
              minWidth: 240,
              padding: "0.6rem 0.9rem",
              fontSize: "0.82rem",
              background: "#F8FAFC",
              border: "1px solid #E2E8F0",
              borderRadius: 10,
              color: "#334155",
            }}
          />
          <button
            type="button"
            onClick={copyLink}
            style={{
              background: "#0D9488",
              color: "#FFFFFF",
              borderRadius: 10,
              padding: "0.6rem 1.15rem",
              fontSize: "0.78rem",
              fontWeight: 600,
              border: "none",
              cursor: "pointer",
              display: "flex",
              alignItems: "center",
              gap: 6,
            }}
          >
            <CopyIcon size={14} />
            {copied ? "Copied!" : "Copy link"}
          </button>
          <a
            href={shopUrl}
            target="_blank"
            rel="noreferrer"
            style={{
              background: "#FFFFFF",
              color: "#1E293B",
              border: "1px solid #D1D5DB",
              borderRadius: 10,
              padding: "0.6rem 1rem",
              fontSize: "0.78rem",
              fontWeight: 600,
              textDecoration: "none",
              display: "flex",
              alignItems: "center",
              gap: 6,
            }}
          >
            <ExternalLinkIcon size={14} />
            Open
          </a>
        </div>
      </div>

      {/* Card 2: PRINTABLE SHOP QR POSTER */}
      <div
        style={{
          background: "#FFFFFF",
          border: "1px solid #ECE7DE",
          borderRadius: 18,
          padding: "1.5rem 1.6rem",
          marginTop: "1.25rem",
          boxShadow: "0 2px 10px rgba(0,0,0,0.02)",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <div
            style={{
              width: 22,
              height: 22,
              borderRadius: 6,
              background: "#EFF6FF",
              color: "#2563EB",
              display: "grid",
              placeItems: "center",
            }}
          >
            <QrCodeIcon size={13} />
          </div>
          <span
            style={{
              fontSize: "0.72rem",
              fontWeight: 800,
              color: "#2563EB",
              letterSpacing: "0.08em",
              textTransform: "uppercase",
            }}
          >
            PRINTABLE SHOP QR POSTER
          </span>
        </div>

        <p
          style={{
            fontSize: "0.76rem",
            color: "#64748B",
            margin: "0.35rem 0 1.25rem",
            lineHeight: 1.45,
          }}
        >
          Print this and place it on your counter, packaging, or bill. Customers scan it to open your shop instantly — no typing a link.
        </p>

        {/* Poster Grid: Mini Poster Left + Action Buttons Right */}
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "180px 1fr",
            gap: "1.5rem",
            alignItems: "center",
          }}
        >
          {/* Mini Poster Preview Card */}
          <div
            style={{
              border: "1px solid #E2E8F0",
              borderRadius: 12,
              overflow: "hidden",
              background: "#FFFFFF",
              boxShadow: "0 4px 14px rgba(0,0,0,0.06)",
              textAlign: "center",
            }}
          >
            <div
              style={{
                background: "#2563EB",
                color: "#FFFFFF",
                padding: "0.55rem 0.5rem",
              }}
            >
              <div style={{ fontSize: "0.75rem", fontWeight: 800, textTransform: "uppercase" }}>
                {workspace.portal.businessName}
              </div>
              <div style={{ fontSize: "0.5rem", color: "#BFDBFE", letterSpacing: "0.08em" }}>
                SCAN TO SHOP ONLINE
              </div>
            </div>

            <div style={{ padding: "0.5rem 0.6rem" }}>
              <div style={{ fontSize: "0.62rem", fontWeight: 700, color: "#1E293B" }}>
                Order from your phone
              </div>

              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={qrUrl}
                alt="Shop QR code"
                style={{
                  width: 110,
                  height: 110,
                  margin: "0.35rem auto",
                  display: "block",
                  borderRadius: 6,
                }}
              />

              <div style={{ fontSize: "0.5rem", color: "#64748B", lineHeight: 1.4 }}>
                1. Open camera · 2. Scan · 3. Shop &amp; pay
              </div>
            </div>

            <div
              style={{
                fontSize: "0.48rem",
                color: "#94A3B8",
                padding: "0.35rem",
                borderTop: "1px solid #F1F5F9",
                background: "#FAFAFA",
              }}
            >
              Tap &quot;Install App&quot; to keep this shop on your phone
            </div>
          </div>

          {/* Right Action Buttons */}
          <div>
            <a
              href={`/shop/${workspace.portal.slug}/poster`}
              target="_blank"
              rel="noreferrer"
              style={{
                background: "#2563EB",
                color: "#FFFFFF",
                borderRadius: 10,
                padding: "0.75rem 1.25rem",
                fontSize: "0.82rem",
                fontWeight: 600,
                width: "100%",
                maxWidth: 380,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                gap: 8,
                textDecoration: "none",
                boxShadow: "0 2px 8px rgba(37, 99, 235, 0.25)",
              }}
            >
              <DownloadIcon size={16} />
              Download poster
            </a>

            <button
              type="button"
              onClick={() => {
                const printWindow = window.open(`/shop/${workspace.portal.slug}/poster`, "_blank");
                if (printWindow) {
                  printWindow.focus();
                }
              }}
              style={{
                background: "#FFFFFF",
                color: "#0F172A",
                border: "1px solid #0F172A",
                borderRadius: 10,
                padding: "0.75rem 1.25rem",
                fontSize: "0.82rem",
                fontWeight: 600,
                width: "100%",
                maxWidth: 380,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                gap: 8,
                marginTop: "0.65rem",
                cursor: "pointer",
              }}
            >
              <PrinterIcon size={16} />
              Print now
            </button>

            <div style={{ fontSize: "0.72rem", color: "#94A3B8", marginTop: "0.65rem" }}>
              Best printed on A4. Works with any phone camera or QR app.
            </div>
          </div>
        </div>
      </div>

      {/* Card 3: Edit Store */}
      <div
        style={{
          background: "#FFFFFF",
          border: "1px solid #ECE7DE",
          borderRadius: 18,
          padding: "1.35rem 1.6rem",
          marginTop: "1.25rem",
          boxShadow: "0 2px 10px rgba(0,0,0,0.02)",
        }}
      >
        <div
          onClick={onOpenStudio}
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            cursor: "pointer",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "0.85rem" }}>
            <div
              style={{
                width: 44,
                height: 44,
                borderRadius: 12,
                background: "#FAF5FF",
                color: "#9333EA",
                display: "grid",
                placeItems: "center",
                flexShrink: 0,
              }}
            >
              <PaletteIcon size={20} />
            </div>
            <div>
              <div style={{ fontSize: "0.95rem", fontWeight: 700, color: "#0F172A" }}>
                Edit Store
              </div>
              <div style={{ fontSize: "0.75rem", color: "#64748B", marginTop: 2 }}>
                Customise your storefront, products &amp; checkout
              </div>
            </div>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onOpenStudio();
              }}
              style={{
                background: "#9333EA",
                color: "#FFFFFF",
                border: "none",
                borderRadius: 10,
                padding: "0.5rem 1rem",
                fontSize: "0.78rem",
                fontWeight: 600,
                cursor: "pointer",
                display: "flex",
                alignItems: "center",
                gap: 6,
                boxShadow: "0 2px 8px rgba(147, 51, 234, 0.25)",
              }}
            >
              <span>✨</span> Open Store Studio
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setEditingStore(!editingStore);
              }}
              style={{
                background: "none",
                border: "none",
                fontSize: "0.76rem",
                color: "#64748B",
                fontWeight: 600,
                cursor: "pointer",
                padding: "0.4rem",
              }}
            >
              {editingStore ? "Close ▲" : "Quick Catalog ▼"}
            </button>
          </div>
        </div>

        {/* Expanded Store & Products Editor */}
        {editingStore && (
          <div style={{ marginTop: "1.5rem", borderTop: "1px solid #F1F5F9", paddingTop: "1.25rem" }}>
            {/* Categories */}
            <div style={{ fontSize: "0.82rem", fontWeight: 700, color: "#0F172A", marginBottom: "0.6rem" }}>
              Categories ({workspace.categories.length})
            </div>
            <div style={{ display: "flex", gap: "0.55rem", flexWrap: "wrap", alignItems: "center" }}>
              {workspace.categories.map((c) => (
                <span
                  key={c.id}
                  style={{
                    background: "#F1F5F9",
                    color: "#334155",
                    fontSize: "0.72rem",
                    padding: "0.3rem 0.6rem",
                    borderRadius: 8,
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 6,
                  }}
                >
                  {c.name}
                  <button
                    type="button"
                    style={{ color: "#EF4444", background: "none", border: "none", cursor: "pointer", padding: 0 }}
                    onClick={() => void run(() => patchWorkspace(workspace.portal.slug, { section: "categories", categoryId: c.id }))}
                  >
                    ✕
                  </button>
                </span>
              ))}
              <input
                placeholder="New category…"
                value={catName}
                onChange={(e) => setCatName(e.target.value)}
                style={{
                  width: 160,
                  padding: "0.35rem 0.55rem",
                  fontSize: "0.75rem",
                  border: "1px solid #CBD5E1",
                  borderRadius: 8,
                }}
              />
              <button
                type="button"
                disabled={busy || !catName.trim()}
                onClick={() =>
                  void run(async () => {
                    const res = await patchWorkspace(workspace.portal.slug, {
                      section: "categories",
                      category: { name: catName.trim() },
                    });
                    setCatName("");
                    return res;
                  })
                }
                style={{
                  background: "#6366F1",
                  color: "#FFFFFF",
                  border: "none",
                  borderRadius: 8,
                  padding: "0.35rem 0.75rem",
                  fontSize: "0.72rem",
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                Add Category
              </button>
            </div>

            {/* Add / Edit Item Form */}
            <div style={{ marginTop: "1.25rem", background: "#F8FAFC", borderRadius: 12, padding: "1rem" }}>
              <div style={{ fontSize: "0.82rem", fontWeight: 700, color: "#0F172A", marginBottom: "0.6rem" }}>
                {product.id ? "Edit item" : "Add item to menu"}
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "2fr 1fr 1fr auto", gap: "0.55rem" }}>
                <input
                  placeholder="Item Name (e.g. Butter Chicken / Latte)"
                  value={product.name}
                  onChange={(e) => setProduct({ ...product, name: e.target.value })}
                  style={{ padding: "0.45rem 0.65rem", fontSize: "0.78rem", border: "1px solid #CBD5E1", borderRadius: 8 }}
                />
                <input
                  placeholder="Price ₹"
                  inputMode="numeric"
                  value={product.price}
                  onChange={(e) => setProduct({ ...product, price: e.target.value.replace(/\D/g, "") })}
                  style={{ padding: "0.45rem 0.65rem", fontSize: "0.78rem", border: "1px solid #CBD5E1", borderRadius: 8 }}
                />
                <select
                  value={product.categoryId}
                  onChange={(e) => setProduct({ ...product, categoryId: e.target.value })}
                  style={{ padding: "0.45rem 0.65rem", fontSize: "0.78rem", border: "1px solid #CBD5E1", borderRadius: 8 }}
                >
                  <option value="">No category</option>
                  {workspace.categories.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={busy}
                  onClick={saveProduct}
                  style={{
                    background: "#059669",
                    color: "#FFFFFF",
                    border: "none",
                    borderRadius: 8,
                    padding: "0.45rem 1rem",
                    fontSize: "0.75rem",
                    fontWeight: 600,
                    cursor: "pointer",
                  }}
                >
                  {product.id ? "Save" : "Add Item"}
                </button>
              </div>
              <input
                placeholder="Item description (optional ingredients, notes...)"
                value={product.description}
                onChange={(e) => setProduct({ ...product, description: e.target.value })}
                style={{ width: "100%", marginTop: "0.55rem", padding: "0.45rem 0.65rem", fontSize: "0.78rem", border: "1px solid #CBD5E1", borderRadius: 8 }}
              />
            </div>

            {/* Menu Items List */}
            <div style={{ marginTop: "1.25rem" }}>
              <div style={{ fontSize: "0.82rem", fontWeight: 700, color: "#0F172A", marginBottom: "0.6rem" }}>
                Current Products ({workspace.products.length})
              </div>
              {workspace.products.length === 0 ? (
                <div style={{ fontSize: "0.75rem", color: "#94A3B8" }}>No products added yet. Add your first item above!</div>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: "0.4rem" }}>
                  {workspace.products.map((p) => (
                    <div
                      key={p.id}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: "0.75rem",
                        padding: "0.55rem 0.75rem",
                        background: "#FFFFFF",
                        border: "1px solid #F1F5F9",
                        borderRadius: 10,
                        fontSize: "0.78rem",
                      }}
                    >
                      <div style={{ flex: 1 }}>
                        <div style={{ fontWeight: 700, color: "#0F172A" }}>{p.name}</div>
                        <div style={{ fontSize: "0.7rem", color: "#64748B" }}>{p.description || "—"}</div>
                      </div>
                      <div style={{ fontWeight: 700, color: "#0F172A" }}>₹{p.price}</div>
                      <button
                        type="button"
                        onClick={() =>
                          void run(() =>
                            patchWorkspace(workspace.portal.slug, {
                              section: "products",
                              product: { ...p, isAvailable: !p.isAvailable },
                              productId: undefined,
                            })
                          )
                        }
                        style={{
                          background: p.isAvailable ? "#ECFDF5" : "#FEF2F2",
                          color: p.isAvailable ? "#059669" : "#DC2626",
                          border: "none",
                          borderRadius: 6,
                          padding: "0.25rem 0.5rem",
                          fontSize: "0.68rem",
                          fontWeight: 600,
                          cursor: "pointer",
                        }}
                      >
                        {p.isAvailable ? "Available" : "Hidden"}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setProduct({
                            id: p.id,
                            categoryId: p.categoryId ?? "",
                            name: p.name,
                            description: p.description,
                            price: String(p.price),
                          })
                        }
                        style={{
                          background: "#F1F5F9",
                          color: "#334155",
                          border: "none",
                          borderRadius: 6,
                          padding: "0.25rem 0.5rem",
                          fontSize: "0.68rem",
                          cursor: "pointer",
                        }}
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => void removeProduct(p.id)}
                        style={{
                          background: "none",
                          color: "#EF4444",
                          border: "none",
                          fontSize: "0.68rem",
                          cursor: "pointer",
                        }}
                      >
                        Remove
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// 3. CUSTOMERS TAB (Matching Image 1)
// ─────────────────────────────────────────────────────────────────────────────

function CustomersTabContent({
  workspace,
  run,
}: {
  workspace: Workspace;
  run: RunFn;
}) {
  const [subTab, setSubTab] = useState<"Sales" | "Enquiry" | "Offers">("Sales");

  const orders = workspace.orders;
  const customers = workspace.customers;

  return (
    <div>
      {/* Subheader: Customers Heading */}
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: "0.75rem" }}>
        <div
          style={{
            width: 24,
            height: 24,
            borderRadius: 6,
            color: "#10B981",
            display: "grid",
            placeItems: "center",
          }}
        >
          <CustomersIcon size={18} />
        </div>
        <span style={{ fontSize: "1rem", fontWeight: 700, color: "#111827" }}>
          Customers
        </span>
      </div>

      {/* Pill Filter Tabs: [ Sales ] [ Enquiry ] [ Offers ] */}
      <div
        style={{
          display: "inline-flex",
          border: "1px solid #D1D5DB",
          borderRadius: 14,
          padding: 3,
          background: "#FFFFFF",
          gap: 4,
          boxShadow: "0 1px 3px rgba(0,0,0,0.02)",
        }}
      >
        <button
          type="button"
          onClick={() => setSubTab("Sales")}
          style={{
            background: subTab === "Sales" ? "#10B981" : "transparent",
            color: subTab === "Sales" ? "#FFFFFF" : "#475569",
            border: "none",
            borderRadius: 10,
            padding: "0.45rem 1.15rem",
            fontSize: "0.78rem",
            fontWeight: 600,
            display: "flex",
            alignItems: "center",
            gap: 6,
            cursor: "pointer",
            transition: "all 0.15s ease",
          }}
        >
          <ShoppingBagIcon size={14} />
          Sales
        </button>

        <button
          type="button"
          onClick={() => setSubTab("Enquiry")}
          style={{
            background: subTab === "Enquiry" ? "#10B981" : "transparent",
            color: subTab === "Enquiry" ? "#FFFFFF" : "#475569",
            border: "none",
            borderRadius: 10,
            padding: "0.45rem 1.15rem",
            fontSize: "0.78rem",
            fontWeight: 600,
            display: "flex",
            alignItems: "center",
            gap: 6,
            cursor: "pointer",
            transition: "all 0.15s ease",
          }}
        >
          <ChatBubbleIcon size={14} />
          Enquiry
        </button>

        <button
          type="button"
          onClick={() => setSubTab("Offers")}
          style={{
            background: subTab === "Offers" ? "#10B981" : "transparent",
            color: subTab === "Offers" ? "#FFFFFF" : "#475569",
            border: "none",
            borderRadius: 10,
            padding: "0.45rem 1.15rem",
            fontSize: "0.78rem",
            fontWeight: 600,
            display: "flex",
            alignItems: "center",
            gap: 6,
            cursor: "pointer",
            transition: "all 0.15s ease",
          }}
        >
          <GiftIcon size={14} />
          Offers
        </button>
      </div>

      <div style={{ fontSize: "0.74rem", color: "#64748B", marginTop: "0.45rem" }}>
        {subTab === "Sales" && "Orders placed from your store"}
        {subTab === "Enquiry" && "Inquiries and leads submitted by visitors"}
        {subTab === "Offers" && "Promotions and discounts sent to customers"}
      </div>

      {/* Content depending on sub-tab */}
      <div style={{ marginTop: "2rem", minHeight: 280 }}>
        {subTab === "Sales" && (
          orders.length === 0 ? (
            /* Empty State matching Image 1 */
            <div style={{ textAlign: "center", padding: "3rem 1rem" }}>
              <div
                style={{
                  width: 58,
                  height: 58,
                  borderRadius: 16,
                  background: "#ECFDF5",
                  color: "#10B981",
                  display: "grid",
                  placeItems: "center",
                  margin: "0 auto 1.25rem",
                }}
              >
                <ShoppingBagIcon size={26} />
              </div>
              <h3 style={{ fontSize: "1.15rem", fontWeight: 700, color: "#1E293B", margin: 0 }}>
                No orders yet
              </h3>
              <p
                style={{
                  fontSize: "0.8rem",
                  color: "#64748B",
                  marginTop: "0.4rem",
                  maxWidth: 380,
                  marginInline: "auto",
                  lineHeight: 1.5,
                }}
              >
                When customers place an order from your website, it will show up here for you to manage.
              </p>
            </div>
          ) : (
            /* Orders Board */
            <div style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
              {orders.map((o) => (
                <div
                  key={o.id}
                  style={{
                    background: "#FFFFFF",
                    border: "1px solid #ECE7DE",
                    borderRadius: 14,
                    padding: "1rem 1.25rem",
                    boxShadow: "0 1px 4px rgba(0,0,0,0.02)",
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      flexWrap: "wrap",
                      gap: 8,
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <span
                        style={{
                          background:
                            o.status === "new"
                              ? "#FEF3C7"
                              : o.status === "delivered"
                              ? "#ECFDF5"
                              : "#EFF6FF",
                          color:
                            o.status === "new"
                              ? "#B45309"
                              : o.status === "delivered"
                              ? "#047857"
                              : "#1D4ED8",
                          fontSize: "0.66rem",
                          fontWeight: 700,
                          padding: "2px 8px",
                          borderRadius: 9999,
                          textTransform: "uppercase",
                        }}
                      >
                        {o.status}
                      </span>
                      <span style={{ fontSize: "0.88rem", fontWeight: 800, color: "#0F172A" }}>
                        ₹{o.total}
                      </span>
                      <span style={{ fontSize: "0.72rem", color: "#64748B" }}>
                        {o.customerName} · {o.customerPhone}
                      </span>
                    </div>

                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <span style={{ fontSize: "0.7rem", color: "#94A3B8" }}>
                        {fmtDateTime(o.createdAt)}
                      </span>
                      <select
                        value={o.status}
                        onChange={(e) =>
                          void run(() =>
                            patchWorkspace(workspace.portal.slug, {
                              section: "orders",
                              order: { id: o.id, to: e.target.value as OrderStatus },
                            })
                          )
                        }
                        style={{
                          padding: "0.35rem 0.6rem",
                          fontSize: "0.72rem",
                          border: "1px solid #CBD5E1",
                          borderRadius: 8,
                          background: "#FFFFFF",
                        }}
                      >
                        {ORDER_FLOW.map((s) => (
                          <option key={s} value={s}>{s}</option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div style={{ fontSize: "0.72rem", color: "#64748B", marginTop: "0.5rem" }}>
                    {o.items.map((i) => `${i.qty}× ${i.name}`).join(", ")}
                    {o.notes ? ` · Note: ${o.notes}` : ""}
                  </div>
                </div>
              ))}
            </div>
          )
        )}

        {subTab === "Enquiry" && (
          customers.length === 0 ? (
            <div style={{ textAlign: "center", padding: "3rem 1rem", color: "#64748B" }}>
              <div style={{ fontSize: "2rem", marginBottom: 8 }}>💬</div>
              <div style={{ fontWeight: 700, color: "#1E293B" }}>No customer enquiries yet</div>
              <div style={{ fontSize: "0.75rem", marginTop: 4 }}>
                Customer leads from your shop and WhatsApp will appear here.
              </div>
            </div>
          ) : (
            <div style={{ background: "#FFFFFF", borderRadius: 14, border: "1px solid #ECE7DE", overflow: "hidden" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.78rem" }}>
                <thead>
                  <tr style={{ background: "#F8FAFC", borderBottom: "1px solid #E2E8F0" }}>
                    <th style={{ padding: "0.6rem 1rem", textAlign: "left", color: "#475569" }}>Name</th>
                    <th style={{ padding: "0.6rem 1rem", textAlign: "left", color: "#475569" }}>Phone</th>
                    <th style={{ padding: "0.6rem 1rem", textAlign: "left", color: "#475569" }}>Channel</th>
                    <th style={{ padding: "0.6rem 1rem", textAlign: "left", color: "#475569" }}>WhatsApp Opt-in</th>
                    <th style={{ padding: "0.6rem 1rem", textAlign: "left", color: "#475569" }}>Date</th>
                  </tr>
                </thead>
                <tbody>
                  {customers.map((c) => (
                    <tr key={c.id} style={{ borderBottom: "1px solid #F1F5F9" }}>
                      <td style={{ padding: "0.6rem 1rem", fontWeight: 600 }}>{c.name}</td>
                      <td style={{ padding: "0.6rem 1rem", color: "#64748B" }}>{c.phone}</td>
                      <td style={{ padding: "0.6rem 1rem", color: "#64748B" }}>{c.channel}</td>
                      <td style={{ padding: "0.6rem 1rem", color: c.optedIn ? "#059669" : "#94A3B8" }}>
                        {c.optedIn ? "✓ Opted in" : "No"}
                      </td>
                      <td style={{ padding: "0.6rem 1rem", color: "#94A3B8" }}>{fmtDate(c.createdAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        )}

        {subTab === "Offers" && (
          <div style={{ background: "#FFFFFF", borderRadius: 14, border: "1px solid #ECE7DE", padding: "1.5rem" }}>
            <div style={{ fontSize: "0.9rem", fontWeight: 700, color: "#0F172A" }}>
              Customer Offers &amp; Loyalty
            </div>
            <p style={{ fontSize: "0.76rem", color: "#64748B", marginTop: 4 }}>
              Active discount codes that customers can apply at checkout.
            </p>
            <div
              style={{
                marginTop: "1rem",
                padding: "1rem",
                borderRadius: 10,
                background: "#FEF3C7",
                border: "1px dashed #F59E0B",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
              }}
            >
              <div>
                <span style={{ fontWeight: 800, fontSize: "0.88rem", color: "#92400E" }}>
                  WELCOME10
                </span>
                <span style={{ fontSize: "0.75rem", color: "#78350F", marginLeft: 8 }}>
                  10% OFF on first order above ₹300
                </span>
              </div>
              <span style={{ fontSize: "0.7rem", fontWeight: 700, color: "#059669" }}>
                ACTIVE
              </span>
            </div>
          </div>
        )}
      </div>

      {/* Footer matching Image 1 */}
      <div
        style={{
          textAlign: "center",
          fontSize: "0.7rem",
          color: "#94A3B8",
          marginTop: "3rem",
          paddingBottom: "1.5rem",
        }}
      >
        Powered by Adoll · Private portal — do not share this link
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// 4. OFFER TAB
// ─────────────────────────────────────────────────────────────────────────────

function OfferTabContent({ workspace }: { workspace: Workspace }) {
  return (
    <div>
      <div
        style={{
          background: "#FFFFFF",
          border: "1px solid #ECE7DE",
          borderRadius: 18,
          padding: "1.5rem",
          boxShadow: "0 2px 10px rgba(0,0,0,0.02)",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <div
            style={{
              width: 36,
              height: 36,
              borderRadius: 10,
              background: "#FEF3C7",
              color: "#D97706",
              display: "grid",
              placeItems: "center",
            }}
          >
            <SparkleIcon size={18} />
          </div>
          <div>
            <div style={{ fontSize: "0.95rem", fontWeight: 700, color: "#0F172A" }}>
              Store Offers &amp; Promotions
            </div>
            <div style={{ fontSize: "0.75rem", color: "#64748B", marginTop: 2 }}>
              Create discount coupons, festive banners, and customer incentives.
            </div>
          </div>
        </div>

        <div style={{ marginTop: "1.5rem", display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: "1rem" }}>
          <div
            style={{
              border: "1px solid #E2E8F0",
              borderRadius: 14,
              padding: "1.25rem",
              background: "#FAF5FF",
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <span style={{ fontSize: "0.85rem", fontWeight: 800, color: "#7E22CE" }}>FLAT20</span>
              <span style={{ fontSize: "0.65rem", background: "#ECFDF5", color: "#059669", fontWeight: 700, padding: "2px 8px", borderRadius: 9999 }}>LIVE</span>
            </div>
            <div style={{ fontSize: "0.78rem", color: "#475569", marginTop: 6 }}>
              Get 20% off on all items for new customers.
            </div>
            <div style={{ fontSize: "0.7rem", color: "#94A3B8", marginTop: 10 }}>Min. order ₹499 · Max discount ₹100</div>
          </div>

          <div
            style={{
              border: "1px solid #E2E8F0",
              borderRadius: 14,
              padding: "1.25rem",
              background: "#FFFBEB",
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <span style={{ fontSize: "0.85rem", fontWeight: 800, color: "#B45309" }}>FREESHIP</span>
              <span style={{ fontSize: "0.65rem", background: "#ECFDF5", color: "#059669", fontWeight: 700, padding: "2px 8px", borderRadius: 9999 }}>LIVE</span>
            </div>
            <div style={{ fontSize: "0.78rem", color: "#475569", marginTop: 6 }}>
              Free home delivery on orders placed online.
            </div>
            <div style={{ fontSize: "0.7rem", color: "#94A3B8", marginTop: 10 }}>Min. order ₹250</div>
          </div>
        </div>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// 5. PAID ADS TAB — rendered by <PaidAdsStudio /> (see paid-ads-studio.tsx)
// ─────────────────────────────────────────────────────────────────────────────

// ─────────────────────────────────────────────────────────────────────────────
// 6. REVIEW TAB
// ─────────────────────────────────────────────────────────────────────────────

function ReviewTabContent({ workspace, onOpenStudio }: { workspace: Workspace; onOpenStudio: () => void }) {
  const businessName = workspace.portal.businessName;
  const gb = workspace.settings?.googleBusiness ?? null;
  const googleUrl = gb?.placeId ? googleWriteReviewUrl(gb.placeId) : null;
  const customerUrl = `${workspace.links.shopUrl.replace(/\/+$/, "")}/review`;
  const qrUrl = qrImageUrl(customerUrl, 220);
  const [copied, setCopied] = useState(false);
  const [previewKey, setPreviewKey] = useState(0);
  const waText = `Hi! Thanks for choosing ${businessName}. Could you take 10 seconds to rate us on Google? ${customerUrl}`;

  function copyLink() {
    navigator.clipboard?.writeText(customerUrl).then(() => {
      setCopied(true);
      toast("Review link copied!", "success");
      setTimeout(() => setCopied(false), 1800);
    });
  }

  const card: React.CSSProperties = {
    background: "#FFFFFF",
    border: "1px solid #ECE7DE",
    borderRadius: 18,
    padding: "1.25rem",
    boxShadow: "0 2px 10px rgba(0,0,0,0.02)",
  };
  const label: React.CSSProperties = { fontSize: "0.82rem", fontWeight: 700, color: "#0F172A" };
  const hint: React.CSSProperties = { fontSize: "0.72rem", color: "#64748B", marginTop: 3, lineHeight: 1.45 };
  const ghostBtn: React.CSSProperties = {
    background: "#FFFFFF",
    color: "#0F172A",
    border: "1px solid #CBD5E1",
    borderRadius: 9,
    padding: "0.45rem 0.8rem",
    fontSize: "0.74rem",
    fontWeight: 600,
    cursor: "pointer",
    textDecoration: "none",
    display: "inline-flex",
    alignItems: "center",
    gap: 6,
  };

  return (
    <div>
      {/* Header */}
      <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: "1rem" }}>
        <div style={{ width: 38, height: 38, borderRadius: 11, background: "#FEF3C7", color: "#D97706", display: "grid", placeItems: "center" }}>
          <StarIcon size={18} />
        </div>
        <div>
          <div style={{ fontSize: "1rem", fontWeight: 800, color: "#0F172A" }}>Google Reviews</div>
          <div style={{ fontSize: "0.75rem", color: "#64748B", marginTop: 2 }}>
            Customers rate you in two taps — their review is copied and posted on your Google Business Profile.
          </div>
        </div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: "1rem", alignItems: "start" }}>
        {/* Left column — connection + sharing */}
        <div style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
          {/* 1. Google Business Profile */}
          <div style={card}>
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <GoogleGIcon size={30} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={label}>Google Business Profile</div>
                {gb ? (
                  <div style={{ ...hint, color: "#334155", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    <b>{gb.name || businessName}</b>
                    {gb.address ? ` · ${gb.address}` : ""}
                  </div>
                ) : (
                  <div style={hint}>Not connected — reviews can&apos;t reach your listing yet.</div>
                )}
              </div>
              <span
                style={{
                  fontSize: "0.68rem",
                  fontWeight: 700,
                  padding: "0.2rem 0.55rem",
                  borderRadius: 999,
                  background: gb ? "#ECFDF5" : "#FEF2F2",
                  color: gb ? "#059669" : "#DC2626",
                  flexShrink: 0,
                }}
              >
                {gb ? "● Connected" : "● Not connected"}
              </span>
            </div>
            <div style={{ display: "flex", gap: 8, marginTop: "0.9rem", flexWrap: "wrap" }}>
              <button
                type="button"
                onClick={onOpenStudio}
                style={{ ...ghostBtn, background: gb ? "#FFFFFF" : "#2563EB", color: gb ? "#0F172A" : "#FFFFFF", border: gb ? ghostBtn.border : "none" }}
              >
                {gb ? "Change listing" : "Connect in Store Studio"}
              </button>
              {googleUrl ? (
                <a href={googleUrl} target="_blank" rel="noopener noreferrer" style={ghostBtn}>
                  Test Google review page ↗
                </a>
              ) : null}
            </div>
            {!gb ? (
              <div style={{ ...hint, marginTop: 8 }}>
                Open Store Studio → Google Reviews and search your business name + city to link it.
              </div>
            ) : null}
          </div>

          {/* 2. Share with customers */}
          <div style={card}>
            <div style={label}>Customer review link</div>
            <div style={hint}>Send after a delivery or dine-in order, print it on receipts, or show the QR at the counter.</div>
            <div style={{ display: "flex", gap: 6, marginTop: 10 }}>
              <input
                readOnly
                value={customerUrl}
                onFocus={(e) => e.currentTarget.select()}
                style={{ flex: 1, minWidth: 0, padding: "0.45rem 0.6rem", fontSize: "0.75rem", border: "1px solid #CBD5E1", borderRadius: 8, background: "#F8FAFC", color: "#334155" }}
              />
              <button
                type="button"
                onClick={copyLink}
                style={{ background: "#2563EB", color: "#FFFFFF", border: "none", borderRadius: 8, padding: "0.45rem 0.85rem", fontSize: "0.74rem", fontWeight: 700, cursor: "pointer" }}
              >
                {copied ? "Copied ✓" : "Copy"}
              </button>
            </div>
            <div style={{ display: "flex", gap: 14, marginTop: "1rem", alignItems: "center", flexWrap: "wrap" }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={qrUrl}
                alt="QR code for the customer review link"
                width={110}
                height={110}
                style={{ borderRadius: 10, border: "1px solid #E2E8F0", padding: 6, background: "#FFFFFF" }}
              />
              <div style={{ display: "flex", flexDirection: "column", gap: 8, flex: 1, minWidth: 160 }}>
                <a
                  href={`https://wa.me/?text=${encodeURIComponent(waText)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{ ...ghostBtn, background: "#25D366", color: "#FFFFFF", border: "none", justifyContent: "center" }}
                >
                  Share on WhatsApp
                </a>
                <a href={customerUrl} target="_blank" rel="noopener noreferrer" style={{ ...ghostBtn, justifyContent: "center" }}>
                  Open customer page ↗
                </a>
                <a href={qrUrl} target="_blank" rel="noopener noreferrer" style={{ ...ghostBtn, justifyContent: "center" }}>
                  Open QR for printing ↗
                </a>
              </div>
            </div>
          </div>

          <div style={{ ...hint, padding: "0 0.25rem" }}>
            Every rating goes to Google — Google&apos;s policy doesn&apos;t allow sending only happy customers there, so the flow never filters.
          </div>
        </div>

        {/* Right column — live preview of the customer flow */}
        <div
          style={{
            ...card,
            background: "#0F172A",
            border: "1px solid #1E293B",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            gap: "0.8rem",
          }}
        >
          <div style={{ display: "flex", width: "100%", alignItems: "center", justifyContent: "space-between" }}>
            <div style={{ fontSize: "0.75rem", fontWeight: 700, color: "#CBD5E1", letterSpacing: "0.04em", textTransform: "uppercase" }}>
              What customers see
            </div>
            <button
              type="button"
              onClick={() => setPreviewKey((k) => k + 1)}
              style={{ background: "rgba(255,255,255,0.08)", color: "#E2E8F0", border: "none", borderRadius: 8, padding: "0.3rem 0.6rem", fontSize: "0.7rem", fontWeight: 600, cursor: "pointer" }}
            >
              ↺ Restart preview
            </button>
          </div>
          <GoogleReviewFlow key={previewKey} businessName={businessName} reviewUrl={googleUrl} preview />
        </div>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// 7. INVOICE TAB
// ─────────────────────────────────────────────────────────────────────────────

function InvoiceTabContent({ workspace }: { workspace: Workspace }) {
  const collected = workspace.revenue.total;
  const orders = workspace.orders;

  return (
    <div>
      <div
        style={{
          background: "#FFFFFF",
          border: "1px solid #ECE7DE",
          borderRadius: 18,
          padding: "1.5rem",
          boxShadow: "0 2px 10px rgba(0,0,0,0.02)",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <div
            style={{
              width: 36,
              height: 36,
              borderRadius: 10,
              background: "#FFEDD5",
              color: "#C2410C",
              display: "grid",
              placeItems: "center",
            }}
          >
            <InvoiceIcon size={18} />
          </div>
          <div>
            <div style={{ fontSize: "0.95rem", fontWeight: 700, color: "#0F172A" }}>
              Invoices &amp; Payments Ledger
            </div>
            <div style={{ fontSize: "0.75rem", color: "#64748B", marginTop: 2 }}>
              Track receipts, UPI collections, and cash on delivery statements.
            </div>
          </div>
        </div>

        {/* Ledger Summary Cards */}
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: "1rem", marginTop: "1.5rem" }}>
          <div style={{ padding: "1rem", borderRadius: 12, background: "#F8FAFC", border: "1px solid #E2E8F0" }}>
            <div style={{ fontSize: "0.7rem", color: "#64748B", textTransform: "uppercase", fontWeight: 700 }}>Total Collected</div>
            <div style={{ fontSize: "1.35rem", fontWeight: 800, color: "#0F172A", marginTop: 4 }}>₹{collected.toLocaleString("en-IN")}</div>
          </div>
          <div style={{ padding: "1rem", borderRadius: 12, background: "#F8FAFC", border: "1px solid #E2E8F0" }}>
            <div style={{ fontSize: "0.7rem", color: "#64748B", textTransform: "uppercase", fontWeight: 700 }}>Total Invoices</div>
            <div style={{ fontSize: "1.35rem", fontWeight: 800, color: "#0F172A", marginTop: 4 }}>{orders.length}</div>
          </div>
          <div style={{ padding: "1rem", borderRadius: 12, background: "#F8FAFC", border: "1px solid #E2E8F0" }}>
            <div style={{ fontSize: "0.7rem", color: "#64748B", textTransform: "uppercase", fontWeight: 700 }}>Pending Settlement</div>
            <div style={{ fontSize: "1.35rem", fontWeight: 800, color: "#2563EB", marginTop: 4 }}>₹0</div>
          </div>
        </div>

        {/* Invoices List */}
        <div style={{ marginTop: "1.5rem" }}>
          <div style={{ fontSize: "0.82rem", fontWeight: 700, color: "#0F172A", marginBottom: "0.6rem" }}>
            Recent Invoices
          </div>
          {orders.length === 0 ? (
            <div style={{ fontSize: "0.75rem", color: "#94A3B8" }}>No invoices recorded yet.</div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: "0.45rem" }}>
              {orders.map((o) => (
                <div
                  key={o.id}
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    padding: "0.6rem 0.85rem",
                    background: "#FFFFFF",
                    border: "1px solid #F1F5F9",
                    borderRadius: 10,
                    fontSize: "0.76rem",
                  }}
                >
                  <div>
                    <span style={{ fontWeight: 700, color: "#0F172A" }}>INV-{o.id.slice(-8).toUpperCase()}</span>
                    <span style={{ color: "#64748B", marginLeft: 8 }}>{o.customerName}</span>
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                    <span style={{ fontWeight: 700, color: "#059669" }}>₹{o.total}</span>
                    <span style={{ fontSize: "0.7rem", color: "#94A3B8" }}>{fmtDate(o.createdAt)}</span>
                    <button
                      type="button"
                      onClick={() => window.print()}
                      style={{
                        background: "#F1F5F9",
                        border: "none",
                        borderRadius: 6,
                        padding: "0.25rem 0.5rem",
                        fontSize: "0.68rem",
                        cursor: "pointer",
                      }}
                    >
                      Print
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Agency Help Modal
// ─────────────────────────────────────────────────────────────────────────────

function AgencyHelpModal({
  workspace,
  onClose,
}: {
  workspace: Workspace;
  onClose: () => void;
}) {
  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(0, 0, 0, 0.45)",
        backdropFilter: "blur(4px)",
        display: "grid",
        placeItems: "center",
        zIndex: 100,
        padding: "1rem",
      }}
      onClick={onClose}
    >
      <div
        style={{
          background: "#FFFFFF",
          borderRadius: 20,
          maxWidth: 420,
          width: "100%",
          padding: "1.75rem",
          boxShadow: "0 20px 40px rgba(0, 0, 0, 0.15)",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span style={{ width: 8, height: 8, borderRadius: "50%", background: "#22C55E" }} />
            <span style={{ fontSize: "0.75rem", fontWeight: 800, color: "#16A34A", letterSpacing: "0.06em" }}>
              AGENCY SUPPORT · ADOLL
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            style={{ background: "none", border: "none", fontSize: "1.1rem", color: "#94A3B8", cursor: "pointer" }}
          >
            ✕
          </button>
        </div>

        <h3 style={{ fontSize: "1.15rem", fontWeight: 800, color: "#0F172A", margin: "0.85rem 0 0.25rem" }}>
          We&apos;re here to help you grow
        </h3>
        <p style={{ fontSize: "0.78rem", color: "#64748B", margin: 0, lineHeight: 1.5 }}>
          Your agency manages your server hosting, custom domains, WhatsApp approval, and payment gateway setup.
        </p>

        <div style={{ display: "flex", flexDirection: "column", gap: "0.65rem", marginTop: "1.25rem" }}>
          <a
            href="tel:+919876543210"
            style={{
              background: "#2563EB",
              color: "#FFFFFF",
              borderRadius: 12,
              padding: "0.7rem",
              fontSize: "0.82rem",
              fontWeight: 600,
              textDecoration: "none",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: 8,
            }}
          >
            <PhoneIcon size={16} />
            Call Support (+91 98765 43210)
          </a>

          <a
            href={`https://wa.me/919876543210?text=${encodeURIComponent(
              `Hi Support team, I need help with my portal: ${workspace.portal.businessName} (/p/${workspace.portal.slug})`
            )}`}
            target="_blank"
            rel="noreferrer"
            style={{
              background: "#10B981",
              color: "#FFFFFF",
              borderRadius: 12,
              padding: "0.7rem",
              fontSize: "0.82rem",
              fontWeight: 600,
              textDecoration: "none",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: 8,
            }}
          >
            <ChatBubbleIcon size={16} />
            Message on WhatsApp
          </a>

          <button
            type="button"
            onClick={onClose}
            style={{
              background: "#F1F5F9",
              color: "#475569",
              border: "none",
              borderRadius: 12,
              padding: "0.65rem",
              fontSize: "0.78rem",
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            Dismiss
          </button>
        </div>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Settings & Code Modal
// ─────────────────────────────────────────────────────────────────────────────

function SettingsModal({
  workspace,
  run,
  busy,
  onClose,
}: {
  workspace: Workspace;
  run: RunFn;
  busy: boolean;
  onClose: () => void;
}) {
  const [code, setCode] = useState("");
  const settings = workspace.settings;
  const [deliveryFee, setDeliveryFee] = useState(String(settings?.delivery?.fee ?? 40));
  const [upiId, setUpiId] = useState(settings?.payments?.upiId ?? "");

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(0, 0, 0, 0.45)",
        backdropFilter: "blur(4px)",
        display: "grid",
        placeItems: "center",
        zIndex: 100,
        padding: "1rem",
      }}
      onClick={onClose}
    >
      <div
        style={{
          background: "#FFFFFF",
          borderRadius: 20,
          maxWidth: 480,
          width: "100%",
          padding: "1.75rem",
          boxShadow: "0 20px 40px rgba(0, 0, 0, 0.15)",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <h3 style={{ fontSize: "1.1rem", fontWeight: 800, color: "#0F172A", margin: 0 }}>
            Dashboard &amp; Store Settings
          </h3>
          <button
            type="button"
            onClick={onClose}
            style={{ background: "none", border: "none", fontSize: "1.1rem", color: "#94A3B8", cursor: "pointer" }}
          >
            ✕
          </button>
        </div>

        {/* Change Access Code */}
        <div style={{ marginTop: "1.25rem", padding: "1rem", background: "#F8FAFC", borderRadius: 12 }}>
          <div style={{ fontSize: "0.82rem", fontWeight: 700, color: "#0F172A" }}>
            Change Owner Access Code
          </div>
          <div style={{ fontSize: "0.72rem", color: "#64748B", marginTop: 2 }}>
            Set a new 6-digit PIN used to log in to this private dashboard.
          </div>
          <div style={{ display: "flex", gap: "0.55rem", marginTop: "0.65rem" }}>
            <input
              placeholder="6 digits"
              inputMode="numeric"
              maxLength={6}
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
              style={{
                width: 140,
                padding: "0.45rem 0.65rem",
                fontSize: "0.82rem",
                letterSpacing: "0.2em",
                border: "1px solid #CBD5E1",
                borderRadius: 8,
              }}
            />
            <button
              type="button"
              disabled={busy || code.length !== 6}
              onClick={() =>
                void run(async () => {
                  const res = await patchWorkspace(workspace.portal.slug, {
                    section: "code",
                    newCode: code,
                  });
                  setCode("");
                  toast("Access code updated!", "success");
                  return res;
                })
              }
              style={{
                background: "#2563EB",
                color: "#FFFFFF",
                border: "none",
                borderRadius: 8,
                padding: "0.45rem 1rem",
                fontSize: "0.75rem",
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              Update Code
            </button>
          </div>
        </div>

        {/* Delivery & UPI */}
        <div style={{ marginTop: "1rem", display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.75rem" }}>
          <div>
            <label style={{ fontSize: "0.72rem", fontWeight: 600, color: "#475569" }}>Delivery Fee ₹</label>
            <input
              value={deliveryFee}
              inputMode="numeric"
              onChange={(e) => setDeliveryFee(e.target.value.replace(/\D/g, ""))}
              style={{ width: "100%", marginTop: 4, padding: "0.45rem", fontSize: "0.8rem", border: "1px solid #CBD5E1", borderRadius: 8 }}
            />
          </div>
          <div>
            <label style={{ fontSize: "0.72rem", fontWeight: 600, color: "#475569" }}>UPI ID</label>
            <input
              value={upiId}
              placeholder="name@okhdfcbank"
              onChange={(e) => setUpiId(e.target.value)}
              style={{ width: "100%", marginTop: 4, padding: "0.45rem", fontSize: "0.8rem", border: "1px solid #CBD5E1", borderRadius: 8 }}
            />
          </div>
        </div>

        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: "1.5rem" }}>
          <button
            type="button"
            onClick={onClose}
            style={{
              background: "#F1F5F9",
              color: "#475569",
              border: "none",
              borderRadius: 8,
              padding: "0.5rem 1rem",
              fontSize: "0.75rem",
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                const res = await patchWorkspace(workspace.portal.slug, {
                  section: "settings",
                  settings: {
                    ...workspace.settings,
                    delivery: {
                      ...(workspace.settings?.delivery ?? { enabled: true, fee: 40, radiusKm: 8, freeAbove: null }),
                      fee: Number(deliveryFee),
                    },
                    payments: {
                      ...(workspace.settings?.payments ?? { cod: true, upi: true, upiId: "", links: true }),
                      upiId,
                    },
                  },
                });
                onClose();
                return res;
              })
            }
            style={{
              background: "#059669",
              color: "#FFFFFF",
              border: "none",
              borderRadius: 8,
              padding: "0.5rem 1.25rem",
              fontSize: "0.75rem",
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            Save Settings
          </button>
        </div>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Reusable Sidebar Navigation Item
// ─────────────────────────────────────────────────────────────────────────────

function SidebarNavItem({
  label,
  icon,
  iconColor,
  activeBg,
  active,
  onClick,
}: {
  label: string;
  icon: React.ReactNode;
  iconColor: string;
  activeBg: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      style={{
        background: active ? activeBg : "transparent",
        color: active ? "#FFFFFF" : "#475569",
        borderRadius: 14,
        padding: "0.65rem 0.85rem",
        display: "flex",
        alignItems: "center",
        gap: "0.75rem",
        border: "none",
        cursor: "pointer",
        width: "100%",
        textAlign: "left",
        fontSize: "0.85rem",
        fontWeight: active ? 600 : 500,
        boxShadow: active ? "0 4px 14px rgba(0, 0, 0, 0.12)" : "none",
        transition: "all 0.15s ease",
      }}
      onMouseOver={(e) => {
        if (!active) e.currentTarget.style.background = "rgba(0, 0, 0, 0.035)";
      }}
      onMouseOut={(e) => {
        if (!active) e.currentTarget.style.background = "transparent";
      }}
    >
      <span
        style={{
          color: active ? "#FFFFFF" : iconColor,
          display: "grid",
          placeItems: "center",
          width: 20,
          height: 20,
        }}
      >
        {icon}
      </span>
      <span>{label}</span>
      {active && (
        <span
          style={{
            marginLeft: "auto",
            width: 6,
            height: 6,
            borderRadius: "50%",
            background: "#FFFFFF",
            display: "inline-block",
          }}
        />
      )}
    </button>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Inline SVGs matching screenshots exactly
// ─────────────────────────────────────────────────────────────────────────────

function DashboardIcon({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="3" width="7" height="7" rx="1" />
      <rect x="14" y="3" width="7" height="7" rx="1" />
      <rect x="14" y="14" width="7" height="7" rx="1" />
      <rect x="3" y="14" width="7" height="7" rx="1" />
    </svg>
  );
}

function StoreIcon({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="m2 7 4.41-4.41A2 2 0 0 1 7.83 2h8.34a2 2 0 0 1 1.42.59L22 7" />
      <path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8" />
      <path d="M15 22v-4a2 2 0 0 0-2-2h-2a2 2 0 0 0-2 2v4" />
      <path d="M2 7h20" />
    </svg>
  );
}

function SparkleIcon({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="m12 3-1.912 5.813a2 2 0 0 1-1.275 1.275L3 12l5.813 1.912a2 2 0 0 1 1.275 1.275L12 21l1.912-5.813a2 2 0 0 1 1.275-1.275L21 12l-5.813-1.912a2 2 0 0 1-1.275-1.275L12 3Z" />
    </svg>
  );
}

function CustomersIcon({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
      <circle cx="9" cy="7" r="4" />
      <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
      <path d="M16 3.13a4 4 0 0 1 0 7.75" />
    </svg>
  );
}

function MegaphoneIcon({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="m3 11 18-5v12L3 14v-3z" />
      <path d="M11.6 16.8a3 3 0 1 1-5.8-1.6" />
    </svg>
  );
}

function StarIcon({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
    </svg>
  );
}

function InvoiceIcon({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
      <polyline points="14 2 14 8 20 8" />
      <line x1="16" y1="13" x2="8" y2="13" />
      <line x1="16" y1="17" x2="8" y2="17" />
      <polyline points="10 9 9 9 8 9" />
    </svg>
  );
}

function PhoneIcon({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z" />
    </svg>
  );
}

function BellIcon({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
      <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
    </svg>
  );
}

function TrendingWaveIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="22 7 13.5 15.5 8.5 10.5 2 17" />
      <polyline points="16 7 22 7 22 13" />
    </svg>
  );
}

function LightbulbIcon({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5" />
      <path d="M9 18h6" />
      <path d="M10 22h4" />
    </svg>
  );
}

function SmartphoneIcon({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect width="14" height="20" x="5" y="2" rx="2" ry="2" />
      <path d="M12 18h.01" />
    </svg>
  );
}

function CheckIcon({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="20 6 9 17 4 12" />
    </svg>
  );
}

function CopyIcon({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect width="14" height="14" x="8" y="8" rx="2" ry="2" />
      <path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" />
    </svg>
  );
}

function ExternalLinkIcon({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
      <polyline points="15 3 21 3 21 9" />
      <line x1="10" y1="14" x2="21" y2="3" />
    </svg>
  );
}

function QrCodeIcon({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect width="5" height="5" x="3" y="3" rx="1" />
      <rect width="5" height="5" x="16" y="3" rx="1" />
      <rect width="5" height="5" x="3" y="16" rx="1" />
      <path d="M21 16h-3a2 2 0 0 0-2 2v3" />
      <path d="M21 21v.01" />
      <path d="M12 7v3a2 2 0 0 1-2 2H7" />
      <path d="M3 12h.01" />
      <path d="M12 3h.01" />
      <path d="M12 16v.01" />
      <path d="M16 12h1" />
      <path d="M21 12v.01" />
      <path d="M12 21v-1" />
    </svg>
  );
}

function DownloadIcon({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
      <polyline points="7 10 12 15 17 10" />
      <line x1="12" y1="15" x2="12" y2="3" />
    </svg>
  );
}

function PrinterIcon({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="6 9 6 2 18 2 18 9" />
      <path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" />
      <rect width="12" height="8" x="6" y="14" />
    </svg>
  );
}

function PaletteIcon({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="13.5" cy="6.5" r=".5" fill="currentColor" />
      <circle cx="17.5" cy="10.5" r=".5" fill="currentColor" />
      <circle cx="8.5" cy="7.5" r=".5" fill="currentColor" />
      <circle cx="6.5" cy="12.5" r=".5" fill="currentColor" />
      <path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.926 0 1.648-.746 1.648-1.688 0-.437-.18-.835-.437-1.125-.29-.289-.438-.652-.438-1.125a1.64 1.64 0 0 1 1.668-1.668h1.996c3.051 0 5.563-2.512 5.563-5.563C22 6.5 17.5 2 12 2Z" />
    </svg>
  );
}

function ShoppingBagIcon({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z" />
      <path d="M3 6h18" />
      <path d="M16 10a4 4 0 0 1-8 0" />
    </svg>
  );
}

function ChatBubbleIcon({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
    </svg>
  );
}

function GiftIcon({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="20 12 20 22 4 22 4 12" />
      <rect width="20" height="5" x="2" y="7" />
      <line x1="12" y1="22" x2="12" y2="7" />
      <path d="M12 7H7.5a2.5 2.5 0 0 1 0-5C11 2 12 7 12 7z" />
      <path d="M12 7h4.5a2.5 2.5 0 0 0 0-5C13 2 12 7 12 7z" />
    </svg>
  );
}
