// GET/POST /api/p/:slug/offers — the owner's offer plugins (Owner dashboard →
// Offer): VIP Membership, Pay What You Want, Daily Giveaway and LeadFlow
// (Refer & Earn). Behind the owner code gate; every response returns the fresh
// full state so the UI never drifts from the server.

import { NextResponse, connection } from "next/server";
import type { NextRequest } from "next/server";
import { jsonError, readJsonBody } from "@/lib/client-portals/api-helpers";
import { guardOwner } from "@/lib/client-portals/guard";
import {
  LEAD_FIELDS,
  emptyOffers,
  makeCode,
  pickWinner,
  referrerBalances,
  sanitizeGiveaway,
  sanitizePwyw,
  sanitizeVip,
} from "@/lib/client-portals/offers";
import { getPortalsDb, mutatePortalsDb, uid } from "@/lib/client-portals/store";
import type { LeadRecord, PortalOffers, PortalsDb } from "@/lib/client-portals/types";

const text = (v: unknown, max: number): string => (typeof v === "string" ? v.trim().slice(0, max) : "");

function offersFor(db: PortalsDb, portalId: string): PortalOffers {
  return db.offers.find((o) => o.portalId === portalId) ?? emptyOffers(portalId);
}

const state = (offers: PortalOffers, message?: string) => ({ ok: true as const, offers, ...(message ? { message } : {}) });

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
): Promise<Response> {
  await connection();
  const { slug } = await params;
  const guard = guardOwner(request, slug);
  if (!guard.ok) return guard.response;
  return NextResponse.json(state(offersFor(getPortalsDb(), guard.portal.id)));
}

