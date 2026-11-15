// GET  /api/online-store — the signed-in account's Online Stores (shop + WhatsApp ordering only; never the Client Portals).
// POST /api/online-store — create one with createOnlineStore: no credits, no access code, no owner emails. Quota: the admin's "online-store" limit.

import { NextResponse, connection } from "next/server";
import type { NextRequest } from "next/server";
import { currentActor } from "@/lib/auth/actor";
import { failure, readJson } from "@/lib/auth/http";
import { guard } from "@/lib/auth/session";
import { createOnlineStore } from "@/lib/client-portals/online-store";
import { prepareStoreCatalogue } from "@/lib/client-portals/online-store-catalogue";
import { getPortalsDb, mutatePortalsDb, toPortalCard } from "@/lib/client-portals/store";
import { checkTotalCount, quotaMessage } from "@/lib/workspace-quota";
import { ownerRoute } from "@/lib/workspace-guard";

const s = (v: unknown, max = 200): string => (typeof v === "string" ? v.trim().slice(0, max) : "");

async function GET_(request: NextRequest): Promise<Response> {
  await connection();
  const g = guard(request, ["admin", "reseller"]);
  if (!g.ok) return failure({ error: g.error, code: "forbidden", status: g.status });
  const actor = await currentActor();
  const db = getPortalsDb();
  const now = Date.now();
  const stores = db.portals
    .filter((p) => p.storeOnly === true && p.agencyId === actor.agencyId && p.status !== "deleted")
    .sort((a, b) => b.createdAt - a.createdAt)
    .map((p) => toPortalCard(db, p, now));
  return NextResponse.json({ ok: true, stores });
}

async function POST_(request: NextRequest): Promise<Response> {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const g = guard(request, ["admin", "reseller"]);
  if (!g.ok) return failure({ error: g.error, code: "forbidden", status: g.status });
  const actor = await currentActor();
  const b = (r.body && typeof r.body === "object" ? r.body : {}) as Record<string, unknown>;

  const owned = getPortalsDb().portals.filter((p) => p.storeOnly === true && p.agencyId === actor.agencyId && p.status !== "deleted").length;
  const q = checkTotalCount(actor.kind === "reseller" ? actor.agencyId : null, "online-store", owned);
  if (!q.ok) return failure({ error: quotaMessage(q), code: "quota", status: 429 });

  // Starter products: researched and prepared BEFORE the store is written (this takes a while; a retry with the same key reuses the first store).
  const starter = b.starterProducts === true;
  const replay = !!getPortalsDb().idempotency[s(b.idempotencyKey, 80)];
  const catalogue = starter && !replay ? await prepareStoreCatalogue({ storeName: s(b.storeName, 80), sells: s(b.sells, 80), city: s(b.city, 80) }) : { prepared: null };

  const out = mutatePortalsDb((db) => createOnlineStore(db, {
    snapshotId: s(b.snapshotId, 80), storeName: s(b.storeName, 80), sells: s(b.sells, 80), city: s(b.city, 80),
    address: s(b.address, 240), state: s(b.state, 80), country: s(b.country, 80), zip: s(b.zip, 20),
    includeSampleData: starter, preparedCatalogue: catalogue.prepared, whatsapp: s(b.whatsapp, 30), ownerName: s(b.ownerName, 120), email: s(b.email, 200),
    idempotencyKey: s(b.idempotencyKey, 80), agencyId: actor.agencyId, actorId: actor.userId,
  }));
  if (!out.ok) return failure({ error: out.errors.join(" "), code: "invalid", status: 400 });
  return NextResponse.json({ ok: true, store: out.card, replay: out.replay });
}

export const GET = ownerRoute(GET_);
export const POST = ownerRoute(POST_);
