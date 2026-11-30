// GET/POST /api/shop/:slug/giveaway — the PUBLIC giveaway join surface. Shows
// the live giveaway (prize, ways to earn entries) and takes entries. Never
// returns other entrants' data, the owner's settings or anything private.
//
// Points honesty: Instagram / Facebook / share / visit are self-reported (the
// platforms give us no way to verify them); "Buy anything" is verified against
// real orders by phone number; "Refer a friend" only counts when a *new*
// person joins through the referrer's link; "Leave feedback" is owner-awarded.

import { NextResponse, connection } from "next/server";
import type { NextRequest } from "next/server";
import { jsonError, readJsonBody } from "@/lib/client-portals/api-helpers";
import { entryPoints } from "@/lib/client-portals/offers";
import { findPortalBySlug, getPortalsDb, mutatePortalsDb, uid } from "@/lib/client-portals/store";
import type { GiveawayOffer, PortalsDb } from "@/lib/client-portals/types";

const SELF_REPORTED = new Set(["instagram", "facebook", "share", "visit"]);
const text = (v: unknown, max: number): string => (typeof v === "string" ? v.trim().slice(0, max) : "");
const digits = (p: string): string => p.replace(/\D/g, "").slice(-10);

function liveGiveaway(db: PortalsDb, portalId: string): GiveawayOffer | null {
  const g = db.offers.find((o) => o.portalId === portalId)?.giveaway;
  return g && g.active ? g : null;
}

function publicView(g: GiveawayOffer, businessName: string) {
  return {
    active: true,
    businessName,
    prize: g.prize,
    title: g.title || `${g.prize} Giveaway`,
    photoUrl: g.photoUrl,
    actions: g.actions.map((a) => ({ id: a.id, kind: a.kind, label: a.label, points: a.points, link: a.link })),
    questions: g.questions,
    cadence: g.cadence,
    announceAt: g.announceAt,
    entries: g.entries.length,
    winnerName: g.winner ? g.winner.name : null,
  };
}

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
): Promise<Response> {
  await connection();
  const { slug } = await params;
  const db = getPortalsDb();
  const portal = findPortalBySlug(db, slug);
  if (!portal) return jsonError("Shop not found.", "not_found", 404);
  const g = liveGiveaway(db, portal.id);
  if (!g) return NextResponse.json({ ok: true, active: false, businessName: portal.businessName });
  return NextResponse.json({ ok: true, ...publicView(g, portal.businessName) });
}

interface JoinBody {
  name?: string;
  phone?: string;
  answers?: Record<string, unknown>;
  done?: unknown;
  ref?: string;
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
): Promise<Response> {
  await connection();
  const { slug } = await params;
  const parsed = await readJsonBody<JoinBody>(request);
  if (!parsed.ok) return parsed.response;
  const b = parsed.body;
  const name = text(b.name, 80);
  const phone = text(b.phone, 20);
  if (!name) return jsonError("Please enter your name.", "bad_request", 400);
  if (digits(phone).length < 10) return jsonError("Enter a valid 10-digit phone number.", "bad_request", 400);

  return mutatePortalsDb((db) => {
    const portal = findPortalBySlug(db, slug);
    if (!portal) return jsonError("Shop not found.", "not_found", 404);
    const offers = db.offers.find((o) => o.portalId === portal.id);
    const g = offers?.giveaway;
    if (!g || !g.active) return jsonError("This giveaway isn't running right now.", "closed", 409);

    const claimed = new Set((Array.isArray(b.done) ? b.done : []).map(String));
    const done = new Set<string>();
    for (const a of g.actions) if (claimed.has(a.id) && SELF_REPORTED.has(a.kind)) done.add(a.id);

    // "Buy anything" — only if a real, non-cancelled order matches this phone.
    const mine = digits(phone);
    const customerIds = new Set(db.customers.filter((c) => c.portalId === portal.id && (digits(c.phone) === mine || digits(c.whatsapp ?? "") === mine)).map((c) => c.id));
    const bought = db.orders.some((o) => o.portalId === portal.id && o.status !== "cancelled" && ((o.customerId && customerIds.has(o.customerId)) || digits(o.address?.phone ?? "") === mine));
    if (bought) for (const a of g.actions) if (a.kind === "buy") done.add(a.id);

    const answers: Record<string, string> = {};
    for (const q of g.questions) {
      const v = text(b.answers?.[q.id], 200);
      if (v) answers[q.id] = v;
    }

    let entry = g.entries.find((e) => digits(e.phone) === mine);
    const isNew = !entry;
    if (!entry) {
      entry = { id: uid("gwe"), name, phone, answers, done: [], points: 0, createdAt: Date.now() };
      g.entries.push(entry);
    } else {
      entry.name = name;
      entry.answers = { ...entry.answers, ...answers };
    }
    entry.done = [...new Set([...entry.done, ...done])];
    entry.points = entryPoints(g.actions, entry.done);

    // Referral: credit the referrer only for a brand-new, distinct entrant.
    if (isNew && b.ref) {
      const referrer = g.entries.find((e) => e.id === b.ref && e.id !== entry!.id && digits(e.phone) !== mine);
      const referAction = g.actions.find((a) => a.kind === "refer");
      if (referrer && referAction && !referrer.done.includes(referAction.id)) {
        referrer.done.push(referAction.id);
        referrer.points = entryPoints(g.actions, referrer.done);
      }
    }

    const rank = [...g.entries].sort((x, y) => y.points - x.points || x.createdAt - y.createdAt).findIndex((e) => e.id === entry!.id) + 1;
    return NextResponse.json({
      ok: true,
      entryId: entry.id,
      points: entry.points,
      rank,
      entries: g.entries.length,
      verifiedPurchase: bought,
      consolation: { mode: g.consolation.mode, label: g.consolation.label, code: g.consolation.mode === "code" ? g.consolation.code : "", validUntil: g.consolation.validUntil },
      message: isNew ? "You're in! Good luck 🍀" : "Your entry was updated.",
    });
  });
}
