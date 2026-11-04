// Google Business Profile reviews (Store Studio → Google Reviews). Server-side
// only: the Maps/Places key stays in GOOGLE_MAPS_API_KEY and never reaches the
// browser — the studio talks to /api/p/:slug/google-reviews.
//
// What this can and cannot do (Google's rules):
// - Reviews can only be written by real people through Google's own review
//   dialog — there is no API to create one. The "Write a review" button
//   deep-links to that dialog with the connected Place ID.
// - What the API CAN do is read a listing's reviews, so the widget filters
//   them and surfaces only the 5-star ones automatically.
//
// When the key is unset the adapter reports `configured: false` and the studio
// falls back to its manual rating inputs — never a simulated Google response.

export interface BusinessMatch {
  placeId: string;
  name: string;
  address: string;
  rating: number | null;
  reviewCount: number | null;
  googleMapsUri: string;
}

export interface FiveStarReview {
  author: string;
  authorUrl: string;
  rating: number;
  text: string;
  publishTime: string | null;
}

export interface BusinessSearchResult {
  configured: boolean;
  matches: BusinessMatch[];
  error?: string;
}

export interface ReviewsFetchResult {
  configured: boolean;
  connected: boolean;
  /** Listing-level rating/count from Google (all reviews), for the header. */
  place: { name: string; rating: number | null; reviewCount: number | null; googleMapsUri: string } | null;
  /** ONLY 5-star reviews — the filter is the point of this module. */
  reviews: FiveStarReview[];
  /** How many reviews Google returned in total (pre-filter), for honest copy. */
  totalFetched: number;
  error?: string;
}

const SEARCH_URL = "https://places.googleapis.com/v1/places:searchText";
const DETAILS_URL = "https://places.googleapis.com/v1/places/";

const SEARCH_FIELDS = [
  "places.id",
  "places.displayName",
  "places.formattedAddress",
  "places.rating",
  "places.userRatingCount",
  "places.googleMapsUri",
  "places.types",
].join(",");

const DETAIL_FIELDS = [
  "id",
  "displayName",
  "rating",
  "userRatingCount",
  "googleMapsUri",
  "reviews",
].join(",");

interface PlacesApiReview {
  authorAttribution?: { displayName?: string; uri?: string };
  rating?: number;
  text?: { text?: string };
  publishTime?: string;
}

interface PlacesApiPlace {
  id?: string;
  displayName?: { text?: string };
  formattedAddress?: string;
  rating?: number;
  userRatingCount?: number;
  googleMapsUri?: string;
  types?: string[];
  reviews?: PlacesApiReview[];
}

function apiKey(): string {
  return process.env.GOOGLE_MAPS_API_KEY ?? "";
}

/** Pure mapper — Places API review → the widget's shape. Exported for tests. */
export function mapFiveStarReview(review: PlacesApiReview): FiveStarReview {
  return {
    author: review.authorAttribution?.displayName ?? "Google user",
    authorUrl: review.authorAttribution?.uri ?? "",
    rating: review.rating ?? 0,
    text: (review.text?.text ?? "").trim(),
    publishTime: review.publishTime ?? null,
  };
}

/** Pure filter — the 5-star rule, in one place. Exported for tests. */
export function onlyFiveStars(reviews: FiveStarReview[]): FiveStarReview[] {
  return reviews.filter((r) => r.rating >= 5);
}

/**
 * Find the owner's Google Business Profile listing by name + city so they can
 * pick it in the connect dialog. Only listings that look like businesses
 * (establishment/point_of_interest) are returned — not streets or cities.
 */
export async function searchBusinesses(query: string): Promise<BusinessSearchResult> {
  const key = apiKey();
  const input = query.trim();
  if (!key) return { configured: false, matches: [] };
  if (!input) return { configured: true, matches: [] };

  const res = await fetch(SEARCH_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Goog-Api-Key": key,
      "X-Goog-FieldMask": SEARCH_FIELDS,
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
      matches: [],
      error: `Google Places request failed (${detail}). Check GOOGLE_MAPS_API_KEY and that "Places API (New)" is enabled for the project.`,
    };
  }

  const body = (await res.json()) as { places?: PlacesApiPlace[] };
  const matches = (body.places ?? [])
    .filter((p) => {
      const types = p.types ?? [];
      return (
        p.id !== undefined &&
        (types.includes("establishment") || types.includes("point_of_interest"))
      );
    })
    .map((p) => ({
      placeId: p.id ?? "",
      name: p.displayName?.text ?? "",
      address: p.formattedAddress ?? "",
      rating: p.rating ?? null,
      reviewCount: p.userRatingCount ?? null,
      googleMapsUri: p.googleMapsUri ?? "",
    }));
  return { configured: true, matches };
}

/**
 * Pull a listing's reviews from Google and keep only the 5-star ones. Google
 * returns at most 5 reviews per place, so the filtered list is 0–5 items; the
 * header still shows the listing's real overall rating and review count.
 */
export async function fetchFiveStarReviews(placeId: string): Promise<ReviewsFetchResult> {
  const key = apiKey();
  const id = placeId.trim();
  const empty: ReviewsFetchResult = {
    configured: Boolean(key),
    connected: false,
    place: null,
    reviews: [],
    totalFetched: 0,
  };
  if (!key || !id) return empty;

  const res = await fetch(`${DETAILS_URL}${encodeURIComponent(id)}`, {
    headers: {
      "X-Goog-Api-Key": key,
      "X-Goog-FieldMask": DETAIL_FIELDS,
    },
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
      ...empty,
      error:
        res.status === 403 || res.status === 400
          ? `Google rejected the request (${detail}). Check that "Places API (New)" is enabled for the key's project.`
          : `Could not load reviews (${detail}).`,
    };
  }

  const place = (await res.json()) as PlacesApiPlace;
  const all = (place.reviews ?? []).map(mapFiveStarReview);
  return {
    configured: true,
    connected: true,
    place: {
      name: place.displayName?.text ?? "",
      rating: place.rating ?? null,
      reviewCount: place.userRatingCount ?? null,
      googleMapsUri: place.googleMapsUri ?? "",
    },
    reviews: onlyFiveStars(all),
    totalFetched: all.length,
  };
}

/** Google's own review dialog for a listing — the only legitimate way to collect a review. */
export function writeReviewUrl(placeId: string): string {
  return `https://search.google.com/local/writereview?placeid=${encodeURIComponent(placeId.trim())}`;
}
