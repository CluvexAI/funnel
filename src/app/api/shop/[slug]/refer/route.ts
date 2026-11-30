// GET/POST /api/shop/:slug/refer — the PUBLIC referral form (LeadFlow). A
// referrer shares /shop/:slug/refer?ref=CODE; prospects fill the campaign's
// form and land in the owner's Leads tab attributed to that referrer.

import { NextResponse, connection } from "next/server";
import type { NextRequest } from "next/server";
import { jsonError, readJsonBody } from "@/lib/client-portals/api-helpers";
import { findPortalBySlug, getPortalsDb, mutatePortalsDb, uid } from "@/lib/client-portals/store";

const text = (v: unknown, max: number): string => (typeof v === "string" ? v.trim().slice(0, max) : "");
const digits = (p: string): string => p.replace(/\D/g, "").slice(-10);

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
): Promise<Response> {
  await connection();
  const { slug } = await params;
  const db = getPortalsDb();
  const portal = findPortalBySlug(db, slug);
  if (!portal) return jsonError("Shop not found.", "not_found", 404);
  const lf = db.offers.find((o) => o.portalId === portal.id)?.leadflow;
  const code = request.nextUrl.searchParams.get("ref") ?? "";
  const referrer = lf?.referrers.find((r) => r.code === code);
  return NextResponse.json({
    ok: true,
    businessName: portal.businessName,
    referrerName: referrer?.name ?? null,
    campaigns: (lf?.campaigns ?? []).filter((c) => c.active).map((c) => ({ id: c.id, name: c.name, fields: c.fields })),
  });
}

interface Body {
  ref?: string;
  campaignId?: string;
  name?: string;
  phone?: string;
  email?: string;
  city?: string;
  message?: string;
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
): Promise<Response> {
  await connection();
  const { slug } = await params;
  const parsed = await readJsonBody<Body>(request);
  if (!parsed.ok) return parsed.response;
  const b = parsed.body;
  const name = text(b.name, 80);
  if (!name) return jsonError("Please enter your name.", "bad_request", 400);

  return mutatePortalsDb((db) => {
    const portal = findPortalBySlug(db, slug);
    if (!portal) return jsonError("Shop not found.", "not_found", 404);
    const lf = db.offers.find((o) => o.portalId === portal.id)?.leadflow;
    const campaign = lf?.campaigns.find((c) => c.id === b.campaignId && c.active);
    if (!lf || !campaign) return jsonError("This referral campaign isn't open right now.", "closed", 409);
    // Only fields the campaign asks for are stored (plus name).
    const wants = (f: string) => campaign.fields.includes(f);
    const phone = wants("Phone") ? text(b.phone, 30) : "";
    if (wants("Phone") && digits(phone).length < 10) return jsonError("Enter a valid 10-digit phone number.", "bad_request", 400);
    const referrer = lf.referrers.find((r) => r.code === b.ref);
    if (phone && lf.leads.some((l) => l.campaignId === campaign.id && digits(l.phone) === digits(phone))) {
      return NextResponse.json({ ok: true, message: "Thanks — we already have your details and will be in touch." });
    }
    lf.leads.push({
      id: uid("lead"),
      campaignId: campaign.id,
      referrerId: referrer?.id ?? null,
      name,
      phone,
      email: wants("Email") ? text(b.email, 120) : "",
      city: wants("City") ? text(b.city, 60) : "",
      message: wants("Message") ? text(b.message, 300) : "",
      status: "new",
      createdAt: Date.now(),
    });
    return NextResponse.json({ ok: true, message: `Thanks ${name}! ${portal.businessName} will contact you soon.` });
  });
}
