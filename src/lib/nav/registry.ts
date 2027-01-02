// One registry for the console: the Apps page cards and the sidebar are both generated from it, so a tool
// can't exist in one place and be missing (or unreachable) in the other.
//
// Unlock rules gate the agency track. Locked tools show their reason on the Apps page and are hidden from
// the sidebar. Facts come from the CRM (leads) and the audit store (audits); see useUnlockFacts.

export type NavGroupLabel = "Control Center" | "Platform" | "Engagement" | "Business" | "Agency" | "Settings";
export type UnlockRule = "always" | "leads" | "audits" | "leads_or_audits";

export interface UnlockFacts { leads: number; audits: number }

export interface AppEntry {
  id: string;
  key: string;
  name: string;
  description: string;
  emoji: string;
  category: "growth" | "agency";
  /** Step number on the agency track. */
  stepOrder?: number;
  /** Route. Absent only for tools that are announced but not built. */
  href?: string;
  comingSoon?: boolean;
  unlock: UnlockRule;
  unlockReason?: string;
}

export const APPS: AppEntry[] = [
  // — Growth track —
  { id: "t1", key: "lead-magnets", name: "Lead Magnets", category: "growth", emoji: "🧲", unlock: "always", href: "/lead-magnets", description: "Build high-converting opt-in pages, quizzes, and lead capture forms." },
  { id: "t2", key: "pipeline-crm", name: "Lead Magnet CRM", category: "growth", emoji: "📊", unlock: "always", href: "/pipeline", description: "Visual drag-and-drop boards for deals, tasks, and client tracking." },
  { id: "t17", key: "funnel-crm", name: "Funnel & Website CRM", category: "growth", emoji: "🎬", unlock: "always", href: "/funnel-crm", description: "Leads from your funnels and websites: who signed up, their details and where they stand." },
  { id: "t3", key: "analytics", name: "Analytics", category: "growth", emoji: "📈", unlock: "always", href: "/analytics", description: "Real-time metrics — views, leads, conversion rates per tool." },
  { id: "t4", key: "inbox", name: "Inbox", category: "growth", emoji: "💬", unlock: "always", href: "/inbox", description: "Unified messaging hub — WhatsApp, email, SMS, webchat threads." },
  { id: "t5", key: "automation", name: "Automation", category: "growth", emoji: "⚡", unlock: "always", href: "/automation", description: "Drag-and-drop workflow builder with CRM, logic, and AI steps." },
  { id: "t6", key: "calendar", name: "Calendar Booking", category: "growth", emoji: "📅", unlock: "always", href: "/calendar", description: "Sync Google, Outlook, and Office 365. Accept bookings automatically." },
  { id: "t7", key: "ai-ads", name: "AI Ads Portal", category: "growth", emoji: "🤖", unlock: "always", href: "/ai-ads", description: "Connect Facebook & Google Ads, launch campaigns in a few clicks, and optimize with AI." },
  { id: "t9", key: "evergreen-webinar", name: "Evergreen Webinar", category: "growth", emoji: "📡", unlock: "always", href: "/webinars", description: "Automated 'live' webinars that start on every visitor's own countdown, with chat, reactions and timed offers." },
  { id: "t10", key: "courses", name: "Courses", category: "growth", emoji: "🎓", unlock: "always", href: "/courses", description: "Host paid or free courses with a clean, branded player." },
  { id: "t11", key: "link-in-bio", name: "Link in Bio", category: "growth", emoji: "🔗", unlock: "always", href: "/link-in-bio", description: "One branded page for all your links — shareable URL with click tracking." },
  { id: "t12", key: "digital-products", name: "Digital Products", category: "growth", emoji: "🛍️", unlock: "always", href: "/digital-products", description: "Sell eBooks, templates and downloads from your own stores: products, orders and payments, with instant delivery." },
  { id: "t13", key: "online-store", name: "Online Store", category: "growth", emoji: "🏪", unlock: "always", href: "/online-store", description: "Your own shop link with products and orders. Customers order and the order arrives on your WhatsApp." },
  { id: "t14", key: "social-media", name: "Social Media", category: "growth", emoji: "📣", unlock: "always", href: "/social-media", description: "Plan, schedule and publish posts to Facebook, Instagram, Google Business Profile, LinkedIn and more, with comments and statistics in one place." },
  { id: "t15", key: "ideal-persona", name: "Ideal Customer Persona", category: "growth", emoji: "🧭", unlock: "always", href: "/ideal-persona", description: "Describe your business and get clear profiles of the people most likely to buy: what they want, what holds them back, where to reach them and what to say. Use them for ads, outreach and content." },
  { id: "t16", key: "assistant", name: "Cluvex AI Assistant", category: "growth", emoji: "🤖", unlock: "always", href: "/assistant", description: "Chat or speak in English, Hindi or Hinglish. The assistant finds local leads, runs audits, drafts WhatsApp messages, shows your pipeline and summarises your day. Anything that costs credits waits for your tap." },
  { id: "t8", key: "payments", name: "Payments & Billing", category: "growth", emoji: "💳", unlock: "always", href: "/settings", description: "Connect PayPal, Adyen, Cybersource. Manage subscriptions and refunds." },

  // — Agency track (sequential unlock) —
  { id: "a1", key: "lead-finder", name: "Lead Finder", category: "agency", stepOrder: 1, emoji: "🔍", unlock: "always", href: "/lead-finder", description: "Discover and import high-quality local business leads from verified sources." },
  { id: "a2", key: "ai-audit", name: "AI Audit", category: "agency", stepOrder: 2, emoji: "🛡️", unlock: "always", href: "/ai-audit", description: "Generate a branded AI-powered audit report for any prospect's digital presence." },
  { id: "a3", key: "outreach", name: "Outreach", category: "agency", stepOrder: 3, emoji: "📣", unlock: "always", href: "/outreach", description: "Prospect lists, email finder and verifier, email and LinkedIn sequences, replies and do-not-contact, like Snov.io." },
  { id: "a8", key: "reactivation", name: "Reactivation", category: "agency", stepOrder: 3, emoji: "🔁", unlock: "always", href: "/reactivation", description: "Win back leads who have gone quiet: choose who, write the messages and decide what happens when they reply." },
  { id: "a4", key: "record-sale", name: "Record Sale", category: "agency", stepOrder: 4, emoji: "🎯", unlock: "always", href: "/record-sale", description: "Log client conversions, generate commission ledger entries, and trigger onboarding." },
  { id: "a6", key: "sales-pipeline", name: "Sales Pipeline", category: "agency", stepOrder: 5, emoji: "💼", unlock: "always", href: "/sales-pipeline", description: "Where every lead stands: stage counts, win rate and one-click sale recording." },
  { id: "a7", key: "vsl", name: "Video Sales Letter", category: "agency", stepOrder: 7, emoji: "🎬", unlock: "audits", unlockReason: "Run an AI Audit first: the video is made from it.", href: "/vsl", description: "Turn an AI Audit into a long video that shows the real problems on screen, explains how your service fixes each one and what the owner gets." },
  { id: "a5", key: "client-portal", name: "Client Portals", category: "agency", stepOrder: 6, emoji: "🏛️", unlock: "always", href: "/client-portals", description: "Branded client dashboards with their own analytics, funnels, and communication tools." },
];

