"use client";

import { useEffect, useState, Suspense } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { AgentTicker } from "@/components/pipeline/agent";
import { ConfirmHost, fmtMoney, ToastHost } from "@/components/pipeline/ui";
import { setUiState, useUiState } from "@/components/builder/ui-state";
import { resellingMetrics, useReselling } from "@/components/reselling/store";
import { useUnlockFacts } from "@/components/nav/use-unlock-facts";
import { buildNavGroups, type UnlockFacts } from "@/lib/nav/registry";
import { useMe } from "@/components/auth/use-me";
import { formatCredits, useCredits } from "@/components/credits/use-credits";
import { AccountMenu, initialOf, signOut } from "@/components/auth/account-menu";
import { DEFAULT_BRAND, useBrand } from "@/lib/sync/brand";
import { NotificationBell } from "@/components/notifications/bell";
import { TotalIncomeChip } from "@/components/dashboard/reseller-dashboard";

// ─── Icons (inline SVGs for zero-dep) ───────────────────────────────────────

const icons = {
  grid: (
    <svg viewBox="0 0 20 20" fill="currentColor" className="w-[18px] h-[18px]">
      <rect x="2" y="2" width="7" height="7" rx="1.5" />
      <rect x="11" y="2" width="7" height="7" rx="1.5" />
      <rect x="2" y="11" width="7" height="7" rx="1.5" />
      <rect x="11" y="11" width="7" height="7" rx="1.5" />
    </svg>
  ),
  magnet: (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" className="w-[18px] h-[18px]">
      <path d="M3 5a7 7 0 0 1 14 0v5a3 3 0 0 1-6 0V5H7v5a3 3 0 0 1-6 0V5Z" />
    </svg>
  ),
  pipeline: (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" className="w-[18px] h-[18px]">
      <path d="M2 5h16M2 10h12M2 15h8" strokeLinecap="round" />
      <circle cx="16" cy="10" r="2" fill="currentColor" stroke="none" />
      <circle cx="13" cy="15" r="2" fill="currentColor" stroke="none" />
    </svg>
  ),
  chart: (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" className="w-[18px] h-[18px]">
      <path d="M2 14l4-4 4 2 4-6 4 3" strokeLinecap="round" strokeLinejoin="round" />
      <line x1="2" y1="17" x2="18" y2="17" strokeLinecap="round" />
    </svg>
  ),
  users: (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" className="w-[18px] h-[18px]">
      <circle cx="7" cy="7" r="3" />
      <path d="M1 17c0-3.314 2.686-5 6-5s6 1.686 6 5" />
      <path d="M13 9a3 3 0 0 1 0-6M19 17c0-2.761-1.79-4.5-4.5-4.5" strokeLinecap="round" />
    </svg>
  ),
  inbox: (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" className="w-[18px] h-[18px]">
      <rect x="2" y="3" width="16" height="13" rx="2" />
      <path d="M2 7l7.5 5L17 7" strokeLinecap="round" />
    </svg>
  ),
  zap: (
    <svg viewBox="0 0 20 20" fill="currentColor" className="w-[18px] h-[18px]">
      <path d="M11 2L3 12h7l-1 6 8-10h-7l1-6z" />
    </svg>
  ),
  calendar: (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" className="w-[18px] h-[18px]">
      <rect x="2" y="4" width="16" height="14" rx="2" />
      <path d="M6 2v4M14 2v4M2 9h16" strokeLinecap="round" />
    </svg>
  ),
  settings: (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" className="w-[18px] h-[18px]">
      <circle cx="10" cy="10" r="2.5" />
      <path d="M10 2v2M10 16v2M2 10h2M16 10h2M4.22 4.22l1.42 1.42M14.36 14.36l1.42 1.42M4.22 15.78l1.42-1.42M14.36 5.64l1.42-1.42" strokeLinecap="round" />
    </svg>
  ),
  money: (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" className="w-[18px] h-[18px]">
      <rect x="1" y="5" width="18" height="11" rx="2" />
      <circle cx="10" cy="10.5" r="2.5" />
    </svg>
  ),
  ads: (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" className="w-[18px] h-[18px]">
      <path d="M3 15V8l5-3 5 5 3-2v7" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="8" cy="8.5" r="1" fill="currentColor" stroke="none" />
    </svg>
  ),
  bell: (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" className="w-[18px] h-[18px]">
      <path d="M10 2a6 6 0 0 1 6 6v3l1.5 2H2.5L4 11V8a6 6 0 0 1 6-6Z" />
      <path d="M8 15.5a2 2 0 0 0 4 0" strokeLinecap="round" />
    </svg>
  ),
  search: (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" className="w-[18px] h-[18px]">
      <circle cx="8.5" cy="8.5" r="5.5" />
      <line x1="13" y1="13" x2="18" y2="18" strokeLinecap="round" />
    </svg>
  ),
  chevron: (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" className="w-4 h-4">
      <path d="M7 7l3 3-3 3" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  ),
  lock: (
    <svg viewBox="0 0 20 20" fill="currentColor" className="w-3.5 h-3.5">
      <rect x="4" y="9" width="12" height="9" rx="1.5" />
      <path d="M7 9V7a3 3 0 0 1 6 0v2" fill="none" stroke="currentColor" strokeWidth="1.6" />
    </svg>
  ),
  link: (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" className="w-[18px] h-[18px]">
      <path d="M8.5 11.5a3 3 0 0 0 4.2 0l2.6-2.6a3 3 0 0 0-4.2-4.2l-.9.9" strokeLinecap="round" />
      <path d="M11.5 8.5a3 3 0 0 0-4.2 0l-2.6 2.6a3 3 0 0 0 4.2 4.2l.9-.9" strokeLinecap="round" />
    </svg>
  ),
  box: (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" className="w-[18px] h-[18px]">
      <path d="M3 6.5 10 3l7 3.5v7L10 17l-7-3.5v-7Z" strokeLinejoin="round" />
      <path d="M3 6.5 10 10l7-3.5M10 10v7" strokeLinejoin="round" />
    </svg>
  ),
  funnel: (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" className="w-[18px] h-[18px]">
      <path d="M3 4h14l-5 6v5l-4 1.5V10L3 4Z" strokeLinejoin="round" />
    </svg>
  ),
  shield: (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" className="w-[18px] h-[18px]">
      <path d="M10 2l7 3v5c0 4-3 7-7 8-4-1-7-4-7-8V5l7-3Z" />
    </svg>
  ),
  check: (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" className="w-4 h-4">
      <path d="M4 10l4 4 8-8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  ),
  close: (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" className="w-4 h-4">
      <path d="M5 5l10 10M15 5L5 15" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  ),
  course: (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" className="w-[18px] h-[18px]">
      <path d="M2 7.5 10 4l8 3.5-8 3.5-8-3.5Z" strokeLinejoin="round" />
      <path d="M5.5 9.3V13c0 1.2 2 2.3 4.5 2.3s4.5-1.1 4.5-2.3V9.3M18 7.5V12" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  ),
  webinar: (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" className="w-[18px] h-[18px]">
      <circle cx="10" cy="10" r="2" />
      <path d="M5.5 5.5a6.4 6.4 0 0 0 0 9M14.5 5.5a6.4 6.4 0 0 1 0 9M3 3a10 10 0 0 0 0 14M17 3a10 10 0 0 1 0 14" strokeLinecap="round" />
    </svg>
  ),
  headset: (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" className="w-[18px] h-[18px]">
      <path d="M3 11V9a7 7 0 0 1 14 0v2" strokeLinecap="round" />
      <rect x="2" y="11" width="3.5" height="5" rx="1.2" />
      <rect x="14.5" y="11" width="3.5" height="5" rx="1.2" />
      <path d="M16 16c0 1.5-1.5 2.5-4 2.5" strokeLinecap="round" />
    </svg>
  ),
  portal: (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" className="w-[18px] h-[18px]">
      <rect x="3" y="3" width="14" height="14" rx="3" />
      <circle cx="10" cy="8" r="2" />
      <path d="M6 15c.8-2 2.2-3 4-3s3.2 1 4 3" strokeLinecap="round" />
    </svg>
  ),
};

// ─── Navigation config ───────────────────────────────────────────────────────

/** Sidebar groups come from the shared registry (lib/nav/registry.ts); tools still locked are left out. */
function groupsFor(facts: UnlockFacts, isAdmin = false) {
  return buildNavGroups(facts, isAdmin).map((group) => ({
    label: group.label,
    items: group.items.map((item) => ({ ...item, icon: icons[item.icon as keyof typeof icons] ?? icons.grid })),
  }));
}

const NO_FACTS: UnlockFacts = { leads: 0, audits: 0 };

// ─── Sidebar ─────────────────────────────────────────────────────────────────

function SidebarNav() {
  const livePathname = usePathname();
  // The server HTML for a dynamic route (e.g. /webinars/[id]) is rendered before the real URL is
  // known, so the active item could differ from the client's first render → hydration mismatch.
  // Render "nothing active" first, then switch to the live path once mounted.
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const pathname = mounted ? livePathname : "";
  // Unlock facts live in this browser (CRM leads), so they only apply after mount to keep hydration identical.
  const facts = useUnlockFacts();
  const me = useMe();
  const navGroups = groupsFor(mounted ? facts : NO_FACTS, me?.kind === "admin");

  return (
    <nav className="sidebar-nav">
      {navGroups.map((group) => (
        <div key={group.label}>
          <div className="sidebar-section-label">{group.label}</div>
          {group.items.map((item) => {
            const active = pathname === item.href || (item.href !== "/" && item.href !== "/control" && pathname.startsWith(item.href + "/"));
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`nav-item${active ? " active" : ""}`}
                title={item.label}
              >
                <span style={{ opacity: active ? 1 : 0.65 }}>{item.icon}</span>
                <span className="nav-item-label">{item.label}</span>
                {"badge" in item && item.badge ? (
                  <span className="nav-badge">{item.badge}</span>
                ) : null}
              </Link>
            );
          })}
        </div>
      ))}
    </nav>
  );
}

