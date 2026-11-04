// GET/POST /api/p/:slug/google-reviews — the Google Business Profile reviews
// connection (Store Studio → Google Reviews). GET returns the connection state
// plus the listing's 5-star reviews (filtered server-side). POST searches for a
// listing, connects it (Place ID only — no tokens) or disconnects. Google has
// no API to POST reviews, so "Write a review" is a deep link to Google's own
// review dialog; this route only reads reviews. Behind the owner code gate.

import { NextResponse, connection } from "next/server";
import type { NextRequest } from "next/server";
import { readJsonBody } from "@/lib/client-portals/api-helpers";
import { guardOwner } from "@/lib/client-portals/guard";
import { fetchFiveStarReviews, searchBusinesses, writeReviewUrl } from "@/lib/client-portals/google-reviews";
import { applySettingsPatch } from "@/lib/client-portals/workspace";
import { mutatePortalsDb } from "@/lib/client-portals/store";
import { findSettings } from "@/lib/client-portals/store";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
): Promise<Response> {
  await connection();
  const { slug } = await params;
  const guard = guardOwner(request, slug);
  if (!guard.ok) return guard.response;

  const settings = findSettings(guard.db, guard.portal.id);
  const connected = settings?.googleBusiness ?? null;

  if (!connected) {
    return NextResponse.json({ ok: true, connected: false, writeReviewUrl: null });
  }

  const reviews = await fetchFiveStarReviews(connected.placeId);
  return NextResponse.json({
    ok: true,
    connected: true,
    business: connected,
    writeReviewUrl: writeReviewUrl(connected.placeId),
    configured: reviews.configured,
    place: reviews.place,
    reviews: reviews.reviews,
    totalFetched: reviews.totalFetched,
    error: reviews.error,
  });
}

interface PostBody {
  action?: "search" | "connect" | "disconnect";
  query?: string;
  placeId?: string;
  name?: string;
  address?: string;
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
): Promise<Response> {
  await connection();
  const { slug } = await params;
  const guard = guardOwner(request, slug);
  if (!guard.ok) return guard.response;

  const body = await readJsonBody<PostBody>(request);
  if (!body.ok) return body.response;
  const { action } = body.body;

  if (action === "search") {
    const query = (body.body.query ?? "").trim();
    if (!query) return NextResponse.json({ error: "Type a business name to search.", code: "bad_request" }, { status: 400 });
    const result = await searchBusinesses(query);
    return NextResponse.json({ ok: true, ...result });
  }

  if (action === "connect") {
    const placeId = (body.body.placeId ?? "").trim();
    if (!placeId) return NextResponse.json({ error: "Pick a listing to connect.", code: "bad_request" }, { status: 400 });

    // Verify the listing against Google before saving — a guessed Place ID is
    // never filed, and the verified name/address become the stored record.
    const detail = await fetchFiveStarReviews(placeId);
    if (!detail.connected || !detail.place) {
      return NextResponse.json(
        { error: detail.error ?? "Could not verify that listing on Google.", code: "google_error" },
        { status: 502 },
      );
    }

    mutatePortalsDb((db) => {
      const settings = findSettings(db, guard.portal.id);
      if (!settings) return;
      applySettingsPatch(settings, {
        googleBusiness: {
          placeId,
          name: (body.body.name ?? detail.place?.name ?? "").trim(),
          address: (body.body.address ?? "").trim(),
          connectedAt: Date.now(),
        },
      });
    });

    return NextResponse.json({
      ok: true,
      message: `${detail.place?.name || "Business"} connected. Only 5-star reviews are shown.`,
      business: { placeId, name: detail.place?.name ?? "", connectedAt: Date.now() },
      writeReviewUrl: writeReviewUrl(placeId),
      configured: detail.configured,
      place: detail.place,
      reviews: detail.reviews,
      totalFetched: detail.totalFetched,
    });
  }

  if (action === "disconnect") {
    mutatePortalsDb((db) => {
      const settings = findSettings(db, guard.portal.id);
      if (!settings) return;
      applySettingsPatch(settings, { googleBusiness: null });
    });
    return NextResponse.json({ ok: true, message: "Google Business Profile disconnected." });
  }

  return NextResponse.json({ error: "Unknown action." }, { status: 400 });
}