export function isUnlocked(app: AppEntry, facts: UnlockFacts): boolean {
  if (app.unlock === "leads") return facts.leads >= 1;
  if (app.unlock === "audits") return facts.audits >= 1;
  if (app.unlock === "leads_or_audits") return facts.leads >= 1 || facts.audits >= 1;
  return true;
}

/** A tool can be opened only when it is unlocked and actually has a page. */
export const isOpenable = (app: AppEntry, facts: UnlockFacts): boolean => !!app.href && !app.comingSoon && isUnlocked(app, facts);

export const appByKey = (key: string): AppEntry | undefined => APPS.find((a) => a.key === key);

// ─── Sidebar ────────────────────────────────────────────────────────────────

export interface NavSpec {
  group: NavGroupLabel;
  label: string;
  icon: string;
  /** Link to a registry app (href + unlock rule come from it) ... */
  appKey?: string;
  /** ... or a plain route that is always available. */
  href?: string;
  badge?: string;
}

export const NAV: NavSpec[] = [
  { group: "Platform", label: "Dashboard", icon: "grid", href: "/" },
  { group: "Platform", label: "Apps", icon: "box", href: "/apps" },
  { group: "Platform", label: "Tool Library", icon: "toolbox", href: "/tool-library" },
  { group: "Platform", label: "Lead Magnets", icon: "magnet", appKey: "lead-magnets" },
  { group: "Platform", label: "Evergreen Webinar", icon: "webinar", appKey: "evergreen-webinar" },
  { group: "Platform", label: "Courses", icon: "course", appKey: "courses" },
  { group: "Platform", label: "Link in Bio", icon: "link", appKey: "link-in-bio" },
  { group: "Platform", label: "Social Media", icon: "share", appKey: "social-media" },
  { group: "Platform", label: "Ideal Customer Persona", icon: "users", appKey: "ideal-persona" },
  { group: "Platform", label: "AI Assistant", icon: "zap", appKey: "assistant" },
  { group: "Platform", label: "Lead Magnet CRM", icon: "pipeline", appKey: "pipeline-crm" },
  { group: "Platform", label: "Funnel & Website CRM", icon: "pipeline", appKey: "funnel-crm" },
  { group: "Platform", label: "Analytics", icon: "chart", appKey: "analytics" },

  { group: "Engagement", label: "Inbox", icon: "inbox", appKey: "inbox", badge: "3" },
  { group: "Engagement", label: "My Tasks", icon: "check", href: "/tasks" },
  { group: "Engagement", label: "Automation", icon: "zap", appKey: "automation" },
  { group: "Engagement", label: "Calendar", icon: "calendar", appKey: "calendar" },

  { group: "Agency", label: "Lead Finder", icon: "search", appKey: "lead-finder" },
  { group: "Agency", label: "AI Audit", icon: "shield", appKey: "ai-audit" },
  { group: "Agency", label: "Outreach", icon: "send", appKey: "outreach" },
  { group: "Agency", label: "Reactivation", icon: "send", appKey: "reactivation" },
  { group: "Agency", label: "Video Sales Letter", icon: "ads", appKey: "vsl" },
  { group: "Agency", label: "Sales Pipeline", icon: "funnel", appKey: "sales-pipeline" },
  { group: "Agency", label: "Record Sale", icon: "money", appKey: "record-sale" },

  { group: "Business", label: "Reselling Program", icon: "money", href: "/reselling" },
  { group: "Business", label: "Client Portals", icon: "portal", appKey: "client-portal" },
  { group: "Business", label: "Digital Products", icon: "box", appKey: "digital-products" },
  { group: "Business", label: "Contacts / CRM", icon: "users", href: "/contacts" },
  { group: "Business", label: "AI Ads Portal", icon: "ads", appKey: "ai-ads" },

  { group: "Settings", label: "Technical Support", icon: "headset", href: "/support" },
  { group: "Settings", label: "Settings", icon: "settings", href: "/settings" },
];

