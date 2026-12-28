// Lead Finder: discover local businesses from Google Places (New) text search. Server-side only; the key stays in
// GOOGLE_MAPS_API_KEY. Each result carries the signals an agency sells against (no website, few reviews, low
// rating), so the best prospects sort to the top. Phone/website/rating are "Enterprise" fields in Places
// billing, so the page asks for one search at a time and 20 results per page.

export interface FoundBusiness {
  placeId: string;
  name: string;
  category: string;
  address: string;
  phone: string;
  website: string;
  rating: number | null;
  reviews: number | null;
  mapsUrl: string;
  /** Only the scraper-engine source can find this (it reads the business's own website). */
  email?: string;
  /** A Google photo of the place (https link), when the scraper found one. */
  thumbnail?: string;
  /** WhatsApp number linked on the website, else the phone in international form. */
  whatsapp?: string;
  street?: string;
  city?: string;
  state?: string;
  pinCode?: string;
  socials?: Partial<Record<"instagram" | "facebook" | "linkedin" | "tiktok" | "youtube" | "x", string>>;
  /** Directory source only: the business's listing page on that directory, and which directory it came from. */
  listingUrl?: string;
  source?: { id: string; label: string };
  /** Where the business is (engine source only). Used to keep a radius search to the circle. */
  lat?: number;
  lon?: number;
  /** Radius search only: how far it is from the pin, in km. */
  distanceKm?: number;
  /** Why this is a good prospect, most important first. */
  opportunities: string[];
  /** 0–100: higher = more to sell to. */
  score: number;
}

export interface LeadSearchResult {
  configured: boolean;
  businesses: FoundBusiness[];
  nextPageToken: string | null;
  error?: string;
}

interface ApiPlace {
  id?: string;
  displayName?: { text?: string };
  primaryTypeDisplayName?: { text?: string };
  formattedAddress?: string;
  nationalPhoneNumber?: string;
  internationalPhoneNumber?: string;
  websiteUri?: string;
  rating?: number;
  userRatingCount?: number;
  googleMapsUri?: string;
  businessStatus?: string;
}

const URL_ = "https://places.googleapis.com/v1/places:searchText";
const FIELDS = [
  "places.id", "places.displayName", "places.primaryTypeDisplayName", "places.formattedAddress", "places.nationalPhoneNumber",
  "places.internationalPhoneNumber", "places.websiteUri", "places.rating", "places.userRatingCount", "places.googleMapsUri",
  "places.businessStatus", "nextPageToken",
].join(",");

export function mapBusiness(p: ApiPlace): FoundBusiness | null {
  if (!p.id || !p.displayName?.text) return null;
  if (p.businessStatus && p.businessStatus !== "OPERATIONAL") return null; // closed businesses aren't prospects
  const website = p.websiteUri ?? "";
  const rating = typeof p.rating === "number" ? p.rating : null;
  const reviews = typeof p.userRatingCount === "number" ? p.userRatingCount : null;
  const opportunities: string[] = [];
  let score = 20;
  if (!website) { opportunities.push("No website"); score += 35; }
  else if (/facebook\.com|instagram\.com|linktr\.ee|business\.site|wixsite\.com|weebly\.com/i.test(website)) { opportunities.push("Only a social/free-builder page"); score += 25; }
  if (reviews != null && reviews < 15) { opportunities.push(`Only ${reviews} reviews`); score += 15; }
  if (rating != null && rating < 4) { opportunities.push(`Rated ${rating.toFixed(1)}`); score += 15; }
  if (!p.nationalPhoneNumber && !p.internationalPhoneNumber) score -= 15; // can't be contacted
  if (reviews != null && reviews >= 30 && rating != null && rating >= 4) { opportunities.push("Established — has customers worth growing"); score += 10; }
  return {
    placeId: p.id,
    name: p.displayName.text,
    category: p.primaryTypeDisplayName?.text ?? "",
    address: p.formattedAddress ?? "",
    phone: p.nationalPhoneNumber ?? p.internationalPhoneNumber ?? "",
    website,
    rating,
    reviews,
    mapsUrl: p.googleMapsUri ?? "",
    opportunities,
    score: Math.max(0, Math.min(100, score)),
  };
}

export async function searchBusinesses(
  input: { query: string; location: string; pageToken?: string },
  key = process.env.GOOGLE_MAPS_API_KEY ?? "",
): Promise<LeadSearchResult> {
  if (!key) return { configured: false, businesses: [], nextPageToken: null };
  const query = input.query.trim().slice(0, 80);
  const location = input.location.trim().slice(0, 80);
  if (!query || !location) return { configured: true, businesses: [], nextPageToken: null, error: "Enter what kind of business and where." };

  const res = await fetch(URL_, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Goog-Api-Key": key, "X-Goog-FieldMask": FIELDS },
    body: JSON.stringify({ textQuery: `${query} in ${location}`, pageSize: 20, languageCode: "en", ...(input.pageToken ? { pageToken: input.pageToken } : {}) }),
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) {
    let detail = `HTTP ${res.status}`;
    try { detail = ((await res.json()) as { error?: { message?: string } }).error?.message ?? detail; } catch { /* keep status */ }
    return { configured: true, businesses: [], nextPageToken: null, error: `Google Places request failed (${detail}). Check GOOGLE_MAPS_API_KEY and that "Places API (New)" is enabled.` };
  }
  const body = (await res.json()) as { places?: ApiPlace[]; nextPageToken?: string };
  const businesses = (body.places ?? []).map(mapBusiness).filter((b): b is FoundBusiness => b !== null).sort((a, b) => b.score - a.score);
  return { configured: true, businesses, nextPageToken: body.nextPageToken ?? null };
}
