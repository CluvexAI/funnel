// Owner dashboard → Offer: four offer plugins (VIP Membership, Pay What You
// Want, Daily Giveaway, Refer & Earn / LeadFlow). Defaults, sanitisers and
// the money/points maths live here — pure, shared by the API route and the UI.

import type {
  GiveawayAction,
  GiveawayEntry,
  GiveawayOffer,
  LeadflowOffer,
  PortalOffers,
  PwywOffer,
  VipOffer,
} from "./types";

export const GIVEAWAY_ACTION_KINDS: { kind: GiveawayAction["kind"]; label: string; points: number; hint: string; placeholder?: string }[] = [
  { kind: "instagram", label: "Follow us on Instagram", points: 5, hint: "link", placeholder: "Paste your Instagram profile link" },
  { kind: "facebook", label: "Like our Facebook page", points: 5, hint: "link", placeholder: "Paste your Facebook page link" },
  { kind: "share", label: "Share this giveaway", points: 10, hint: "Entrants share the giveaway link with friends" },
  { kind: "refer", label: "Refer a friend", points: 15, hint: "Points count only when a new person joins" },
  { kind: "visit", label: "Visit our store", points: 5, hint: "Entrants open your store from the giveaway page" },
  { kind: "buy", label: "Buy anything from our store", points: 20, hint: "Auto-verified from real orders (matched by phone)" },
  { kind: "feedback", label: "Leave genuine feedback", points: 10, hint: "Points are added after you review their feedback" },
];

export const LEAD_FIELDS = ["Name", "Phone", "Email", "City", "Message"] as const;

export function defaultVip(): VipOffer {
  return {
    active: false,
    price: 101,
    discountPct: 10,
    cardTitle: "VIP CLUB",
    cardSubtitle: "Golden Member",
    validThru: "12/28",
    note: "",
    perks: ["Members-only prices", "Priority booking", "Free birthday surprise", "Early access to new drops"],
    rewards: [],
    members: [],
    claims: [],
  };
}

export function defaultPwyw(): PwywOffer {
  return {
    active: false,
    bannerTitle: "Pay What You Want",
    bannerMessage: "You decide the price on select items — pay whatever feels fair to you.",
  };
}

export function defaultGiveaway(): GiveawayOffer {
  return {
    active: false,
    prize: "",
    title: "",
    photoUrl: "",
    actions: [
      { id: "a_ig", kind: "instagram", label: "Follow us on Instagram", points: 5, link: "" },
      { id: "a_ref", kind: "refer", label: "Refer a friend", points: 15, link: "" },
      { id: "a_buy", kind: "buy", label: "Buy anything from our store", points: 20, link: "" },
    ],
    questions: [],
    cadence: "daily",
    announceAt: "",
    consolation: { mode: "code", label: "₹100 OFF", code: "SAVE100", validUntil: "" },
    launchedAt: null,
    entries: [],
    winner: null,
  };
}

export function defaultLeadflow(): LeadflowOffer {
  return { campaigns: [], referrers: [], leads: [], payouts: [] };
}

export function emptyOffers(portalId: string): PortalOffers {
  return { portalId, vip: defaultVip(), pwyw: defaultPwyw(), giveaway: defaultGiveaway(), leadflow: defaultLeadflow() };
}

// ─── Sanitisers ─────────────────────────────────────────────────────────────

const text = (v: unknown, max: number): string => (typeof v === "string" ? v.trim().slice(0, max) : "");
const num = (v: unknown, lo: number, hi: number, fallback = 0): number => {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : fallback;
};
const list = (v: unknown, max: number, each: number): string[] =>
  (Array.isArray(v) ? v : []).map((x) => text(x, each)).filter(Boolean).slice(0, max);

export function sanitizeVip(raw: Record<string, unknown>, current: VipOffer): VipOffer {
  return {
    ...current,
    price: Math.round(num(raw.price, 0, 1_000_000, current.price)),
    discountPct: num(raw.discountPct, 0, 100, current.discountPct),
    cardTitle: text(raw.cardTitle, 40) || current.cardTitle,
    cardSubtitle: text(raw.cardSubtitle, 40),
    validThru: text(raw.validThru, 10),
    note: text(raw.note, 120),
    perks: list(raw.perks, 12, 80),
    rewards: list(raw.rewards, 12, 100),
  };
}

export function sanitizePwyw(raw: Record<string, unknown>, current: PwywOffer): PwywOffer {
  return {
    ...current,
    bannerTitle: text(raw.bannerTitle, 60) || current.bannerTitle,
    bannerMessage: text(raw.bannerMessage, 200),
  };
}