export interface NavItem { href: string; icon: string; label: string; badge?: string }
export interface NavGroup { label: NavGroupLabel; items: NavItem[] }

/** The admin's own section: a different console from the reseller's. */
export const ADMIN_NAV: NavItem[] = [
  { href: "/control", icon: "overview", label: "Overview" },
  { href: "/control/accounts", icon: "users", label: "Accounts" },
  { href: "/control/admins", icon: "shield", label: "Admin users" },
  { href: "/control/portals", icon: "portal", label: "Client Portals" },
  { href: "/control/white-label", icon: "users", label: "White Label" },
  { href: "/control/domains", icon: "portal", label: "Domains" },
  { href: "/control/courses", icon: "course", label: "Courses" },
  { href: "/control/webinars", icon: "webinar", label: "Webinars" },
  { href: "/control/tools", icon: "box", label: "Apps and tools" },
  { href: "/control/credits", icon: "money", label: "Credits" },
  { href: "/control/payments", icon: "money", label: "Payments" },
  { href: "/control/offers", icon: "magnet", label: "Reseller offers" },
  { href: "/control/plans", icon: "settings", label: "Plans and limits" },
  { href: "/control/support", icon: "headset", label: "Support inbox" },
  { href: "/control/notifications", icon: "bell", label: "Notifications" },
  { href: "/control/openmausbot", icon: "ads", label: "OpenMausBot" },
  { href: "/control/agents", icon: "ads", label: "AI agents" },
  { href: "/control/assistant", icon: "ads", label: "AI Assistant" },
  { href: "/control/omniroute", icon: "ads", label: "OmniRoute" },
  { href: "/control/ruflo", icon: "ads", label: "Ruflo" },
  { href: "/control/tracking", icon: "ads", label: "Lead tracking" },
  { href: "/control/audit", icon: "shield", label: "Audit log" },
];

/** Sidebar groups for the current account state; locked tools are left out. Admins get the Control Center first. */
export function buildNavGroups(facts: UnlockFacts, isAdmin = false): NavGroup[] {
  const groups = new Map<NavGroupLabel, NavItem[]>();
  for (const spec of NAV) {
    const app = spec.appKey ? appByKey(spec.appKey) : undefined;
    if (spec.appKey && (!app || !isOpenable(app, facts))) continue;
    const href = app?.href ?? spec.href;
    if (!href) continue;
    const list = groups.get(spec.group) ?? [];
    list.push({ href, icon: spec.icon, label: spec.label, badge: spec.badge });
    groups.set(spec.group, list);
  }
  const out = [...groups.entries()].map(([label, items]) => ({ label, items: isAdmin ? items.filter((i) => i.href !== "/") : items }));
  return isAdmin ? [{ label: "Control Center" as const, items: ADMIN_NAV }, ...out] : out;
}
