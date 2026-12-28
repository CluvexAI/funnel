// Keyword Research: what the page and the server both need. No imports from server code, so the browser can use it.

import type { KwIntent } from "./plan";

export interface IdeaRow {
  term: string; volume: number | null; difficulty: number | null; cpc: number | null;
  /** Google Ads competition, 0 to 1. */
  competition: number | null; intent: KwIntent | null;
  /** The last twelve months of searches, oldest first. */
  monthly?: { year: number; month: number; volume: number }[];
}

export type Source = "auto" | "phrase" | "category" | "related";
export const SOURCES: { id: Source; label: string; text: string }[] = [
  { id: "auto", label: "Auto", text: "Phrase matches and category ideas, blended" },
  { id: "phrase", label: "Phrase match", text: "Keywords that contain your words" },
  { id: "category", label: "Category ideas", text: "Keywords from the same topic category" },
  { id: "related", label: "People also search for", text: "Searches Google shows as related" },
];
export const LIMITS = [150, 300, 500] as const;
/** Credits are charged per 150 ideas asked for, because a bigger list is a bigger lookup. */
export const unitsFor = (limit: number): number => (limit >= 500 ? 3 : limit >= 300 ? 2 : 1);

/** English-language markets the keyword data service answers for. `location` is its location code. */
export const COUNTRIES: { code: string; name: string; flag: string; location: number }[] = [
  { code: "US", name: "United States", flag: "🇺🇸", location: 2840 },
  { code: "IN", name: "India", flag: "🇮🇳", location: 2356 },
  { code: "GB", name: "United Kingdom", flag: "🇬🇧", location: 2826 },
  { code: "CA", name: "Canada", flag: "🇨🇦", location: 2124 },
  { code: "AU", name: "Australia", flag: "🇦🇺", location: 2036 },
  { code: "AE", name: "United Arab Emirates", flag: "🇦🇪", location: 2784 },
  { code: "SG", name: "Singapore", flag: "🇸🇬", location: 2702 },
  { code: "NZ", name: "New Zealand", flag: "🇳🇿", location: 2554 },
  { code: "IE", name: "Ireland", flag: "🇮🇪", location: 2372 },
  { code: "ZA", name: "South Africa", flag: "🇿🇦", location: 2710 },
  { code: "PH", name: "Philippines", flag: "🇵🇭", location: 2608 },
  { code: "MY", name: "Malaysia", flag: "🇲🇾", location: 2458 },
  { code: "PK", name: "Pakistan", flag: "🇵🇰", location: 2586 },
  { code: "BD", name: "Bangladesh", flag: "🇧🇩", location: 2050 },
  { code: "LK", name: "Sri Lanka", flag: "🇱🇰", location: 2144 },
  { code: "NG", name: "Nigeria", flag: "🇳🇬", location: 2566 },
];
export const countryByCode = (code: string) => COUNTRIES.find((c) => c.code === code) ?? COUNTRIES[0];

/** Difficulty bands used for the colour of the bar: easy, fair, hard, very hard. */
export const difficultyBand = (d: number | null): "none" | "easy" | "fair" | "hard" | "extreme" => (d === null ? "none" : d < 30 ? "easy" : d < 50 ? "fair" : d < 70 ? "hard" : "extreme");
export const BAND_COLOUR = { none: "var(--text-muted)", easy: "#22C55E", fair: "#EAB308", hard: "#F97316", extreme: "#EF4444" } as const;
export const INTENT_COLOUR: Record<KwIntent, string> = { informational: "#0891B2", commercial: "#D97706", transactional: "#16A34A", navigational: "#7C3AED", local: "#DB2777" };
export const INTENT_LABEL: Record<KwIntent, string> = { informational: "Informational", commercial: "Commercial", transactional: "Transactional", navigational: "Navigational", local: "Local" };

export interface Filters { text: string; minVolume: number | null; maxVolume: number | null; maxDifficulty: number | null; intents: KwIntent[] }
export const NO_FILTERS: Filters = { text: "", minVolume: null, maxVolume: null, maxDifficulty: null, intents: [] };
export const filtersActive = (f: Filters): number => (f.text.trim() ? 1 : 0) + (f.minVolume !== null ? 1 : 0) + (f.maxVolume !== null ? 1 : 0) + (f.maxDifficulty !== null ? 1 : 0) + (f.intents.length ? 1 : 0);

/** A number limit applies only to rows that have the number: a keyword with no measured volume is not "under 100". */
export function filterRows(rows: IdeaRow[], f: Filters): IdeaRow[] {
  const t = f.text.trim().toLowerCase();
  return rows.filter((r) => (!t || r.term.includes(t))
    && (f.minVolume === null || (r.volume !== null && r.volume >= f.minVolume))
    && (f.maxVolume === null || (r.volume !== null && r.volume <= f.maxVolume))
    && (f.maxDifficulty === null || (r.difficulty !== null && r.difficulty <= f.maxDifficulty))
    && (!f.intents.length || (r.intent !== null && f.intents.includes(r.intent))));
}

export type SortKey = "term" | "volume" | "difficulty" | "cpc" | "competition";
export function sortRows(rows: IdeaRow[], key: SortKey, dir: "asc" | "desc"): IdeaRow[] {
  const sign = dir === "asc" ? 1 : -1;
  return rows.slice().sort((a, b) => {
    if (key === "term") return sign * a.term.localeCompare(b.term);
    const x = a[key], y = b[key];
    // A keyword with no number goes last in either direction.
    if (x === null && y === null) return a.term.localeCompare(b.term);
    if (x === null) return 1;
    if (y === null) return -1;
    return x === y ? a.term.localeCompare(b.term) : sign * (x - y);
  });
}

/** Keywords that share one reported volume are one group: the first of them leads and the rest sit under it. Needs a volume above zero to group. */
export function groupSimilar(rows: IdeaRow[]): { lead: IdeaRow; similar: IdeaRow[] }[] {
  const groups: { lead: IdeaRow; similar: IdeaRow[] }[] = [];
  const byVolume = new Map<number, { lead: IdeaRow; similar: IdeaRow[] }>();
  for (const r of rows) {
    const g = r.volume !== null && r.volume > 0 ? byVolume.get(r.volume) : undefined;
    if (g) { g.similar.push(r); continue; }
    const n = { lead: r, similar: [] as IdeaRow[] };
    groups.push(n);
    if (r.volume !== null && r.volume > 0) byVolume.set(r.volume, n);
  }
  return groups;
}

const csvCell = (v: string | number | null): string => {
  if (v === null) return "";
  const s = String(v);
  // A cell that starts with = + - or @ is read as a formula by spreadsheets, so it gets a quote in front.
  const safe = /^[=+\-@\t\r]/.test(s) && typeof v === "string" ? `'${s}` : s;
  return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};
export function ideasCsv(rows: IdeaRow[]): string {
  const head = "Keyword,Monthly volume,Difficulty,CPC (USD),Competition,Intent";
  return [head, ...rows.map((r) => [r.term, r.volume, r.difficulty, r.cpc, r.competition, r.intent].map(csvCell).join(","))].join("\n");
}

/** The guide's keyword list has three intents; a research intent maps onto the nearest one. */
export const guideIntent = (i: KwIntent | null): "buying" | "comparing" | "learning" => (i === "transactional" || i === "local" ? "buying" : i === "commercial" ? "comparing" : "learning");
