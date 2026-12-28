// Lead Finder, large searches: which cities to search. The Maps engine ships the GeoNames city list (cities of 1,000 people or more, biggest first: name, region,
// country code, latitude, longitude; CC BY 4.0, see google-maps-scraper-kit/engine/presets/NOTICE.md). A search for hundreds of leads is the same search in each
// of the biggest cities of the chosen state or country (or of the cities inside a pin's radius). Server only: the file is 3 MB and about 170,000 rows.

import { readFile } from "node:fs/promises";
import path from "node:path";
import { gunzipSync } from "node:zlib";
import { norm } from "@/lib/geo/world";
import { distanceKm, type GeoPoint } from "./radius";

export interface City { name: string; admin: string; cc: string; lat: number; lon: number }

import { LEADS_PER_CITY } from "./bulk-sizes";
/** The most cities one search covers. */
export const MAX_CITIES = 600;

export function parseCities(tsv: string): City[] {
  const out: City[] = [];
  for (const line of tsv.split("\n")) {
    if (!line) continue;
    const [name, admin, cc, lat, lon] = line.split("\t");
    const la = Number(lat), lo = Number(lon);
    if (!name || !cc || !Number.isFinite(la) || !Number.isFinite(lo)) continue;
    out.push({ name, admin: admin ?? "", cc: cc.toUpperCase(), lat: la, lon: lo });
  }
  return out;
}

let cache: Promise<City[]> | null = null;

/** The whole list, read once and kept. An unreadable file gives an empty list (and is tried again next time). */
export function loadCities(file?: string): Promise<City[]> {
  if (file) return readCities(file);
  cache ??= readCities(process.env.GMAPS_CITIES_FILE?.trim() || path.join(/*turbopackIgnore: true*/ process.cwd(), "google-maps-scraper-kit", "engine", "presets", "cities.tsv.gz")).then((list) => {
    if (!list.length) cache = null;
    return list;
  });
  return cache;
}

async function readCities(file: string): Promise<City[]> {
  try {
    return parseCities(gunzipSync(await readFile(/*turbopackIgnore: true*/ file)).toString("utf8"));
  } catch {
    return [];
  }
}

const sameRegion = (admin: string, state: string): boolean => {
  const a = norm(admin), s = norm(state);
  return !!a && !!s && (a === s || a.includes(s) || s.includes(a));
};

export interface CityPlan {
  cities: City[];
  /** Cities the area has in the list: fewer than needed means the search will find fewer leads than asked. */
  available: number;
  scope: "state" | "country" | "pin";
  note: string;
}

/** The biggest cities of the area, as many as `want` leads need. State: that state only. Country: the whole country. Pin: the cities inside the radius. */
export function planCities(all: City[], input: { cc: string; state?: string; pin?: GeoPoint | null; radiusKm?: number; want: number }): CityPlan {
  const cc = input.cc.toUpperCase();
  const needed = Math.min(MAX_CITIES, Math.max(1, Math.ceil(input.want / LEADS_PER_CITY)));
  let pool = all.filter((c) => c.cc === cc);
  let scope: CityPlan["scope"] = "country";
  let note = "";
  if (input.pin && input.radiusKm) {
    const pin = input.pin, radius = input.radiusKm;
    pool = pool.filter((c) => distanceKm(pin, c) <= radius);
    scope = "pin";
  } else if (input.state?.trim()) {
    const inState = pool.filter((c) => sameRegion(c.admin, input.state!));
    if (inState.length) { pool = inState; scope = "state"; }
    else note = `The state "${input.state.trim()}" is not in the city list, so the whole country is searched.`;
  }
  const cities = pool.slice(0, needed);
  if (pool.length < Math.ceil(input.want / LEADS_PER_CITY)) {
    note = `${note ? note + " " : ""}This area has ${pool.length} ${pool.length === 1 ? "city" : "cities"} in the list, so expect fewer than ${input.want} leads.`.trim();
  }
  return { cities, available: pool.length, scope, note };
}

/** "Dentists in Pune, Maharashtra": Google places the search by the words, so each city needs its region to be the right Pune. */
export function cityKeyword(query: string, c: City): string {
  return `${query.trim()} in ${c.name}${c.admin && c.admin !== c.name ? `, ${c.admin}` : ""}`.slice(0, 200);
}

/** The city closest to a point (to tell which country a pin is in). Null when the list is empty. */
export function nearestCity(all: City[], p: GeoPoint): City | null {
  let best: City | null = null, bestKm = Infinity;
  for (const c of all) {
    const km = distanceKm(p, c);
    if (km < bestKm) { best = c; bestKm = km; }
  }
  return best;
}
