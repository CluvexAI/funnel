/**
 * Widget Marketplace (plan §5.3 — marketplace widgets; sandboxed canvas
 * execution is a later phase). This layer provides the marketplace catalog and
 * per-user install state, persisted in localStorage.
 */
export interface MarketplaceApp {
  key: string;
  name: string;
  author: string;
  description: string;
  price: "Paid" | "Free";
}

export const MARKETPLACE_AUTHOR = "By All The Apps";

export const MARKETPLACE_APPS: MarketplaceApp[] = [
  {
    key: "whatsapp-widget",
    name: "WhatsAppWidget",
    author: MARKETPLACE_AUTHOR,
    description: "Boost Customer Support with Instant Replies",
    price: "Paid",
  },
  {
    key: "announcement-bar",
    name: "AnnouncementBar",
    author: MARKETPLACE_AUTHOR,
    description: "Stay Informed, Stay Connected!",
    price: "Paid",
  },
  {
    key: "restaurant-menu",
    name: "RestaurantMenuWidget",
    author: MARKETPLACE_AUTHOR,
    description: "Showcase your menu with prices, photos and daily specials.",
    price: "Paid",
  },
  {
    key: "booking-calendar",
    name: "BookingCalendar",
    author: MARKETPLACE_AUTHOR,
    description: "Let visitors book calls and appointments right on the page.",
    price: "Free",
  },
  {
    key: "social-proof-popups",
    name: "SocialProofPopups",
    author: MARKETPLACE_AUTHOR,
    description: "Real recent signups shown as gentle live notifications.",
    price: "Paid",
  },
  {
    key: "countdown-pro",
    name: "CountdownPro",
    author: MARKETPLACE_AUTHOR,
    description: "Advanced countdowns with recurring deadlines and timezones.",
    price: "Free",
  },
];

const INSTALLS_KEY = "cluvex:widget-installs";

export function appByKey(key: string): MarketplaceApp | undefined {
  return MARKETPLACE_APPS.find((app) => app.key === key);
}

/** Pure install toggle — returns the next installed-keys list. */
export function toggleInstall(installed: string[], key: string): string[] {
  return installed.includes(key) ? installed.filter((k) => k !== key) : [...installed, key];
}

function parseInstalls(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((k): k is string => typeof k === "string" && Boolean(appByKey(k)));
  } catch {
    return [];
  }
}

export function loadInstalls(): string[] {
  if (typeof window === "undefined") return [];
  try {
    return parseInstalls(window.localStorage.getItem(INSTALLS_KEY));
  } catch {
    return [];
  }
}

export function saveInstalls(installed: string[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(INSTALLS_KEY, JSON.stringify(installed));
  } catch {
    /* storage unavailable */
  }
}
