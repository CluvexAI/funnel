import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson } from "@/lib/auth/http";
import { ownerRoute } from "@/lib/workspace-guard";
import { getFunnel } from "@/lib/websites/funnels/store";
import { createDemoPages, saveVideoSetup, videoSetup } from "@/lib/websites/funnels/video-setup";

type Ctx = { params: Promise<{ id: string }> };

export const GET = ownerRoute(async (_request: NextRequest, { params }: Ctx) => {
  await connection();
  const f = getFunnel((await params).id);
  const setup = f ? videoSetup(f) : null;
  return setup ? done({ ...setup }) : failure({ error: "Funnel not found.", code: "not_found", status: 404 });
}, ["admin", "reseller"]);

// {pageId, nodeId, url, offerText, offerUrl, offerAt, pixelId, tracking}, or {createPages: true} for a funnel without pages.
export const POST = ownerRoute(async (request: NextRequest, { params }: Ctx) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const id = (await params).id;
  const out = r.body.createPages === true ? createDemoPages(id) : saveVideoSetup(id, r.body);
  return out.ok ? done({ live: out.live }) : failure({ error: out.error, code: out.code, status: out.status });
}, ["admin", "reseller"]);