type Body = Record<string, unknown> & { action?: string };

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
): Promise<Response> {
  await connection();
  const { slug } = await params;
  const guard = guardOwner(request, slug);
  if (!guard.ok) return guard.response;
  const parsed = await readJsonBody<Body>(request);
  if (!parsed.ok) return parsed.response;
  const body = parsed.body;
  const portalId = guard.portal.id;
  const now = Date.now();

  return mutatePortalsDb((db) => {
    let offers = db.offers.find((o) => o.portalId === portalId);
    if (!offers) {
      offers = emptyOffers(portalId);
      db.offers.push(offers);
    }
    const o = offers;
    const ok = (message?: string) => NextResponse.json(state(o, message));
    const bad = (m: string, status = 400) => jsonError(m, "bad_request", status);

    switch (body.action) {
      // ── VIP ──
      case "saveVip": {
        o.vip = sanitizeVip((body.vip ?? {}) as Record<string, unknown>, o.vip);
        if (typeof body.active === "boolean") o.vip.active = body.active;
        return ok(o.vip.active ? "VIP Membership is live on your store." : "VIP Membership saved.");
      }
      case "addMember": {
        const name = text(body.name, 80);
        if (!name) return bad("Enter the member's name.");
        const taken = new Set(o.vip.members.map((m) => m.code));
        o.vip.members.push({ id: uid("mem"), name, phone: text(body.phone, 30), code: makeCode("VIP", taken), joinedAt: now });
        return ok(`${name} added as a member.`);
      }
      case "removeMember": {
        o.vip.members = o.vip.members.filter((m) => m.id !== body.id);
        o.vip.claims = o.vip.claims.filter((c) => c.memberId !== body.id);
        return ok("Member removed.");
      }
      case "logClaim": {
        const member = o.vip.members.find((m) => m.id === body.memberId);
        const reward = text(body.reward, 100);
        if (!member) return bad("Member not found.", 404);
        if (!reward || !o.vip.rewards.includes(reward)) return bad("Pick one of the member rewards.");
        if (o.vip.claims.some((c) => c.memberId === member.id && c.reward === reward)) return bad(`${member.name} already claimed "${reward}".`, 409);
        o.vip.claims.push({ id: uid("clm"), memberId: member.id, memberName: member.name, reward, claimedAt: now });
        return ok("Claim logged.");
      }
      case "deleteClaim": {
        o.vip.claims = o.vip.claims.filter((c) => c.id !== body.id);
        return ok("Claim removed.");
      }

      // ── Pay What You Want ──
      case "savePwyw": {
        o.pwyw = sanitizePwyw((body.pwyw ?? {}) as Record<string, unknown>, o.pwyw);
        if (typeof body.active === "boolean") o.pwyw.active = body.active;
        return ok(o.pwyw.active ? "Pay What You Want banner is live." : "Pay What You Want saved.");
      }

      // ── Giveaway ──
      case "launchGiveaway": {
        const r = sanitizeGiveaway((body.giveaway ?? {}) as Record<string, unknown>, o.giveaway);
        if (!r.ok) return bad(r.error);
        const wasActive = o.giveaway.active;
        o.giveaway = { ...r.value, active: true, launchedAt: wasActive ? o.giveaway.launchedAt : now, winner: wasActive ? o.giveaway.winner : null };
        return ok(wasActive ? "Giveaway updated." : "Giveaway launched!");
      }
      case "endGiveaway": {
        o.giveaway.active = false;
        return ok("Giveaway ended.");
      }
      case "pickWinner": {
        const w = pickWinner(o.giveaway.entries);
        if (!w) return bad("No entries yet — share your giveaway link first.");
        o.giveaway.winner = { entryId: w.id, name: w.name, phone: w.phone, points: w.points, pickedAt: now };
        return ok(`${w.name} wins with ${w.points} points!`);
      }
      case "clearGiveaway": {
        o.giveaway.entries = [];
        o.giveaway.winner = null;
        return ok("Entries cleared for the next round.");
      }

      // ── LeadFlow ──
      case "createCampaign": {
        const name = text(body.name, 80);
        if (!name) return bad("Name your campaign.");
        const price = Math.round(Number(body.leadPrice));
        if (!Number.isFinite(price) || price < 0 || price > 100000) return bad("Enter what a qualified lead earns the referrer (₹).");
        const allowed = new Set<string>(LEAD_FIELDS);
        const fields = (Array.isArray(body.fields) ? body.fields : []).map((f) => String(f)).filter((f) => allowed.has(f));
        o.leadflow.campaigns.push({ id: uid("cmp"), name, leadPrice: price, fields: fields.length ? fields : ["Name", "Phone"], active: true, createdAt: now });
        return ok("Campaign created.");
      }
      case "toggleCampaign": {
        const c = o.leadflow.campaigns.find((x) => x.id === body.id);
        if (!c) return bad("Campaign not found.", 404);
        c.active = !c.active;
        return ok(c.active ? "Campaign resumed." : "Campaign paused.");
      }
      case "deleteCampaign": {
        o.leadflow.campaigns = o.leadflow.campaigns.filter((c) => c.id !== body.id);
        o.leadflow.leads = o.leadflow.leads.filter((l) => l.campaignId !== body.id);
        return ok("Campaign deleted.");
      }
      case "addReferrer": {
        const name = text(body.name, 80);
        if (!name) return bad("Enter the referrer's name.");
        const taken = new Set(o.leadflow.referrers.map((r) => r.code));
        o.leadflow.referrers.push({ id: uid("ref"), name, phone: text(body.phone, 30), code: makeCode("R", taken), createdAt: now });
        return ok(`${name} can now refer leads.`);
      }
      case "removeReferrer": {
        o.leadflow.referrers = o.leadflow.referrers.filter((r) => r.id !== body.id);
        o.leadflow.leads.forEach((l) => {
          if (l.referrerId === body.id) l.referrerId = null;
        });
        return ok("Referrer removed.");
      }
      case "addLead": {
        const campaign = o.leadflow.campaigns.find((c) => c.id === body.campaignId);
        const name = text(body.name, 80);
        if (!campaign) return bad("Pick a campaign.");
        if (!name) return bad("Enter the lead's name.");
        const refId = typeof body.referrerId === "string" && o.leadflow.referrers.some((r) => r.id === body.referrerId) ? body.referrerId : null;
        const lead: LeadRecord = {
          id: uid("lead"),
          campaignId: campaign.id,
          referrerId: refId,
          name,
          phone: text(body.phone, 30),
          email: text(body.email, 120),
          city: text(body.city, 60),
          message: text(body.message, 300),
          status: "new",
          createdAt: now,
        };
        o.leadflow.leads.push(lead);
        return ok("Lead added.");
      }
      case "setLeadStatus": {
        const lead = o.leadflow.leads.find((l) => l.id === body.id);
        const status = body.status;
        if (!lead) return bad("Lead not found.", 404);
        if (status !== "new" && status !== "qualified" && status !== "converted" && status !== "rejected") return bad("Unknown status.");
        lead.status = status;
        return ok();
      }
      case "deleteLead": {
        o.leadflow.leads = o.leadflow.leads.filter((l) => l.id !== body.id);
        return ok("Lead deleted.");
      }
      case "recordPayout": {
        const bal = referrerBalances(o.leadflow).find((b) => b.referrerId === body.referrerId);
        if (!bal) return bad("Referrer not found.", 404);
        const amount = Math.round(Number(body.amount) * 100) / 100;
        if (!Number.isFinite(amount) || amount <= 0) return bad("Enter a payout amount greater than 0.");
        if (amount > bal.balance + 0.005) return bad(`Only ₹${bal.balance} is owed to this referrer.`);
        o.leadflow.payouts.push({ id: uid("pay"), referrerId: bal.referrerId, amount, note: text(body.note, 120), paidAt: now });
        return ok("Payout recorded.");
      }

      default:
        return bad("Unknown action.");
    }
  });
}
