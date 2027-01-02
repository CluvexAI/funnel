"use client";

import { useEffect, useState, Suspense } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { AgentTicker } from "@/components/pipeline/agent";
import { AttentionPopups } from "@/components/control/attention-popups";
import { ConfirmHost, fmtMoney, ToastHost } from "@/components/pipeline/ui";
import { RenewMembershipModal } from "@/components/billing/renew-modal";
import { setUiState, useUiState } from "@/components/builder/ui-state";
import { resellingMetrics, useReselling } from "@/components/reselling/store";
import { useUnlockFacts } from "@/components/nav/use-unlock-facts";
import { buildNavGroups, type UnlockFacts } from "@/lib/nav/registry";
import { useMe } from "@/components/auth/use-me";
import { formatCredits, useCredits } from "@/components/credits/use-credits";
import { AccountMenu, initialOf, signOut } from "@/components/auth/account-menu";
import { DEFAULT_BRAND, useBrand } from "@/lib/sync/brand";
import { applyDashboardColour } from "@/lib/dashboard-colour";
import { ThemeSync } from "@/components/theme/theme-sync";
import { useClientMe } from "@/components/white-label/use-client-me";
import { AccountGuard } from "@/components/white-label/account-guard";
import { NotificationBell } from "@/components/notifications/bell";
import { TotalIncomeChip } from "@/components/dashboard/reseller-dashboard";
import { AssistantLauncher } from "@/components/assistant/launcher";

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
  toolbox: (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" className="w-[18px] h-[18px]">
      <rect x="2.5" y="7" width="15" height="10" rx="1.8" strokeLinejoin="round" />
      <path d="M7 7V5.5A1.5 1.5 0 0 1 8.5 4h3A1.5 1.5 0 0 1 13 5.5V7M2.5 11.5h15M9 11v2h2v-2" strokeLinecap="round" strokeLinejoin="round" />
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
  share: (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className="w-[18px] h-[18px]">
      <circle cx="5" cy="10" r="2.3" /><circle cx="15" cy="4.5" r="2.3" /><circle cx="15" cy="15.5" r="2.3" />
      <path d="M7.1 8.9l5.8-3.3M7.1 11.1l5.8 3.3" />
    </svg>
  ),
  send: (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" className="w-[18px] h-[18px]">
      <path d="M17.5 2.5 8.5 11.5M17.5 2.5l-5.5 15-3.5-6.5-6.5-3.5 15.5-5z" strokeLinecap="round" strokeLinejoin="round" />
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
  // White Label is opened from Apps (it is the Tool Library page's My Clients view), so it keeps Apps highlighted, not Tool Library.
  const tab = useSearchParams().get("tab");
  const inWhiteLabel = mounted && livePathname === "/tool-library" && tab === "clients";
  // Unlock facts live in this browser (CRM leads), so they only apply after mount to keep hydration identical.
  const facts = useUnlockFacts();
  const me = useMe();
  const cm = useClientMe(!!me?.clientOf);
  // A white-label client sees only its own tools (plus Apps, Support and Settings), never the reseller's program or Client Portals.
  const allowed = new Set(["/apps", "/support", "/settings", ...(cm?.hrefs ?? [])]);
  const navGroups = groupsFor(mounted ? facts : NO_FACTS, me?.kind === "admin")
    .map((g) => (me?.clientOf ? { ...g, items: g.items.filter((i) => allowed.has(i.href)) } : g))
    .filter((g) => g.items.length > 0);

  return (
    <nav className="sidebar-nav">
      {navGroups.map((group) => (
        <div key={group.label}>
          <div className="sidebar-section-label">{group.label}</div>
          {group.items.map((item) => {
            const active = item.href === "/apps" && inWhiteLabel ? true : item.href === "/tool-library" && inWhiteLabel ? false
              : pathname === item.href || (item.href !== "/" && item.href !== "/control" && pathname.startsWith(item.href + "/"));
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
  // Dashboard colours are controlled from the admin dashboard (Settings → Branding). Only an admin account's own choice applies here; everyone else gets the default look until an admin publishes a theme.
  const own = me?.kind === "admin";
  const cm = useClientMe(!!me?.clientOf);
  // A white-label client's colour is its own, or its provider's.
  const clientAccent = cm?.accent ?? "";
  useEffect(() => { applyDashboardColour(document.documentElement, own ? brand.dashboardColour : "brand", own ? brand.brandColour : clientAccent); }, [own, brand.dashboardColour, brand.brandColour, clientAccent]);
  const { info: credits } = useCredits();
  // A white-label client's dashboard is in its own business name: neither the platform's name nor its provider's is shown.
  const shownName = cm ? (cm.businessName || cm.clientName || "My business") : brand.name;
  const custom = !!cm || brand.name !== DEFAULT_BRAND.name;

  return (
    <aside className={`sidebar${collapsed ? " collapsed" : ""}`}>
      {/* Whose colours: a client's own (its provider's choice) once its settings are loaded; until then nothing is fetched, so the page never flips between colours. */}
      <ThemeSync override={me === undefined ? undefined : me?.clientOf ? (cm ? cm.themeCss ?? "" : undefined) : ""} />
      <AccountGuard />
      {/* Logo / Org Branding */}
      <div className="sidebar-logo">
        <div className="sidebar-logo-icon">{(shownName[0] ?? "C").toUpperCase()}</div>
        <div>
          <div className="sidebar-logo-text">{custom ? shownName : "Cluvex Digital"}</div>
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
      {me?.clientOf ? null : <TotalIncomeChip />}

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
        {me?.clientOf ? null : <div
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
        </div>}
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
              {me?.kind === "admin" ? "Admin" : me?.clientOf ? "Client" : me?.kind === "reseller" ? "Reseller" : "Owner"}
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

// ─── Renewal Banner ───────────────────────────────────────────────────────────
// Shown to a reseller only, and only in the last 7 days of their trial / paid year. Admins never renew (they collect the payments).
// "Renew Now" opens the payment right here: the price comes from the server, the reseller pays the platform through Razorpay (or the other
// gateways the admin switched on), the server re-checks the payment with the gateway, and the membership is extended from its current end.
// After a successful payment the reseller is taken to the Reselling page, where the new end date shows.

const DAY_MS = 86_400_000;

function RenewalBanner({ daysLeft, onDismiss }: { daysLeft: number; onDismiss: () => void }) {
  // Same real figures as the Reselling Program dashboard.
  const reselling = resellingMetrics(useReselling());
  const clientCount = reselling.totalClients;
  const projected = clientCount * reselling.plan.resellerKeep;
  const [paying, setPaying] = useState(false);

  return (
    <div className="renewal-banner" role="alert">
      <span style={{ color: "var(--red-400)", flexShrink: 0 }}>
        {icons.lock}
      </span>
      <p className="renewal-banner-text">
        <strong>⚠ Renewal due {daysLeft <= 1 ? "within a day" : `in ${daysLeft} days`}.</strong> Don&apos;t renew?{" "}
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
          type="button"
          className="btn-primary"
          style={{ fontSize: "0.75rem", padding: "0.375rem 0.875rem" }}
          id="renew-now-btn"
          onClick={() => setPaying(true)}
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
      {paying ? <RenewMembershipModal onClose={() => setPaying(false)} /> : null}
    </div>
  );
}

// ─── Console Layout ───────────────────────────────────────────────────────────

export default function ConsoleShell({
  children,
}: {
  children: React.ReactNode;
}) {
  const me = useMe();
  const [showRenewalBanner, setShowRenewalBanner] = useState(true);

  // Days left on the reseller's trial / paid year (null for admins, clients and anyone without an end date). `me` loads
  // after the first render, so nothing here can differ between server and browser.
  const accountEnd = me?.kind === "reseller" ? (me.accountState === "trial" ? me.trialEndsAt : me.accountState === "paid" ? me.paidUntil : null) : null;
  const daysLeft = accountEnd != null ? Math.ceil((accountEnd - Date.now()) / DAY_MS) : null;
  const renewalDue = daysLeft != null && daysLeft > 0 && daysLeft <= 7;

  return (
    <>
      {/* Aurora glow — always-on background layer */}
      <div className="aurora-overlay" aria-hidden="true" />

      {/* AI agent engine tick + global toasts + confirm dialogs */}
      <AgentTicker />
      <ToastHost />
      <AttentionPopups />
      <ConfirmHost />

      {/* usePathname() is runtime-only data: keep it inside Suspense, like the sidebar, so the route can still prerender */}
      <Suspense fallback={null}>
        <AssistantLauncher />
      </Suspense>
      <Sidebar />
      <Topbar />

      <main className="main-content">
        {renewalDue && showRenewalBanner ? <RenewalBanner daysLeft={daysLeft} onDismiss={() => setShowRenewalBanner(false)} /> : null}
        {children}
      </main>
    </>
  );
}
