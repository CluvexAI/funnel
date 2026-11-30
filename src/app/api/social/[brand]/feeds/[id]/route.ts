// PATCH /api/social/[brand]/feeds/[id] { status: "active" | "paused" } or { action: "check" } (read the feed now; the address is fetched by the server, public addresses only). DELETE - remove it.
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson } from "@/lib/auth/http";
import { ownerRoute } from "@/lib/workspace-guard";
import { respond } from "@/lib/social/http";
import { checkFeed, deleteFeed, setFeedStatus } from "@/lib/social/store-more";
import { tooMany } from "@/lib/social/throttle";

type Ctx = { params: Promise<{ brand: string; id: string }> };

export const PATCH = ownerRoute(async (request: NextRequest, ctx: Ctx) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const { brand, id } = await ctx.params;
  if (r.body.action === "check") {
    // Each check makes the server fetch a web address: a brake of 20 an hour per brand.
    if (tooMany(`feed:${brand}`, 20, 3_600_000)) return failure({ error: "You have checked feeds a lot just now. Try again in a little while.", code: "rate_limited", status: 429 });
    return respond(await checkFeed(brand, id), "result");
  }
  if (r.body.status === "active" || r.body.status === "paused") return respond(setFeedStatus(brand, id, r.body.status), "feed");
  return failure({ error: "Nothing to change.", code: "invalid", status: 400 });
});

export const DELETE = ownerRoute(async (_request: NextRequest, ctx: Ctx) => {
  await connection();
  const { brand, id } = await ctx.params;
  const out = deleteFeed(brand, id);
  return out.ok ? done({ ok: true }) : respond(out, "feed");
});
