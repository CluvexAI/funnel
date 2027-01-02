import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson } from "@/lib/auth/http";
import { ownerRoute } from "@/lib/workspace-guard";
import { adsView, saveAds } from "@/lib/websites/funnels/ads-save";
import { saveServerAds, serverView, testServerAds } from "@/lib/websites/funnels/server-ads";
import { getFunnel } from "@/lib/websites/funnels/store";

type Ctx = { params: Promise<{ id: string }> };

export const GET = ownerRoute(async (_request: NextRequest, { params }: Ctx) => {
  await connection();
  const f = getFunnel((await params).id);
  const view = f ? adsView(f) : null;
  return f && view ? done({ ...view, server: serverView(f) }) : failure({ error: "Funnel not found.", code: "not_found", status: 404 });
}, ["admin", "reseller"]);

// {pixelId, googleTagId, labels, events, consent, server?: {meta, google}}, or {test: "meta" | "google"}.
export const POST = ownerRoute(async (request: NextRequest, { params }: Ctx) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const id = (await params).id;
  if (r.body.test !== undefined) {
    const tested = await testServerAds(id, r.body.test);
    return tested.ok ? done({ note: tested.note }) : failure({ error: tested.error, code: tested.code, status: tested.status });
  }
  const saved = saveAds(id, r.body);
  const out = saved.ok && r.body.server && typeof r.body.server === "object" ? saveServerAds(id, r.body.server as Record<string, unknown>) : saved;
  return out.ok ? done({}) : failure({ error: out.error, code: out.code, status: out.status });
}, ["admin", "reseller"]);
