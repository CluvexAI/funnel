// The reseller's own services for the video sales letter. GET: the list and the kinds of problem a service can solve.
// POST {id?, name, promise, solves[], howItWorks, benefits[], price, bookingUrl}: adds a service, or changes the one with that id.
// POST {starter: true, bookingUrl?, price?}: adds the starter services that are not there yet (one for each kind of problem an audit finds).
// DELETE {id}: removes one.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson, str } from "@/lib/auth/http";
import { ISSUE_TAGS } from "@/lib/vsl/issues";
import { deleteOffer, listOffers, saveOffer } from "@/lib/vsl/offers";
import { addStarterServices, uncoveredTags } from "@/lib/vsl/starter";
import { ownerRoute } from "@/lib/workspace-guard";

export const GET = ownerRoute(async () => {
  await connection();
  return done({ offers: listOffers(), tags: ISSUE_TAGS, uncovered: uncoveredTags() });
}, ["admin", "reseller"]);

export const POST = ownerRoute(async (request: NextRequest) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  if (r.body.starter === true) {
    const s = addStarterServices({ bookingUrl: r.body.bookingUrl, price: r.body.price });
    if (s.error && !s.added.length) return failure({ error: s.error, code: "invalid", status: 400 });
    return done({ added: s.added, skipped: s.skipped, ...(s.error ? { warning: s.error } : {}), offers: listOffers(), uncovered: uncoveredTags() });
  }
  const out = saveOffer(r.body);
  return out.ok ? done({ offer: out.offer }) : failure({ error: out.error, code: out.status === 404 ? "missing" : out.status === 409 ? "limit" : "invalid", status: out.status });
}, ["admin", "reseller"]);

export const DELETE = ownerRoute(async (request: NextRequest) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  return deleteOffer(str(r.body.id)) ? done({}) : failure({ error: "That service was not found.", code: "missing", status: 404 });
}, ["admin", "reseller"]);
