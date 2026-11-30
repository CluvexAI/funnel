// Client Portals — "Scoring competitors nearby" and "Finding revenue gaps" for the launch analysis.
// Competitors = other businesses of the same Google category in the same city (Places API New text search).

export interface CompetitorSummary {
  count: number;
  avgRating: number | null;
  /** Best-rated nearby competitors (name, rating, reviews). */
  top: { name: string; rating: number | null; reviews: number | null }[];
}

export interface CompetitorResult {
  data: CompetitorSummary | null;
  error?: string;
}

const sameName = (a: string, b: string) => {
  const n = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  return n(a) === n(b) || n(a).includes(n(b)) || n(b).includes(n(a));
};

export function summarizeCompetitors(places: { displayName?: { text?: string }; rating?: number; userRatingCount?: number }[], excludeName: string): CompetitorSummary {
  const others = places
    .map((p) => ({ name: p.displayName?.text ?? "", rating: p.rating ?? null, reviews: p.userRatingCount ?? null }))
    .filter((p) => p.name && !(excludeName && sameName(p.name, excludeName)));
  const rated = others.filter((p) => p.rating != null) as { rating: number }[];
  const avg = rated.length ? Math.round((rated.reduce((n, p) => n + p.rating, 0) / rated.length) * 10) / 10 : null;
  return { count: others.length, avgRating: avg, top: [...others].sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0)).slice(0, 3) };
}

export async function fetchCompetitors(
  input: { categoryLabel: string; city: string; excludeName: string },
  key = process.env.GOOGLE_MAPS_API_KEY ?? "",
): Promise<CompetitorResult> {
  if (!key) return { data: null, error: "GOOGLE_MAPS_API_KEY is not set on the server." };
  if (!input.categoryLabel.trim()) return { data: null, error: "No category to compare against." };
  try {
    const res = await fetch("https://places.googleapis.com/v1/places:searchText", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Goog-Api-Key": key, "X-Goog-FieldMask": "places.displayName,places.rating,places.userRatingCount" },
      body: JSON.stringify({ textQuery: `${input.categoryLabel} in ${input.city || "India"}`, pageSize: 10, languageCode: "en" }),
      cache: "no-store",
      signal: AbortSignal.timeout(7_000),
    });
    if (!res.ok) return { data: null, error: `Google refused the competitor search (HTTP ${res.status}).` };
    const body = (await res.json()) as { places?: { displayName?: { text?: string }; rating?: number; userRatingCount?: number }[] };
    return { data: summarizeCompetitors(body.places ?? [], input.excludeName) };
  } catch (e) {
    return { data: null, error: `Could not reach Google (${e instanceof Error ? e.message : "network error"}).` };
  }
}

export interface GapFacts {
  hasWebsite: boolean;
  hasPhone: boolean;
  rating: number | null;
  reviews: number | null;
  competitors: CompetitorSummary | null;
}

/** Revenue gaps the portal can close — rule based, so every line is backed by a fact. */
export function computeGaps(f: GapFacts): string[] {
  const gaps: string[] = [];
  if (!f.hasWebsite) gaps.push("No website or online ordering — customers can't order or book online");
  if (!f.hasPhone) gaps.push("No phone number on the Google listing");
  if (f.reviews != null && f.reviews < 50) gaps.push(`Only ${f.reviews} Google reviews — social proof is thin`);
  if (f.rating != null && f.competitors?.avgRating != null && f.rating < f.competitors.avgRating) gaps.push(`Rated ${f.rating}★ vs a local average of ${f.competitors.avgRating}★`);
  if (f.competitors && f.competitors.count >= 3 && !f.hasWebsite) gaps.push(`${f.competitors.count} similar businesses nearby compete for the same customers`);
  return gaps;
}