function SidebarNavFallback() {
  const navGroups = groupsFor(NO_FACTS);
  return (
    <nav className="sidebar-nav">
      {navGroups.map((group) => (
        <div key={group.label}>
          <div className="sidebar-section-label">{group.label}</div>
          {group.items.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className="nav-item"
              title={item.label}
            >
              <span style={{ opacity: 0.65 }}>{item.icon}</span>
              <span className="nav-item-label">{item.label}</span>
              {"badge" in item && item.badge ? (
                <span className="nav-badge">{item.badge}</span>
              ) : null}
            </Link>
          ))}
        </div>
      ))}
    </nav>
  );
}

function Sidebar() {
  const ui = useUiState();
  const collapsed = ui.appNavCollapsed;
  const brand = useBrand();
  const me = useMe();
  const { info: credits } = useCredits();
  const custom = brand.name !== DEFAULT_BRAND.name;

  return (
    <aside className={`sidebar${collapsed ? " collapsed" : ""}`}>
      {/* Logo / Org Branding */}
      <div className="sidebar-logo">
        <div className="sidebar-logo-icon">{(brand.name[0] ?? "C").toUpperCase()}</div>
        <div>
          <div className="sidebar-logo-text">{custom ? brand.name : "Cluvex Digital"}</div>
          {custom ? null : <div className="sidebar-logo-sub">Solutions</div>}
        </div>
        <button
          type="button"
          className="btn-ghost sidebar-nav-toggle"
          aria-label={collapsed ? "Expand navigation" : "Collapse navigation"}
          aria-expanded={!collapsed}
          title={collapsed ? "Expand navigation" : "Collapse navigation"}
          onClick={() => setUiState({ appNavCollapsed: !collapsed })}
        >
          {collapsed ? "»" : "«"}
        </button>
      </div>

      {/* Total income (resellers) — opens the Income Breakdown */}
      <TotalIncomeChip />

      {/* Navigation */}
      <Suspense fallback={<SidebarNavFallback />}>
        <SidebarNav />
      </Suspense>

      {/* Footer — Credits & User */}
      <div
        className="sidebar-footer"
        style={{
          padding: "0.875rem 1rem",
          borderTop: "1px solid var(--border)",
          display: "flex",
          flexDirection: "column",
          gap: "0.625rem",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
          }}
        >
          <span style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>
            Build Credits
          </span>
          <span
            className="badge badge-accent"
            style={{ fontSize: "0.65rem" }}
          >
            {formatCredits(credits)}
          </span>
        </div>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "0.5rem",
          }}
        >
          <div className="avatar" style={{ width: "1.75rem", height: "1.75rem", fontSize: "0.7rem" }}>
            {initialOf(me?.name ?? "Tanmoy")}
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div
              style={{
                fontSize: "0.75rem",
                fontWeight: 600,
                color: "var(--text-primary)",
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              }}
            >
              {me?.name ?? "Tanmoy"}
            </div>
            <div style={{ fontSize: "0.65rem", color: "var(--text-muted)" }}>
              {me?.kind === "admin" ? "Admin" : me?.kind === "reseller" ? "Reseller" : "Owner"}
            </div>
          </div>
          <button
            className="btn-ghost"
            style={{ padding: "0.25rem", borderRadius: "6px" }}
            aria-label="Settings"
          >
            {icons.settings}
          </button>
          <button
            className="btn-ghost"
            style={{ padding: "0.25rem", borderRadius: "6px" }}
            aria-label="Sign out"
            title="Sign out"
            onClick={() => void signOut(me?.kind)}
          >
            <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" className="w-[18px] h-[18px]" aria-hidden="true">
              <path d="M8 3H5a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h3" strokeLinecap="round" />
              <path d="M13 6l4 4-4 4M17 10H8" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
        </div>
      </div>
    </aside>
  );
}

