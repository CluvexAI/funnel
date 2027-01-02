// Public: which Meta pixel ids the admin switched on for the funnel pages ("Also load this pixel in the browser"). Pixel ids are public by
// nature (they sit in every page's source); tokens never leave the server.
import { connection } from "next/server";
import { NextResponse } from "next/server";
import { pageKeyFor } from "@/lib/crm/recent";
import { workspaceOfPage } from "@/lib/sync/store";
import { destinationsFor } from "@/lib/tracking/dispatch";

// ?page=<path of the page asking>: a reseller's page gets none of the agency's pixels.
export async function GET(request: Request): Promise<Response> {
  await connection();
  const ws = workspaceOfPage(pageKeyFor(new URL(request.url).searchParams.get("page"), undefined)) ?? null;
  const meta = destinationsFor(ws).filter((d) => d.enabled && d.platform === "meta" && d.loadPixel && /^\d{5,20}$/.test(d.pixelId)).map((d) => d.pixelId);
  return NextResponse.json({ ok: true, meta }, { headers: { "cache-control": "no-store" } });
}
