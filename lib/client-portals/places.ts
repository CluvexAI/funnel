// Google Places adapter (plan §4.1 — "Find address" step). Server-side only: the
// Google Maps API key stays in GOOGLE_MAPS_API_KEY and is never sent to the browser;
// the wizard talks to /api/places. When the key is unset the adapter reports
// `configured: false` and the wizard falls back to its simulated directory.

export interface PlaceSuggestion {
  placeId: string;
  name: string;
  address: string;
  city: string;
  state: string;
  country: string;
  zip: string;
  lat: number;
  lng: number;
}

export interface PlacesSearchResult {
  configured: boolean;
  suggestions: PlaceSuggestion[];
  /** Set when Google answered but the request failed (bad key, API not enabled, quota). */
  error?: string;
}

interface PlacesApiComponent {
  longText?: string;
  shortText?: string;
  types?: string[];
}

interface PlacesApiPlace {
  id?: string;
  displayName?: { text?: string };
  formattedAddress?: string;
  addressComponents?: PlacesApiComponent[];
  location?: { latitude?: number; longitude?: number };
}

const PLACES_SEARCH_URL = "https://places.googleapis.com/v1/places:searchText";
const FIELD_MASK = "places.id,places.displayName,places.formattedAddress,places.addressComponents,places.location";

function componentText(components: PlacesApiComponent[], ...types: string[]): string {
  for (const type of types) {
    const match = components.find((c) => (c.types ?? []).includes(type));
    if (match) return match.longText ?? match.shortText ?? "";
  }
  return "";
}

/** Pure mapper — Places API (New) text search result → wizard suggestion. */
export function mapTextSearchPlace(place: PlacesApiPlace): PlaceSuggestion {
  const components = place.addressComponents ?? [];
  const street = [
    componentText(components, "street_number"),
    componentText(components, "route"),
    componentText(components, "sublocality_level_1", "sublocality", "neighborhood"),
  ]
    .filter(Boolean)
    .join(" ");
  return {
    placeId: place.id ?? "",
    name: place.displayName?.text ?? "",
    address: street || place.formattedAddress || "",
    city: componentText(components, "locality", "postal_town", "administrative_area_level_2", "sublocality_level_1", "sublocality"),
    state: componentText(components, "administrative_area_level_1"),
    country: componentText(components, "country"),
    zip: componentText(components, "postal_code"),
    lat: place.location?.latitude ?? 0,
    lng: place.location?.longitude ?? 0,
  };
}

/** Adapter seam — swap the text-search call for another provider without touching the route. */
export async function searchPlaces(query: string, key = process.env.GOOGLE_MAPS_API_KEY ?? ""): Promise<PlacesSearchResult> {
  const input = query.trim();
  if (!key) return { configured: false, suggestions: [] };
  if (!input) return { configured: true, suggestions: [] };

  const res = await fetch(PLACES_SEARCH_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Goog-Api-Key": key,
      "X-Goog-FieldMask": FIELD_MASK,
    },
    body: JSON.stringify({ textQuery: input, pageSize: 5, languageCode: "en" }),
    cache: "no-store",
  });

  if (!res.ok) {
    let detail = `HTTP ${res.status}`;
    try {
      const body = (await res.json()) as { error?: { message?: string } };
      detail = body.error?.message ?? detail;
    } catch {
      // keep the status text
    }
    return {
      configured: true,
      suggestions: [],
      error: `Google Places request failed (${detail}). Check GOOGLE_MAPS_API_KEY and that "Places API (New)" is enabled for the project.`,
    };
  }

  const body = (await res.json()) as { places?: PlacesApiPlace[] };
  return { configured: true, suggestions: (body.places ?? []).map(mapTextSearchPlace) };
}

// ─── Keyless fallback: OpenStreetMap Nominatim ───────────────────────────────
// Used by the route when GOOGLE_MAPS_API_KEY is unset, so Find Address still returns real places with coordinates
// and a structured address (the wizard fills Company Details from it).

interface NominatimResult {
  place_id?: number | string;
  name?: string;
  display_name?: string;
  lat?: string;
  lon?: string;
  address?: Record<string, string | undefined>;
}

/** Pure mapper — Nominatim result → wizard suggestion. */
export function mapNominatimPlace(r: NominatimResult): PlaceSuggestion {
  const a = r.address ?? {};
  const street = [a.house_number, a.road, a.neighbourhood ?? a.suburb ?? a.quarter].filter(Boolean).join(" ");
  const first = (r.display_name ?? "").split(",")[0]?.trim() ?? "";
  return {
    placeId: String(r.place_id ?? ""),
    name: r.name || first,
    address: street || (r.display_name ?? ""),
    city: a.city ?? a.town ?? a.village ?? a.municipality ?? a.county ?? a.state_district ?? "",
    state: a.state ?? "",
    country: a.country ?? "",
    zip: a.postcode ?? "",
    lat: Number(r.lat) || 0,
    lng: Number(r.lon) || 0,
  };
}

export async function searchPlacesFree(query: string): Promise<PlacesSearchResult> {
  const input = query.trim();
  if (!input) return { configured: true, suggestions: [] };
  const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&limit=5&q=${encodeURIComponent(input)}`;
  const res = await fetch(url, {
    headers: { "User-Agent": "cluvex-funnel/1.0 (client portal address lookup)", "Accept-Language": "en" },
    cache: "no-store",
    signal: AbortSignal.timeout(6000),
  });
  if (!res.ok) return { configured: false, suggestions: [], error: `OpenStreetMap lookup failed (HTTP ${res.status}).` };
  const body = (await res.json()) as NominatimResult[];
  return { configured: true, suggestions: (Array.isArray(body) ? body : []).map(mapNominatimPlace) };
}