// ─── Topbar ──────────────────────────────────────────────────────────────────

function Topbar() {
  // Projected monthly commission = the monthly sales goal at the current
  // commission rate (config-derived, not a hardcoded figure).
  const reselling = resellingMetrics(useReselling());
  return (
    <header className="topbar">
      {/* Search */}
      <div style={{ position: "relative", flex: 1, maxWidth: "400px" }}>
        <span
          style={{
            position: "absolute",
            left: "0.75rem",
            top: "50%",
            transform: "translateY(-50%)",
            color: "var(--text-muted)",
            pointerEvents: "none",
          }}
        >
          {icons.search}
        </span>
        <input
          className="input"
          placeholder="Search tools, pages, leads…"
          style={{ paddingLeft: "2.5rem", height: "36px", fontSize: "0.8rem" }}
          aria-label="Search"
        />
      </div>

      <div style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: "0.75rem" }}>
        {/* Projected commission */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "0.5rem",
            fontSize: "0.8rem",
            color: "var(--text-secondary)",
          }}
        >
          <span style={{ color: "var(--accent)" }}>↗</span>
          <span>
            Projected:{" "}
            <strong style={{ color: "var(--text-primary)" }}>{fmtMoney(reselling.salesGoal * reselling.plan.resellerKeep)}</strong>/mo
          </span>
        </div>

        {/* Notifications: the bell opens the reseller's notifications (admins: the send page) */}
        <NotificationBell icon={icons.bell} />

        {/* Avatar */}
        <AccountMenu />
      </div>
    </header>
  );
}

