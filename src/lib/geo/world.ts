// Countries and the states, provinces or regions of each, for the location dropdowns (Lead Finder, AI Audit).
// Data: the `country-region-data` package by Benjamin Keen (MIT, see LICENSE-country-region-data.txt), based on ISO 3166-1 and 3166-2: 249 countries, 4,387 regions.
// Stored as a compact JSON snapshot so the app has no runtime dependency on it. Pure functions; safe in the browser and on the server.

import rows from "./world-data.json";

export interface Country { code: string; name: string; states: string[] }
export const COUNTRIES: Country[] = (rows as [string, string, string[]][]).map(([code, name, states]) => ({ code, name, states }));
const BY_CODE = new Map(COUNTRIES.map((c) => [c.code, c]));

/** Lower case, no accents, no punctuation: "Côte d'Ivoire" and "cote divoire" compare equal. */
export const norm = (s: string): string => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").trim();
const stripKind = (s: string): string => norm(s).replace(/^(state|province|region|republic) of /, "").replace(/ (state|province|region|prefecture|governorate|county|district)$/, "").trim();

const ALIASES: Record<string, string> = {
  usa: "US", "u s a": "US", "u s": "US", "united states of america": "US", america: "US",
  uk: "GB", "u k": "GB", "great britain": "GB", britain: "GB", england: "GB", "united kingdom of great britain and northern ireland": "GB",
  uae: "AE", "united arab emirate": "AE", "russian federation": "RU", russia: "RU",
  "south korea": "KR", "republic of korea": "KR", "korea republic of": "KR", korea: "KR", "north korea": "KP",
  vietnam: "VN", "viet nam": "VN", czechia: "CZ", "czech republic": "CZ", turkey: "TR", turkiye: "TR",
  burma: "MM", "ivory coast": "CI", "cote d ivoire": "CI", "east timor": "TL", swaziland: "SZ", macedonia: "MK",
  "the netherlands": "NL", holland: "NL", "the gambia": "GM", "the bahamas": "BS", laos: "LA", syria: "SY", iran: "IR", bolivia: "BO", venezuela: "VE", tanzania: "TZ", moldova: "MD",
  "hong kong sar": "HK", "macau": "MO", "palestine": "PS", "congo kinshasa": "CD", "democratic republic of the congo": "CD", "drc": "CD", "republic of the congo": "CG", "congo brazzaville": "CG",
};

const countryIndex = (() => { const m = new Map<string, Country>(); for (const c of COUNTRIES) m.set(norm(c.name), c); return m; })();

export const countryByCode = (code: string): Country | undefined => BY_CODE.get(code.toUpperCase());

/** The country a name from somewhere else (a map service, an old saved value) stands for, or undefined. */
export function matchCountry(name: string | null | undefined): Country | undefined {
  const n = norm(name ?? "");
  if (!n) return undefined;
  const direct = countryIndex.get(n);
  if (direct) return direct;
  const code = ALIASES[n];
  if (code) return BY_CODE.get(code);
  if (n.length === 2) return BY_CODE.get(n.toUpperCase());
  return undefined;
}

/** The state of `country` that a name stands for ("NCT of Delhi" is Delhi, "Bengal" is West Bengal), or undefined. Exact first, then one unambiguous partial match. */
export function matchState(country: Country | undefined, name: string | null | undefined): string | undefined {
  if (!country) return undefined;
  const n = stripKind(name ?? "");
  if (!n) return undefined;
  const exact = country.states.find((s) => stripKind(s) === n);
  if (exact) return exact;
  if (n.length < 4) return undefined;
  const part = country.states.filter((s) => { const k = stripKind(s); return k.includes(n) || n.includes(k); });
  return part.length === 1 ? part[0] : undefined;
}