export function sanitizeGiveaway(raw: Record<string, unknown>, current: GiveawayOffer): { ok: true; value: GiveawayOffer } | { ok: false; error: string } {
  const prize = text(raw.prize, 100);
  if (!prize) return { ok: false, error: "Tell people what the prize is." };
  const kinds = new Set(GIVEAWAY_ACTION_KINDS.map((k) => k.kind));
  const actions: GiveawayAction[] = (Array.isArray(raw.actions) ? raw.actions : [])
    .slice(0, 10)
    .map((a, i) => {
      const o = (a ?? {}) as Record<string, unknown>;
      const kind = kinds.has(o.kind as GiveawayAction["kind"]) ? (o.kind as GiveawayAction["kind"]) : "visit";
      return { id: text(o.id, 30) || `a_${i}`, kind, label: text(o.label, 80), points: Math.round(num(o.points, 0, 1000, 5)), link: text(o.link, 300) };
    })
    .filter((a) => a.label);
  if (actions.length === 0) return { ok: false, error: "Add at least one way to earn entries." };
  const cadence = raw.cadence === "weekly" || raw.cadence === "monthly" ? raw.cadence : "daily";
  const c = (raw.consolation ?? {}) as Record<string, unknown>;
  return {
    ok: true,
    value: {
      ...current,
      prize,
      title: text(raw.title, 80),
      photoUrl: text(raw.photoUrl, 2000),
      actions,
      questions: (Array.isArray(raw.questions) ? raw.questions : [])
        .slice(0, 6)
        .map((q, i) => {
          const o = (q ?? {}) as Record<string, unknown>;
          return { id: text(o.id, 30) || `q_${i}`, label: text(o.label, 100) };
        })
        .filter((q) => q.label),
      cadence,
      announceAt: text(raw.announceAt, 25),
      consolation: {
        mode: c.mode === "auto" ? "auto" : "code",
        label: text(c.label, 40),
        code: text(c.code, 20).toUpperCase().replace(/[^A-Z0-9_-]/g, ""),
        validUntil: text(c.validUntil, 25),
      },
    },
  };
}

// ─── VIP ────────────────────────────────────────────────────────────────────

const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export function makeCode(prefix: string, taken: Set<string>, rand: () => number = Math.random): string {
  for (let tries = 0; tries < 50; tries++) {
    let c = "";
    for (let i = 0; i < 5; i++) c += CODE_CHARS[Math.floor(rand() * CODE_CHARS.length)];
    const code = `${prefix}-${c}`;
    if (!taken.has(code)) return code;
  }
  return `${prefix}-${Date.now().toString(36).toUpperCase()}`;
}

// ─── Giveaway ───────────────────────────────────────────────────────────────

/** Highest points wins; ties are broken by earliest entry (deterministic, explainable). */
export function pickWinner(entries: GiveawayEntry[]): GiveawayEntry | null {
  if (entries.length === 0) return null;
  return [...entries].sort((a, b) => b.points - a.points || a.createdAt - b.createdAt)[0];
}

export function entryPoints(actions: GiveawayAction[], doneIds: string[]): number {
  const done = new Set(doneIds);
  return actions.filter((a) => done.has(a.id)).reduce((s, a) => s + a.points, 0);
}

// ─── LeadFlow ───────────────────────────────────────────────────────────────

export interface ReferrerBalance {
  referrerId: string;
  leads: number;
  qualified: number;
  earned: number;
  paid: number;
  balance: number;
}

/** A referrer earns the campaign's lead price for every qualified or converted lead. */
export function referrerBalances(lf: LeadflowOffer): ReferrerBalance[] {
  const price = new Map(lf.campaigns.map((c) => [c.id, c.leadPrice]));
  return lf.referrers.map((r) => {
    const mine = lf.leads.filter((l) => l.referrerId === r.id);
    const good = mine.filter((l) => l.status === "qualified" || l.status === "converted");
    const earned = good.reduce((s, l) => s + (price.get(l.campaignId) ?? 0), 0);
    const paid = lf.payouts.filter((p) => p.referrerId === r.id).reduce((s, p) => s + p.amount, 0);
    return { referrerId: r.id, leads: mine.length, qualified: good.length, earned, paid, balance: Math.max(0, earned - paid) };
  });
}

export function leadflowStats(lf: LeadflowOffer) {
  const total = lf.leads.length;
  const qualified = lf.leads.filter((l) => l.status === "qualified" || l.status === "converted").length;
  const converted = lf.leads.filter((l) => l.status === "converted").length;
  return {
    total,
    qualified,
    conversionRate: total === 0 ? 0 : Math.round((converted / total) * 100),
    paidOut: lf.payouts.reduce((s, p) => s + p.amount, 0),
  };
}
