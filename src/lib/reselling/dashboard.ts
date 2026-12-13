// What the reseller Dashboard shows, computed on the server from the Reselling database (lib/reselling/store.ts).
// Pure functions: the route passes the database and the signed-in reseller's id; nothing here reads a file.
// A reseller only ever receives their own figures plus the public leaderboard (display name + account count).

const IST_OFFSET_MS = 330 * 60_000;
const DAY_MS = 86_400_000;
export const TRIAL_DAYS = 15;
export const LEADERBOARD_SIZE = 10;

interface ResellerRow { id?: string; name?: string; contact?: string; sponsorId?: string | null; code?: string; status?: string; trialEndsAt?: number | null; expiresAt?: number | null; createdAt?: number }
interface ClientRow { resellerId?: string; createdAt?: number }
interface LedgerRow { resellerId?: string; resellerKeep?: number; overrides?: { resellerId?: string; amount?: number }[] }

export interface LeaderboardRow { resellerId: string; name: string; accounts: number; isMe: boolean; behindLeader: number }

export interface DashboardData {
  me: { id: string; name: string; contact: string; status: string; code: string };
  sponsor: { name: string; contact: string } | null;
  trial: { active: boolean; totalDays: number; daysLeft: number; elapsedPct: number; endsAt: number | null } | null;
  income: { reselling: number; digitalAgency: number; total: number };
  leaderboard: { monthLabel: string; resetsLabel: string; rows: LeaderboardRow[]; top: LeaderboardRow | null };
  /** The Platform Demo video the admin uploaded (Control Center), added by the route; null until one is uploaded. */
  demo?: { url: string; name: string } | null;
}

const arr = <T,>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);

/** [start, end) of the calendar month containing `now`, in India time, as epoch ms. */
export function istMonthRange(now: number): { start: number; end: number; label: string } {
  const ist = new Date(now + IST_OFFSET_MS);
  const y = ist.getUTCFullYear();
  const m = ist.getUTCMonth();
  const start = Date.UTC(y, m, 1) - IST_OFFSET_MS;
  const end = Date.UTC(y, m + 1, 1) - IST_OFFSET_MS;
  const label = `${new Date(Date.UTC(y, m, 1)).toLocaleString("en-US", { month: "long", timeZone: "UTC" }).toUpperCase()} ${y}`;
  return { start, end, label };
}

export function buildDashboard(db: Record<string, unknown>, resellerId: string, now = Date.now()): DashboardData | null {
  const resellers = arr<ResellerRow>(db.resellers);
  const mine = resellers.find((r) => r.id === resellerId);
  if (!mine || typeof mine.id !== "string") return null;

  const sponsorRow = mine.sponsorId ? resellers.find((r) => r.id === mine.sponsorId) : undefined;
  const sponsor = sponsorRow?.name ? { name: sponsorRow.name, contact: sponsorRow.contact ?? "" } : null;

  let trial: DashboardData["trial"] = null;
  if (mine.status === "trial" && mine.trialEndsAt) {
    const total = TRIAL_DAYS * DAY_MS;
    const left = Math.max(0, mine.trialEndsAt - now);
    trial = {
      active: left > 0,
      totalDays: TRIAL_DAYS,
      daysLeft: Math.ceil(left / DAY_MS),
      elapsedPct: Math.min(100, Math.max(0, Math.round(((total - left) / total) * 100))),
      endsAt: mine.trialEndsAt,
    };
  }

  // Income = what this reseller keeps on their own plan sales + overrides earned as a sponsor (settled and pending).
  let reselling = 0;
  for (const e of arr<LedgerRow>(db.ledger)) {
    if (e.resellerId === resellerId) reselling += num(e.resellerKeep);
    for (const o of e.overrides ?? []) if (o.resellerId === resellerId) reselling += num(o.amount);
  }
  // Digital Agency income (the reseller's own client services) has no server-side record yet, so it is 0 until one exists.
  const digitalAgency = 0;

  const { start, end, label } = istMonthRange(now);
  const counts = new Map<string, number>();
  for (const c of arr<ClientRow>(db.clients)) {
    if (!c.resellerId || num(c.createdAt) < start || num(c.createdAt) >= end) continue;
    counts.set(c.resellerId, (counts.get(c.resellerId) ?? 0) + 1);
  }
  const named = new Map(resellers.map((r) => [r.id, r.name?.trim() || "Reseller"] as const));
  const ranked = [...counts.entries()]
    .filter(([id]) => named.has(id))
    .sort((a, b) => b[1] - a[1] || String(named.get(a[0])).localeCompare(String(named.get(b[0]))))
    .slice(0, LEADERBOARD_SIZE);
  const lead = ranked[0]?.[1] ?? 0;
  const rows: LeaderboardRow[] = ranked.map(([id, accounts]) => ({ resellerId: id, name: named.get(id) ?? "Reseller", accounts, isMe: id === resellerId, behindLeader: lead - accounts }));

  return {
    me: { id: mine.id, name: mine.name ?? "", contact: mine.contact ?? "", status: mine.status ?? "pending", code: mine.code ?? "" },
    sponsor,
    trial,
    income: { reselling, digitalAgency, total: reselling + digitalAgency },
    leaderboard: { monthLabel: label, resetsLabel: `${label.charAt(0)}${label.slice(1, label.indexOf(" ")).toLowerCase()}${label.slice(label.indexOf(" "))} · resets on the 1st (IST)`, rows, top: rows[0] ?? null },
  };
}