// ─── Renewal Modal ────────────────────────────────────────────────────────────

function RenewalModal({
  isOpen,
  onClose,
  onSuccess,
}: {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
}) {
  const [paymentMethod, setPaymentMethod] = useState<"upi" | "card" | "ledger">("upi");
  const [isProcessing, setIsProcessing] = useState(false);
  const [isSuccess, setIsSuccess] = useState(false);

  // Real reselling figures — the renewal stakes mirror the Reselling Program
  // store (client accounts + future commission pipeline).
  const reselling = resellingMetrics(useReselling());
  const clientCount = reselling.totalClients;
  const projected = clientCount * reselling.plan.resellerKeep;

  if (!isOpen) return null;

  const handlePay = () => {
    setIsProcessing(true);
    setTimeout(() => {
      setIsProcessing(false);
      setIsSuccess(true);
      setTimeout(() => {
        onSuccess();
        onClose();
      }, 1500);
    }, 1000);
  };

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 9999,
        background: "color-mix(in srgb, var(--black) 78%, transparent)",
        backdropFilter: "blur(8px)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "1rem",
      }}
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="renewal-modal-title"
    >
      <div
        className="card animate-fade-up"
        style={{
          width: "100%",
          maxWidth: "520px",
          padding: "1.75rem",
          background: "var(--bg-card)",
          border: "1px solid var(--border-accent)",
          boxShadow: "0 25px 60px color-mix(in srgb, var(--black) 60%, transparent), 0 0 35px var(--accent-glow)",
          position: "relative",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Close Button */}
        <button
          onClick={onClose}
          className="btn-ghost"
          style={{
            position: "absolute",
            top: "1rem",
            right: "1rem",
            padding: "0.35rem",
            borderRadius: "50%",
            color: "var(--text-muted)",
          }}
          aria-label="Close renewal modal"
        >
          {icons.close}
        </button>

        {isSuccess ? (
          <div style={{ textAlign: "center", padding: "1.5rem 0" }}>
            <div
              style={{
                width: "3.5rem",
                height: "3.5rem",
                borderRadius: "50%",
                background: "color-mix(in srgb, var(--green-500) 15%, transparent)",
                border: "1px solid color-mix(in srgb, var(--green-500) 40%, transparent)",
                color: "var(--green-500)",
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                marginBottom: "1rem",
              }}
            >
              {icons.check}
            </div>
            <h2 style={{ fontSize: "1.25rem", fontWeight: 700, color: "var(--text-primary)", marginBottom: "0.5rem" }}>
              License Renewed Successfully!
            </h2>
            <p style={{ fontSize: "0.85rem", color: "var(--text-secondary)", lineHeight: 1.5, marginBottom: "1.25rem" }}>
              {clientCount > 0 ? (
                <>
                  All <strong>{clientCount} client sub-account{clientCount === 1 ? "" : "s"}</strong> and your <strong>{fmtMoney(projected)}</strong> recurring commissions are secured for another <strong>365 days</strong>.
                </>
              ) : (
                <>
                  Your reseller license is active for another <strong>365 days</strong> — client sub-accounts you add in Reselling Program are protected too.
                </>
              )}
            </p>
            <div
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "0.5rem",
                background: "color-mix(in srgb, var(--green-500) 12%, transparent)",
                color: "var(--green-400)",
                padding: "0.4rem 0.85rem",
                borderRadius: "var(--radius-pill)",
                fontSize: "0.75rem",
                fontWeight: 600,
              }}
            >
              ✓ Active until October 2027
            </div>
          </div>
        ) : (
          <>
            {/* Urgency Badge */}
            <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", marginBottom: "0.75rem" }}>
              <span className="badge badge-accent" style={{ fontSize: "0.62rem", letterSpacing: "0.04em", background: "color-mix(in srgb, var(--red-500) 20%, transparent)", color: "var(--red-400)", border: "1px solid color-mix(in srgb, var(--red-500) 40%, transparent)" }}>
                ⚠ RENEWAL DEADLINE: 7 DAYS REMAINING
              </span>
            </div>

            <h2
              id="renewal-modal-title"
              style={{ fontSize: "1.15rem", fontWeight: 700, color: "var(--text-primary)", marginBottom: "0.375rem" }}
            >
              {clientCount > 0
                ? `Renew License & Protect ${clientCount} Client${clientCount === 1 ? "" : "s"}`
                : "Renew Reseller License"}
            </h2>
            <p style={{ fontSize: "0.8rem", color: "var(--text-muted)", lineHeight: 1.5, marginBottom: "1.25rem" }}>
              {clientCount > 0 ? (
                <>
                  Prevent {clientCount} client sub-account{clientCount === 1 ? "" : "s"} from reverting to admin ownership and retain your {fmtMoney(projected)} future commission pipeline.
                </>
              ) : (
                <>
                  Keep your reseller account active and start building your client commission pipeline.
                </>
              )}
            </p>

            {/* Stakes Breakdown Card */}
            <div
              style={{
                background: "var(--bg-surface)",
                border: "1px solid var(--border)",
                borderRadius: "var(--radius-md)",
                padding: "0.875rem 1rem",
                marginBottom: "1.25rem",
                display: "grid",
                gridTemplateColumns: "1fr 1fr",
                gap: "0.75rem",
              }}
            >
              <div>
                <div style={{ fontSize: "0.7rem", color: "var(--text-muted)" }}>Active Client Accounts</div>
                <div style={{ fontSize: "1.1rem", fontWeight: 700, color: "var(--text-primary)" }}>{clientCount} Client{clientCount === 1 ? "" : "s"}</div>
              </div>
              <div>
                <div style={{ fontSize: "0.7rem", color: "var(--text-muted)" }}>Commissions Protected</div>
                <div style={{ fontSize: "1.1rem", fontWeight: 700, color: "var(--green-400)" }}>{fmtMoney(projected)} / yr</div>
              </div>
              <div style={{ gridColumn: "span 2", paddingTop: "0.5rem", borderTop: "1px solid var(--border)", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <span style={{ fontSize: "0.8rem", fontWeight: 600, color: "var(--text-secondary)" }}>License Due / Settlement:</span>
                <span style={{ fontSize: "1.15rem", fontWeight: 800, color: "var(--accent-light)" }}>₹20,000</span>
              </div>
            </div>

            {/* Payment Method Selector */}
            <div style={{ marginBottom: "1.25rem" }}>
              <label style={{ fontSize: "0.75rem", fontWeight: 600, color: "var(--text-label)", display: "block", marginBottom: "0.5rem" }}>
                Select Payment Method
              </label>
              <div style={{ display: "flex", flexDirection: "column", gap: "0.5rem" }}>
                {[
                  { id: "upi" as const, title: "Instant UPI / QR", desc: "Google Pay, PhonePe, Paytm, BHIM" },
                  { id: "card" as const, title: "Credit / Debit Card", desc: "Visa, Mastercard, RuPay" },
                  { id: "ledger" as const, title: "Deduct from Commission Balance", desc: `Available earned balance: ${fmtMoney(reselling.totalEarned)}` },
                ].map((m) => (
                  <label
                    key={m.id}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: "0.75rem",
                      padding: "0.625rem 0.875rem",
                      borderRadius: "var(--radius-sm)",
                      border: paymentMethod === m.id ? "1px solid var(--accent)" : "1px solid var(--border)",
                      background: paymentMethod === m.id ? "var(--accent-glow)" : "transparent",
                      cursor: "pointer",
                      transition: "all 0.15s ease",
                    }}
                  >
                    <input
                      type="radio"
                      name="renewal-payment-method"
                      checked={paymentMethod === m.id}
                      onChange={() => setPaymentMethod(m.id)}
                      style={{ accentColor: "var(--accent)" }}
                    />
                    <div style={{ flex: 1 }}>
                      <div style={{ fontSize: "0.8rem", fontWeight: 600, color: "var(--text-primary)" }}>{m.title}</div>
                      <div style={{ fontSize: "0.7rem", color: "var(--text-muted)" }}>{m.desc}</div>
                    </div>
                  </label>
                ))}
              </div>
            </div>

            {/* Action Buttons */}
            <div style={{ display: "flex", alignItems: "center", gap: "0.75rem", marginTop: "1rem" }}>
              <button
                className="btn-primary"
                onClick={handlePay}
                disabled={isProcessing}
                style={{ flex: 1, padding: "0.625rem", fontSize: "0.85rem", justifyContent: "center" }}
                id="confirm-renewal-btn"
              >
                {isProcessing ? "Processing Payment…" : "Pay ₹20,000 & Renew License"}
              </button>
              <button
                className="btn-secondary"
                onClick={onClose}
                disabled={isProcessing}
                style={{ fontSize: "0.85rem", padding: "0.625rem 1rem" }}
              >
                Cancel
              </button>
            </div>

            <div style={{ textAlign: "center", marginTop: "1rem" }}>
              <Link
                href="/reselling"
                onClick={onClose}
                style={{ fontSize: "0.72rem", color: "var(--accent-light)", textDecoration: "none" }}
              >
                View full commission ledger &amp; dues breakdown in Reselling Program →
              </Link>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

// ─── Renewal Banner ───────────────────────────────────────────────────────────

function RenewalBanner({
  show,
  isRenewed,
  onOpenRenewal,
  onDismiss,
}: {
  show: boolean;
  isRenewed: boolean;
  onOpenRenewal: () => void;
  onDismiss: () => void;
}) {
  // Same real figures as the renewal modal / Reselling Program dashboard.
  const reselling = resellingMetrics(useReselling());
  const clientCount = reselling.totalClients;
  const projected = clientCount * reselling.plan.resellerKeep;

  if (!show) return null;

  if (isRenewed) {
    return (
      <div
        className="renewal-banner"
        role="alert"
        style={{
          background: "color-mix(in srgb, var(--green-500) 12%, transparent)",
          borderColor: "color-mix(in srgb, var(--green-500) 30%, transparent)",
          color: "var(--green-400)",
        }}
      >
        <span style={{ color: "var(--green-400)", flexShrink: 0 }}>
          {icons.check}
        </span>
        <p className="renewal-banner-text" style={{ color: "var(--green-300)" }}>
          <strong style={{ color: "var(--green-400)" }}>✓ Reseller License Protected!</strong>{" "}
          {clientCount > 0
            ? `${clientCount} client${clientCount === 1 ? "" : "s"} secured & future commissions preserved.`
            : "Future commissions preserved."}{" "}
          Next renewal due: <strong>Oct 2027</strong>.
        </p>
        <button
          onClick={onDismiss}
          className="btn-secondary"
          style={{ fontSize: "0.75rem", padding: "0.3rem 0.75rem", flexShrink: 0, borderColor: "color-mix(in srgb, var(--green-500) 40%, transparent)", color: "var(--green-300)" }}
        >
          Dismiss
        </button>
      </div>
    );
  }

  return (
    <div className="renewal-banner" role="alert">
      <span style={{ color: "var(--red-400)", flexShrink: 0 }}>
        {icons.lock}
      </span>
      <p className="renewal-banner-text">
        <strong>⚠ Renewal due in 7 days.</strong> Don&apos;t renew?{" "}
        {clientCount > 0 ? (
          <>
            <strong>{clientCount} client{clientCount === 1 ? "" : "s"}</strong> go to admin &amp; you lose{" "}
            <strong>{fmtMoney(projected)}</strong> in future commissions —{" "}
            <strong>forever.</strong>
          </>
        ) : (
          <>
            your reseller account lapses and future commissions are lost —{" "}
            <strong>forever.</strong>
          </>
        )}
      </p>
      <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", flexShrink: 0 }}>
        <button
          className="btn-primary"
          style={{ fontSize: "0.75rem", padding: "0.375rem 0.875rem" }}
          id="renew-now-btn"
          onClick={onOpenRenewal}
        >
          Renew Now
        </button>
        <button
          onClick={onDismiss}
          className="btn-ghost"
          style={{ padding: "0.3rem", borderRadius: "6px", color: "var(--text-muted)" }}
          aria-label="Dismiss banner"
        >
          {icons.close}
        </button>
      </div>
    </div>
  );
}

// ─── Console Layout ───────────────────────────────────────────────────────────

export default function ConsoleLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const [showRenewalBanner, setShowRenewalBanner] = useState(true);
  const [isRenewalModalOpen, setIsRenewalModalOpen] = useState(false);
  const [isRenewed, setIsRenewed] = useState(false);

  return (
    <>
      {/* Aurora glow — always-on background layer */}
      <div className="aurora-overlay" aria-hidden="true" />

      {/* AI agent engine tick + global toasts + confirm dialogs */}
      <AgentTicker />
      <ToastHost />
      <ConfirmHost />

      <Sidebar />
      <Topbar />

      <main className="main-content">
        <RenewalBanner
          show={showRenewalBanner}
          isRenewed={isRenewed}
          onOpenRenewal={() => setIsRenewalModalOpen(true)}
          onDismiss={() => setShowRenewalBanner(false)}
        />
        {children}
      </main>

      <RenewalModal
        isOpen={isRenewalModalOpen}
        onClose={() => setIsRenewalModalOpen(false)}
        onSuccess={() => {
          setIsRenewed(true);
          setShowRenewalBanner(true);
        }}
      />
    </>
  );
}
